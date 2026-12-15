# youtube-draft/youtube_draft/omr.py
"""Queued Homr 1.0.0 runtime used by the FastAPI OMR sidecar."""

from __future__ import annotations

import copy
import hashlib
import json
import os
import queue
import shutil
import subprocess
import threading
import uuid
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

import pypdfium2 as pdfium
from PIL import Image, UnidentifiedImageError

try:
    from .omr_refine import RefineOptions, refine_musicxml
except ImportError:  # direct module load (tests, scripts)
    from omr_refine import RefineOptions, refine_musicxml  # type: ignore

# 시뮬레이션으로 고른 최종 조합 (omr-homr/simulation-2026-12-13.md):
# conservative 강도, spacing·range 규칙 제외(거짓 의심 다수), 음높이는 후보만.
REFINE_OPTIONS = RefineOptions(
    strength="conservative",
    rules=frozenset({
        "measure_duration", "measure_merge", "key_consistency", "part_names",
        "parallel_fifths", "parallel_octaves", "voice_crossing",
        "voice_overlap", "melodic_intervals", "pitch_candidates",
        "structure_sanity", "ghost_part", "part_duplication", "pickup_merge",
    }),
    pitch_context="key_and_harmony",
    part_name_mode="range_and_clef",
)


Job = dict[str, Any]
_ALLOWED_IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp"}
_ALLOWED_ROTATIONS = {0, 90, 180, 270}
_PUBLIC_FIELDS = {
    "job_id",
    "status",
    "stage",
    "filename",
    "page_count",
    "pages",
    "error",
    "result",
    "created_at",
    "updated_at",
}


def _now() -> str:
    """Return an ISO-8601 UTC timestamp."""
    return datetime.now(timezone.utc).isoformat()


def _atomic_write_json(path: Path, value: dict[str, Any]) -> None:
    """Atomically write a JSON object."""
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(
        json.dumps(value, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    os.replace(temporary, path)


def _normalize_pages(pages: list[dict[str, Any]] | None) -> list[dict[str, int]] | None:
    """Validate and normalize requested page selections."""
    if pages is None:
        return None
    if not isinstance(pages, list):
        raise ValueError("pages must be a list or None")

    normalized: dict[int, int] = {}
    for item in pages:
        if not isinstance(item, dict):
            raise ValueError("each pages item must be an object")
        page = item.get("page")
        rotation = item.get("rotation", 0)
        if (
            not isinstance(page, int)
            or isinstance(page, bool)
            or page < 1
            or not isinstance(rotation, int)
            or isinstance(rotation, bool)
            or rotation not in _ALLOWED_ROTATIONS
        ):
            raise ValueError("page must be positive and rotation must be 0/90/180/270")
        if page in normalized:
            raise ValueError(f"duplicate page selection: {page}")
        normalized[page] = rotation

    return [
        {"page": page, "rotation": normalized[page]}
        for page in sorted(normalized)
    ]


def make_submission_key(
    file_bytes: bytes,
    pages: list[dict[str, int]] | None,
) -> str:
    """Create the content/page/rotation idempotency key."""
    digest = hashlib.sha256()
    digest.update(file_bytes)
    digest.update(b"\0")
    digest.update(
        json.dumps(
            pages if pages is not None else "all",
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")
    )
    return digest.hexdigest()


def _local_name(tag: str) -> str:
    """Return an XML tag's local name."""
    return tag.rsplit("}", 1)[-1]


def _namespace(tag: str) -> str:
    """Return the namespace embedded in an ElementTree tag."""
    if tag.startswith("{"):
        return tag[1:].split("}", 1)[0]
    return ""


def _qualified(namespace: str, local_name: str) -> str:
    """Create a namespace-qualified tag."""
    return f"{{{namespace}}}{local_name}" if namespace else local_name


def _children(element: ET.Element, local_name: str) -> list[ET.Element]:
    """Return direct children matching a local tag name."""
    return [child for child in element if _local_name(child.tag) == local_name]


def _first_child(element: ET.Element, local_name: str) -> ET.Element | None:
    """Return the first direct child matching a local tag name."""
    for child in element:
        if _local_name(child.tag) == local_name:
            return child
    return None


def inspect_musicxml(xml_text: str) -> dict[str, int]:
    """Parse MusicXML and count parts, measures, and pitched/rest notes."""
    root = ET.fromstring(xml_text)
    parts = [element for element in root.iter() if _local_name(element.tag) == "part"]
    measures = [
        element for part in parts
        for element in part
        if _local_name(element.tag) == "measure"
    ]
    notes = [
        element for measure in measures
        for element in measure.iter()
        if _local_name(element.tag) == "note"
    ]
    return {
        "part_count": len(parts),
        "measure_count": len(measures),
        "note_count": len(notes),
    }


def merge_musicxml_pages(xml_pages: Iterable[str]) -> str:
    """Merge page-level score-partwise MusicXML documents by part position."""
    texts = list(xml_pages)
    if not texts:
        raise ValueError("no MusicXML pages to merge")

    roots = [ET.fromstring(text) for text in texts]
    if any(_local_name(root.tag) != "score-partwise" for root in roots):
        raise ValueError("only score-partwise MusicXML can be merged")

    page_parts = [
        [child for child in root if _local_name(child.tag) == "part"]
        for root in roots
    ]
    max_part_count = max((len(parts) for parts in page_parts), default=0)
    if max_part_count == 0:
        raise ValueError("MusicXML has no parts")

    output = copy.deepcopy(roots[0])
    output_namespace = _namespace(output.tag)
    for child in list(output):
        if _local_name(child.tag) in {"part-list", "part"}:
            output.remove(child)

    source_part_lists = [
        _first_child(root, "part-list")
        for root in roots
    ]
    output_part_list = ET.Element(_qualified(output_namespace, "part-list"))
    canonical_ids: list[str] = []

    for index in range(max_part_count):
        source_score_part: ET.Element | None = None
        for source_part_list in source_part_lists:
            if source_part_list is None:
                continue
            score_parts = _children(source_part_list, "score-part")
            if index < len(score_parts):
                source_score_part = score_parts[index]
                break

        score_part = (
            copy.deepcopy(source_score_part)
            if source_score_part is not None
            else ET.Element(_qualified(output_namespace, "score-part"))
        )
        part_id = f"P{index + 1}"
        score_part.set("id", part_id)
        if _first_child(score_part, "part-name") is None:
            name = ET.SubElement(
                score_part,
                _qualified(output_namespace, "part-name"),
            )
            name.text = f"Part {index + 1}"
        output_part_list.append(score_part)
        canonical_ids.append(part_id)

    output.insert(0, output_part_list)

    page_measure_counts = [
        max(
            (
                len(_children(part, "measure"))
                for part in parts
            ),
            default=0,
        )
        for parts in page_parts
    ]

    for part_index, part_id in enumerate(canonical_ids):
        output_part = ET.Element(_qualified(output_namespace, "part"), {"id": part_id})
        measure_number = 1

        for page_index, parts in enumerate(page_parts):
            expected_count = page_measure_counts[page_index]
            source_measures = (
                _children(parts[part_index], "measure")
                if part_index < len(parts)
                else []
            )

            for measure_index in range(expected_count):
                if measure_index < len(source_measures):
                    measure = copy.deepcopy(source_measures[measure_index])
                else:
                    measure = ET.Element(_qualified(output_namespace, "measure"))
                measure.set("number", str(measure_number))
                output_part.append(measure)
                measure_number += 1

        output.append(output_part)

    if output_namespace:
        ET.register_namespace("", output_namespace)
    return ET.tostring(output, encoding="unicode", xml_declaration=True)


def _rotate_image(source: Path, destination: Path, rotation: int) -> None:
    """Copy an image while applying a clockwise rotation."""
    with Image.open(source) as image:
        image.load()
        rotated = image.rotate(-rotation, expand=True) if rotation else image.copy()
        rotated.save(destination, format="PNG")


def _render_pdf_page(document: Any, page_index: int, destination: Path) -> None:
    """Render one PDF page as a 200-DPI PNG."""
    page = document[page_index]
    try:
        bitmap = page.render(scale=200 / 72)
        try:
            image = bitmap.to_pil()
            image.save(destination, format="PNG")
        finally:
            close_bitmap = getattr(bitmap, "close", None)
            if callable(close_bitmap):
                close_bitmap()
    finally:
        close_page = getattr(page, "close", None)
        if callable(close_page):
            close_page()


class OmrRuntime:
    """Persisted, single-worker OMR job runtime."""

    def __init__(self, jobs_dir: str | Path, work_dir: str | Path) -> None:
        """Initialize storage and start the one-at-a-time worker."""
        self.jobs_dir = Path(jobs_dir)
        self.work_dir = Path(work_dir)
        self.jobs_dir.mkdir(parents=True, exist_ok=True)
        self.work_dir.mkdir(parents=True, exist_ok=True)

        self._lock = threading.RLock()
        self._queue: queue.Queue[str] = queue.Queue()
        self._queued_ids: set[str] = set()
        self._worker = threading.Thread(
            target=self._worker_loop,
            name="omr-worker",
            daemon=True,
        )
        self._worker.start()
        self._recover_jobs()

    def create_job(
        self,
        file_bytes: bytes,
        filename: str,
        pages: list[dict[str, Any]] | None,
        idempotency_key: str | None,
    ) -> dict[str, Any]:
        """Create or return an idempotent queued OMR job."""
        safe_filename = Path(filename or "upload").name
        suffix = Path(safe_filename).suffix.lower()

        try:
            normalized_pages = _normalize_pages(pages)
        except ValueError as exc:
            return self._create_failed_job(
                safe_filename,
                "unsupported_file",
                str(exc),
                retryable=False,
            )

        submission_key = make_submission_key(file_bytes, normalized_pages)
        with self._lock:
            existing = self._find_existing(submission_key, idempotency_key)
            if existing is not None:
                return self._public(existing)

            job_id = uuid.uuid4().hex
            timestamp = _now()
            page_items = [
                {"page": item["page"], "status": "queued", "error": None}
                for item in (normalized_pages or [])
            ]
            record: Job = {
                "job_id": job_id,
                "status": "queued",
                "stage": "queued",
                "filename": safe_filename,
                "page_count": 1 if suffix in _ALLOWED_IMAGE_SUFFIXES else 0,
                "pages": page_items,
                "error": None,
                "result": None,
                "created_at": timestamp,
                "updated_at": timestamp,
                "_submission_key": submission_key,
                "_idempotency_key": idempotency_key,
                "_selected_pages": normalized_pages,
                "_suffix": suffix,
            }

            job_dir = self.work_dir / job_id
            job_dir.mkdir(parents=True, exist_ok=True)
            source_path = job_dir / f"source{suffix or '.bin'}"
            source_path.write_bytes(file_bytes)
            record["_source_path"] = str(source_path)
            record["_result_path"] = str(job_dir / "result.musicxml")
            self._save(record)
            self._enqueue(job_id)
            return self._public(record)

    def get_job(self, job_id: str) -> dict[str, Any] | None:
        """Return a public job record."""
        with self._lock:
            record = self._load(job_id)
            return self._public(record) if record is not None else None

    def result_xml(self, job_id: str) -> str | None:
        """Return merged MusicXML when a result is available."""
        with self._lock:
            record = self._load(job_id)
            if record is None or record["status"] not in {"ready", "needs_review"}:
                return None
            result_path = Path(record.get("_result_path", ""))
            if not result_path.is_file():
                return None
            return result_path.read_text(encoding="utf-8")

    def retry_job(self, job_id: str) -> dict[str, Any] | None:
        """Reset a retryable job and enqueue it again."""
        with self._lock:
            record = self._load(job_id)
            if record is None:
                return None
            error = record.get("error")
            if record["status"] not in {"failed", "needs_review"}:
                return self._public(record)
            if error is not None and not error.get("retryable", False):
                return self._public(record)

            record["status"] = "queued"
            record["stage"] = "queued"
            record["error"] = None
            record["result"] = None
            for page in record["pages"]:
                page["status"] = "queued"
                page["error"] = None
            record["updated_at"] = _now()
            self._save(record)
            self._enqueue(job_id)
            return self._public(record)

    def _recover_jobs(self) -> None:
        """Requeue jobs interrupted by a previous process."""
        for path in self.jobs_dir.glob("*.json"):
            try:
                record = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            if record.get("status") in {
                "queued",
                "preparing",
                "recognizing",
                "validating",
            }:
                record["status"] = "queued"
                record["stage"] = "queued"
                record["updated_at"] = _now()
                self._save(record)
                self._enqueue(record["job_id"])

    def _create_failed_job(
        self,
        filename: str,
        reason: str,
        message: str,
        retryable: bool,
    ) -> dict[str, Any]:
        """Persist an immediately failed job."""
        job_id = uuid.uuid4().hex
        timestamp = _now()
        record: Job = {
            "job_id": job_id,
            "status": "failed",
            "stage": "failed",
            "filename": filename,
            "page_count": 0,
            "pages": [],
            "error": {
                "reason": reason,
                "message": message,
                "page": None,
                "retryable": retryable,
            },
            "result": None,
            "created_at": timestamp,
            "updated_at": timestamp,
        }
        with self._lock:
            self._save(record)
        return self._public(record)

    def _find_existing(
        self,
        submission_key: str,
        idempotency_key: str | None,
    ) -> Job | None:
        """Find a job by computed submission key or explicit client key."""
        for path in self.jobs_dir.glob("*.json"):
            try:
                record = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            if record.get("_submission_key") == submission_key:
                return record
            if (
                idempotency_key
                and record.get("_idempotency_key") == idempotency_key
            ):
                return record
        return None

    def _job_path(self, job_id: str) -> Path:
        return self.jobs_dir / f"{job_id}.json"

    def _load(self, job_id: str) -> Job | None:
        if not job_id or any(character not in "0123456789abcdef" for character in job_id):
            return None
        path = self._job_path(job_id)
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None

    def _save(self, record: Job) -> None:
        _atomic_write_json(self._job_path(record["job_id"]), record)

    def _public(self, record: Job) -> Job:
        return copy.deepcopy(
            {field: record.get(field) for field in _PUBLIC_FIELDS}
        )

    def _enqueue(self, job_id: str) -> None:
        if job_id not in self._queued_ids:
            self._queued_ids.add(job_id)
            self._queue.put(job_id)

    def _worker_loop(self) -> None:
        while True:
            job_id = self._queue.get()
            try:
                with self._lock:
                    self._queued_ids.discard(job_id)
                self._process(job_id)
            except Exception as exc:
                self._fail(
                    job_id,
                    "internal_error",
                    str(exc) or exc.__class__.__name__,
                    page=None,
                    retryable=True,
                )
            finally:
                self._queue.task_done()

    def _set_stage(self, record: Job, stage: str) -> None:
        record["status"] = stage
        record["stage"] = stage
        record["updated_at"] = _now()
        self._save(record)

    def _set_page(
        self,
        record: Job,
        page_number: int,
        status: str,
        error: str | None = None,
    ) -> None:
        for page in record["pages"]:
            if page["page"] == page_number:
                page["status"] = status
                page["error"] = error
                break
        record["updated_at"] = _now()
        self._save(record)

    def _fail(
        self,
        job_id: str,
        reason: str,
        message: str,
        page: int | None,
        retryable: bool,
    ) -> None:
        with self._lock:
            record = self._load(job_id)
            if record is None:
                return
            record["status"] = "failed"
            record["stage"] = "failed"
            record["error"] = {
                "reason": reason,
                "message": message,
                "page": page,
                "retryable": retryable,
            }
            record["updated_at"] = _now()
            self._save(record)

    def _process(self, job_id: str) -> None:
        with self._lock:
            record = self._load(job_id)
            if record is None:
                return
            self._set_stage(record, "preparing")

        suffix = record.get("_suffix", "").lower()
        if suffix != ".pdf" and suffix not in _ALLOWED_IMAGE_SUFFIXES:
            self._fail(
                job_id,
                "unsupported_file",
                f"unsupported file type: {suffix or 'unknown'}",
                None,
                False,
            )
            return

        source_path = Path(record["_source_path"])
        job_dir = source_path.parent
        prepared: list[tuple[int, Path]] = []

        try:
            if suffix == ".pdf":
                prepared = self._prepare_pdf(record, source_path, job_dir)
            else:
                prepared = self._prepare_image(record, source_path, job_dir)
        except (UnidentifiedImageError, OSError, ValueError) as exc:
            reason = "pdf_read_failed" if suffix == ".pdf" else "unsupported_file"
            self._fail(job_id, reason, str(exc), None, False)
            return
        except Exception as exc:
            self._fail(job_id, "pdf_read_failed", str(exc), None, False)
            return

        homr_bin = os.environ.get("HOMR_BIN") or shutil.which("homr") or "homr"
        with self._lock:
            record = self._load(job_id)
            if record is None:
                return
            self._set_stage(record, "recognizing")

        successes: list[tuple[int, str]] = []
        failures: list[tuple[int, str, str]] = []

        for page_number, image_path in prepared:
            with self._lock:
                current = self._load(job_id)
                if current is None:
                    return
                self._set_page(current, page_number, "recognizing")

            output_path = image_path.with_suffix(".musicxml")
            try:
                completed = subprocess.run(
                    [homr_bin, str(image_path)],
                    check=False,
                    capture_output=True,
                    text=True,
                )
            except FileNotFoundError:
                self._fail(
                    job_id,
                    "homr_not_found",
                    f"Homr executable was not found: {homr_bin}",
                    page_number,
                    False,
                )
                return
            except OSError as exc:
                self._fail(
                    job_id,
                    "homr_failed",
                    str(exc),
                    page_number,
                    True,
                )
                return

            if completed.returncode != 0 or not output_path.is_file():
                detail = (completed.stderr or completed.stdout or "").strip()
                message = detail or f"Homr exited with status {completed.returncode}"
                failures.append((page_number, "homr_failed", message))
                with self._lock:
                    current = self._load(job_id)
                    if current is not None:
                        self._set_page(current, page_number, "failed", message)
                continue

            try:
                xml_text = output_path.read_text(encoding="utf-8")
                ET.fromstring(xml_text)
            except (OSError, UnicodeError, ET.ParseError) as exc:
                message = f"invalid MusicXML: {exc}"
                failures.append((page_number, "homr_failed", message))
                with self._lock:
                    current = self._load(job_id)
                    if current is not None:
                        self._set_page(current, page_number, "failed", message)
                continue

            successes.append((page_number, xml_text))
            with self._lock:
                current = self._load(job_id)
                if current is not None:
                    self._set_page(current, page_number, "recognized")

        if not successes:
            first_page, reason, message = failures[0]
            self._fail(job_id, reason, message, first_page, True)
            return

        with self._lock:
            record = self._load(job_id)
            if record is None:
                return
            self._set_stage(record, "validating")

        result_path = Path(record["_result_path"])
        merge_error: str | None = None
        merged_xml: str | None = None
        try:
            merged_xml = merge_musicxml_pages(xml for _, xml in successes)
            refined = refine_musicxml(merged_xml, REFINE_OPTIONS)
            merged_xml = refined.xml
            refine_issues = refined.issues
            refine_fixes = refined.fixes
            result_path.write_text(merged_xml, encoding="utf-8")
            counts = inspect_musicxml(merged_xml)
        except (OSError, ValueError, ET.ParseError) as exc:
            merge_error = str(exc)
            counts = self._aggregate_counts(successes)
            refine_issues = []
            refine_fixes = []

        page_results_dir = job_dir / "page-results"
        page_results_dir.mkdir(parents=True, exist_ok=True)
        for page_number, xml_text in successes:
            (page_results_dir / f"page-{page_number}.musicxml").write_text(
                xml_text,
                encoding="utf-8",
            )

        with self._lock:
            record = self._load(job_id)
            if record is None:
                return

            for page_number, _ in successes:
                self._set_page(record, page_number, "ready")

            record["result"] = {
                **counts,
                "pages_recognized": len(successes),
                "pages_failed": len(failures),
                "issues": refine_issues,
                "fixes": refine_fixes,
            }

            if merge_error is not None:
                record["status"] = "needs_review"
                record["stage"] = "needs_review"
                record["error"] = {
                    "reason": "merge_failed",
                    "message": merge_error,
                    "page": None,
                    "retryable": True,
                }
            elif counts["note_count"] == 0:
                record["status"] = "needs_review"
                record["stage"] = "needs_review"
                record["error"] = {
                    "reason": "empty_result",
                    "message": "MusicXML contains no notes",
                    "page": None,
                    "retryable": True,
                }
            elif failures:
                first_page, _, message = failures[0]
                record["status"] = "needs_review"
                record["stage"] = "needs_review"
                record["error"] = {
                    "reason": "homr_failed",
                    "message": message,
                    "page": first_page,
                    "retryable": True,
                }
            else:
                record["status"] = "ready"
                record["stage"] = "ready"
                record["error"] = None

            record["updated_at"] = _now()
            self._save(record)

    def _prepare_pdf(
        self,
        record: Job,
        source_path: Path,
        job_dir: Path,
    ) -> list[tuple[int, Path]]:
        document = pdfium.PdfDocument(str(source_path))
        try:
            page_count = len(document)
            selections = record.get("_selected_pages")
            if selections is None:
                selections = [
                    {"page": page, "rotation": 0}
                    for page in range(1, page_count + 1)
                ]
            self._validate_selection(selections, page_count)

            record["page_count"] = page_count
            record["pages"] = [
                {"page": item["page"], "status": "preparing", "error": None}
                for item in selections
            ]
            record["updated_at"] = _now()
            self._save(record)

            prepared: list[tuple[int, Path]] = []
            for item in selections:
                page_number = item["page"]
                raw_path = job_dir / f"page-{page_number}-raw.png"
                final_path = job_dir / f"page-{page_number}.png"
                _render_pdf_page(document, page_number - 1, raw_path)
                _rotate_image(raw_path, final_path, item["rotation"])
                raw_path.unlink(missing_ok=True)
                prepared.append((page_number, final_path))
            return prepared
        finally:
            close_document = getattr(document, "close", None)
            if callable(close_document):
                close_document()

    def _prepare_image(
        self,
        record: Job,
        source_path: Path,
        job_dir: Path,
    ) -> list[tuple[int, Path]]:
        selections = record.get("_selected_pages")
        if selections is None:
            selections = [{"page": 1, "rotation": 0}]
        self._validate_selection(selections, 1)

        record["page_count"] = 1
        record["pages"] = [
            {"page": 1, "status": "preparing", "error": None}
        ]
        record["updated_at"] = _now()
        self._save(record)

        final_path = job_dir / "page-1.png"
        _rotate_image(source_path, final_path, selections[0]["rotation"])
        return [(1, final_path)]

    @staticmethod
    def _validate_selection(
        selections: list[dict[str, int]],
        page_count: int,
    ) -> None:
        if not selections:
            raise ValueError("at least one page must be selected")
        for item in selections:
            if item["page"] > page_count:
                raise ValueError(
                    f"page {item['page']} is outside the document's {page_count} pages"
                )

    @staticmethod
    def _aggregate_counts(
        successes: list[tuple[int, str]],
    ) -> dict[str, int]:
        counts = [inspect_musicxml(xml) for _, xml in successes]
        return {
            "part_count": max((item["part_count"] for item in counts), default=0),
            "measure_count": sum(item["measure_count"] for item in counts),
            "note_count": sum(item["note_count"] for item in counts),
        }
