"""Arrange a y2 notes record into a two-hand piano MusicXML draft."""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import sys
from typing import Any, Sequence
from uuid import uuid4
import xml.etree.ElementTree as ET

from music21 import (
    chord,
    clef,
    converter,
    duration,
    instrument,
    key,
    metadata,
    meter,
    note,
    stream,
    tempo,
    tie,
)

from .beat import BeatResult
from .transcribe import TranscriptionResult


DIVISIONS = 24
STEPS_PER_QUARTER = 4
STEPS_PER_MEASURE = 16
DEFAULT_TEMPO_BPM = 120.0
SUPPORTED_ERROR_REASONS = frozenset(
    {
        "notes_not_found",
        "notes_invalid",
        "beat_not_found",
        "beat_invalid",
        "empty_notes",
        "write_failed",
    }
)


class EngraveError(Exception):
    """An engraving failure with a stable machine-readable reason."""

    def __init__(self, reason: str, detail: str) -> None:
        if reason not in SUPPORTED_ERROR_REASONS:
            raise ValueError(f"unsupported engraving error reason: {reason}")
        self.reason = reason
        self.detail = detail
        super().__init__(detail)


@dataclass
class EngraveResult:
    """Artifacts and statistics produced by an engraving run."""

    job_id: str
    source_notes: str
    source_beat: str | None
    musicxml_path: str
    tempo_bpm: float | None
    measure_count: int
    note_count: int
    dropped_overlaps: int
    dropped_leading_silence_sec: float
    duration_sec: float
    created_at: str
    voices_per_hand: int
    lengthened_chord_notes: int = 0
    chord_count: int = 0
    status: str = "ok"

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "EngraveResult":
        return cls(
            job_id=str(data["job_id"]),
            source_notes=str(data["source_notes"]),
            source_beat=(
                None
                if data.get("source_beat") is None
                else str(data["source_beat"])
            ),
            musicxml_path=str(data["musicxml_path"]),
            tempo_bpm=(
                None
                if data.get("tempo_bpm") is None
                else float(data["tempo_bpm"])
            ),
            measure_count=int(data["measure_count"]),
            note_count=int(data["note_count"]),
            dropped_overlaps=int(data["dropped_overlaps"]),
            dropped_leading_silence_sec=float(
                data["dropped_leading_silence_sec"]
            ),
            duration_sec=float(data["duration_sec"]),
            created_at=str(data["created_at"]),
            voices_per_hand=int(data.get("voices_per_hand", 2)),
            lengthened_chord_notes=int(
                data.get("lengthened_chord_notes", 0)
            ),
            chord_count=int(data.get("chord_count", 0)),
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
    def load(cls, path: str | Path) -> "EngraveResult":
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        return cls.from_dict(data)


@dataclass(frozen=True)
class _QuantizedNote:
    pitch: int
    start_step: int
    end_step: int
    velocity: int


@dataclass(frozen=True)
class _ChordUnit:
    pitches: tuple[int, ...]
    velocities: tuple[int, ...]
    start_step: int
    end_step: int

    @property
    def note_count(self) -> int:
        return len(self.pitches)


def _load_notes(path: str | Path) -> tuple[Path, TranscriptionResult]:
    source = Path(path).expanduser().resolve()
    if not source.is_file():
        raise EngraveError(
            "notes_not_found",
            f"notes record does not exist: {source}",
        )

    try:
        result = TranscriptionResult.load(source)
    except Exception as exc:
        raise EngraveError(
            "notes_invalid",
            f"could not load notes record {source}: {exc}",
        ) from exc

    return source, result


def _load_beat(path: str | Path) -> tuple[Path, BeatResult]:
    source = Path(path).expanduser().resolve()
    if not source.is_file():
        raise EngraveError(
            "beat_not_found",
            f"beat record does not exist: {source}",
        )

    try:
        result = BeatResult.load(source)
        if not math.isfinite(result.tempo_bpm) or result.tempo_bpm <= 0:
            raise ValueError("tempo_bpm must be a positive finite number")
        if any(not math.isfinite(value) for value in result.beat_times):
            raise ValueError("beat_times must contain finite numbers")
        if result.beat_times != sorted(result.beat_times):
            raise ValueError("beat_times must be sorted")
    except Exception as exc:
        raise EngraveError(
            "beat_invalid",
            f"could not load beat record {source}: {exc}",
        ) from exc

    return source, result


def _normalize_source_notes(
    result: TranscriptionResult,
) -> list[dict[str, int | float]]:
    if not result.notes:
        raise EngraveError("empty_notes", "transcription record contains no notes")

    normalized: list[dict[str, int | float]] = []
    try:
        for source_note in result.notes:
            pitch = int(source_note["pitch"])
            start = float(source_note["start"])
            end = float(source_note["end"])
            velocity = int(source_note["velocity"])

            if not 0 <= pitch <= 127:
                raise ValueError(f"MIDI pitch is outside 0..127: {pitch}")
            if not math.isfinite(start) or not math.isfinite(end):
                raise ValueError("note times must be finite")
            if start < 0:
                raise ValueError("note start must not be negative")
            if end <= start:
                raise ValueError("note end must be later than note start")
            if not 0 <= velocity <= 127:
                raise ValueError(
                    f"MIDI velocity is outside 0..127: {velocity}"
                )

            normalized.append(
                {
                    "pitch": pitch,
                    "start": start,
                    "end": end,
                    "velocity": velocity,
                }
            )
    except EngraveError:
        raise
    except Exception as exc:
        raise EngraveError(
            "notes_invalid",
            f"invalid note entry: {exc}",
        ) from exc

    normalized.sort(
        key=lambda item: (
            float(item["start"]),
            float(item["end"]),
            int(item["pitch"]),
        )
    )
    return normalized


def _quantize_notes(
    source_notes: list[dict[str, int | float]],
    tempo_bpm: float,
) -> tuple[list[_QuantizedNote], float]:
    first_onset = min(float(item["start"]) for item in source_notes)
    steps_per_second = tempo_bpm * STEPS_PER_QUARTER / 60.0

    quantized: list[_QuantizedNote] = []
    for item in source_notes:
        relative_start = float(item["start"]) - first_onset
        source_duration = float(item["end"]) - float(item["start"])

        start_step = max(0, round(relative_start * steps_per_second))
        duration_steps = max(1, round(source_duration * steps_per_second))
        quantized.append(
            _QuantizedNote(
                pitch=int(item["pitch"]),
                start_step=start_step,
                end_step=start_step + duration_steps,
                velocity=int(item["velocity"]),
            )
        )

    quantized.sort(
        key=lambda item: (
            item.start_step,
            item.end_step,
            item.pitch,
        )
    )
    return quantized, first_onset


def _group_chord_units(
    notes: list[_QuantizedNote],
) -> tuple[list[_ChordUnit], int]:
    units: list[_ChordUnit] = []
    lengthened_chord_notes = 0
    index = 0

    while index < len(notes):
        start_step = notes[index].start_step
        group: list[_QuantizedNote] = []

        while index < len(notes) and notes[index].start_step == start_step:
            group.append(notes[index])
            index += 1

        group.sort(key=lambda item: (item.pitch, item.end_step, item.velocity))
        end_step = max(item.end_step for item in group)
        lengthened_chord_notes += sum(
            1 for item in group if item.end_step < end_step
        )
        units.append(
            _ChordUnit(
                pitches=tuple(item.pitch for item in group),
                velocities=tuple(item.velocity for item in group),
                start_step=start_step,
                end_step=end_step,
            )
        )

    return units, lengthened_chord_notes


def _assign_voices(
    units: list[_ChordUnit],
    voice_count: int,
) -> tuple[list[list[_ChordUnit]], int]:
    voices: list[list[_ChordUnit]] = [[] for _ in range(voice_count)]
    voice_end_steps = [0] * voice_count
    dropped = 0

    for unit in units:
        assigned = False
        for voice_index in range(voice_count):
            if voice_end_steps[voice_index] <= unit.start_step:
                voices[voice_index].append(unit)
                voice_end_steps[voice_index] = unit.end_step
                assigned = True
                break

        if not assigned:
            dropped += unit.note_count

    return voices, dropped


def _set_segment_tie(
    element: note.Note,
    first_segment: bool,
    last_segment: bool,
) -> None:
    if not first_segment and not last_segment:
        element.tie = tie.Tie("continue")
    elif not first_segment:
        element.tie = tie.Tie("stop")
    elif not last_segment:
        element.tie = tie.Tie("start")


def _append_unit_segment(
    voice: stream.Voice,
    unit: _ChordUnit,
    segment_steps: int,
    first_segment: bool,
    last_segment: bool,
) -> None:
    quarter_length = segment_steps / STEPS_PER_QUARTER

    if unit.note_count == 1:
        element = note.Note(unit.pitches[0])
        element.duration = duration.Duration(quarter_length)
        element.volume.velocity = unit.velocities[0]
        _set_segment_tie(element, first_segment, last_segment)
        voice.append(element)
        return

    element = chord.Chord(unit.pitches)
    element.duration = duration.Duration(quarter_length)
    for chord_note, velocity in zip(element.notes, unit.velocities):
        chord_note.volume.velocity = velocity
        _set_segment_tie(chord_note, first_segment, last_segment)
    voice.append(element)


def _build_voice_measure(
    units: list[_ChordUnit],
    note_index: int,
    measure_start: int,
    measure_end: int,
    voice_number: int,
) -> tuple[stream.Voice, int]:
    output_voice = stream.Voice(id=voice_number)
    cursor = measure_start

    while note_index < len(units):
        unit = units[note_index]
        if unit.start_step >= measure_end:
            break

        if unit.start_step > cursor:
            rest_steps = unit.start_step - cursor
            output_voice.append(
                note.Rest(quarterLength=rest_steps / STEPS_PER_QUARTER)
            )
            cursor = unit.start_step

        segment_start = max(unit.start_step, measure_start)
        segment_end = min(unit.end_step, measure_end)
        segment_steps = segment_end - segment_start
        _append_unit_segment(
            output_voice,
            unit,
            segment_steps,
            first_segment=segment_start == unit.start_step,
            last_segment=segment_end == unit.end_step,
        )
        cursor = segment_end

        if unit.end_step <= measure_end:
            note_index += 1
        else:
            break

    if cursor < measure_end:
        rest_steps = measure_end - cursor
        output_voice.append(
            note.Rest(quarterLength=rest_steps / STEPS_PER_QUARTER)
        )

    return output_voice, note_index


def _build_part(
    name: str,
    part_id: str,
    part_clef: clef.Clef,
    voices: list[list[_ChordUnit]],
    measure_count: int,
    tempo_bpm: float | None,
) -> stream.Part:
    part = stream.Part(id=part_id)
    part.partName = name
    part.insert(0, instrument.Piano())

    note_indices = [0] * len(voices)
    for measure_number in range(1, measure_count + 1):
        measure_start = (measure_number - 1) * STEPS_PER_MEASURE
        measure_end = measure_start + STEPS_PER_MEASURE
        output_measure = stream.Measure(number=measure_number)

        if measure_number == 1:
            output_measure.insert(0, meter.TimeSignature("4/4"))
            output_measure.insert(0, key.KeySignature(0))
            output_measure.insert(0, part_clef)
            if tempo_bpm is not None and part_id == "P1":
                output_measure.insert(
                    0,
                    tempo.MetronomeMark(
                        number=round(tempo_bpm),
                        referent=duration.Duration(1.0),
                    ),
                )

        for voice_index, units in enumerate(voices):
            output_voice, note_indices[voice_index] = _build_voice_measure(
                units,
                note_indices[voice_index],
                measure_start,
                measure_end,
                voice_index + 1,
            )
            output_measure.insert(0, output_voice)

        part.append(output_measure)

    return part


def _build_score(
    right_hand: list[list[_ChordUnit]],
    left_hand: list[list[_ChordUnit]],
    measure_count: int,
    tempo_bpm: float | None,
) -> stream.Score:
    score = stream.Score(id="PianoDraft")
    score.metadata = metadata.Metadata()
    score.metadata.title = "Piano Draft"

    score.append(
        _build_part(
            "Right Hand",
            "P1",
            clef.TrebleClef(),
            right_hand,
            measure_count,
            tempo_bpm,
        )
    )
    score.append(
        _build_part(
            "Left Hand",
            "P2",
            clef.BassClef(),
            left_hand,
            measure_count,
            tempo_bpm,
        )
    )
    return score


def _normalize_musicxml_divisions(path: Path) -> None:
    """Rewrite music21's integral duration units to 24 per quarter."""

    tree = ET.parse(path)
    root = tree.getroot()

    if root.tag != "score-partwise":
        raise ValueError("exported document is not score-partwise MusicXML")

    for part in root.findall("part"):
        current_divisions: int | None = None
        for measure in part.findall("measure"):
            divisions_element = measure.find("./attributes/divisions")
            if divisions_element is not None:
                if divisions_element.text is None:
                    raise ValueError("MusicXML divisions value is empty")
                current_divisions = int(divisions_element.text)
                if current_divisions <= 0:
                    raise ValueError("MusicXML divisions must be positive")
                divisions_element.text = str(DIVISIONS)

            if current_divisions is None:
                raise ValueError("part has durations before its divisions value")

            for duration_element in measure.findall(".//duration"):
                if duration_element.text is None:
                    raise ValueError("MusicXML duration value is empty")
                old_duration = int(duration_element.text)
                numerator = old_duration * DIVISIONS
                if numerator % current_divisions:
                    raise ValueError(
                        "exported duration cannot be represented at "
                        f"{DIVISIONS} divisions per quarter"
                    )
                duration_element.text = str(numerator // current_divisions)

    if root.get("version") != "4.0":
        root.set("version", "4.0")

    try:
        ET.indent(tree, space="  ")
    except AttributeError:
        pass

    tree.write(
        path,
        encoding="utf-8",
        xml_declaration=True,
        short_empty_elements=True,
    )


def _pitched_note_count(parsed: stream.Score) -> int:
    count = 0
    for element in parsed.recurse().notes:
        if isinstance(element, chord.Chord):
            count += len(element.pitches)
        else:
            count += 1
    return count


def _verify_written_score(
    path: Path,
    measure_count: int,
    note_count: int,
    tie_continuations: int,
    voices_per_hand: int,
) -> None:
    parsed = converter.parse(path)
    parts = list(parsed.parts)
    if len(parts) != 2:
        raise ValueError(f"expected two parts, found {len(parts)}")

    expected_voice_ids = {
        str(voice_number)
        for voice_number in range(1, voices_per_hand + 1)
    }

    for parsed_part in parts:
        measures = list(parsed_part.getElementsByClass(stream.Measure))
        if len(measures) != measure_count:
            raise ValueError(
                f"expected {measure_count} measures, found {len(measures)}"
            )

        for parsed_measure in measures:
            # The time signature is written only in measure 1 (R1 design);
            # music21's Measure.timeSignature reads only that measure's own
            # elements, so later measures have None here. Check it where it
            # is written; the per-voice duration sums below prove 4/4 for
            # every other measure.
            if parsed_measure.number == 1:
                if parsed_measure.timeSignature is None:
                    raise ValueError("measure 1 has no 4/4 context")
                if parsed_measure.timeSignature.ratioString != "4/4":
                    raise ValueError("measure 1 is not in 4/4")

            voices = list(
                parsed_measure.getElementsByClass(stream.Voice)
            )
            if voices_per_hand == 1 and not voices:
                # music21's exporter omits <voice> entirely when a measure
                # has a single voice, so there are no Voice streams to
                # check after re-parse; the measure total proves 4/4.
                measure_duration = sum(
                    float(element.duration.quarterLength)
                    for element in parsed_measure.notesAndRests
                )
                if not math.isclose(
                    measure_duration,
                    4.0,
                    abs_tol=1e-9,
                ):
                    raise ValueError(
                        f"measure {parsed_measure.number} "
                        "does not total 4/4"
                    )
                continue

            voice_ids = {str(parsed_voice.id) for parsed_voice in voices}
            if voice_ids != expected_voice_ids:
                raise ValueError(
                    f"measure {parsed_measure.number} does not contain "
                    f"voices 1 through {voices_per_hand}"
                )

            for parsed_voice in voices:
                voice_duration = sum(
                    float(element.duration.quarterLength)
                    for element in parsed_voice.notesAndRests
                )
                if not math.isclose(
                    voice_duration,
                    4.0,
                    abs_tol=1e-9,
                ):
                    raise ValueError(
                        f"measure {parsed_measure.number} voice "
                        f"{parsed_voice.id} does not total 4/4"
                    )

    actual_pitched_notes = _pitched_note_count(parsed)
    expected_pitched_notes = note_count + tie_continuations
    if actual_pitched_notes != expected_pitched_notes:
        raise ValueError(
            "pitched note count mismatch: expected "
            f"{expected_pitched_notes}, found {actual_pitched_notes}"
        )


def _flatten_voices(
    hand_voices: list[list[_ChordUnit]],
) -> list[_ChordUnit]:
    return [
        unit
        for voice_units in hand_voices
        for unit in voice_units
    ]


def _tie_continuation_count(units: list[_ChordUnit]) -> int:
    """Count extra <note> elements the MusicXML writer creates for a unit.

    Two causes: (1) the unit crosses a measure boundary, so it is written
    once per measure; (2) a within-measure segment has a duration that is
    not a single note value (e.g. 2.5 quarters), so music21's exporter
    splits it into tied components — len(Duration.components) predicts
    exactly how many elements that segment becomes.
    """
    continuation_count = 0
    for unit in units:
        first_measure = unit.start_step // STEPS_PER_MEASURE
        last_measure = (unit.end_step - 1) // STEPS_PER_MEASURE
        continuation_count += (
            last_measure - first_measure
        ) * unit.note_count

        cursor = unit.start_step
        while cursor < unit.end_step:
            segment_end = min(
                unit.end_step,
                (cursor // STEPS_PER_MEASURE + 1) * STEPS_PER_MEASURE,
            )
            segment_quarters = (
                segment_end - cursor
            ) / STEPS_PER_QUARTER
            continuation_count += (
                len(duration.Duration(segment_quarters).components) - 1
            ) * unit.note_count
            cursor = segment_end

    return continuation_count


def engrave_draft(
    notes_path: str | Path,
    beat_path: str | Path | None,
    out_dir: str | Path,
    voices_per_hand: int = 3,
) -> EngraveResult:
    """Arrange notes into two polyphonic piano hands and write MusicXML."""

    if type(voices_per_hand) is not int or voices_per_hand < 1:
        raise EngraveError(
            "write_failed",
            "voices_per_hand must be an integer greater than or equal to 1",
        )

    notes_source, transcription = _load_notes(notes_path)
    source_notes = _normalize_source_notes(transcription)

    beat_source: Path | None = None
    beat_result: BeatResult | None = None
    if beat_path is not None:
        beat_source, beat_result = _load_beat(beat_path)

    measured_tempo = (
        None if beat_result is None else float(beat_result.tempo_bpm)
    )
    working_tempo = (
        DEFAULT_TEMPO_BPM if measured_tempo is None else measured_tempo
    )
    quantized, leading_silence = _quantize_notes(
        source_notes,
        working_tempo,
    )

    right_candidates = [item for item in quantized if item.pitch >= 60]
    left_candidates = [item for item in quantized if item.pitch < 60]

    right_units, right_lengthened = _group_chord_units(right_candidates)
    left_units, left_lengthened = _group_chord_units(left_candidates)
    right_hand, right_dropped = _assign_voices(
        right_units,
        voices_per_hand,
    )
    left_hand, left_dropped = _assign_voices(
        left_units,
        voices_per_hand,
    )

    dropped_overlaps = right_dropped + left_dropped
    lengthened_chord_notes = right_lengthened + left_lengthened
    written_units = _flatten_voices(right_hand) + _flatten_voices(left_hand)

    if not written_units:
        raise EngraveError(
            "write_failed",
            "all source notes were removed during arrangement",
        )

    note_count = sum(unit.note_count for unit in written_units)
    chord_count = sum(
        1 for unit in written_units if unit.note_count >= 2
    )
    final_end_step = max(unit.end_step for unit in written_units)
    measure_count = max(
        1,
        math.ceil(final_end_step / STEPS_PER_MEASURE),
    )
    duration_sec = (
        final_end_step
        / STEPS_PER_QUARTER
        * 60.0
        / working_tempo
    )
    tie_continuations = _tie_continuation_count(written_units)

    destination = Path(out_dir).expanduser().resolve()
    job_id = uuid4().hex
    musicxml_path = destination / f"{job_id}.musicxml"
    record_path = destination / f"{job_id}.engrave.json"

    try:
        destination.mkdir(parents=True, exist_ok=True)
        score = _build_score(
            right_hand,
            left_hand,
            measure_count,
            measured_tempo,
        )
        score.write("musicxml", fp=str(musicxml_path))
        _normalize_musicxml_divisions(musicxml_path)
        _verify_written_score(
            musicxml_path,
            measure_count,
            note_count,
            tie_continuations,
            voices_per_hand,
        )
    except Exception as exc:
        try:
            if musicxml_path.exists():
                musicxml_path.unlink()
        except OSError:
            pass
        raise EngraveError(
            "write_failed",
            f"could not write or verify MusicXML: {exc}",
        ) from exc

    result = EngraveResult(
        job_id=job_id,
        source_notes=str(notes_source),
        source_beat=(
            None if beat_source is None else str(beat_source)
        ),
        musicxml_path=str(musicxml_path),
        tempo_bpm=measured_tempo,
        measure_count=measure_count,
        note_count=note_count,
        dropped_overlaps=dropped_overlaps,
        dropped_leading_silence_sec=leading_silence,
        duration_sec=duration_sec,
        created_at=datetime.now(timezone.utc).isoformat(),
        voices_per_hand=voices_per_hand,
        lengthened_chord_notes=lengthened_chord_notes,
        chord_count=chord_count,
        status="ok",
    )

    try:
        result.save(record_path)
    except Exception as exc:
        try:
            if musicxml_path.exists():
                musicxml_path.unlink()
        except OSError:
            pass
        raise EngraveError(
            "write_failed",
            f"could not write engraving record: {exc}",
        ) from exc

    return result


def _default_out_dir() -> Path:
    return Path(__file__).resolve().parents[1] / "transcriptions"


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Arrange a transcription record as a piano MusicXML draft."
    )
    parser.add_argument("notes", help="y2 transcription JSON record")
    parser.add_argument(
        "--beat",
        default=None,
        help="optional y2 beat JSON record",
    )
    parser.add_argument(
        "--out-dir",
        default=str(_default_out_dir()),
        help="output directory (default: youtube-draft/transcriptions)",
    )
    parser.add_argument(
        "--voices-per-hand",
        type=int,
        default=3,
        help="number of independent voices per hand (default: 3)",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)

    try:
        result = engrave_draft(
            args.notes,
            args.beat,
            args.out_dir,
            args.voices_per_hand,
        )
    except EngraveError as exc:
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
