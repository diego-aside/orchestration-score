"""Transcribe a WAV file to MIDI and a JSON notes record using Basic Pitch."""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
import json
from pathlib import Path
import shutil
import subprocess
import sys
from typing import Any, Sequence
from uuid import uuid4

import pretty_midi

try:
    from .ingest import _resolve_tool
except ImportError:
    # Compatibility fallback until ingest.py's existing resolver is generalized.
    def _resolve_tool(name: str) -> str | None:
        """Resolve a command from PATH or the bin directory beside Python."""
        resolved = shutil.which(name)
        if resolved:
            return resolved

        candidate = Path(sys.executable).resolve().parent / name
        if candidate.is_file():
            return str(candidate)

        return None


TRANSCRIPTION_TIMEOUT_SEC = 1800
ERROR_REASONS = {
    "wav_not_found",
    "basic_pitch_missing",
    "transcription_failed",
    "transcription_timeout",
    "midi_not_found",
    "midi_parse_failed",
}


class TranscriptionError(Exception):
    """An honest transcription failure with a stable machine-readable reason."""

    def __init__(self, reason: str, detail: str) -> None:
        if reason not in ERROR_REASONS:
            raise ValueError(f"unsupported transcription error reason: {reason}")
        self.reason = reason
        self.detail = detail
        super().__init__(detail)


@dataclass
class TranscriptionResult:
    """The MIDI artifact and parsed notes produced by a transcription run."""

    job_id: str
    source_wav: str
    midi_path: str
    duration_sec: float | None
    sample_rate: int | None
    note_count: int
    pitch_min: int | None
    pitch_max: int | None
    notes: list[dict[str, int | float]]
    warning: str | None
    created_at: str
    status: str = "ok"

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "TranscriptionResult":
        return cls(
            job_id=str(data["job_id"]),
            source_wav=str(data["source_wav"]),
            midi_path=str(data["midi_path"]),
            duration_sec=(
                None
                if data.get("duration_sec") is None
                else float(data["duration_sec"])
            ),
            sample_rate=(
                None
                if data.get("sample_rate") is None
                else int(data["sample_rate"])
            ),
            note_count=int(data["note_count"]),
            pitch_min=(
                None if data.get("pitch_min") is None else int(data["pitch_min"])
            ),
            pitch_max=(
                None if data.get("pitch_max") is None else int(data["pitch_max"])
            ),
            notes=[
                {
                    "pitch": int(note["pitch"]),
                    "start": float(note["start"]),
                    "end": float(note["end"]),
                    "velocity": int(note["velocity"]),
                }
                for note in data.get("notes", [])
            ],
            warning=(
                None if data.get("warning") is None else str(data["warning"])
            ),
            created_at=str(data["created_at"]),
            status=str(data.get("status", "ok")),
        )

    def save(self, path: str | Path) -> None:
        destination = Path(path)
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_text(
            json.dumps(self.to_dict(), ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

    @classmethod
    def load(cls, path: str | Path) -> "TranscriptionResult":
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        return cls.from_dict(data)


def _probe_wav(wav_path: Path) -> tuple[float | None, int | None]:
    """Return duration and sample rate from ffprobe when available.

    Probe failures do not fabricate metadata and do not prevent Basic Pitch from
    attempting transcription. Unknown values are returned as None.
    """
    ffprobe = _resolve_tool("ffprobe")
    if ffprobe is None:
        return None, None

    command = [
        ffprobe,
        "-v",
        "error",
        "-show_format",
        "-show_streams",
        "-of",
        "json",
        str(wav_path),
    ]

    try:
        completed = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None, None

    if completed.returncode != 0:
        return None, None

    try:
        payload = json.loads(completed.stdout)
    except (json.JSONDecodeError, TypeError):
        return None, None

    duration_sec: float | None = None
    sample_rate: int | None = None

    format_data = payload.get("format") or {}
    raw_duration = format_data.get("duration")
    if raw_duration is not None:
        try:
            duration_sec = float(raw_duration)
        except (TypeError, ValueError):
            duration_sec = None

    for stream in payload.get("streams") or []:
        if stream.get("codec_type") != "audio":
            continue

        if duration_sec is None and stream.get("duration") is not None:
            try:
                duration_sec = float(stream["duration"])
            except (TypeError, ValueError):
                pass

        if stream.get("sample_rate") is not None:
            try:
                sample_rate = int(stream["sample_rate"])
            except (TypeError, ValueError):
                sample_rate = None
        break

    return duration_sec, sample_rate


def _stderr_tail(stderr: str | None, line_count: int = 5) -> str:
    lines = (stderr or "").strip().splitlines()
    if not lines:
        return "Basic Pitch exited with a non-zero status"
    return "\n".join(lines[-line_count:])


def _snapshot_midis(out_dir: Path) -> dict[Path, int]:
    """Record the *_basic_pitch.mid files present before a run (path -> mtime)."""
    return {
        path: path.stat().st_mtime_ns
        for path in out_dir.glob("*_basic_pitch.mid")
        if path.is_file()
    }


def _find_output_midi(out_dir: Path, before: dict[Path, int]) -> Path:
    """Return the one MIDI this run produced: new, or overwritten since before.

    Earlier runs leave their MIDI files in the same output directory, so a
    plain glob would count stale files and reject every run after the first.
    """
    matches = sorted(
        path
        for path in out_dir.glob("*_basic_pitch.mid")
        if path.is_file()
        and (path not in before or path.stat().st_mtime_ns != before[path])
    )
    if len(matches) != 1:
        if not matches:
            detail = f"Basic Pitch produced no *_basic_pitch.mid file in {out_dir}"
        else:
            detail = (
                "expected one *_basic_pitch.mid file in "
                f"{out_dir}, found {len(matches)}"
            )
        raise TranscriptionError("midi_not_found", detail)
    return matches[0]


def _parse_midi(midi_path: Path) -> list[dict[str, int | float]]:
    try:
        midi = pretty_midi.PrettyMIDI(str(midi_path))
        notes = [
            {
                "pitch": int(note.pitch),
                "start": float(note.start),
                "end": float(note.end),
                "velocity": int(note.velocity),
            }
            for instrument in midi.instruments
            for note in instrument.notes
        ]
    except Exception as exc:
        raise TranscriptionError(
            "midi_parse_failed",
            f"could not parse {midi_path}: {exc}",
        ) from exc

    notes.sort(key=lambda note: (float(note["start"]), int(note["pitch"])))
    return notes


def transcribe_wav(
    wav_path: str | Path,
    out_dir: str | Path,
    model: str | Path | None = None,
) -> TranscriptionResult:
    """Transcribe a WAV using an isolated Basic Pitch subprocess."""
    source = Path(wav_path).expanduser().resolve()
    if not source.is_file():
        raise TranscriptionError(
            "wav_not_found",
            f"WAV file does not exist: {source}",
        )

    duration_sec, sample_rate = _probe_wav(source)

    basic_pitch = _resolve_tool("basic-pitch")
    if basic_pitch is None:
        raise TranscriptionError(
            "basic_pitch_missing",
            "Basic Pitch is not installed; run "
            "venv/bin/pip install -r requirements.txt",
        )

    destination = Path(out_dir).expanduser().resolve()
    destination.mkdir(parents=True, exist_ok=True)
    midi_before = _snapshot_midis(destination)

    # Basic Pitch 0.4.0 refuses to overwrite an existing output file:
    # "already exists and would be overwritten. Skipping output files."
    # It still runs the full inference and exits 0, so a re-transcription
    # into the same directory would otherwise fail with midi_not_found.
    # Remove this run's expected output up front; the snapshot above still
    # guards against stale files from earlier runs.
    expected_midi = destination / f"{source.stem}_basic_pitch.mid"
    if expected_midi.is_file():
        expected_midi.unlink()

    command = [basic_pitch]
    if model is not None:
        command.extend(["--model", str(model)])
    else:
        # No TensorFlow on this machine: basic-pitch 0.4.0 pins
        # tensorflow<2.15.1, which has no Python 3.12 wheel. The wheel
        # bundles the ICASSP 2022 model in all four serializations, so
        # force the bundled ONNX model instead of the default TF lookup.
        command.extend(["--model-serialization", "onnx"])
    command.extend([str(destination), str(source)])

    try:
        completed = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=TRANSCRIPTION_TIMEOUT_SEC,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise TranscriptionError(
            "transcription_timeout",
            f"Basic Pitch exceeded the {TRANSCRIPTION_TIMEOUT_SEC}-second timeout",
        ) from exc
    except OSError as exc:
        raise TranscriptionError(
            "transcription_failed",
            f"could not start Basic Pitch: {exc}",
        ) from exc

    if completed.returncode != 0:
        raise TranscriptionError(
            "transcription_failed",
            _stderr_tail(completed.stderr),
        )

    try:
        midi_path = _find_output_midi(destination, midi_before)
    except TranscriptionError as exc:
        if exc.reason == "midi_not_found":
            # Basic Pitch exits 0 even when it writes nothing (e.g. it
            # skipped an existing output), so keep its own message.
            tail = "\n".join((completed.stderr or "").strip().splitlines()[-3:])
            detail = exc.detail if not tail else f"{exc.detail}\n{tail}"
            raise TranscriptionError("midi_not_found", detail) from exc
        raise
    notes = _parse_midi(midi_path)
    pitches = [int(note["pitch"]) for note in notes]
    job_id = uuid4().hex

    result = TranscriptionResult(
        job_id=job_id,
        source_wav=str(source),
        midi_path=str(midi_path.resolve()),
        duration_sec=duration_sec,
        sample_rate=sample_rate,
        note_count=len(notes),
        pitch_min=min(pitches) if pitches else None,
        pitch_max=max(pitches) if pitches else None,
        notes=notes,
        warning=None if notes else "no notes detected",
        created_at=datetime.now(timezone.utc).isoformat(),
        status="ok",
    )
    result.save(destination / f"{job_id}.json")
    return result


def _default_out_dir() -> Path:
    return Path(__file__).resolve().parents[1] / "transcriptions"


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Transcribe a WAV file to MIDI with Basic Pitch."
    )
    parser.add_argument("wav", help="input WAV file")
    parser.add_argument(
        "--out-dir",
        default=str(_default_out_dir()),
        help="output directory (default: youtube-draft/transcriptions)",
    )
    parser.add_argument(
        "--model",
        default=None,
        help="optional Basic Pitch model path",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        result = transcribe_wav(args.wav, args.out_dir, args.model)
    except TranscriptionError as exc:
        print(
            json.dumps(
                {"error": exc.reason, "detail": exc.detail},
                ensure_ascii=False,
            ),
            file=sys.stderr,
        )
        return 1

    print(json.dumps(result.to_dict(), ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
