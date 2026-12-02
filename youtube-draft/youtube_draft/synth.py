"""Render transcription notes or MusicXML as deterministic sine-based audio."""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import sys
from typing import Sequence
import wave

import numpy as np

from .evaluate import _read_tempo, load_notes_from_musicxml
from .transcribe import TranscriptionResult


def render_notes_to_wav(
    notes: list[dict[str, int | float]],
    out_path: str | Path,
    sample_rate: int = 44100,
) -> dict[str, int | float]:
    """Render notes as a normalized 16-bit mono PCM WAV."""

    if not notes:
        raise ValueError("cannot render an empty note list")
    if sample_rate <= 0:
        raise ValueError("sample_rate must be positive")

    duration_sec = max(float(item["end"]) for item in notes)
    if duration_sec <= 0:
        raise ValueError("notes must end after time zero")

    sample_count = max(1, int(math.ceil(duration_sec * sample_rate)))
    mix = np.zeros(sample_count, dtype=np.float64)
    harmonic_numbers = (1.0, 2.0, 3.0)
    harmonic_amplitudes = (1.0, 0.5, 0.25)

    for item in notes:
        pitch = int(item["pitch"])
        start = max(0.0, float(item["start"]))
        end = min(duration_sec, float(item["end"]))
        if end <= start:
            continue

        start_sample = min(sample_count, max(0, int(round(start * sample_rate))))
        end_sample = min(
            sample_count,
            max(start_sample + 1, int(round(end * sample_rate))),
        )
        count = end_sample - start_sample
        if count <= 0:
            continue

        time = np.arange(count, dtype=np.float64) / float(sample_rate)
        fundamental = 440.0 * 2.0 ** ((pitch - 69) / 12.0)
        signal = np.zeros(count, dtype=np.float64)

        for harmonic, amplitude in zip(
            harmonic_numbers,
            harmonic_amplitudes,
            strict=True,
        ):
            frequency = fundamental * harmonic
            if frequency < sample_rate / 2.0:
                signal += amplitude * np.sin(2.0 * np.pi * frequency * time)

        envelope = np.ones(count, dtype=np.float64)

        attack_samples = min(count, max(1, int(round(0.010 * sample_rate))))
        envelope[:attack_samples] *= np.linspace(
            0.0,
            1.0,
            attack_samples,
            endpoint=True,
        )

        fade_samples = min(count, max(1, int(round(0.050 * sample_rate))))
        envelope[-fade_samples:] *= np.linspace(
            1.0,
            0.0,
            fade_samples,
            endpoint=True,
        )

        mix[start_sample:end_sample] += signal * envelope

    raw_peak = float(np.max(np.abs(mix)))
    if raw_peak > 0.89:
        mix *= 0.89 / raw_peak

    peak = float(np.max(np.abs(mix)))
    pcm = np.rint(np.clip(mix, -1.0, 1.0) * 32767.0).astype("<i2")

    destination = Path(out_path).expanduser().resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(destination), "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(pcm.tobytes())

    return {
        "duration_sec": float(duration_sec),
        "sample_rate": int(sample_rate),
        "note_count": len(notes),
        "peak": peak,
    }


def render_musicxml_to_wav(
    path: str | Path,
    out_path: str | Path,
    tempo_bpm: float | None = None,
    sample_rate: int = 44100,
) -> dict[str, int | float]:
    """Load a MusicXML score and render its notes."""

    source = Path(path).expanduser().resolve()
    if not source.is_file():
        raise ValueError(f"MusicXML does not exist: {source}")

    tempo = float(tempo_bpm) if tempo_bpm is not None else _read_tempo(source)
    if tempo is None or not np.isfinite(tempo) or tempo <= 0:
        raise ValueError(f"no valid tempo was supplied or found in {source}")

    notes = load_notes_from_musicxml(source, tempo)
    return render_notes_to_wav(notes, out_path, sample_rate)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Render a notes record or MusicXML score to a WAV file."
    )
    parser.add_argument("input", help="input .json, .musicxml, or .xml file")
    parser.add_argument("--tempo", type=float, default=None, help="tempo in BPM")
    parser.add_argument("--out", default=None, help="output WAV path")
    parser.add_argument(
        "--sample-rate",
        type=int,
        default=44100,
        help="sample rate in Hz (default: 44100)",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    source = Path(args.input).expanduser().resolve()
    destination = (
        Path(args.out).expanduser().resolve()
        if args.out is not None
        else source.with_suffix(".wav")
    )

    try:
        suffix = source.suffix.lower()
        if suffix == ".json":
            record = TranscriptionResult.load(source)
            notes = [
                {
                    "pitch": int(item["pitch"]),
                    "start": float(item["start"]),
                    "end": float(item["end"]),
                }
                for item in record.notes
            ]
            result = render_notes_to_wav(notes, destination, args.sample_rate)
        elif suffix in {".musicxml", ".xml"}:
            result = render_musicxml_to_wav(
                source,
                destination,
                tempo_bpm=args.tempo,
                sample_rate=args.sample_rate,
            )
        else:
            raise ValueError(
                "input must have a .json, .musicxml, or .xml suffix"
            )
    except Exception as exc:
        print(f"SYNTH_ERROR:{exc}", file=sys.stderr)
        return 1

    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
