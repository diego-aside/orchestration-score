"""Estimate tempo and beat times from a WAV file using librosa."""

from __future__ import annotations

import argparse
import json
import sys
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Sequence
from uuid import uuid4

import librosa


DEFAULT_OUT_DIR = Path(__file__).resolve().parent.parent / "transcriptions"
SUPPORTED_ERROR_REASONS = frozenset({"wav_not_found", "beat_failed"})


@dataclass
class BeatResult:
    """Serializable beat-analysis result."""

    job_id: str
    source_wav: str
    tempo_bpm: float
    beat_count: int
    beat_times: list[float]
    duration_sec: float
    created_at: str
    status: str = "ok"

    def to_dict(self) -> dict[str, Any]:
        """Return the result as a JSON-serializable dictionary."""
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "BeatResult":
        """Build a result while normalizing values loaded from JSON."""
        beat_times = [float(value) for value in data["beat_times"]]
        return cls(
            job_id=str(data["job_id"]),
            source_wav=str(data["source_wav"]),
            tempo_bpm=float(data["tempo_bpm"]),
            beat_count=int(data["beat_count"]),
            beat_times=beat_times,
            duration_sec=float(data["duration_sec"]),
            created_at=str(data["created_at"]),
            status=str(data.get("status", "ok")),
        )

    def save(self, path: str | Path) -> None:
        """Write the result to a JSON file."""
        destination = Path(path)
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_text(
            json.dumps(self.to_dict(), indent=2, sort_keys=True) + "\n",
            encoding="utf-8",
        )

    @classmethod
    def load(cls, path: str | Path) -> "BeatResult":
        """Load a result from a JSON file."""
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        return cls.from_dict(data)


class BeatError(Exception):
    """Expected beat-analysis failure with a stable reason code."""

    def __init__(self, reason: str, detail: str) -> None:
        if reason not in SUPPORTED_ERROR_REASONS:
            raise ValueError(f"Unsupported beat error reason: {reason}")
        self.reason = reason
        self.detail = detail
        super().__init__(detail)


def _tempo_as_float(value: Any) -> float:
    """Normalize librosa's scalar or one-element array tempo result."""
    if hasattr(value, "item"):
        try:
            return float(value.item())
        except ValueError:
            pass

    if isinstance(value, Sequence) and not isinstance(value, (str, bytes)):
        if len(value) != 1:
            raise ValueError("librosa returned more than one tempo value")
        return float(value[0])

    return float(value)


def analyze_beat(
    wav_path: str | Path,
    out_dir: str | Path = DEFAULT_OUT_DIR,
) -> BeatResult:
    """Estimate tempo and beat times and write a beat JSON record."""
    source = Path(wav_path).expanduser().resolve()
    if not source.is_file():
        raise BeatError("wav_not_found", f"WAV file not found: {source}")

    try:
        waveform, sample_rate = librosa.load(source, sr=22050, mono=True)
        duration_sec = len(waveform) / sample_rate
        tempo, detected_beat_times = librosa.beat.beat_track(
            y=waveform,
            sr=sample_rate,
            units="time",
        )
        tempo_bpm = _tempo_as_float(tempo)
        beat_times = sorted(float(value) for value in detected_beat_times)
    except Exception as exc:
        raise BeatError("beat_failed", str(exc)) from exc

    result = BeatResult(
        job_id=uuid4().hex,
        source_wav=str(source),
        tempo_bpm=tempo_bpm,
        beat_count=len(beat_times),
        beat_times=beat_times,
        duration_sec=float(duration_sec),
        created_at=datetime.now(timezone.utc).isoformat(),
        status="ok",
    )

    destination = Path(out_dir) / f"{result.job_id}.beat.json"
    result.save(destination)
    return result


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Estimate tempo and beat times from a WAV file."
    )
    parser.add_argument("wav", help="Path to the input WAV file")
    parser.add_argument(
        "--out-dir",
        default=str(DEFAULT_OUT_DIR),
        help="Directory for the beat JSON record",
    )
    return parser


def main(argv: list[str] | None = None) -> None:
    """Run the command-line interface."""
    args = _build_parser().parse_args(argv)

    try:
        result = analyze_beat(args.wav, args.out_dir)
    except BeatError as exc:
        print(
            json.dumps({"error": exc.reason, "detail": exc.detail}),
            file=sys.stderr,
        )
        raise SystemExit(1) from exc

    print(json.dumps(result.to_dict()))


if __name__ == "__main__":
    main()
