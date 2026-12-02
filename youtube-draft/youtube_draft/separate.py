"""SATB separation feasibility probe for the y6 YouTube-to-score draft.

The probe compares deterministic greedy assignment (Approach A) with global
beam-search voice tracking (Approach C). Its voice reference is loaded from
test-data/jesus/satb-bars31-57-transcription-v2.json; the five P3 SOLO notes
from app/public/satb-bars31-57.musicxml are mapped to Soprano.

This is a real feasibility probe, not a stub. It performs no network access and
does not depend on Torch, Demucs, or source-separated audio.
"""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
import itertools
import json
import math
from pathlib import Path
import sys
from typing import Any, Iterable, Mapping, Sequence
from uuid import uuid4
import xml.etree.ElementTree as ET

from .evaluate import evaluate_notes
from .transcribe import TranscriptionResult


VOICE_ORDER = ("soprano", "alto", "tenor", "bass")
VOICE_RANGES = {
    "soprano": (60, 79),
    "alto": (55, 74),
    "tenor": (48, 67),
    "bass": (41, 62),
}
EXPECTED_REFERENCE_COUNTS = {
    "soprano": 100,
    "alto": 94,
    "tenor": 95,
    "bass": 94,
}
SECONDS_PER_QUARTER = 0.8
BAR_LENGTH_SEC = 3.2
ONSET_TOLERANCE = 0.05
DEFAULT_BEAM_WIDTH = 96
ERROR_REASONS = {
    "notes_not_found",
    "reference_not_found",
    "reference_invalid",
    "separation_failed",
    "evaluation_failed",
    "write_failed",
}

# Declared, deterministic experiment parameters. They are not fitted to
# individual reference labels.
APPROACH_C_WEIGHTS = {
    "continuity": 0.34,
    "large_leap": 0.55,
    "overlap": 18.0,
    "ordering": 2.2,
    "crossing_persistence": 0.8,
    "octave_correction": 8.0,
    "octave_toggle": 2.0,
    "rejection": 5.0,
    "unison_extra_voice": 2.4,
    # Must exceed unison_extra_voice: a fully-converged share has to beat
    # the best single assignment, otherwise the shared hypothesis can never
    # win (the design's unison row: the penalty is offset when tracks
    # converge). Weights are experiment parameters per design section 6.
    "unison_convergence_credit": 3.0,
    "weak_velocity_rejection_credit": 1.0,
    "short_note_rejection_credit": 0.7,
    "entry": 1.2,
}
MAX_ASSIGNMENT_COST = 13.0
MIN_REJECTION_MARGIN = 0.25
UNISON_MARGIN = 4.0


class SeparationError(Exception):
    """An honest separation failure with a stable machine-readable reason."""

    def __init__(self, reason: str, detail: str) -> None:
        if reason not in ERROR_REASONS:
            raise ValueError(f"unsupported separation error reason: {reason}")
        self.reason = reason
        self.detail = detail
        super().__init__(detail)


@dataclass
class SeparationResult:
    """Persisted result of one SATB separation method."""

    job_id: str
    source_notes_path: str
    reference_path: str
    method: str
    voices: dict[str, list[dict[str, int | float]]]
    unassigned: list[dict[str, int | float]]
    per_voice_eval: dict[str, dict[str, int | float]] | None
    created_at: str
    status: str = "ok"
    warning: str | None = None
    alignment_shift_sec: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> "SeparationResult":
        method = str(data["method"])
        if method not in {"approach_a", "approach_c"}:
            raise ValueError(f"unsupported separation method: {method}")

        voices = {
            voice: [_coerce_output_note(note) for note in data["voices"][voice]]
            for voice in VOICE_ORDER
        }
        evaluation = data.get("per_voice_eval")
        parsed_eval = None
        if evaluation is not None:
            parsed_eval = {
                voice: {
                    "precision": float(evaluation[voice]["precision"]),
                    "recall": float(evaluation[voice]["recall"]),
                    "f1": float(evaluation[voice]["f1"]),
                    "matched": int(evaluation[voice]["matched"]),
                    "reference_count": int(
                        evaluation[voice]["reference_count"]
                    ),
                    "estimated_count": int(
                        evaluation[voice]["estimated_count"]
                    ),
                }
                for voice in VOICE_ORDER
            }

        return cls(
            job_id=str(data["job_id"]),
            source_notes_path=str(data["source_notes_path"]),
            reference_path=str(data["reference_path"]),
            method=method,
            voices=voices,
            unassigned=[
                _coerce_output_note(note)
                for note in data.get("unassigned", [])
            ],
            per_voice_eval=parsed_eval,
            created_at=str(data["created_at"]),
            status=str(data.get("status", "ok")),
            warning=(
                None
                if data.get("warning") is None
                else str(data["warning"])
            ),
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
            raise SeparationError(
                "write_failed",
                f"could not write separation record {destination}: {exc}",
            ) from exc

    @classmethod
    def load(cls, path: str | Path) -> "SeparationResult":
        try:
            payload = json.loads(Path(path).read_text(encoding="utf-8"))
            return cls.from_dict(payload)
        except OSError as exc:
            raise SeparationError(
                "notes_not_found", f"could not read separation record: {exc}"
            ) from exc
        except (KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
            raise SeparationError(
                "separation_failed", f"invalid separation record: {exc}"
            ) from exc


def _coerce_output_note(note: Mapping[str, Any]) -> dict[str, int | float]:
    result: dict[str, int | float] = {
        "pitch": int(note["pitch"]),
        "start": float(note["start"]),
        "end": float(note["end"]),
        "velocity": int(note.get("velocity", 64)),
    }
    for key in ("input_note_id", "observed_pitch", "assigned_pitch"):
        if key in note:
            result[key] = int(note[key])
    return result


def _project_root_from_reference(reference_path: Path) -> Path:
    resolved = reference_path.resolve()
    for parent in (resolved.parent, *resolved.parents):
        if (parent / "app" / "public").is_dir():
            return parent
    return Path(__file__).resolve().parents[2]


def _duration_quarters(value: Any) -> float:
    if isinstance(value, (int, float)):
        duration = float(value)
        if math.isfinite(duration) and duration > 0:
            return duration
        raise ValueError(f"invalid numeric duration: {value!r}")

    name = str(value).strip().lower().replace("-", "_").replace(" ", "_")
    dotted = name.startswith("dotted_") or name.endswith("_dotted")
    name = name.removeprefix("dotted_").removesuffix("_dotted")
    table = {
        "maxima": 32.0,
        "longa": 16.0,
        "breve": 8.0,
        "whole": 4.0,
        "half": 2.0,
        "quarter": 1.0,
        "eighth": 0.5,
        "8th": 0.5,
        "sixteenth": 0.25,
        "16th": 0.25,
        "thirty_second": 0.125,
        "32nd": 0.125,
        "sixty_fourth": 0.0625,
        "64th": 0.0625,
    }
    if name not in table:
        raise ValueError(f"unknown duration name: {value!r}")
    quarters = table[name]
    return quarters * 1.5 if dotted else quarters


def _pitch_to_midi(value: Any) -> int:
    if isinstance(value, int):
        if 0 <= value <= 127:
            return value
        raise ValueError(f"MIDI pitch is out of range: {value}")

    text = str(value).strip()
    if not text:
        raise ValueError("empty pitch name")

    step = text[0].upper()
    if step not in "ABCDEFG":
        raise ValueError(f"invalid pitch name: {text!r}")

    position = 1
    accidental = 0
    while position < len(text) and text[position] in "#b♯♭x":
        symbol = text[position]
        accidental += 2 if symbol == "x" else (1 if symbol in "#♯" else -1)
        position += 1

    try:
        octave = int(text[position:])
    except ValueError as exc:
        raise ValueError(f"invalid pitch octave: {text!r}") from exc

    semitone = {
        "C": 0,
        "D": 2,
        "E": 4,
        "F": 5,
        "G": 7,
        "A": 9,
        "B": 11,
    }[step]
    midi = 12 * (octave + 1) + semitone + accidental
    if not 0 <= midi <= 127:
        raise ValueError(f"pitch is outside MIDI range: {text!r}")
    return midi


def _voice_value(container: Mapping[str, Any], voice: str) -> Any:
    aliases = {
        "soprano": ("soprano", "Soprano", "S", "s"),
        "alto": ("alto", "Alto", "A", "a"),
        "tenor": ("tenor", "Tenor", "T", "t"),
        "bass": ("bass", "Bass", "B", "b"),
    }
    for key in aliases[voice]:
        if key in container:
            return container[key]
    return None


def _bars_from_payload(payload: Any) -> list[Mapping[str, Any]]:
    if isinstance(payload, list):
        bars = payload
    elif isinstance(payload, Mapping):
        for key in ("bars", "measures", "transcription", "data"):
            candidate = payload.get(key)
            if isinstance(candidate, list):
                bars = candidate
                break
        else:
            numeric_items = [
                (int(key), value)
                for key, value in payload.items()
                if str(key).lstrip("-").isdigit()
                and isinstance(value, Mapping)
            ]
            if not numeric_items:
                raise ValueError("reference contains no bar list")
            bars = [value for _, value in sorted(numeric_items)]
    else:
        raise ValueError("reference root must be an object or list")

    if not all(isinstance(bar, Mapping) for bar in bars):
        raise ValueError("every reference bar must be an object")
    return list(bars)


def _bar_number(bar: Mapping[str, Any], index: int) -> int:
    for key in ("bar", "bar_number", "measure", "measure_number", "number"):
        if key in bar:
            return int(bar[key])
    return 31 + index


def _parse_voice_entry(
    entry: Any,
) -> tuple[list[Any], float]:
    if entry is None:
        return [], 0.0
    if isinstance(entry, list):
        return entry, 0.0
    if not isinstance(entry, Mapping):
        raise ValueError(f"voice entry must be a list or object: {entry!r}")

    notes: Any = None
    for key in ("notes", "note_list", "events", "sequence"):
        if key in entry:
            notes = entry[key]
            break
    if notes is None:
        notes = []

    rest_before = entry.get(
        "rest_before",
        entry.get("leading_rest", entry.get("restBefore", 0.0)),
    )
    shift = 0.0 if rest_before in (None, "", 0) else _duration_quarters(rest_before)
    if not isinstance(notes, list):
        raise ValueError("voice notes must be a list")
    return notes, shift


def _parse_reference_note(item: Any) -> tuple[int, float, float]:
    rest_before = 0.0
    if isinstance(item, (list, tuple)) and len(item) >= 2:
        pitch_value, duration_value = item[0], item[1]
        if len(item) >= 3 and item[2] not in (None, "", 0):
            rest_before = _duration_quarters(item[2])
    elif isinstance(item, Mapping):
        pitch_value = item.get("pitch", item.get("pitch_name", item.get("note")))
        duration_value = item.get(
            "duration", item.get("duration_name", item.get("length"))
        )
        raw_rest = item.get(
            "rest_before", item.get("leading_rest", item.get("restBefore", 0))
        )
        if raw_rest not in (None, "", 0):
            rest_before = _duration_quarters(raw_rest)
    else:
        raise ValueError(f"invalid reference note entry: {item!r}")

    if pitch_value is None or duration_value is None:
        raise ValueError(f"reference note lacks pitch or duration: {item!r}")
    return (
        _pitch_to_midi(pitch_value),
        _duration_quarters(duration_value),
        rest_before,
    )


def _solo_notes_from_musicxml(path: Path) -> list[dict[str, int | float]]:
    if not path.is_file():
        raise SeparationError(
            "reference_not_found", f"SOLO MusicXML does not exist: {path}"
        )

    try:
        root = ET.parse(path).getroot()
    except (OSError, ET.ParseError) as exc:
        raise SeparationError(
            "reference_invalid", f"could not parse SOLO MusicXML {path}: {exc}"
        ) from exc

    def local(element: ET.Element) -> str:
        return element.tag.rsplit("}", 1)[-1]

    parts = [item for item in root.iter() if local(item) == "part"]
    solo_part = next(
        (part for part in parts if part.attrib.get("id") == "P3"),
        None,
    )
    if solo_part is None:
        raise SeparationError("reference_invalid", "MusicXML has no P3 SOLO part")

    notes: list[dict[str, int | float]] = []
    divisions = 1.0
    time_q = 0.0
    last_note_start = 0.0

    for measure in [item for item in solo_part if local(item) == "measure"]:
        try:
            measure_number = int(measure.attrib.get("number", "0"))
        except ValueError:
            measure_number = 0
        measure_start = time_q
        cursor_q = 0.0
        max_q = 0.0

        for element in measure:
            tag = local(element)
            if tag == "attributes":
                for child in element.iter():
                    if local(child) == "divisions" and child.text:
                        divisions = float(child.text)
            elif tag == "backup":
                duration_node = next(
                    (x for x in element if local(x) == "duration"), None
                )
                if duration_node is not None and duration_node.text:
                    cursor_q -= float(duration_node.text) / divisions
            elif tag == "forward":
                duration_node = next(
                    (x for x in element if local(x) == "duration"), None
                )
                if duration_node is not None and duration_node.text:
                    cursor_q += float(duration_node.text) / divisions
                    max_q = max(max_q, cursor_q)
            elif tag == "note":
                duration_node = next(
                    (x for x in element if local(x) == "duration"), None
                )
                duration_q = (
                    0.0
                    if duration_node is None or not duration_node.text
                    else float(duration_node.text) / divisions
                )
                is_chord = any(local(x) == "chord" for x in element)
                start_q = last_note_start if is_chord else cursor_q
                if not is_chord:
                    last_note_start = cursor_q

                pitch_node = next(
                    (x for x in element if local(x) == "pitch"), None
                )
                if pitch_node is not None and 56 <= measure_number <= 57:
                    step = next(
                        (x.text for x in pitch_node if local(x) == "step"),
                        None,
                    )
                    octave = next(
                        (x.text for x in pitch_node if local(x) == "octave"),
                        None,
                    )
                    alter = next(
                        (x.text for x in pitch_node if local(x) == "alter"),
                        "0",
                    )
                    if step is None or octave is None:
                        raise ValueError("P3 pitched note lacks step or octave")
                    base = _pitch_to_midi(f"{step}{octave}")
                    pitch = base + int(float(alter or "0"))
                    notes.append(
                        {
                            "pitch": pitch,
                            "start": (measure_start + start_q)
                            * SECONDS_PER_QUARTER,
                            "end": (measure_start + start_q + duration_q)
                            * SECONDS_PER_QUARTER,
                        }
                    )

                if not is_chord:
                    cursor_q += duration_q
                    max_q = max(max_q, cursor_q)

        time_q = measure_start + max(4.0, max_q)

    pitches = [int(note["pitch"]) for note in notes]
    if len(notes) != 5 or any(pitch < 74 or pitch > 77 for pitch in pitches):
        raise SeparationError(
            "reference_invalid",
            "P3 SOLO must contain exactly five pitched notes in bars 56-57 "
            f"with MIDI pitches 74-77; found {pitches}",
        )
    return notes


def load_reference(
    path: str | Path,
) -> dict[str, list[dict[str, int | float]]]:
    """Load the user-dictated per-bar SATB JSON and append P3 SOLO to S."""

    source = Path(path).expanduser().resolve()
    if not source.is_file():
        raise SeparationError(
            "reference_not_found", f"reference JSON does not exist: {source}"
        )

    try:
        payload = json.loads(source.read_text(encoding="utf-8"))
        bars = _bars_from_payload(payload)
        voices: dict[str, list[dict[str, int | float]]] = {
            voice: [] for voice in VOICE_ORDER
        }

        for index, bar in enumerate(bars):
            number = _bar_number(bar, index)
            bar_start = (number - 31) * BAR_LENGTH_SEC
            voice_container = bar.get("voices", bar)
            if not isinstance(voice_container, Mapping):
                raise ValueError(f"bar {number} voices must be an object")

            for voice in VOICE_ORDER:
                raw_entry = _voice_value(voice_container, voice)
                raw_notes, leading_rest_q = _parse_voice_entry(raw_entry)

                bar_level_rest = 0.0
                rest_container = bar.get("rest_before")
                if isinstance(rest_container, Mapping):
                    raw_rest = _voice_value(rest_container, voice)
                    if raw_rest not in (None, "", 0):
                        bar_level_rest = _duration_quarters(raw_rest)

                cursor_q = leading_rest_q + bar_level_rest
                for item in raw_notes:
                    pitch, duration_q, rest_before_q = _parse_reference_note(item)
                    cursor_q += rest_before_q
                    start = bar_start + cursor_q * SECONDS_PER_QUARTER
                    end = start + duration_q * SECONDS_PER_QUARTER
                    voices[voice].append(
                        {"pitch": pitch, "start": start, "end": end}
                    )
                    cursor_q += duration_q

        musicxml = (
            _project_root_from_reference(source)
            / "app"
            / "public"
            / "satb-bars31-57.musicxml"
        )
        voices["soprano"].extend(_solo_notes_from_musicxml(musicxml))

        for voice in VOICE_ORDER:
            voices[voice].sort(
                key=lambda note: (
                    float(note["start"]),
                    int(note["pitch"]),
                    float(note["end"]),
                )
            )
        counts = {voice: len(voices[voice]) for voice in VOICE_ORDER}
        if counts != EXPECTED_REFERENCE_COUNTS:
            raise SeparationError(
                "reference_invalid",
                "SATB reference count mismatch: expected "
                f"{EXPECTED_REFERENCE_COUNTS}, found {counts}",
            )
        if sum(counts.values()) != 383:
            raise SeparationError(
                "reference_invalid",
                f"SATB instance count must be 383, found {sum(counts.values())}",
            )
        return voices
    except SeparationError:
        raise
    except (
        OSError,
        json.JSONDecodeError,
        KeyError,
        TypeError,
        ValueError,
    ) as exc:
        raise SeparationError(
            "reference_invalid", f"invalid SATB reference {source}: {exc}"
        ) from exc


def _normalize_notes(
    notes: Iterable[Mapping[str, Any]],
) -> list[dict[str, int | float]]:
    normalized: list[dict[str, int | float]] = []
    for input_note_id, raw in enumerate(notes):
        try:
            pitch = int(raw["pitch"])
            start = float(raw["start"])
            end = float(raw["end"])
            velocity = int(raw.get("velocity", 64))
        except (KeyError, TypeError, ValueError) as exc:
            raise SeparationError(
                "separation_failed",
                f"invalid input note {input_note_id}: {exc}",
            ) from exc

        if not 0 <= pitch <= 127:
            raise SeparationError(
                "separation_failed",
                f"input note {input_note_id} has invalid MIDI pitch {pitch}",
            )
        if not math.isfinite(start) or not math.isfinite(end):
            raise SeparationError(
                "separation_failed",
                f"input note {input_note_id} has non-finite time",
            )
        if end <= start:
            raise SeparationError(
                "separation_failed",
                f"input note {input_note_id} ends at or before its onset",
            )

        normalized.append(
            {
                "pitch": pitch,
                "start": start,
                "end": end,
                "velocity": max(0, min(127, velocity)),
                "input_note_id": input_note_id,
                "observed_pitch": pitch,
            }
        )

    normalized.sort(
        key=lambda note: (
            float(note["start"]),
            int(note["pitch"]),
            float(note["end"]),
            int(note["input_note_id"]),
        )
    )
    return normalized


def _output_note(
    note: Mapping[str, Any], assigned_pitch: int | None = None
) -> dict[str, int | float]:
    pitch = int(note["pitch"] if assigned_pitch is None else assigned_pitch)
    return {
        "pitch": pitch,
        "start": float(note["start"]),
        "end": float(note["end"]),
        "velocity": int(note.get("velocity", 64)),
        "input_note_id": int(note["input_note_id"]),
        "observed_pitch": int(note.get("observed_pitch", note["pitch"])),
        "assigned_pitch": pitch,
    }


def _normal_candidates(pitch: int) -> list[str]:
    return [
        voice
        for voice in VOICE_ORDER
        if VOICE_RANGES[voice][0] <= pitch <= VOICE_RANGES[voice][1]
    ]


def _ordered_penalty(
    voice: str,
    pitch: int,
    active_pitches: Mapping[str, int],
) -> float:
    index = VOICE_ORDER.index(voice)
    penalty = 0.0
    for other, other_pitch in active_pitches.items():
        other_index = VOICE_ORDER.index(other)
        if index < other_index and pitch < other_pitch:
            penalty += other_pitch - pitch
        if index > other_index and pitch > other_pitch:
            penalty += pitch - other_pitch
    return penalty


def separate_approach_a(
    notes: Iterable[Mapping[str, Any]],
) -> tuple[
    dict[str, list[dict[str, int | float]]],
    list[dict[str, int | float]],
]:
    """Greedy range/continuity baseline; every note enters exactly one bucket."""

    normalized = _normalize_notes(notes)
    voices: dict[str, list[dict[str, int | float]]] = {
        voice: [] for voice in VOICE_ORDER
    }
    unassigned: list[dict[str, int | float]] = []
    last_pitch: dict[str, int | None] = {voice: None for voice in VOICE_ORDER}
    last_end: dict[str, float] = {voice: -math.inf for voice in VOICE_ORDER}

    for note in normalized:
        pitch = int(note["pitch"])
        start = float(note["start"])
        candidates = _normal_candidates(pitch)
        if not candidates:
            unassigned.append(_output_note(note))
            continue

        active = {
            voice: int(last_pitch[voice])
            for voice in VOICE_ORDER
            if last_pitch[voice] is not None
            and last_end[voice] > start + ONSET_TOLERANCE
        }

        def score(voice: str) -> tuple[float, int]:
            previous = last_pitch[voice]
            continuity = 3.0 if previous is None else abs(pitch - previous)
            overlap = (
                20.0
                if last_end[voice] > start + ONSET_TOLERANCE
                else 0.0
            )
            ordering = 1.5 * _ordered_penalty(voice, pitch, active)
            return continuity + overlap + ordering, VOICE_ORDER.index(voice)

        chosen = min(candidates, key=score)
        voices[chosen].append(_output_note(note))
        last_pitch[chosen] = pitch
        last_end[chosen] = float(note["end"])

    return voices, unassigned


def _events(
    notes: list[dict[str, int | float]],
) -> list[list[dict[str, int | float]]]:
    events: list[list[dict[str, int | float]]] = []
    for note in notes:
        if (
            not events
            or float(note["start"]) - float(events[-1][0]["start"])
            > ONSET_TOLERANCE
        ):
            events.append([note])
        else:
            events[-1].append(note)
    return events


def _pitch_options(note: Mapping[str, Any], voice: str) -> list[tuple[int, bool]]:
    observed = int(note["pitch"])
    low, high = VOICE_RANGES[voice]
    options: list[tuple[int, bool]] = []
    if low <= observed <= high:
        options.append((observed, False))
    for corrected in (observed - 12, observed + 12):
        if low <= corrected <= high:
            options.append((corrected, True))
    return options


def _state_key(state: Mapping[str, Any]) -> tuple[Any, ...]:
    return tuple(
        (
            # last_pitch starts as None (voice not yet assigned); use -1 so
            # the sort key never compares None with int (MIDI pitches are >= 0).
            -1
            if state["last_pitch"][voice] is None
            else int(state["last_pitch"][voice]),
            round(float(state["last_end"][voice]), 3),
            bool(state["corrected"][voice]),
            int(state["crossing"][voice]),
        )
        for voice in VOICE_ORDER
    )


def _choice_key(choice: Sequence[tuple[str, int, bool]]) -> tuple[Any, ...]:
    return tuple(
        (VOICE_ORDER.index(voice), pitch, corrected)
        for voice, pitch, corrected in choice
    )


def _note_choices(
    note: Mapping[str, Any],
    state: Mapping[str, Any],
    event_notes: Sequence[Mapping[str, Any]],
) -> list[tuple[tuple[tuple[str, int, bool], ...], float]]:
    observed = int(note["pitch"])
    velocity = int(note["velocity"])
    duration = float(note["end"]) - float(note["start"])
    start = float(note["start"])
    choices: list[tuple[tuple[tuple[str, int, bool], ...], float]] = []

    normal_voices = set(_normal_candidates(observed))
    rejection = APPROACH_C_WEIGHTS["rejection"]
    if not normal_voices:
        rejection -= 3.0
    if velocity < 45:
        rejection -= APPROACH_C_WEIGHTS["weak_velocity_rejection_credit"]
    if duration < 0.12:
        rejection -= APPROACH_C_WEIGHTS["short_note_rejection_credit"]
    choices.append((tuple(), max(0.2, rejection)))

    single_options: list[tuple[str, int, bool, float]] = []
    for voice in VOICE_ORDER:
        for assigned, corrected in _pitch_options(note, voice):
            previous = state["last_pitch"][voice]
            previous_end = float(state["last_end"][voice])
            gap = max(0.0, start - previous_end)
            continuity_scale = max(0.15, 1.0 - gap / 4.0)
            if previous is None:
                continuity = APPROACH_C_WEIGHTS["entry"]
            else:
                distance = abs(assigned - int(previous))
                continuity = (
                    APPROACH_C_WEIGHTS["continuity"]
                    * distance
                    * continuity_scale
                )
                if distance > 7:
                    continuity += (
                        APPROACH_C_WEIGHTS["large_leap"] * (distance - 7)
                    )

            overlap = 0.0
            if (
                previous is not None
                and previous_end > start + ONSET_TOLERANCE
                and int(previous) != assigned
            ):
                overlap = APPROACH_C_WEIGHTS["overlap"]

            correction_cost = (
                APPROACH_C_WEIGHTS["octave_correction"] if corrected else 0.0
            )
            if corrected != bool(state["corrected"][voice]):
                correction_cost += (
                    APPROACH_C_WEIGHTS["octave_toggle"] if previous is not None
                    else 0.0
                )

            active = {
                other: int(state["last_pitch"][other])
                for other in VOICE_ORDER
                if state["last_pitch"][other] is not None
                and float(state["last_end"][other])
                > start + ONSET_TOLERANCE
            }
            ordering = (
                APPROACH_C_WEIGHTS["ordering"]
                * _ordered_penalty(voice, assigned, active)
            )
            local_cost = continuity + overlap + correction_cost + ordering
            single_options.append((voice, assigned, corrected, local_cost))
            if local_cost <= MAX_ASSIGNMENT_COST:
                choices.append((((voice, assigned, corrected),), local_cost))

    # A shared hypothesis is useful only when receiving tracks converge, or
    # when several plausible tracks enter together and no distinct credible
    # event notes are available for them.
    by_pitch: dict[int, list[tuple[str, int, bool, float]]] = {}
    for option in single_options:
        by_pitch.setdefault(option[1], []).append(option)

    for assigned_pitch, options in sorted(by_pitch.items()):
        for size in range(2, min(4, len(options)) + 1):
            for subset in itertools.combinations(options, size):
                voices = [item[0] for item in subset]
                if len(set(voices)) != size:
                    continue
                best = min(item[3] for item in subset)
                if any(item[3] > best + UNISON_MARGIN for item in subset):
                    continue

                distinct_credible = False
                for other_note in event_notes:
                    if int(other_note["input_note_id"]) == int(
                        note["input_note_id"]
                    ):
                        continue
                    other_pitch = int(other_note["pitch"])
                    if any(
                        VOICE_RANGES[voice][0]
                        <= other_pitch
                        <= VOICE_RANGES[voice][1]
                        for voice in voices
                    ):
                        distinct_credible = True
                        break
                if distinct_credible:
                    continue

                active_or_entry = all(
                    state["last_pitch"][voice] is not None
                    or item[3] <= APPROACH_C_WEIGHTS["entry"] + 0.5
                    for item, voice in zip(subset, voices)
                )
                if not active_or_entry:
                    continue

                converged = sum(
                    1
                    for voice in voices
                    if state["last_pitch"][voice] is not None
                    and abs(
                        int(state["last_pitch"][voice]) - assigned_pitch
                    ) <= 2
                )
                share_cost = sum(item[3] for item in subset)
                share_cost += (
                    APPROACH_C_WEIGHTS["unison_extra_voice"] * (size - 1)
                )
                if converged >= 2:
                    share_cost -= (
                        APPROACH_C_WEIGHTS["unison_convergence_credit"]
                        * (converged - 1)
                    )
                choice = tuple(
                    (item[0], item[1], item[2])
                    for item in sorted(
                        subset, key=lambda item: VOICE_ORDER.index(item[0])
                    )
                )
                # No max(0.0, ...) floor: a fully-converged share may carry a
                # small negative cost so it can beat the best single
                # assignment. Costs are only a total order for the beam.
                choices.append((choice, share_cost))

    choices.sort(key=lambda item: (item[1], _choice_key(item[0])))
    return choices[:12]


def _event_hypotheses(
    event: Sequence[dict[str, int | float]],
    state: Mapping[str, Any],
) -> list[tuple[list[tuple[int, tuple[tuple[str, int, bool], ...]]], float]]:
    partial: list[
        tuple[
            list[tuple[int, tuple[tuple[str, int, bool], ...]]],
            float,
            set[str],
        ]
    ] = [([], 0.0, set())]

    for note in event:
        expanded = []
        for history, cost, used_voices in partial:
            for choice, choice_cost in _note_choices(note, state, event):
                receiving = {item[0] for item in choice}
                if receiving & used_voices:
                    continue
                expanded.append(
                    (
                        history
                        + [(int(note["input_note_id"]), choice)],
                        cost + choice_cost,
                        used_voices | receiving,
                    )
                )
        expanded.sort(
            key=lambda item: (
                item[1],
                tuple((note_id, _choice_key(choice)) for note_id, choice in item[0]),
            )
        )
        partial = expanded[:128]

    return [(history, cost) for history, cost, _ in partial]


def separate_approach_c(
    notes: Iterable[Mapping[str, Any]],
    beam_width: int = DEFAULT_BEAM_WIDTH,
) -> tuple[
    dict[str, list[dict[str, int | float]]],
    list[dict[str, int | float]],
]:
    """Beam-search SATB tracking with rejection, octave, crossing, and unison."""

    if beam_width <= 0:
        raise ValueError("beam_width must be positive")
    normalized = _normalize_notes(notes)
    by_id = {int(note["input_note_id"]): note for note in normalized}
    event_list = _events(normalized)

    initial = {
        "cost": 0.0,
        "last_pitch": {voice: None for voice in VOICE_ORDER},
        "last_end": {voice: -math.inf for voice in VOICE_ORDER},
        "corrected": {voice: False for voice in VOICE_ORDER},
        "crossing": {voice: 0 for voice in VOICE_ORDER},
        "history": [],
    }
    beam: list[dict[str, Any]] = [initial]

    for event in event_list:
        next_states: list[dict[str, Any]] = []
        for state in beam:
            for hypothesis, local_cost in _event_hypotheses(event, state):
                new_state = {
                    "cost": float(state["cost"]) + local_cost,
                    "last_pitch": dict(state["last_pitch"]),
                    "last_end": dict(state["last_end"]),
                    "corrected": dict(state["corrected"]),
                    "crossing": dict(state["crossing"]),
                    "history": state["history"] + hypothesis,
                }

                event_pitches: dict[str, int] = {}
                for note_id, choice in hypothesis:
                    note = by_id[note_id]
                    for voice, assigned, corrected in choice:
                        event_pitches[voice] = assigned
                        new_state["last_pitch"][voice] = assigned
                        new_state["last_end"][voice] = float(note["end"])
                        new_state["corrected"][voice] = corrected

                crossing_voices: set[str] = set()
                for upper, lower in zip(VOICE_ORDER, VOICE_ORDER[1:]):
                    if (
                        upper in event_pitches
                        and lower in event_pitches
                        and event_pitches[upper] < event_pitches[lower]
                    ):
                        crossing_voices.update((upper, lower))

                for voice in VOICE_ORDER:
                    if voice in crossing_voices:
                        new_state["crossing"][voice] += 1
                        new_state["cost"] += (
                            APPROACH_C_WEIGHTS["crossing_persistence"]
                            * new_state["crossing"][voice]
                        )
                    else:
                        new_state["crossing"][voice] = 0
                next_states.append(new_state)

        if not next_states:
            raise SeparationError(
                "separation_failed", "beam search produced no valid states"
            )

        next_states.sort(
            key=lambda state: (
                round(float(state["cost"]), 9),
                _state_key(state),
                tuple(
                    (note_id, _choice_key(choice))
                    for note_id, choice in state["history"]
                ),
            )
        )
        deduplicated: list[dict[str, Any]] = []
        seen: set[tuple[Any, ...]] = set()
        for state in next_states:
            key = _state_key(state)
            if key in seen:
                continue
            seen.add(key)
            deduplicated.append(state)
            if len(deduplicated) >= beam_width:
                break
        beam = deduplicated

    best = min(
        beam,
        key=lambda state: (
            round(float(state["cost"]), 9),
            tuple(
                (note_id, _choice_key(choice))
                for note_id, choice in state["history"]
            ),
        ),
    )
    voices: dict[str, list[dict[str, int | float]]] = {
        voice: [] for voice in VOICE_ORDER
    }
    unassigned: list[dict[str, int | float]] = []
    accounted: set[int] = set()

    for note_id, choice in best["history"]:
        note = by_id[note_id]
        accounted.add(note_id)
        if not choice:
            unassigned.append(_output_note(note))
            continue
        for voice, assigned, _corrected in choice:
            voices[voice].append(_output_note(note, assigned))

    missing = set(by_id) - accounted
    if missing:
        raise SeparationError(
            "separation_failed",
            f"beam search silently lost input note identifiers: {sorted(missing)}",
        )

    for voice in VOICE_ORDER:
        voices[voice].sort(
            key=lambda note: (
                float(note["start"]),
                int(note["pitch"]),
                int(note["input_note_id"]),
            )
        )
    unassigned.sort(
        key=lambda note: (
            float(note["start"]),
            int(note["pitch"]),
            int(note["input_note_id"]),
        )
    )
    return voices, unassigned


def _load_transcription(path: Path) -> TranscriptionResult:
    if not path.is_file():
        raise SeparationError(
            "notes_not_found", f"notes record does not exist: {path}"
        )
    try:
        result = TranscriptionResult.load(path)
    except (OSError, json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
        raise SeparationError(
            "separation_failed", f"could not load notes record {path}: {exc}"
        ) from exc
    if result.note_count != len(result.notes):
        raise SeparationError(
            "separation_failed",
            f"note_count says {result.note_count}, but record contains "
            f"{len(result.notes)} notes",
        )
    return result


def _shift_notes(
    notes: Iterable[Mapping[str, Any]], shift: float
) -> list[dict[str, int | float]]:
    return [
        {
            **dict(note),
            "start": float(note["start"]) + shift,
            "end": float(note["end"]) + shift,
        }
        for note in notes
    ]


def separate_voices(
    notes_path: str | Path,
    reference_path: str | Path,
    out_dir: str | Path,
    method: str = "approach_c",
) -> SeparationResult:
    """Separate, evaluate when possible, save, and return one method result."""

    if method not in {"approach_a", "approach_c"}:
        raise SeparationError(
            "separation_failed", f"unsupported method: {method}"
        )

    notes_source = Path(notes_path).expanduser().resolve()
    reference_source = Path(reference_path).expanduser().resolve()
    record = _load_transcription(notes_source)
    reference = load_reference(reference_source)

    pooled_reference = [
        note for voice in VOICE_ORDER for note in reference[voice]
    ]
    alignment_shift = 0.0
    shifted_input = list(record.notes)
    if pooled_reference and shifted_input:
        alignment_shift = min(
            float(note["start"]) for note in pooled_reference
        ) - min(float(note["start"]) for note in shifted_input)
        shifted_input = _shift_notes(shifted_input, alignment_shift)

    try:
        if method == "approach_a":
            voices, unassigned = separate_approach_a(shifted_input)
        else:
            voices, unassigned = separate_approach_c(shifted_input)
    except SeparationError:
        raise
    except Exception as exc:
        raise SeparationError(
            "separation_failed", f"{method} failed: {exc}"
        ) from exc

    warning = None
    evaluation: dict[str, dict[str, int | float]] | None = {}
    try:
        for voice in VOICE_ORDER:
            precision, recall, f1, matched = evaluate_notes(
                reference[voice], voices[voice], onset_tolerance=0.05
            )
            evaluation[voice] = {
                "precision": precision,
                "recall": recall,
                "f1": f1,
                "matched": matched,
                "reference_count": len(reference[voice]),
                "estimated_count": len(voices[voice]),
            }
    except Exception as exc:
        # Evaluation is diagnostic and must never prevent persistence.
        evaluation = None
        warning = f"evaluation_failed: {exc}"

    result = SeparationResult(
        job_id=uuid4().hex,
        source_notes_path=str(notes_source),
        reference_path=str(reference_source),
        method=method,
        voices=voices,
        unassigned=unassigned,
        per_voice_eval=evaluation,
        created_at=datetime.now(timezone.utc).isoformat(),
        status="ok",
        warning=warning,
        alignment_shift_sec=alignment_shift,
    )
    result.save(
        Path(out_dir).expanduser().resolve()
        / f"{result.job_id}.separate.json"
    )
    return result


def _default_out_dir() -> Path:
    return Path(__file__).resolve().parents[1] / "transcriptions"


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Run the y6 SATB separation feasibility probe."
    )
    parser.add_argument("notes", help="TranscriptionResult JSON record")
    parser.add_argument(
        "--reference",
        required=True,
        help="user-dictated per-bar SATB reference JSON",
    )
    parser.add_argument(
        "--method",
        choices=("approach_c", "approach_a"),
        default="approach_c",
    )
    parser.add_argument(
        "--out-dir",
        default=str(_default_out_dir()),
        help="record output directory",
    )
    return parser


def _print_result(result: SeparationResult) -> None:
    print(f"method={result.method}")
    print(f"global_alignment_shift_sec={result.alignment_shift_sec:.6f}")
    if result.method == "approach_c":
        print(
            "weights="
            + json.dumps(
                APPROACH_C_WEIGHTS, sort_keys=True, separators=(",", ":")
            )
        )

    if result.per_voice_eval is None:
        print(f"evaluation unavailable: {result.warning or 'unknown error'}")
        print(f"unassigned={len(result.unassigned)}")
        print("verdict=NO-GO (evaluation unavailable)")
        return

    print("voice       P       R      F1   matched/ref/est")
    values = []
    for voice in VOICE_ORDER:
        metric = result.per_voice_eval[voice]
        values.append(float(metric["f1"]))
        print(
            f"{voice:<9} "
            f"{float(metric['precision']):.3f} "
            f"{float(metric['recall']):.3f} "
            f"{float(metric['f1']):.3f} "
            f"{int(metric['matched'])}/"
            f"{int(metric['reference_count'])}/"
            f"{int(metric['estimated_count'])}"
        )

    print(f"macro_f1={sum(values) / len(values):.3f}")
    print(f"unassigned={len(result.unassigned)}")
    verdict = "GO" if min(values) >= 0.70 else "NO-GO"
    print(f"verdict={verdict} (min per-voice F1 >= 0.70)")


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        result = separate_voices(
            args.notes,
            args.reference,
            args.out_dir,
            method=args.method,
        )
    except SeparationError as exc:
        print(
            json.dumps(
                {"error": exc.reason, "detail": exc.detail},
                ensure_ascii=False,
            ),
            file=sys.stderr,
        )
        return 1

    _print_result(result)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())