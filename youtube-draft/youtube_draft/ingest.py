"""Intake utilities for the YouTube-to-score-draft pipeline."""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import uuid
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse


SUPPORTED_UPLOAD_EXTENSIONS = {".mp3", ".wav", ".flac", ".m4a"}
MAX_UPLOAD_SIZE = 500 * 1024 * 1024
VIDEO_ID_LENGTH = 11

BOT_CHECK_MARKERS = (
    "sign in to confirm",
    "confirm you're not a bot",
    "confirm you’re not a bot",
    "not a bot",
    "cookies-from-browser",
    "use --cookies",
    "login required",
)


class IngestError(Exception):
    """A safe, user-facing intake failure."""

    def __init__(self, reason: str, detail: str) -> None:
        self.reason = reason
        self.detail = detail
        super().__init__(detail)


@dataclass
class JobRecord:
    """Persistent record describing an ingested audio file."""

    job_id: str
    source: str
    video_id: str | None
    source_url: str | None
    title: str | None
    uploader: str | None
    duration_sec: float | None
    sample_rate: int | None
    wav_path: str
    sha256: str
    created_at: str
    status: str = "ok"

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "JobRecord":
        return cls(**data)

    def save(self, path: str | Path) -> None:
        destination = Path(path)
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_text(
            json.dumps(self.to_dict(), indent=2, sort_keys=True) + "\n",
            encoding="utf-8",
        )

    @classmethod
    def load(cls, path: str | Path) -> "JobRecord":
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            raise ValueError("Job record JSON must contain an object")
        return cls.from_dict(data)


def _valid_video_id(candidate: str | None) -> bool:
    if candidate is None or len(candidate) != VIDEO_ID_LENGTH:
        return False
    return all(character.isalnum() or character in "_-" for character in candidate)


def extract_video_id(url: str) -> str | None:
    """Extract an 11-character YouTube video ID from a supported URL."""

    if not isinstance(url, str) or not url.strip():
        return None

    try:
        parsed = urlparse(url.strip())
    except ValueError:
        return None

    if parsed.scheme not in {"http", "https"}:
        return None

    host = (parsed.hostname or "").lower().rstrip(".")
    path_parts = [part for part in parsed.path.split("/") if part]

    if host == "youtu.be":
        candidate = path_parts[0] if path_parts else None
        return candidate if _valid_video_id(candidate) else None

    if host not in {
        "youtube.com",
        "www.youtube.com",
        "music.youtube.com",
        "m.youtube.com",
    }:
        return None

    candidate: str | None = None

    if parsed.path.rstrip("/") == "/watch":
        candidate = parse_qs(parsed.query).get("v", [None])[0]
    elif len(path_parts) >= 2 and path_parts[0] in {"shorts", "embed"}:
        candidate = path_parts[1]

    return candidate if _valid_video_id(candidate) else None


def _short_subprocess_detail(stderr: str | None, fallback: str) -> str:
    lines = [line.strip() for line in (stderr or "").splitlines() if line.strip()]
    return "\n".join(lines[-5:]) if lines else fallback


def _is_bot_check(text: str) -> bool:
    lowered = text.lower()
    return any(marker in lowered for marker in BOT_CHECK_MARKERS)


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _probe_wav(path: Path) -> tuple[float | None, int | None]:
    command = [
        "ffprobe",
        "-v",
        "error",
        "-show_format",
        "-show_streams",
        "-of",
        "json",
        str(path),
    ]

    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError as exc:
        raise IngestError("probe_failed", f"Could not run ffprobe: {exc}") from exc

    if result.returncode != 0:
        detail = _short_subprocess_detail(
            result.stderr,
            "ffprobe could not inspect the WAV file",
        )
        raise IngestError("probe_failed", detail)

    try:
        payload = json.loads(result.stdout)
    except (json.JSONDecodeError, TypeError) as exc:
        raise IngestError("probe_failed", "ffprobe returned invalid JSON") from exc

    duration_sec: float | None = None
    sample_rate: int | None = None

    format_data = payload.get("format")
    if isinstance(format_data, dict):
        raw_duration = format_data.get("duration")
        if raw_duration not in (None, "", "N/A"):
            try:
                duration_sec = float(raw_duration)
            except (TypeError, ValueError):
                pass

    streams = payload.get("streams")
    if isinstance(streams, list):
        for stream in streams:
            if not isinstance(stream, dict):
                continue
            if stream.get("codec_type") != "audio":
                continue

            raw_sample_rate = stream.get("sample_rate")
            if raw_sample_rate not in (None, "", "N/A"):
                try:
                    sample_rate = int(raw_sample_rate)
                except (TypeError, ValueError):
                    pass

            if duration_sec is None:
                raw_duration = stream.get("duration")
                if raw_duration not in (None, "", "N/A"):
                    try:
                        duration_sec = float(raw_duration)
                    except (TypeError, ValueError):
                        pass
            break

    return duration_sec, sample_rate


def _parse_ytdlp_metadata(stdout: str | None) -> dict[str, Any]:
    for line in reversed((stdout or "").splitlines()):
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            value = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(value, dict):
            return value
    return {}


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _resolve_tool(name: str) -> str | None:
    """Find a command executable.

    Prefer PATH, then the directory of the running interpreter, so that
    `venv/bin/python -m youtube_draft.<module>` works without activating the
    venv (the venv bin is not on PATH in that case).
    """
    found = shutil.which(name)
    if found:
        return found
    beside_interpreter = Path(sys.executable).parent / name
    if beside_interpreter.is_file():
        return str(beside_interpreter)
    return None


def _resolve_ytdlp() -> str:
    """Find the yt-dlp executable."""
    found = _resolve_tool("yt-dlp")
    if found:
        return found
    raise IngestError(
        "yt_dlp_missing",
        "yt-dlp is not installed. Run: venv/bin/pip install -r requirements.txt",
    )


def download_youtube_audio(
    url: str,
    out_dir: str | Path,
    cookies_file: str | Path | None = None,
) -> JobRecord:
    """Download and convert one YouTube video to WAV."""

    video_id = extract_video_id(url)
    if video_id is None:
        raise IngestError("invalid_url", "Not a supported YouTube video URL")

    destination_dir = Path(out_dir).expanduser()
    destination_dir.mkdir(parents=True, exist_ok=True)

    output_template = str(destination_dir / "%(id)s.%(ext)s")
    command = [
        _resolve_ytdlp(),
        "--format",
        "bestaudio/best",
        "--no-playlist",
        "--socket-timeout",
        "30",
        "--extract-audio",
        "--audio-format",
        "wav",
        "--audio-quality",
        "0",
        "--print-json",
        "--output",
        output_template,
    ]

    if cookies_file is not None:
        cookie_path = Path(cookies_file).expanduser()
        if cookie_path.is_file():
            command.extend(["--cookies", str(cookie_path)])

    # YouTube's EJS challenge needs a JS runtime; without one, extraction
    # is deprecated and bot checks fail even with valid cookies
    # (verified 2026-10-26, 2026-11-29). Skip the flags when node is absent.
    node_path = shutil.which("node")
    if node_path:
        command.extend(
            [
                "--js-runtimes",
                f"node:{node_path}",
                "--remote-components",
                "ejs:github",
            ]
        )

    command.append(url)

    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError as exc:
        raise IngestError(
            "download_failed",
            f"Could not run yt-dlp: {exc}",
        ) from exc

    if result.returncode != 0:
        detail = _short_subprocess_detail(
            result.stderr,
            "yt-dlp failed without an error message",
        )
        reason = "bot_check" if _is_bot_check(result.stderr or "") else "download_failed"
        raise IngestError(reason, detail)

    wav_path = destination_dir / f"{video_id}.wav"
    if not wav_path.is_file():
        raise IngestError(
            "download_failed",
            "yt-dlp reported success but did not create the expected WAV file",
        )

    metadata = _parse_ytdlp_metadata(result.stdout)
    duration_sec, sample_rate = _probe_wav(wav_path)

    uploader = metadata.get("uploader") or metadata.get("channel")
    if uploader is not None:
        uploader = str(uploader)

    title = metadata.get("title")
    if title is not None:
        title = str(title)

    record = JobRecord(
        job_id=uuid.uuid4().hex,
        source="youtube",
        video_id=video_id,
        source_url=url,
        title=title,
        uploader=uploader,
        duration_sec=duration_sec,
        sample_rate=sample_rate,
        wav_path=str(wav_path.resolve()),
        sha256=_sha256(wav_path),
        created_at=_utc_now(),
        status="ok",
    )
    record.save(destination_dir / f"{record.job_id}.json")
    return record


def ingest_upload(path: str | Path, out_dir: str | Path) -> JobRecord:
    """Convert a supported uploaded audio file to PCM 16-bit WAV."""

    source_path = Path(path).expanduser()

    if not source_path.exists() or not source_path.is_file():
        raise IngestError("file_not_found", "The uploaded audio file was not found")

    extension = source_path.suffix.lower()
    if extension not in SUPPORTED_UPLOAD_EXTENSIONS:
        raise IngestError(
            "unsupported_format",
            "Supported upload formats are MP3, WAV, FLAC, and M4A",
        )

    try:
        size = source_path.stat().st_size
    except OSError as exc:
        raise IngestError("file_not_found", f"Could not inspect upload: {exc}") from exc

    if size > MAX_UPLOAD_SIZE:
        raise IngestError("file_too_large", "Uploaded files must not exceed 500 MB")

    destination_dir = Path(out_dir).expanduser()
    destination_dir.mkdir(parents=True, exist_ok=True)

    job_id = uuid.uuid4().hex
    wav_path = destination_dir / f"{job_id}.wav"

    command = [
        "ffmpeg",
        "-v",
        "error",
        "-nostdin",
        "-y",
        "-i",
        str(source_path),
        "-vn",
        "-c:a",
        "pcm_s16le",
        str(wav_path),
    ]

    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError as exc:
        raise IngestError(
            "conversion_failed",
            f"Could not run ffmpeg: {exc}",
        ) from exc

    if result.returncode != 0:
        detail = _short_subprocess_detail(
            result.stderr,
            "ffmpeg could not convert the uploaded audio",
        )
        raise IngestError("conversion_failed", detail)

    if not wav_path.is_file():
        raise IngestError(
            "conversion_failed",
            "ffmpeg reported success but did not create the expected WAV file",
        )

    duration_sec, sample_rate = _probe_wav(wav_path)

    record = JobRecord(
        job_id=job_id,
        source="upload",
        video_id=None,
        source_url=None,
        title=source_path.stem,
        uploader=None,
        duration_sec=duration_sec,
        sample_rate=sample_rate,
        wav_path=str(wav_path.resolve()),
        sha256=_sha256(wav_path),
        created_at=_utc_now(),
        status="ok",
    )
    record.save(destination_dir / f"{record.job_id}.json")
    return record


def _default_out_dir() -> Path:
    return Path(__file__).resolve().parent.parent / "jobs"


def _default_cookies_file() -> Path | None:
    candidate = Path.home() / ".config" / "youtube-cookies.txt"
    return candidate if candidate.is_file() else None


def _looks_like_url(value: str) -> bool:
    try:
        return urlparse(value).scheme.lower() in {"http", "https"}
    except ValueError:
        return False


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Create a local WAV and intake job record.",
    )
    parser.add_argument("url_or_path", help="YouTube URL or uploaded audio path")
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=_default_out_dir(),
        help="Directory for WAV and JSON job files",
    )
    parser.add_argument(
        "--cookies",
        type=Path,
        default=_default_cookies_file(),
        help="Netscape-format YouTube cookies file",
    )
    args = parser.parse_args(argv)

    try:
        if _looks_like_url(args.url_or_path):
            record = download_youtube_audio(
                args.url_or_path,
                args.out_dir,
                args.cookies,
            )
        else:
            record = ingest_upload(args.url_or_path, args.out_dir)
    except IngestError as exc:
        print(
            json.dumps(
                {"error": exc.reason, "detail": exc.detail},
                separators=(",", ":"),
            ),
            file=sys.stderr,
        )
        return 1

    print(json.dumps(record.to_dict(), sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
