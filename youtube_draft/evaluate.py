"""Evaluate a piano-draft MusicXML against a reference MusicXML."""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sys
from typing import Any, Sequence
from uuid import uuid4
import xml.etree.ElementTree as ET

import mir_eval
from music21 import chord, converter, note, stream as m21stream
import numpy as np

from .transcribe import TranscriptionResult


ERROR_REASONS = {
    "reference_not_found",
    "draft_not_found",
    "empty_reference",
    "tempo_not_found",
    "evaluation_failed",
    "write_failed",
}


class EvalError(Exception):
    """An evaluation failure with a stable machine-readable reason."""

    def __init__(self, reason: str, detail: str | None = None) -> None:
        if reason not in ERROR_REASONS:
            raise ValueError(f"unsupported evaluation error reason: {reason}")
        self.reason = reason
        self.detail = detail or reason
        super().__init__(self.detail)


@dataclass
class EvalResult:
    """Metrics and provenance for one MusicXML evaluation."""

    job_id: str
    reference_path: str
    draft_path: str
    reference_sha256: str
    draft_sha256: str
    tempo_bpm: float
    precision: float
    recall: float
    f1: float
    matched_count: int
    reference_count: int
    estimated_count: int
    created_at: str
    status: str = "ok"
    onset_tolerance: float = 0.05
    alignment_shift_sec: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "EvalResult":
        return cls(
            job_id=str(data["job_id"]),
            reference_path=str(data["reference_path"]),
            draft_path=str(data["draft_path"]),
            reference_sha256=str(data["reference_sha256"]),
            draft_sha256=str(data["draft_sha256"]),
            tempo_bpm=float(data["tempo_bpm"]),
            precision=float(data["precision"]),
            recall=float(data["recall"]),
            f1=float(data["f1"]),
            matched_count=int(data["matched_count"]),
            reference_count=int(data["reference_count"]),
            estimated_count=int(data["estimated_count"]),
            created_at=str(data["created_at"]),
            status=str(data.get("status", "ok")),
            onset_tolerance=float(data.get("onset_tolerance", 0.05)),
            alignment_shift_sec=float(data.get("alignment_shift_sec", 0.0)),
        )

    def save(self, path: str | Path) -> None:
        destination = Path(path)
        try:
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_text(
                json.dumps(self.to_dict(), ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
        except OSError as exc:
            raise EvalError(
                "write_failed",
                f"could not write evaluation record {destination}: {exc}",
            ) from exc

    @classmethod
    def load(cls, path: str | Path) -> "EvalResult":
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        return cls.from_dict(data)


def _local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _read_tempo(path: Path) -> float | None:
    try:
        root = ET.parse(path).getroot()
    except (ET.ParseError, OSError) as exc:
        raise EvalError(
            "evaluation_failed",
            f"could not parse reference MusicXML {path}: {exc}",
        ) from exc

    for element in root.iter():
        if _local_name(element.tag) != "per-minute":
            continue
        text = (element.text or "").strip()
        if not text:
            continue
        try:
            tempo = float(text)
        except ValueError:
            continue
        if np.isfinite(tempo) and tempo > 0:
            return tempo
    return None


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    try:
        with path.open("rb") as source:
            for block in iter(lambda: source.read(1024 * 1024), b""):
                digest.update(block)
    except OSError as exc:
        raise EvalError("evaluation_failed", f"could not hash {path}: {exc}") from exc
    return digest.hexdigest()


def load_notes_from_musicxml(
    path: str | Path,
    tempo_bpm: float,
) -> list[dict[str, int | float]]:
    """Load pitched notes, expanding chords and joining explicit tie chains."""

    source = Path(path).expanduser().resolve()
    if not source.is_file():
        raise FileNotFoundError(source)
    if not np.isfinite(tempo_bpm) or tempo_bpm <= 0:
        raise ValueError("tempo_bpm must be positive")

    try:
        score = converter.parse(str(source))
    except Exception as exc:
        raise EvalError(
            "evaluation_failed",
            f"could not parse MusicXML {source}: {exc}",
        ) from exc

    seconds_per_quarter = 60.0 / float(tempo_bpm)
    loaded: list[dict[str, int | float]] = []

    parts = list(score.parts)
    streams = parts if parts else [score]

    for part_index, score_stream in enumerate(streams):
        candidates: list[dict[str, Any]] = []
        for element in score_stream.recurse().notes:
            try:
                offset_q = float(element.getOffsetInHierarchy(score))
            except Exception:
                offset_q = float(element.getOffsetInHierarchy(score_stream))

            containing_voice = element.getContextByClass(m21stream.Voice)
            voice_id = (
                "1"
                if containing_voice is None
                else str(containing_voice.id or "1")
            )

            if isinstance(element, note.Note):
                members = [element]
            elif isinstance(element, chord.Chord):
                members = list(element.notes)
            else:
                continue

            for member in members:
                duration_q = float(member.duration.quarterLength)
                if duration_q <= 0:
                    continue
                start = offset_q * seconds_per_quarter
                end = (offset_q + duration_q) * seconds_per_quarter
                candidates.append(
                    {
                        "part_index": part_index,
                        "voice_id": voice_id,
                        "pitch": int(member.pitch.midi),
                        "start": float(start),
                        "end": float(end),
                        "tie": None if member.tie is None else member.tie.type,
                    }
                )

        candidates.sort(
            key=lambda item: (
                item["start"],
                item["voice_id"],
                item["pitch"],
                item["end"],
            )
        )
        pending: dict[tuple[int, str, int], dict[str, Any]] = {}

        for item in candidates:
            pitch = int(item["pitch"])
            voice_id = str(item["voice_id"])
            chain_key = (part_index, voice_id, pitch)
            tie_type = item["tie"]
            previous = pending.get(chain_key)

            # Keep voice-1 ties separate from the measured voice-2 re-articulated chord.
            joins_previous = (
                previous is not None
                and previous["tie"] in {"start", "continue"}
                and tie_type in {"stop", "continue"}
                and np.isclose(
                    float(item["start"]),
                    float(previous["end"]),
                    rtol=0.0,
                    atol=1e-6,
                )
            )

            if joins_previous:
                previous["end"] = float(item["end"])
                previous["tie"] = tie_type
                if tie_type == "stop":
                    loaded.append(
                        {
                            "pitch": pitch,
                            "start": float(previous["start"]),
                            "end": float(previous["end"]),
                        }
                    )
                    del pending[chain_key]
                continue

            if previous is not None:
                loaded.append(
                    {
                        "pitch": pitch,
                        "start": float(previous["start"]),
                        "end": float(previous["end"]),
                    }
                )
                del pending[chain_key]

            if tie_type in {"start", "continue"}:
                pending[chain_key] = dict(item)
            else:
                loaded.append(
                    {
                        "pitch": pitch,
                        "start": float(item["start"]),
                        "end": float(item["end"]),
                    }
                )

        for (_, _, pitch), item in pending.items():
            loaded.append(
                {
                    "pitch": int(pitch),
                    "start": float(item["start"]),
                    "end": float(item["end"]),
                }
            )

    loaded.sort(key=lambda item: (float(item["start"]), int(item["pitch"])))
    return loaded


def load_notes_from_record(
    path: str | Path,
) -> list[dict[str, int | float]]:
    """Load notes from the project's transcription JSON format."""

    result = TranscriptionResult.load(path)
    notes = [
        {
            "pitch": int(item["pitch"]),
            "start": float(item["start"]),
            "end": float(item["end"]),
        }
        for item in result.notes
        if float(item["end"]) > float(item["start"])
    ]
    notes.sort(key=lambda item: (float(item["start"]), int(item["pitch"])))
    return notes


def evaluate_notes(
    reference: list[dict[str, int | float]],
    estimated: list[dict[str, int | float]],
    onset_tolerance: float = 0.05,
) -> tuple[float, float, float, int]:
    """Return onset-and-pitch precision, recall, F1, and matched-note count."""

    if not reference:
        raise EvalError("empty_reference", "reference contains no pitched notes")
    if not estimated:
        return 0.0, 0.0, 0.0, 0

    reference_intervals = np.asarray(
        [[float(item["start"]), float(item["end"])] for item in reference],
        dtype=float,
    )
    estimated_intervals = np.asarray(
        [[float(item["start"]), float(item["end"])] for item in estimated],
        dtype=float,
    )
    reference_pitches = mir_eval.util.midi_to_hz(
        np.asarray([int(item["pitch"]) for item in reference], dtype=float)
    )
    estimated_pitches = mir_eval.util.midi_to_hz(
        np.asarray([int(item["pitch"]) for item in estimated], dtype=float)
    )

    try:
        precision, recall, f1, _ = (
            mir_eval.transcription.precision_recall_f1_overlap(
                reference_intervals,
                reference_pitches,
                estimated_intervals,
                estimated_pitches,
                onset_tolerance=float(onset_tolerance),
                offset_ratio=None,
            )
        )
    except Exception as exc:
        raise EvalError("evaluation_failed", f"mir_eval failed: {exc}") from exc

    matched_count = round(float(recall) * len(reference))
    return float(precision), float(recall), float(f1), int(matched_count)


def evaluate_draft(
    reference_musicxml: str | Path,
    draft_musicxml: str | Path,
    out_dir: str | Path,
    tempo_bpm: float | None = None,
    onset_tolerance: float = 0.05,
) -> EvalResult:
    """Evaluate a draft and persist its reproducible metrics record."""

    reference_path = Path(reference_musicxml).expanduser().resolve()
    draft_path = Path(draft_musicxml).expanduser().resolve()

    if not reference_path.is_file():
        raise EvalError(
            "reference_not_found",
            f"reference MusicXML does not exist: {reference_path}",
        )
    if not draft_path.is_file():
        raise EvalError(
            "draft_not_found",
            f"draft MusicXML does not exist: {draft_path}",
        )

    tempo = float(tempo_bpm) if tempo_bpm is not None else _read_tempo(reference_path)
    if tempo is None or not np.isfinite(tempo) or tempo <= 0:
        raise EvalError(
            "tempo_not_found",
            f"no valid tempo was supplied or found in {reference_path}",
        )

    try:
        reference = load_notes_from_musicxml(reference_path, tempo)
        estimated = load_notes_from_musicxml(draft_path, tempo)

        alignment_shift_sec = 0.0
        if reference and estimated:
            # Engraving dropped the measured 0.8s leading silence, so align first notes.
            alignment_shift_sec = (
                float(reference[0]["start"]) - float(estimated[0]["start"])
            )
            estimated = [
                {
                    "pitch": int(item["pitch"]),
                    "start": float(item["start"]) + alignment_shift_sec,
                    "end": float(item["end"]) + alignment_shift_sec,
                }
                for item in estimated
            ]

        precision, recall, f1, matched_count = evaluate_notes(
            reference,
            estimated,
            onset_tolerance,
        )
        reference_hash = _sha256(reference_path)
        draft_hash = _sha256(draft_path)
    except EvalError:
        raise
    except Exception as exc:
        raise EvalError("evaluation_failed", str(exc)) from exc

    result = EvalResult(
        job_id=uuid4().hex,
        reference_path=str(reference_path),
        draft_path=str(draft_path),
        reference_sha256=reference_hash,
        draft_sha256=draft_hash,
        onset_tolerance=float(onset_tolerance),
        alignment_shift_sec=float(alignment_shift_sec),
        tempo_bpm=tempo,
        precision=precision,
        recall=recall,
        f1=f1,
        matched_count=matched_count,
        reference_count=len(reference),
        estimated_count=len(estimated),
        created_at=datetime.now(timezone.utc).isoformat(),
        status="ok",
    )
    result.save(Path(out_dir).expanduser().resolve() / f"{result.job_id}.eval.json")
    return result


def _default_out_dir() -> Path:
    return Path(__file__).resolve().parents[1] / "transcriptions"


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Evaluate a draft MusicXML against a reference MusicXML."
    )
    parser.add_argument("reference", help="reference MusicXML")
    parser.add_argument("draft", help="estimated draft MusicXML")
    parser.add_argument("--tempo", type=float, default=None, help="tempo in BPM")
    parser.add_argument(
        "--tolerance",
        type=float,
        default=0.05,
        help="onset tolerance in seconds (default: 0.05)",
    )
    parser.add_argument(
        "--out-dir",
        default=str(_default_out_dir()),
        help="output directory (default: youtube-draft/transcriptions)",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        result = evaluate_draft(
            args.reference,
            args.draft,
            args.out_dir,
            tempo_bpm=args.tempo,
            onset_tolerance=args.tolerance,
        )
    except EvalError as exc:
        print(f"EVAL_ERROR:{exc.reason}", file=sys.stderr)
        return 1

    print(json.dumps(result.to_dict(), ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())