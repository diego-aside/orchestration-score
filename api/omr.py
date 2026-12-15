"""Homr OMR as a Vercel Python Function (POST /api/omr).

One page image in, MusicXML + review issues out, synchronously.
Reuses the sidecar refine layer (api/_omr_refine.py is a copy of
youtube-draft/youtube_draft/omr_refine.py) and the same refine options
as youtube-draft/youtube_draft/omr.py.

Why models are downloaded at runtime instead of bundled:
the pip package ships code only; `homr --init` downloads ~175MB of ONNX
weights into the package directory. On Vercel the bundle dependencies
are unpacked into /tmp (_vc_deps, ~410MB of the 550MB /tmp), leaving
only ~140MB free, so the weights cannot live on disk. Instead we copy
the homr package code (~19MB) to /tmp with empty placeholder .onnx
files, and patch onnxruntime.InferenceSession so each model is
downloaded (zip, in memory) and loaded from bytes when Homr asks for
it by path. The three large models are re-downloaded per page
(~157MB from the GitHub release CDN, a few seconds); the three small
ones are cached in RAM. This also keeps the function bundle
(372MB measured) under the 500MB Python bundle limit.

Request (either form):
  JSON: {"image_base64": "...", "filename": "page.png",
         "rotation": 0, "title": false}
  Raw:  image bytes with Content-Type image/png|jpeg|webp
        (rotation/title via query string, e.g. ?rotation=90)
Body must stay under Vercel's 4.5MB request limit; send one page at a
time and downscale/compress large scans client-side.

Response JSON:
  {"status": "ready"|"needs_review", "musicxml": "...",
   "part_count": n, "measure_count": n, "note_count": n,
   "issues": [...], "fixes": [...],
   "elapsed_ms": n, "model_setup_ms": n, "cold_start": bool}

GET /api/omr           -> health, does not download models
GET /api/omr?warm=1    -> download models now, report setup time

If the OMR_API_KEY environment variable is set, POST requires the same
value in the X-OMR-Key header. Unset means open (anyone can spend the
function's CPU quota); set it before publicizing the endpoint.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import importlib.util
import io
import json
import os
import shutil
import sys
import threading
import time
import traceback
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlparse

# Keep every cache inside /tmp; the rest of the filesystem is read-only.
os.environ.setdefault("XDG_CACHE_HOME", "/tmp/.cache")
os.environ.setdefault("MPLCONFIGDIR", "/tmp/.mplconfig")
os.environ.setdefault("HOME", "/tmp")
_THREADS = os.environ.get("OMR_THREADS", "2")
for _var in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(_var, _THREADS)

MAX_BODY_BYTES = 4_400_000  # Vercel request body limit is 4.5MB
_ALLOWED_ROTATIONS = {0, 90, 180, 270}
_OVERLAY_ROOT = Path(os.environ.get("OMR_OVERLAY_ROOT", "/tmp/homr-overlay"))
_MODEL_BASE_URL = (
    "https://github.com/liebharc/homr/releases/download/onnx_checkpoints/"
)
# (path inside the homr package, exact byte size) for homr==1.0.0.
_MODELS: list[tuple[str, int]] = [
    ("segmentation/segnet_308-3296ccd40960f90ca6ab9c035cca945675d30a0f.onnx", 57_311_361),
    ("transformer/encoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.onnx", 52_827_838),
    ("transformer/decoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.onnx", 47_357_593),
    ("staff_relations/staff_relations_pdmx2-cc40992a36690003f7ed2bebe197016f19242fa6.onnx", 1_573_197),
    ("staff_relations/staff_pieces_h1-165e413e0edb2d8d2486e2bface8f345e6641ec9.onnx", 1_378_747),
    ("number_recognition/numbers_v1.onnx", 14_226_192),
]

# One recognition at a time per instance: Fluid compute can route
# concurrent requests to one instance, and two Homr runs would not fit
# in the 2GB Hobby memory limit. Later requests wait on this lock, so
# clients should send pages sequentially.
_LOCK = threading.Lock()
_STATE: dict = {"homr_main": None, "model_setup_ms": None, "refine": None}


def _load_refine():
    """Load the bundled copy of the sidecar refine layer."""
    if _STATE["refine"] is not None:
        return _STATE["refine"]
    path = Path(__file__).resolve().parent / "_omr_refine.py"
    spec = importlib.util.spec_from_file_location("_omr_refine", path)
    module = importlib.util.module_from_spec(spec)
    # dataclasses in the refine module look themselves up in sys.modules
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    # Same combination the sidecar uses (simulation 2026-12-13):
    # conservative strength, spacing/range rules off, pitch candidates only.
    options = module.RefineOptions(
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
    _STATE["refine"] = (module.refine_musicxml, options)
    return _STATE["refine"]


_MODEL_BY_BASENAME = {Path(rel).name: (rel, size) for rel, size in _MODELS}
# fp16 variants are never downloaded; map them to the fp32 weights.
for _rel, _size in list(_MODELS):
    _MODEL_BY_BASENAME[Path(_rel).stem + "_fp16.onnx"] = (_rel, _size)
_SMALL_MODEL_BYTES = 20_000_000  # cache these in RAM across pages
_MODEL_CACHE: dict[str, bytes] = {}


def _fetch_model_bytes(rel_path: str, expected_size: int) -> bytes:
    cached = _MODEL_CACHE.get(rel_path)
    if cached is not None:
        return cached
    url = _MODEL_BASE_URL + Path(rel_path).stem + ".zip"
    last_error: Exception | None = None
    for _attempt in range(3):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "omr-function"})
            with urllib.request.urlopen(request, timeout=120) as response:
                payload = response.read()
            with zipfile.ZipFile(io.BytesIO(payload)) as archive:
                members = [n for n in archive.namelist() if n.endswith(".onnx")]
                if len(members) != 1:
                    raise RuntimeError(f"{url}: expected one .onnx, got {members}")
                data = archive.read(members[0])
            if len(data) != expected_size:
                raise RuntimeError(f"{rel_path}: size {len(data)} != {expected_size}")
            if expected_size <= _SMALL_MODEL_BYTES:
                _MODEL_CACHE[rel_path] = data
            return data
        except Exception as exc:  # retry transient network failures
            last_error = exc
    raise RuntimeError(f"model download failed: {rel_path}: {last_error}")


def _patch_onnxruntime() -> None:
    """Load Homr models from downloaded bytes instead of disk files."""
    import onnxruntime as ort

    if getattr(ort.InferenceSession, "_omr_patched", False):
        return
    real_session = ort.InferenceSession

    def session(path_or_bytes, *args, **kwargs):
        if isinstance(path_or_bytes, (str, os.PathLike)):
            entry = _MODEL_BY_BASENAME.get(Path(path_or_bytes).name)
            if entry is not None:
                rel_path, size = entry
                data = _fetch_model_bytes(rel_path, size)
                return real_session(data, *args, **kwargs)
        return real_session(path_or_bytes, *args, **kwargs)

    session._omr_patched = True
    ort.InferenceSession = session


def _overlay_ready(root: Path) -> bool:
    return (root / "main.py").is_file() and all(
        (root / rel).is_file() for rel, _ in _MODELS
    )


def _ensure_homr():
    """Copy homr code to /tmp (placeholder weights), import from overlay."""
    if _STATE["homr_main"] is not None:
        return _STATE["homr_main"], 0
    started = time.monotonic()
    overlay_pkg = _OVERLAY_ROOT / "homr"
    if not _overlay_ready(overlay_pkg):
        spec = importlib.util.find_spec("homr")
        if spec is None or not spec.submodule_search_locations:
            raise RuntimeError("homr package is not installed")
        source_pkg = Path(spec.submodule_search_locations[0])
        if overlay_pkg.exists():
            shutil.rmtree(overlay_pkg)
        shutil.copytree(
            source_pkg,
            overlay_pkg,
            ignore=shutil.ignore_patterns("__pycache__", "*.onnx", "*.pyc"),
        )
        # Placeholder files: Homr checks existence before opening some
        # models; the real bytes come from _patch_onnxruntime.
        for rel_path, _size in _MODELS:
            placeholder = overlay_pkg / rel_path
            placeholder.parent.mkdir(parents=True, exist_ok=True)
            placeholder.touch()
    if str(_OVERLAY_ROOT) not in sys.path:
        sys.path.insert(0, str(_OVERLAY_ROOT))
    # If a previous warm import resolved homr from site-packages (no
    # weights there), drop it so the overlay copy wins.
    existing = sys.modules.get("homr")
    if existing is not None and not str(
        getattr(existing, "__file__", "")
    ).startswith(str(_OVERLAY_ROOT)):
        for name in [n for n in sys.modules if n == "homr" or n.startswith("homr.")]:
            del sys.modules[name]
    _patch_onnxruntime()
    from homr import main as homr_main

    _STATE["homr_main"] = homr_main
    _STATE["model_setup_ms"] = int((time.monotonic() - started) * 1000)
    return homr_main, _STATE["model_setup_ms"]


def _inspect_musicxml(xml_text: str) -> dict[str, int]:
    root = ET.fromstring(xml_text)
    local = lambda tag: tag.rsplit("}", 1)[-1]
    parts = [el for el in root.iter() if local(el.tag) == "part"]
    measures = [el for part in parts for el in part if local(el.tag) == "measure"]
    notes = [
        el
        for measure in measures
        for el in measure.iter()
        if local(el.tag) == "note"
    ]
    return {
        "part_count": len(parts),
        "measure_count": len(measures),
        "note_count": len(notes),
    }


class NoStaffError(Exception):
    """Page image contains no detectable staff (client-actionable)."""

    def __init__(self, message: str, stats: dict | None = None):
        super().__init__(message)
        self.stats = stats or {}


def page_stats(png_bytes: bytes) -> dict:
    """Diagnostics for one page image: size, mean brightness, ink ratio."""
    from PIL import Image, ImageStat

    with Image.open(io.BytesIO(png_bytes)) as probe:
        gray = probe.convert("L")
        mean = ImageStat.Stat(gray).mean[0]
        hist = gray.histogram()
        ink = sum(hist[:128]) / max(1, gray.size[0] * gray.size[1])
        return {
            "width": probe.size[0],
            "height": probe.size[1],
            "mean_brightness": round(mean, 1),
            "ink_ratio": round(ink, 5),
        }


def render_pdf_page(pdf_bytes: bytes, page_index: int, target_width: int) -> bytes:
    """Render one PDF page to PNG bytes with PDFium (server-side).

    Browser PDF.js renders can come out blank for scanned PDFs whose
    image XObjects (JBIG2/JPEG2000) fail to decode, or when the canvas
    is captured before rendering finishes. Rendering here from the
    original PDF bytes bypasses that whole class of failure.
    """
    import pypdfium2 as pdfium

    try:
        pdf = pdfium.PdfDocument(pdf_bytes)
    except Exception as exc:
        raise ValueError(f"unsupported PDF: {exc}") from exc
    try:
        if page_index < 0 or page_index >= len(pdf):
            raise ValueError(
                f"page {page_index} out of range (document has {len(pdf)} pages)"
            )
        page = pdf[page_index]
        width_pt = page.get_width()
        scale = target_width / width_pt if width_pt else 2.0
        bitmap = page.render(scale=scale)
        image = bitmap.to_pil().convert("RGB")
        buffer = io.BytesIO()
        image.save(buffer, format="PNG")
        return buffer.getvalue()
    finally:
        pdf.close()


def recognize(image_bytes: bytes, rotation: int, title: bool) -> dict:
    """Run Homr on one page image and refine the MusicXML."""
    from PIL import Image, UnidentifiedImageError

    try:
        with Image.open(io.BytesIO(image_bytes)) as image:
            image.load()
            if rotation:
                image = image.rotate(-rotation, expand=True)
            # Composite alpha on white: transparent pages whose RGB
            # underlay is black otherwise become solid black and
            # staff detection finds nothing (repro 2026-12-13).
            if image.mode in ("RGBA", "LA") or (
                image.mode == "P" and "transparency" in image.info
            ):
                rgba = image.convert("RGBA")
                background = Image.new("RGB", rgba.size, "white")
                background.paste(rgba, mask=rgba.split()[3])
                image = background
            buffer = io.BytesIO()
            image.convert("RGB").save(buffer, format="PNG")
            png_bytes = buffer.getvalue()
    except (UnidentifiedImageError, OSError) as exc:
        raise ValueError(f"unsupported image: {exc}") from exc

    homr_main, setup_ms = _ensure_homr()
    work_dir = Path("/tmp/omr-work") / hashlib.sha256(png_bytes).hexdigest()[:16]
    work_dir.mkdir(parents=True, exist_ok=True)
    image_path = work_dir / "page.png"
    image_path.write_bytes(png_bytes)

    title_detection = False
    if title:
        try:
            homr_main.download_ocr_weights()
            title_detection = True
        except Exception:
            title_detection = False  # OCR is optional; never fail the page

    config = homr_main.ProcessingConfig(
        enable_debug=False,
        enable_cache=False,
        write_staff_positions=False,
        read_staff_positions=False,
        selected_staff=-1,
        transformer_use_gpu=False,
        segnet_use_gpu=False,
        coreml_encoder=False,
        title_detection=title_detection,
    )
    # Log page stats so failures are diagnosable from function logs.
    from PIL import ImageOps

    stats = page_stats(png_bytes)
    mean = stats["mean_brightness"]
    sys.stderr.write(
        f"omr page {stats['width']}x{stats['height']} mean={mean:.1f} "
        f"ink={stats['ink_ratio']:.5f} bytes={len(image_bytes)}\n"
    )

    if mean < 128:
        # Dark-background page: invert before the first run. Fed as-is,
        # Homr returns a wrong "success" instead of no_staff.
        from PIL import ImageOps as _Ops

        with Image.open(io.BytesIO(png_bytes)) as dark:
            _Ops.invert(dark.convert("RGB")).save(image_path, format="PNG")

    def _run(path: Path) -> str:
        xml = homr_main.process_image(
            str(path), config, homr_main.XmlGeneratorArguments()
        )
        return Path(xml).read_text(encoding="utf-8")

    try:
        xml_text = _run(image_path)
    except Exception as first_exc:
        if "NoStaffDetected" not in first_exc.__class__.__name__:
            raise
        # Retry with preprocessing variants: browser PDF renders can be
        # low-contrast, small, or dark-background, which segnet misses.
        variants = []
        with Image.open(io.BytesIO(png_bytes)) as base:
            rgb = base.convert("RGB")
            # Ink bounding-box crop + upscale: content occupying a
            # small share of the page (wide margins, small staves,
            # two-page spreads) falls below segnet's notehead size
            # after Homr's internal 1920px normalization. Cropping to
            # the ink and upscaling restores detection (repro
            # 2026-12-13: content width <=25% of page = no_staff,
            # crop+1647px = full recovery).
            gray = rgb.convert("L")
            bbox = gray.point(lambda v: 255 if v < 200 else 0).getbbox()
            if bbox and (bbox[2] - bbox[0]) < rgb.size[0] * 0.85:
                pad = 40
                box = (
                    max(0, bbox[0] - pad),
                    max(0, bbox[1] - pad),
                    min(rgb.size[0], bbox[2] + pad),
                    min(rgb.size[1], bbox[3] + pad),
                )
                cropped = rgb.crop(box)
                scale = 1647 / cropped.size[0]
                variants.append(
                    cropped.resize(
                        (1647, int(cropped.size[1] * scale)), Image.LANCZOS
                    )
                )
            if mean < 128:  # dark page: invert to black-on-white
                variants.append(ImageOps.invert(rgb))
            contrast = ImageOps.autocontrast(rgb.convert("L")).convert("RGB")
            variants.append(contrast)
            # Binarize: faint scans become solid black-on-white.
            variants.append(
                rgb.convert("L").point(lambda v: 0 if v < 180 else 255).convert("RGB")
            )
            if rgb.size[0] > 1800:
                # Oversized renders (browser target width 2400-3400px)
                # can break staff detection; verified widths are
                # ~935-1650px. Downscale before giving up.
                for target in (1600, 1200):
                    scale = target / rgb.size[0]
                    variants.append(
                        contrast.resize(
                            (target, int(rgb.size[1] * scale)), Image.LANCZOS
                        )
                    )
            if rgb.size[0] < 2000:  # upscale small renders
                scale = 2000 / rgb.size[0]
                variants.append(
                    contrast.resize(
                        (2000, int(rgb.size[1] * scale)), Image.LANCZOS
                    )
                )
        last_exc: Exception = first_exc
        xml_text = None
        for index, variant in enumerate(variants):
            variant_path = work_dir / f"page-v{index}.png"
            variant.save(variant_path, format="PNG")
            try:
                xml_text = _run(variant_path)
                sys.stderr.write(f"omr retry variant {index} succeeded\n")
                break
            except Exception as exc:  # noqa: BLE001 - try next variant
                last_exc = exc
        if xml_text is None:
            raise NoStaffError(
                "오선을 찾지 못했습니다. 악보가 선명하게 보이는 쪽인지 확인해 주세요.",
                stats=stats,
            ) from last_exc

    refine_musicxml, options = _load_refine()
    refined = refine_musicxml(xml_text, options)
    counts = _inspect_musicxml(refined.xml)
    return {
        "status": "ready" if counts["note_count"] else "needs_review",
        "musicxml": refined.xml,
        **counts,
        "issues": refined.issues,
        "fixes": refined.fixes,
        "model_setup_ms": setup_ms,
        "page_stats": stats,
    }


class handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):  # keep function logs readable
        sys.stderr.write("%s - %s\n" % (self.address_string(), format % args))

    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-OMR-Key")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        query = parse_qs(urlparse(self.path).query)
        if query.get("warm", ["0"])[0] in ("1", "true"):
            with _LOCK:
                try:
                    _, setup_ms = _ensure_homr()
                except Exception as exc:
                    self._send_json(502, {"status": "error", "error": str(exc)})
                    return
            self._send_json(200, {
                "status": "ok", "models_ready": True, "model_setup_ms": setup_ms,
            })
            return
        usage = shutil.disk_usage("/tmp")
        self._send_json(200, {
            "status": "ok",
            "models_ready": _STATE["homr_main"] is not None
            or _overlay_ready(_OVERLAY_ROOT / "homr"),
            "model_setup_ms": _STATE["model_setup_ms"],
            "tmp_total_mb": round(usage.total / 1e6),
            "tmp_free_mb": round(usage.free / 1e6),
            "tmp_entries": sorted(os.listdir("/tmp"))[:50],
        })

    def do_POST(self):
        started = time.monotonic()
        api_key = os.environ.get("OMR_API_KEY")
        if api_key and self.headers.get("X-OMR-Key") != api_key:
            self._send_json(401, {"status": "error", "error": "invalid X-OMR-Key"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0:
            self._send_json(400, {"status": "error", "error": "empty body"})
            return
        if length > MAX_BODY_BYTES:
            self._send_json(413, {
                "status": "error",
                "error": f"body {length} bytes exceeds {MAX_BODY_BYTES}; "
                         "send one page image, compressed",
            })
            return
        body = self.rfile.read(length)
        content_type = (self.headers.get("Content-Type") or "").lower()
        query = parse_qs(urlparse(self.path).query)
        rotation = 0
        title = False
        try:
            if "application/json" in content_type:
                payload = json.loads(body.decode("utf-8"))
                rotation = int(payload.get("rotation", 0))
                title = bool(payload.get("title", False))
                if payload.get("pdf_base64"):
                    encoded = payload["pdf_base64"]
                    if "," in encoded[:64]:
                        encoded = encoded.split(",", 1)[1]
                    pdf_bytes = base64.b64decode(encoded, validate=True)
                    image_bytes = render_pdf_page(
                        pdf_bytes,
                        int(payload.get("page", 0)),
                        int(payload.get("width", 1600)),
                    )
                else:
                    encoded = payload.get("image_base64") or ""
                    if "," in encoded[:64]:  # tolerate data: URLs
                        encoded = encoded.split(",", 1)[1]
                    image_bytes = base64.b64decode(encoded, validate=True)
            elif content_type.startswith("image/"):
                image_bytes = body
                rotation = int(query.get("rotation", ["0"])[0])
                title = query.get("title", ["0"])[0] in ("1", "true")
            elif "application/pdf" in content_type:
                rotation = int(query.get("rotation", ["0"])[0])
                title = query.get("title", ["0"])[0] in ("1", "true")
                image_bytes = render_pdf_page(
                    body,
                    int(query.get("page", ["0"])[0]),
                    int(query.get("width", ["1600"])[0]),
                )
            else:
                self._send_json(415, {
                    "status": "error",
                    "error": "send application/json {image_base64|pdf_base64}, "
                             "raw image/*, or raw application/pdf",
                })
                return
            if rotation not in _ALLOWED_ROTATIONS:
                raise ValueError("rotation must be 0/90/180/270")
        except (ValueError, binascii.Error, UnicodeDecodeError) as exc:
            self._send_json(400, {"status": "error", "error": str(exc)})
            return

        cold_start = _STATE["homr_main"] is None
        with _LOCK:
            try:
                result = recognize(image_bytes, rotation, title)
            except ValueError as exc:
                self._send_json(400, {"status": "error", "error": str(exc)})
                return
            except NoStaffError as exc:
                self._send_json(422, {
                    "status": "error",
                    "code": "no_staff",
                    "error": str(exc),
                    "page_stats": exc.stats,
                    "elapsed_ms": int((time.monotonic() - started) * 1000),
                })
                return
            except Exception as exc:
                traceback.print_exc()
                self._send_json(502, {
                    "status": "error",
                    "error": f"{exc.__class__.__name__}: {exc}",
                    "elapsed_ms": int((time.monotonic() - started) * 1000),
                })
                return
        result["cold_start"] = cold_start
        result["elapsed_ms"] = int((time.monotonic() - started) * 1000)
        self._send_json(200, result)
