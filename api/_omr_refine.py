# Copy of youtube-draft/youtube_draft/omr_refine.py for the Vercel
# OMR function bundle. Keep in sync with the sidecar original;
# the function cannot import from youtube-draft/ at runtime.
from __future__ import annotations

import copy
import math
import statistics
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from fractions import Fraction
from typing import Iterable


ALL_RULES = frozenset(
    {
        "measure_duration",
        "measure_merge",
        "key_consistency",
        "part_names",
        "parallel_fifths",
        "parallel_octaves",
        "voice_crossing",
        "voice_overlap",
        "spacing",
        "melodic_intervals",
        "range",
        "pitch_candidates",
        # Structure-collapse checks (2026-12-15 Audiveris/Homr comparison):
        # flag only, never auto-fix, whatever the strength.
        "structure_sanity",
        "ghost_part",
        "part_duplication",
        "pickup_merge",
        # Wedge candidates from a secondary engine result (Audiveris);
        # dynamics stay with the primary engine (Homr measured better).
        "hairpin_candidates",
    }
)

VALID_STRENGTHS = {"flag_only", "conservative", "aggressive"}
VALID_PITCH_CONTEXTS = {"key", "harmony", "key_and_harmony", "voice_leading"}
VALID_PART_NAME_MODES = {"off", "clef", "range_and_clef"}

STEP_TO_PC = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
PC_TO_SPELLINGS = {
    0: ("C", "B#"),
    1: ("C#", "Db"),
    2: ("D",),
    3: ("D#", "Eb"),
    4: ("E", "Fb"),
    5: ("F", "E#"),
    6: ("F#", "Gb"),
    7: ("G",),
    8: ("G#", "Ab"),
    9: ("A",),
    10: ("A#", "Bb"),
    11: ("B", "Cb"),
}

# Pitch classes for major keys indexed by MusicXML fifths.
MAJOR_TONICS = {
    -7: 11,  # Cb
    -6: 6,   # Gb
    -5: 1,   # Db
    -4: 8,   # Ab
    -3: 3,   # Eb
    -2: 10,  # Bb
    -1: 5,   # F
    0: 0,    # C
    1: 7,    # G
    2: 2,    # D
    3: 9,    # A
    4: 4,    # E
    5: 11,   # B
    6: 6,    # F#
    7: 1,    # C#
}

SATB_RANGES = {
    "Soprano": (60, 79),  # C4-G5
    "Alto": (55, 74),     # G3-D5
    "Tenor": (48, 67),    # C3-G4
    "Bass": (41, 62),     # F2-D4
}

GENERIC_PART_NAMES = {
    "",
    "voice",
    "voices",
    "part",
    "music",
    "staff",
    "vocal",
    "vocals",
}


@dataclass(frozen=True)
class RefineOptions:
    strength: str = "conservative"
    rules: frozenset[str] = field(default_factory=lambda: ALL_RULES)
    pitch_context: str = "key_and_harmony"
    part_name_mode: str = "range_and_clef"
    # Expected structure, when the caller knows it (e.g. from the source
    # score or a page plan). None means "judge from the output alone".
    expected_measure_count: int | None = None
    expected_part_count: int | None = None
    # Secondary engine MusicXML (Audiveris) used only as a source of
    # hairpin (wedge) candidates. Its notes and dynamics are not merged:
    # measured 2026-12-15, Homr dynamics 33/36 exact with no false
    # positives vs Audiveris 23/36, while wedge starts were Audiveris 18,
    # Homr 0. Running Audiveris itself stays outside the site path
    # (Java runtime, ~75MB installer, ~63s/page, page-level crashes);
    # callers that already have its output pass it here.
    secondary_xml: str | None = None
    secondary_source: str = "Audiveris"


@dataclass
class RefineResult:
    xml: str
    issues: list[dict]
    fixes: list[dict]
    stats: dict


@dataclass
class NoteEvent:
    part_index: int
    measure_index: int
    measure_label: str
    staff: str
    voice: str
    onset: Fraction
    duration: Fraction
    pitch: int | None
    element: ET.Element
    is_rest: bool
    is_chord: bool
    tie_start: bool
    tie_stop: bool
    explicit_accidental: bool
    key_fifths: int
    divisions: int


@dataclass
class MeasureInfo:
    part_index: int
    index: int
    label: str
    element: ET.Element
    start: Fraction
    expected: Fraction
    divisions: int
    beats: int
    beat_type: int
    key_fifths: int
    voice_totals: dict[tuple[str, str], Fraction]
    events: list[NoteEvent]


@dataclass
class PartInfo:
    index: int
    element: ET.Element
    part_id: str
    score_part: ET.Element | None
    measures: list[MeasureInfo]
    events: list[NoteEvent]


def _tag(element: ET.Element) -> str:
    return element.tag.rsplit("}", 1)[-1]


def _children(element: ET.Element, name: str) -> list[ET.Element]:
    return [child for child in element if _tag(child) == name]


def _child(element: ET.Element | None, name: str) -> ET.Element | None:
    if element is None:
        return None
    for child in element:
        if _tag(child) == name:
            return child
    return None


def _descendants(element: ET.Element, name: str) -> Iterable[ET.Element]:
    for descendant in element.iter():
        if _tag(descendant) == name:
            yield descendant


def _text(element: ET.Element | None, default: str = "") -> str:
    if element is None or element.text is None:
        return default
    return element.text.strip()


def _int_text(element: ET.Element | None, default: int) -> int:
    try:
        return int(_text(element))
    except (TypeError, ValueError):
        return default


def _qualified(reference: ET.Element, local_name: str) -> str:
    if reference.tag.startswith("{"):
        namespace = reference.tag[1:].split("}", 1)[0]
        return f"{{{namespace}}}{local_name}"
    return local_name


def _set_child_text(parent: ET.Element, name: str, value: object) -> ET.Element:
    node = _child(parent, name)
    if node is None:
        node = ET.SubElement(parent, _qualified(parent, name))
    node.text = str(value)
    return node


def _measure_label(measure: ET.Element, index: int) -> str:
    return measure.get("number") or str(index + 1)


def _midi_from_note(note: ET.Element) -> int | None:
    pitch = _child(note, "pitch")
    if pitch is None:
        return None
    step = _text(_child(pitch, "step"))
    octave_text = _text(_child(pitch, "octave"))
    if step not in STEP_TO_PC:
        return None
    try:
        octave = int(octave_text)
        alter = int(round(float(_text(_child(pitch, "alter"), "0"))))
    except ValueError:
        return None
    return 12 * (octave + 1) + STEP_TO_PC[step] + alter


def _preferred_spelling(midi: int, fifths: int) -> tuple[str, int, int]:
    pc = midi % 12
    prefer_flats = fifths < 0
    names = PC_TO_SPELLINGS[pc]
    name = names[-1] if prefer_flats and len(names) > 1 else names[0]
    step = name[0]
    accidental = name[1:] if len(name) > 1 else ""
    alter = {"#": 1, "b": -1, "": 0}[accidental]
    octave = (midi - STEP_TO_PC[step] - alter) // 12 - 1
    return step, alter, octave


def _midi_label(midi: int, fifths: int = 0) -> str:
    step, alter, octave = _preferred_spelling(midi, fifths)
    accidental = "#" if alter == 1 else "b" if alter == -1 else ""
    return f"{step}{accidental}{octave}"


def _set_note_midi(note: ET.Element, midi: int, fifths: int) -> None:
    pitch = _child(note, "pitch")
    if pitch is None:
        return
    step, alter, octave = _preferred_spelling(midi, fifths)
    _set_child_text(pitch, "step", step)
    alter_node = _child(pitch, "alter")
    if alter:
        _set_child_text(pitch, "alter", alter)
    elif alter_node is not None:
        pitch.remove(alter_node)
    _set_child_text(pitch, "octave", octave)

    accidental = _child(note, "accidental")
    if accidental is not None:
        if alter == 1:
            accidental.text = "sharp"
        elif alter == -1:
            accidental.text = "flat"
        else:
            note.remove(accidental)


def _major_scale(fifths: int) -> set[int]:
    tonic = MAJOR_TONICS.get(max(-7, min(7, fifths)), 0)
    return {(tonic + interval) % 12 for interval in (0, 2, 4, 5, 7, 9, 11)}


def _issue(
    kind: str,
    severity: str,
    part_index: int,
    measure: str | int | None,
    voice: str | None,
    message: str,
    candidates: list[dict] | None = None,
) -> dict:
    return {
        "kind": kind,
        "severity": severity,
        "part_index": part_index,
        "measure": measure,
        "voice": voice,
        "message": message,
        "candidates": candidates or [],
    }


def _fix(
    kind: str,
    part_index: int,
    measure: str | int | None,
    voice: str | None,
    before: object,
    after: object,
    message: str,
) -> dict:
    return {
        "kind": kind,
        "part_index": part_index,
        "measure": measure,
        "voice": voice,
        "before": before,
        "after": after,
        "message": message,
    }


def _validate_options(options: RefineOptions) -> None:
    if options.strength not in VALID_STRENGTHS:
        raise ValueError(f"invalid strength: {options.strength!r}")
    if options.pitch_context not in VALID_PITCH_CONTEXTS:
        raise ValueError(f"invalid pitch_context: {options.pitch_context!r}")
    if options.part_name_mode not in VALID_PART_NAME_MODES:
        raise ValueError(f"invalid part_name_mode: {options.part_name_mode!r}")
    unknown = set(options.rules) - set(ALL_RULES)
    if unknown:
        raise ValueError(f"unknown rules: {sorted(unknown)!r}")


def _score_parts(root: ET.Element) -> dict[str, ET.Element]:
    result: dict[str, ET.Element] = {}
    part_list = next((node for node in root.iter() if _tag(node) == "part-list"), None)
    if part_list is None:
        return result
    for score_part in _children(part_list, "score-part"):
        part_id = score_part.get("id")
        if part_id:
            result[part_id] = score_part
    return result


def _parse_score(root: ET.Element) -> list[PartInfo]:
    score_part_map = _score_parts(root)
    parts: list[PartInfo] = []
    absolute_part_nodes = [node for node in root if _tag(node) == "part"]

    for part_index, part_node in enumerate(absolute_part_nodes):
        part_id = part_node.get("id", f"P{part_index + 1}")
        divisions = 1
        beats = 4
        beat_type = 4
        fifths = 0
        measure_start = Fraction(0)
        measure_infos: list[MeasureInfo] = []
        part_events: list[NoteEvent] = []

        for measure_index, measure in enumerate(_children(part_node, "measure")):
            attributes = _child(measure, "attributes")
            if attributes is not None:
                divisions = max(1, _int_text(_child(attributes, "divisions"), divisions))
                time_node = _child(attributes, "time")
                if time_node is not None:
                    beats = max(1, _int_text(_child(time_node, "beats"), beats))
                    beat_type = max(1, _int_text(_child(time_node, "beat-type"), beat_type))
                key_node = _child(attributes, "key")
                if key_node is not None:
                    fifths = _int_text(_child(key_node, "fifths"), fifths)

            expected = Fraction(beats * 4 * divisions, beat_type)
            cursor = Fraction(0)
            last_onset_by_stream: dict[tuple[str, str], Fraction] = {}
            voice_intervals: dict[tuple[str, str], list[tuple[Fraction, Fraction]]] = defaultdict(list)
            events: list[NoteEvent] = []
            label = _measure_label(measure, measure_index)

            for item in list(measure):
                kind = _tag(item)
                if kind == "backup":
                    cursor -= Fraction(_int_text(_child(item, "duration"), 0))
                    if cursor < 0:
                        cursor = Fraction(0)
                    continue
                if kind == "forward":
                    duration = Fraction(max(0, _int_text(_child(item, "duration"), 0)))
                    cursor += duration
                    continue
                if kind != "note":
                    continue

                voice = _text(_child(item, "voice"), "1")
                staff = _text(_child(item, "staff"), "1")
                stream = (staff, voice)
                duration = Fraction(max(0, _int_text(_child(item, "duration"), 0)))
                is_chord = _child(item, "chord") is not None
                is_grace = _child(item, "grace") is not None
                if is_chord:
                    onset = last_onset_by_stream.get(stream, cursor)
                else:
                    onset = cursor
                    last_onset_by_stream[stream] = onset

                tie_types = {
                    tie.get("type", "")
                    for tie in _children(item, "tie")
                }
                for notations in _children(item, "notations"):
                    for tied in _children(notations, "tied"):
                        tie_types.add(tied.get("type", ""))

                pitch = _midi_from_note(item)
                event = NoteEvent(
                    part_index=part_index,
                    measure_index=measure_index,
                    measure_label=label,
                    staff=staff,
                    voice=voice,
                    onset=measure_start + onset,
                    duration=duration,
                    pitch=pitch,
                    element=item,
                    is_rest=_child(item, "rest") is not None,
                    is_chord=is_chord,
                    tie_start="start" in tie_types,
                    tie_stop="stop" in tie_types,
                    explicit_accidental=_child(item, "accidental") is not None
                    or _child(_child(item, "pitch"), "alter") is not None,
                    key_fifths=fifths,
                    divisions=divisions,
                )
                events.append(event)
                part_events.append(event)

                if not is_chord and not is_grace and duration > 0:
                    voice_intervals[stream].append((onset, onset + duration))
                    cursor += duration

            voice_totals: dict[tuple[str, str], Fraction] = {}
            for stream, intervals in voice_intervals.items():
                if not intervals:
                    voice_totals[stream] = Fraction(0)
                    continue
                merged: list[list[Fraction]] = []
                for start, end in sorted(intervals):
                    if not merged or start > merged[-1][1]:
                        merged.append([start, end])
                    else:
                        merged[-1][1] = max(merged[-1][1], end)
                voice_totals[stream] = sum((end - start for start, end in merged), Fraction(0))

            info = MeasureInfo(
                part_index=part_index,
                index=measure_index,
                label=label,
                element=measure,
                start=measure_start,
                expected=expected,
                divisions=divisions,
                beats=beats,
                beat_type=beat_type,
                key_fifths=fifths,
                voice_totals=voice_totals,
                events=events,
            )
            measure_infos.append(info)
            measure_start += expected

        parts.append(
            PartInfo(
                index=part_index,
                element=part_node,
                part_id=part_id,
                score_part=score_part_map.get(part_id),
                measures=measure_infos,
                events=part_events,
            )
        )
    return parts


def _duration_state(measure: MeasureInfo) -> tuple[bool, bool, Fraction]:
    if not measure.voice_totals:
        return False, True, Fraction(0)
    maximum = max(measure.voice_totals.values(), default=Fraction(0))
    exact = all(total == measure.expected for total in measure.voice_totals.values())
    short = maximum < measure.expected
    return exact, short, maximum


def _check_durations(
    parts: list[PartInfo],
    rules: frozenset[str],
    issues: list[dict],
) -> tuple[int, dict[int, set[int]]]:
    violations = 0
    merge_candidates: dict[int, set[int]] = defaultdict(set)

    for part in parts:
        measures = part.measures
        for index, measure in enumerate(measures):
            exact, short, maximum = _duration_state(measure)
            first_pickup = index == 0 and short and maximum > 0

            if "measure_duration" in rules and not exact and not first_pickup:
                violations += 1
                details = ", ".join(
                    f"staff {staff}/voice {voice}: {float(total):g}"
                    for (staff, voice), total in sorted(measure.voice_totals.items())
                )
                issues.append(
                    _issue(
                        "measure_duration",
                        "warn",
                        part.index,
                        measure.label,
                        None,
                        (
                            f"마디 음가 합이 기대값 {float(measure.expected):g}과 다릅니다"
                            + (f" ({details})." if details else ".")
                        ),
                    )
                )

        if "measure_merge" not in rules:
            continue

        for index in range(len(measures) - 1):
            first = measures[index]
            second = measures[index + 1]
            _, first_short, first_max = _duration_state(first)
            _, second_short, second_max = _duration_state(second)
            if (
                first_short
                and second_short
                and first_max > 0
                and second_max > 0
                and first.expected == second.expected
                and first_max + second_max == first.expected
            ):
                merge_candidates[part.index].add(index)
                issues.append(
                    _issue(
                        "measure_merge",
                        "warn",
                        part.index,
                        first.label,
                        None,
                        f"마디 {first.label}와 {second.label}를 합치면 박자 길이와 일치합니다.",
                    )
                )

    return violations, merge_candidates


def _remove_initial_attributes(measure: ET.Element) -> list[ET.Element]:
    movable: list[ET.Element] = []
    for child in list(measure):
        kind = _tag(child)
        if kind in {"print", "barline"}:
            continue
        if kind == "attributes":
            # Preserve mid-score semantic changes, but omit repeated layout state.
            has_change = any(
                _child(child, name) is not None
                for name in ("divisions", "key", "time", "transpose")
            )
            if has_change:
                movable.append(copy.deepcopy(child))
            continue
        movable.append(copy.deepcopy(child))
    return movable


def _merge_measures(
    root: ET.Element,
    parts: list[PartInfo],
    candidates: dict[int, set[int]],
    fixes: list[dict],
) -> bool:
    if not parts:
        return False
    common = set.intersection(
        *(set(candidates.get(part.index, set())) for part in parts)
    )
    if not common:
        return False

    # Non-overlapping pairs only; process backwards so indices remain valid.
    selected: list[int] = []
    occupied: set[int] = set()
    for index in sorted(common):
        if index not in occupied and index + 1 not in occupied:
            selected.append(index)
            occupied.update({index, index + 1})

    changed = False
    for index in reversed(selected):
        labels: list[tuple[int, str, str]] = []
        for part in parts:
            measures = _children(part.element, "measure")
            if index + 1 >= len(measures):
                break
            first, second = measures[index], measures[index + 1]
            before = f"{_measure_label(first, index)}+{_measure_label(second, index + 1)}"
            for node in _remove_initial_attributes(second):
                first.append(node)
            part.element.remove(second)
            labels.append((part.index, before, _measure_label(first, index)))
        else:
            changed = True
            for part_index, before, after in labels:
                fixes.append(
                    _fix(
                        "measure_merge",
                        part_index,
                        after,
                        None,
                        before,
                        after,
                        "모든 파트에서 동시에 성립한 분할 마디를 병합했습니다.",
                    )
                )
    return changed


def _key_nodes(part: PartInfo) -> list[tuple[MeasureInfo, ET.Element, int]]:
    result: list[tuple[MeasureInfo, ET.Element, int]] = []
    current = 0
    for measure in part.measures:
        attributes = _child(measure.element, "attributes")
        key = _child(attributes, "key")
        if key is not None:
            fifths = _child(key, "fifths")
            if fifths is not None:
                current = _int_text(fifths, current)
                result.append((measure, fifths, current))
    return result


def _check_keys(
    parts: list[PartInfo],
    options: RefineOptions,
    issues: list[dict],
    fixes: list[dict],
) -> None:
    if "key_consistency" not in options.rules:
        return

    declarations: list[tuple[PartInfo, MeasureInfo, ET.Element, int]] = []
    for part in parts:
        for measure, node, value in _key_nodes(part):
            declarations.append((part, measure, node, value))
    if not declarations:
        return

    counts = Counter(value for _, _, _, value in declarations)
    baseline, frequency = counts.most_common(1)[0]
    if list(counts.values()).count(frequency) > 1:
        issues.append(
            _issue(
                "key_consistency",
                "warn",
                -1,
                None,
                None,
                "조표 최빈값이 동률이어서 기준 조표를 확정할 수 없습니다.",
            )
        )
        return

    for part, measure, node, value in declarations:
        if value == baseline:
            continue
        later_values = [
            other_value
            for other_part, other_measure, _, other_value in declarations
            if other_part.index == part.index and other_measure.index > measure.index
        ]
        first_only = (
            measure.index == 0
            and bool(later_values)
            and all(other == baseline for other in later_values)
        )
        issues.append(
            _issue(
                "key_consistency",
                "warn",
                part.index,
                measure.label,
                None,
                f"조표 {value}가 기준 조표 {baseline}와 다릅니다.",
            )
        )
        if first_only and options.strength != "flag_only":
            node.text = str(baseline)
            fixes.append(
                _fix(
                    "key_consistency",
                    part.index,
                    measure.label,
                    None,
                    value,
                    baseline,
                    "첫 마디만 다른 조표를 이후의 일관된 조표로 수정했습니다.",
                )
            )


def _part_clefs(part: PartInfo) -> dict[str, str]:
    clefs: dict[str, str] = {}
    for measure in part.measures:
        attributes = _child(measure.element, "attributes")
        if attributes is None:
            continue
        for clef in _children(attributes, "clef"):
            number = clef.get("number", "1")
            sign = _text(_child(clef, "sign")).upper()
            if sign:
                clefs[number] = sign
    return clefs


def _staff_count(part: PartInfo) -> int:
    count = 1
    for measure in part.measures:
        attributes = _child(measure.element, "attributes")
        count = max(count, _int_text(_child(attributes, "staves"), 1))
    for event in part.events:
        try:
            count = max(count, int(event.staff))
        except ValueError:
            pass
    return count


def _stream_pitches(part: PartInfo) -> dict[tuple[str, str], list[int]]:
    result: dict[tuple[str, str], list[int]] = defaultdict(list)
    for event in part.events:
        if event.pitch is not None and not event.tie_stop:
            result[(event.staff, event.voice)].append(event.pitch)
    return result


def _infer_part_name(part: PartInfo, mode: str) -> tuple[str | None, str]:
    staves = _staff_count(part)
    clefs = _part_clefs(part)
    streams = _stream_pitches(part)
    voices_by_staff: dict[str, set[str]] = defaultdict(set)
    for staff, voice in streams:
        voices_by_staff[staff].add(voice)

    if staves >= 2:
        distinct_clefs = set(clefs.values())
        if mode == "clef":
            if "G" in distinct_clefs and "F" in distinct_clefs:
                return "Piano", "두 오선과 높은·낮은음자리표가 확인되었습니다."
        else:
            if len(streams) >= 2:
                return "Piano", "두 오선과 복수 음역이 확인되었습니다."
        return None, ""

    staff = next(iter(voices_by_staff), "1")
    voices = voices_by_staff.get(staff, set())
    sign = clefs.get(staff) or clefs.get("1", "")

    if len(voices) >= 2:
        if sign == "G":
            return "Soprano/Alto", "높은음자리표의 두 보이스가 확인되었습니다."
        if sign == "F":
            return "Tenor/Bass", "낮은음자리표의 두 보이스가 확인되었습니다."
        return None, ""

    pitches = [pitch for values in streams.values() for pitch in values]
    if mode != "range_and_clef" or len(pitches) < 3:
        return None, ""

    median = float(statistics.median(pitches))
    candidates: list[tuple[float, str]] = []
    for role, (low, high) in SATB_RANGES.items():
        center = (low + high) / 2
        coverage = sum(low <= pitch <= high for pitch in pitches) / len(pitches)
        clef_ok = (
            not sign
            or (sign == "G" and role in {"Soprano", "Alto"})
            or (sign == "F" and role in {"Tenor", "Bass"})
        )
        if coverage >= 0.9 and clef_ok:
            candidates.append((abs(median - center), role))
    candidates.sort()

    if not candidates:
        return None, ""
    if len(candidates) > 1 and candidates[1][0] - candidates[0][0] < 3:
        return None, ""
    return candidates[0][1], "음역 중앙값과 음자리표가 해당 성부에 높은 확신으로 부합합니다."


def _apply_part_names(
    parts: list[PartInfo],
    options: RefineOptions,
    issues: list[dict],
    fixes: list[dict],
) -> None:
    if "part_names" not in options.rules or options.part_name_mode == "off":
        return

    for part in parts:
        if part.score_part is None:
            continue
        name_node = _child(part.score_part, "part-name")
        old_name = _text(name_node)
        if old_name.strip().lower() not in GENERIC_PART_NAMES:
            continue

        inferred, reason = _infer_part_name(part, options.part_name_mode)
        if inferred is None:
            issues.append(
                _issue(
                    "part_names",
                    "info",
                    part.index,
                    None,
                    None,
                    "파트명을 확신 있게 추정할 근거가 부족하여 원래 값을 유지했습니다.",
                )
            )
            continue

        issues.append(
            _issue(
                "part_names",
                "info",
                part.index,
                None,
                None,
                f"파트명 후보: {inferred}. {reason}",
            )
        )
        if options.strength != "flag_only":
            if name_node is None:
                name_node = ET.SubElement(
                    part.score_part, _qualified(part.score_part, "part-name")
                )
            name_node.text = inferred
            fixes.append(
                _fix(
                    "part_names",
                    part.index,
                    None,
                    None,
                    old_name,
                    inferred,
                    reason,
                )
            )


def _representative_streams(
    parts: list[PartInfo],
) -> dict[tuple[int, str, str], list[NoteEvent]]:
    grouped: dict[tuple[int, str, str], dict[Fraction, list[NoteEvent]]] = defaultdict(
        lambda: defaultdict(list)
    )
    for part in parts:
        for event in part.events:
            if event.pitch is not None and not event.tie_stop:
                grouped[(part.index, event.staff, event.voice)][event.onset].append(event)

    result: dict[tuple[int, str, str], list[NoteEvent]] = {}
    for stream, by_onset in grouped.items():
        events: list[NoteEvent] = []
        for onset in sorted(by_onset):
            chord = by_onset[onset]
            # A stable representative for a chord: outer note nearest the stream median.
            all_pitches = [e.pitch for group in by_onset.values() for e in group if e.pitch is not None]
            stream_median = statistics.median(all_pitches)
            representative = min(
                chord,
                key=lambda event: (
                    abs((event.pitch or 0) - stream_median),
                    -(event.pitch or 0),
                ),
            )
            events.append(representative)
        result[stream] = events
    return result


def _role_order(
    streams: dict[tuple[int, str, str], list[NoteEvent]],
) -> list[tuple[int, str, str]]:
    medians: list[tuple[float, tuple[int, str, str]]] = []
    for stream, events in streams.items():
        pitches = [event.pitch for event in events if event.pitch is not None]
        if pitches:
            medians.append((float(statistics.median(pitches)), stream))
    medians.sort(key=lambda item: (-item[0], item[1]))
    return [stream for _, stream in medians]


def _event_at(
    events: list[NoteEvent],
    time: Fraction,
) -> NoteEvent | None:
    sounding = [
        event
        for event in events
        if event.pitch is not None
        and event.onset <= time < event.onset + max(event.duration, Fraction(1, 1000000))
    ]
    if not sounding:
        return None
    return sounding[-1]


def _append_pair_issue(
    issues: list[dict],
    kind: str,
    event: NoteEvent,
    other: NoteEvent,
    message: str,
) -> None:
    issues.append(
        _issue(
            kind,
            "warn",
            event.part_index,
            event.measure_label,
            event.voice,
            message
            + f" (상대: part {other.part_index}, staff {other.staff}, voice {other.voice})",
        )
    )


def _check_voice_leading(
    parts: list[PartInfo],
    rules: frozenset[str],
    issues: list[dict],
) -> int:
    streams = _representative_streams(parts)
    ordered = _role_order(streams)
    violations = 0

    if "range" in rules:
        role_names = ("Soprano", "Alto", "Tenor", "Bass")
        for position, stream in enumerate(ordered[:4]):
            role = role_names[position]
            low, high = SATB_RANGES[role]
            for event in streams[stream]:
                if event.pitch is not None and not low <= event.pitch <= high:
                    violations += 1
                    issues.append(
                        _issue(
                            "range",
                            "warn",
                            event.part_index,
                            event.measure_label,
                            event.voice,
                            f"{_midi_label(event.pitch, event.key_fifths)}가 추정 {role} 음역을 벗어납니다.",
                        )
                    )

    if "melodic_intervals" in rules:
        for stream, events in streams.items():
            previous: NoteEvent | None = None
            for event in events:
                if previous is not None and previous.pitch is not None and event.pitch is not None:
                    interval = abs(event.pitch - previous.pitch)
                    pitch_class_interval = interval % 12
                    forbidden = (
                        interval > 12
                        or interval in {10, 11, 12}
                        or pitch_class_interval in {6, 8}
                    )
                    if forbidden:
                        violations += 1
                        issues.append(
                            _issue(
                                "melodic_intervals",
                                "warn",
                                event.part_index,
                                event.measure_label,
                                event.voice,
                                f"선율 도약이 {interval}반음으로 R20 제한에 걸립니다.",
                            )
                        )
                previous = event

    times = sorted(
        {
            event.onset
            for events in streams.values()
            for event in events
            if event.pitch is not None
        }
    )

    for upper_index in range(len(ordered)):
        for lower_index in range(upper_index + 1, len(ordered)):
            upper_stream = ordered[upper_index]
            lower_stream = ordered[lower_index]
            upper_events = streams[upper_stream]
            lower_events = streams[lower_stream]
            common: list[tuple[Fraction, NoteEvent, NoteEvent]] = []

            for time in times:
                upper = _event_at(upper_events, time)
                lower = _event_at(lower_events, time)
                if upper is not None and lower is not None:
                    common.append((time, upper, lower))

            previous: tuple[Fraction, NoteEvent, NoteEvent] | None = None
            seen_states: set[tuple[Fraction, int, int]] = set()
            for time, upper, lower in common:
                assert upper.pitch is not None and lower.pitch is not None
                state = (time, upper.pitch, lower.pitch)
                if state in seen_states:
                    continue
                seen_states.add(state)

                if "voice_crossing" in rules and upper.pitch < lower.pitch:
                    violations += 1
                    _append_pair_issue(
                        issues,
                        "voice_crossing",
                        upper,
                        lower,
                        "상위 성부가 하위 성부보다 낮아 R16 성부 교차가 발생합니다.",
                    )

                adjacent = lower_index == upper_index + 1
                if (
                    "spacing" in rules
                    and adjacent
                    and upper_index < 2
                    and upper.pitch - lower.pitch > 12
                ):
                    violations += 1
                    _append_pair_issue(
                        issues,
                        "spacing",
                        upper,
                        lower,
                        "인접 상성부 간격이 한 옥타브를 넘어 R18에 걸립니다.",
                    )

                if previous is not None:
                    _, prev_upper, prev_lower = previous
                    assert prev_upper.pitch is not None and prev_lower.pitch is not None
                    upper_motion = upper.pitch - prev_upper.pitch
                    lower_motion = lower.pitch - prev_lower.pitch
                    similar = (
                        upper_motion != 0
                        and lower_motion != 0
                        and (upper_motion > 0) == (lower_motion > 0)
                    )
                    old_interval = abs(prev_upper.pitch - prev_lower.pitch) % 12
                    new_interval = abs(upper.pitch - lower.pitch) % 12

                    if (
                        "parallel_fifths" in rules
                        and similar
                        and old_interval == 7
                        and new_interval == 7
                    ):
                        violations += 1
                        _append_pair_issue(
                            issues,
                            "parallel_fifths",
                            upper,
                            lower,
                            "두 성부가 같은 방향으로 움직이며 병행 완전5도(R1)를 만듭니다.",
                        )

                    if (
                        "parallel_octaves" in rules
                        and similar
                        and old_interval == 0
                        and new_interval == 0
                    ):
                        violations += 1
                        _append_pair_issue(
                            issues,
                            "parallel_octaves",
                            upper,
                            lower,
                            "두 성부가 같은 방향으로 움직이며 병행 완전8도/유니슨(R2)을 만듭니다.",
                        )

                    if "voice_overlap" in rules and adjacent:
                        overlap = (
                            upper.pitch < prev_lower.pitch
                            or lower.pitch > prev_upper.pitch
                        )
                        if overlap:
                            violations += 1
                            _append_pair_issue(
                                issues,
                                "voice_overlap",
                                upper,
                                lower,
                                "현재 성부가 직전 상대 성부의 위치를 넘어 R17 성부 겹침이 발생합니다.",
                            )

                previous = (time, upper, lower)

    return violations


def _nearest_scale_candidates(midi: int, scale: set[int]) -> set[int]:
    candidates: set[int] = set()
    best_distance = math.inf
    for candidate in range(midi - 3, midi + 4):
        if candidate % 12 not in scale or candidate == midi:
            continue
        distance = abs(candidate - midi)
        if distance < best_distance:
            candidates = {candidate}
            best_distance = distance
        elif distance == best_distance:
            candidates.add(candidate)
    return candidates


def _harmony_candidates(
    event: NoteEvent,
    all_events: list[NoteEvent],
    scale: set[int],
) -> set[int]:
    sounding = [
        other.pitch
        for other in all_events
        if other is not event
        and other.pitch is not None
        and other.onset <= event.onset < other.onset + other.duration
        and (other.part_index, other.staff, other.voice)
        != (event.part_index, event.staff, event.voice)
    ]
    result: set[int] = set()
    for candidate in range(event.pitch - 3, event.pitch + 4):  # type: ignore[operator]
        if candidate % 12 not in scale or candidate == event.pitch:
            continue
        if any(abs(candidate - pitch) % 12 in {0, 3, 4, 7, 8, 9} for pitch in sounding):
            result.add(candidate)
    return result


def _voice_leading_candidates(
    event: NoteEvent,
    stream_events: list[NoteEvent],
    scale: set[int],
) -> set[int]:
    try:
        index = stream_events.index(event)
    except ValueError:
        return set()
    previous = next(
        (
            item.pitch
            for item in reversed(stream_events[:index])
            if item.pitch is not None
        ),
        None,
    )
    following = next(
        (
            item.pitch
            for item in stream_events[index + 1 :]
            if item.pitch is not None
        ),
        None,
    )
    result: set[int] = set()
    assert event.pitch is not None
    for candidate in range(event.pitch - 3, event.pitch + 4):
        if candidate == event.pitch or candidate % 12 not in scale:
            continue
        if previous is not None and abs(candidate - previous) > 2:
            continue
        if following is not None and abs(following - candidate) > 2:
            continue
        result.add(candidate)
    return result


def _pitch_candidate_set(
    event: NoteEvent,
    context: str,
    all_events: list[NoteEvent],
    stream_events: list[NoteEvent],
) -> set[int]:
    assert event.pitch is not None
    scale = _major_scale(event.key_fifths)
    key_set = _nearest_scale_candidates(event.pitch, scale)
    harmony_set = _harmony_candidates(event, all_events, scale)
    leading_set = _voice_leading_candidates(event, stream_events, scale)

    if context == "key":
        return key_set
    if context == "harmony":
        return harmony_set or key_set
    if context == "voice_leading":
        return leading_set or key_set

    evidence = [candidate_set for candidate_set in (key_set, harmony_set) if candidate_set]
    if not evidence:
        return set()
    intersection = set.intersection(*evidence)
    return intersection or set.union(*evidence)


def _looks_like_accidental_omr_error(event: NoteEvent, candidate: int) -> bool:
    if event.pitch is None:
        return False
    distance = abs(candidate - event.pitch)
    return distance == 1 and event.explicit_accidental


def _check_pitch_candidates(
    parts: list[PartInfo],
    options: RefineOptions,
    issues: list[dict],
    fixes: list[dict],
) -> None:
    if "pitch_candidates" not in options.rules:
        return

    all_events = [
        event
        for part in parts
        for event in part.events
        if event.pitch is not None
    ]
    streams: dict[tuple[int, str, str], list[NoteEvent]] = defaultdict(list)
    for event in all_events:
        streams[(event.part_index, event.staff, event.voice)].append(event)
    for events in streams.values():
        events.sort(key=lambda event: (event.onset, event.is_chord))

    for event in all_events:
        assert event.pitch is not None
        scale = _major_scale(event.key_fifths)
        if event.pitch % 12 in scale:
            continue

        stream = streams[(event.part_index, event.staff, event.voice)]
        candidates = sorted(
            _pitch_candidate_set(
                event,
                options.pitch_context,
                all_events,
                stream,
            ),
            key=lambda candidate: (abs(candidate - event.pitch), candidate),
        )
        candidate_dicts = [
            {
                "midi": candidate,
                "label": _midi_label(candidate, event.key_fifths),
            }
            for candidate in candidates
        ]
        issues.append(
            _issue(
                "pitch_candidates",
                "warn",
                event.part_index,
                event.measure_label,
                event.voice,
                f"조표 음계 밖 음 {_midi_label(event.pitch, event.key_fifths)}의 보정 후보입니다.",
                candidate_dicts,
            )
        )

        if (
            options.strength == "aggressive"
            and len(candidates) == 1
            and _looks_like_accidental_omr_error(event, candidates[0])
        ):
            before = _midi_label(event.pitch, event.key_fifths)
            after_midi = candidates[0]
            after = _midi_label(after_midi, event.key_fifths)
            _set_note_midi(event.element, after_midi, event.key_fifths)
            fixes.append(
                _fix(
                    "pitch_candidates",
                    event.part_index,
                    event.measure_label,
                    event.voice,
                    before,
                    after,
                    "단일 후보로 수렴한 임시표 오인식 가능 음을 수정했습니다.",
                )
            )
            event.pitch = after_midi


def _pitched_count(part: PartInfo) -> int:
    return sum(1 for event in part.events if event.pitch is not None)


def _check_structure(
    parts: list[PartInfo],
    options: RefineOptions,
    issues: list[dict],
) -> None:
    """Flag structure collapse; never auto-fix (conservative principle).

    Cases from the 2026-12-15 Audiveris/Homr comparison: Homr merged
    11 measures into 7 on the a-cappella-to-piano entry page, Audiveris
    fragmented one page into 5 parts with two ghost parts (1-2 notes)
    and merged the pickup measure so numbering shifted by one.
    """
    rules = options.rules
    if not parts:
        return
    measure_counts = [len(part.measures) for part in parts]

    if "structure_sanity" in rules:
        if len(set(measure_counts)) > 1:
            issues.append(
                _issue(
                    "structure_sanity",
                    "warn",
                    -1,
                    None,
                    None,
                    "파트별 마디 수가 서로 다릅니다: "
                    + ", ".join(
                        f"part {part.index} {count}마디"
                        for part, count in zip(parts, measure_counts)
                    )
                    + ". 마디 병합·누락 가능성을 원본과 대조하세요.",
                )
            )
        if (
            options.expected_measure_count is not None
            and max(measure_counts, default=0) != options.expected_measure_count
        ):
            issues.append(
                _issue(
                    "structure_sanity",
                    "warn",
                    -1,
                    None,
                    None,
                    f"마디 수 {max(measure_counts, default=0)}가 기대값 "
                    f"{options.expected_measure_count}와 다릅니다. "
                    "구조 붕괴(마디 병합) 가능성을 확인하고 재처리·폴백을 검토하세요.",
                )
            )
        if (
            options.expected_part_count is not None
            and len(parts) != options.expected_part_count
        ):
            issues.append(
                _issue(
                    "structure_sanity",
                    "warn",
                    -1,
                    None,
                    None,
                    f"파트 수 {len(parts)}가 기대값 {options.expected_part_count}와 "
                    "다릅니다. 파트 파편화·병합 가능성을 원본과 대조하세요.",
                )
            )
        # Same measure index carrying different time signatures across
        # parts means systems were stitched together wrongly.
        for index in range(max(measure_counts, default=0)):
            signatures = {
                (part.measures[index].beats, part.measures[index].beat_type)
                for part in parts
                if index < len(part.measures)
            }
            if len(signatures) > 1:
                label = next(
                    part.measures[index].label
                    for part in parts
                    if index < len(part.measures)
                )
                issues.append(
                    _issue(
                        "structure_sanity",
                        "warn",
                        -1,
                        label,
                        None,
                        "같은 마디에서 파트별 박자표가 서로 다릅니다: "
                        + ", ".join(f"{b}/{t}" for b, t in sorted(signatures))
                        + ".",
                    )
                )

    if "ghost_part" in rules and len(parts) >= 2:
        counts = [_pitched_count(part) for part in parts]
        substantial = max(counts, default=0)
        for part, count in zip(parts, counts):
            # 1-3 pitched notes beside substantial parts is a fragment
            # (Audiveris page 1). Zero-note parts are left alone: a tacet
            # part (e.g. choir resting through a solo) is legitimate,
            # and a 5-note solo part in the golden sample stays clean.
            if 1 <= count <= 3 and substantial >= 20 and len(part.measures) >= 4:
                issues.append(
                    _issue(
                        "ghost_part",
                        "warn",
                        part.index,
                        None,
                        None,
                        f"파트에 음이 {count}개뿐입니다. 인식 파편(유령 파트)일 "
                        "가능성이 있으니 원본 편성과 대조하세요.",
                    )
                )

    if "pickup_merge" in rules:
        for part in parts:
            if not part.measures:
                continue
            first = part.measures[0]
            _, _, maximum = _duration_state(first)
            if maximum > first.expected:
                issues.append(
                    _issue(
                        "pickup_merge",
                        "warn",
                        part.index,
                        first.label,
                        None,
                        "첫 마디 음가 합이 박자를 넘습니다. 못갖춘마디가 다음 "
                        "마디와 합쳐져 이후 마디 번호가 밀렸을 수 있습니다.",
                    )
                )


def _onset_signature(part: PartInfo) -> Counter:
    """(measure, onset, pitch, duration) multiset in quarter-note units."""
    signature: Counter = Counter()
    for event in part.events:
        if event.pitch is None or event.tie_stop or event.measure_index >= len(part.measures):
            continue
        measure = part.measures[event.measure_index]
        relative = (event.onset - measure.start) / event.divisions
        signature[
            (event.measure_index, relative, event.pitch, event.duration / event.divisions)
        ] += 1
    return signature


def _check_part_duplication(
    parts: list[PartInfo],
    rules: frozenset[str],
    issues: list[dict],
) -> None:
    """Flag one part's notes copied verbatim into another part.

    Onset-aligned exact matches only. Legitimate piano doubling of the
    choir measured 0.17 of the choir part on the verified transcription
    and 0.0 on the golden sample, so a 0.6 share with at least 12 notes
    stays clear of normal doubling while catching copy duplication.
    """
    if "part_duplication" not in rules or len(parts) < 2:
        return
    signatures = [_onset_signature(part) for part in parts]
    totals = [sum(signature.values()) for signature in signatures]
    for source in range(len(parts)):
        if totals[source] < 12:
            continue
        for target in range(len(parts)):
            if target == source or totals[target] < totals[source]:
                continue
            overlap = sum((signatures[source] & signatures[target]).values())
            share = overlap / totals[source]
            if share >= 0.6:
                issues.append(
                    _issue(
                        "part_duplication",
                        "warn",
                        target,
                        None,
                        None,
                        f"part {source}의 음 {overlap}/{totals[source]}개"
                        f"({share:.0%})가 같은 마디·같은 위치·같은 음높이로 "
                        f"part {target}에 중복돼 있습니다. 파트 간 복사 중복을 "
                        "원본과 대조하세요.",
                    )
                )


def _wedge_starts(root: ET.Element) -> list[tuple[int, str, str]]:
    """(part_index, measure_label, wedge_type) for crescendo/diminuendo."""
    result: list[tuple[int, str, str]] = []
    for part_index, part_node in enumerate(
        node for node in root if _tag(node) == "part"
    ):
        for measure_index, measure in enumerate(_children(part_node, "measure")):
            label = _measure_label(measure, measure_index)
            for direction in _children(measure, "direction"):
                for direction_type in _children(direction, "direction-type"):
                    for wedge in _children(direction_type, "wedge"):
                        wedge_type = wedge.get("type", "")
                        if wedge_type in {"crescendo", "diminuendo"}:
                            result.append((part_index, label, wedge_type))
    return result


def _check_hairpin_candidates(
    root: ET.Element,
    parts: list[PartInfo],
    options: RefineOptions,
    issues: list[dict],
) -> None:
    """Surface secondary-engine wedge starts as review candidates.

    Candidates only: nothing is written into the score, and dynamics
    from the secondary engine are ignored (Homr measured more exact).
    """
    if "hairpin_candidates" not in options.rules or not options.secondary_xml:
        return
    try:
        secondary_root = ET.fromstring(options.secondary_xml)
    except ET.ParseError:
        issues.append(
            _issue(
                "hairpin_candidates",
                "warn",
                -1,
                None,
                None,
                f"{options.secondary_source} 결과를 읽을 수 없어 헤어핀 후보를 "
                "가져오지 못했습니다.",
            )
        )
        return

    existing = set(_wedge_starts(root))
    secondary_part_count = sum(1 for node in secondary_root if _tag(node) == "part")
    mapping_note = (
        ""
        if secondary_part_count == len(parts)
        else " 파트 수가 달라 파트 대응은 순서 기준 추정입니다."
    )
    seen: set[tuple[int, str, str]] = set()
    for part_index, label, wedge_type in _wedge_starts(secondary_root):
        key = (part_index, label, wedge_type)
        if key in existing or key in seen:
            continue
        seen.add(key)
        korean = "크레셴도" if wedge_type == "crescendo" else "디미누엔도"
        issues.append(
            _issue(
                "hairpin_candidates",
                "info",
                part_index if part_index < len(parts) else -1,
                label,
                None,
                f"{options.secondary_source}가 {label}마디에서 {korean} 헤어핀 "
                "시작을 읽었습니다. 원본과 대조해 확정하세요." + mapping_note,
                candidates=[
                    {
                        "label": f"{wedge_type} ({options.secondary_source})",
                        "wedge_type": wedge_type,
                        "source": options.secondary_source,
                        "part_index": part_index,
                        "measure": label,
                    }
                ],
            )
        )


def _serialize(root: ET.Element, original: str) -> str:
    if root.tag.startswith("{"):
        namespace = root.tag[1:].split("}", 1)[0]
        try:
            ET.register_namespace("", namespace)
        except ValueError:
            pass
    declaration = original.lstrip().startswith("<?xml")
    return ET.tostring(
        root,
        encoding="unicode",
        xml_declaration=False,
        short_empty_elements=True,
    ) if not declaration else (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        + ET.tostring(
            root,
            encoding="unicode",
            xml_declaration=False,
            short_empty_elements=True,
        )
    )


def refine_musicxml(
    xml_text: str,
    options: RefineOptions | None = None,
) -> RefineResult:
    """Inspect and optionally refine a MusicXML score without mutating the input."""
    if not isinstance(xml_text, str):
        raise TypeError("xml_text must be str")
    selected = options or RefineOptions()
    _validate_options(selected)

    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError as exc:
        raise ValueError(f"invalid MusicXML: {exc}") from exc

    root = copy.deepcopy(root)
    issues: list[dict] = []
    fixes: list[dict] = []

    parts = _parse_score(root)
    duration_violations, merge_candidates = _check_durations(
        parts, selected.rules, issues
    )

    if (
        selected.strength == "aggressive"
        and "measure_merge" in selected.rules
        and _merge_measures(root, parts, merge_candidates, fixes)
    ):
        parts = _parse_score(root)

    _check_keys(parts, selected, issues, fixes)
    # Key edits can affect candidate analysis.
    parts = _parse_score(root)

    _apply_part_names(parts, selected, issues, fixes)
    voice_leading_violations = _check_voice_leading(
        parts, selected.rules, issues
    )
    _check_pitch_candidates(parts, selected, issues, fixes)
    # Structure and hairpin checks only flag; they never edit the score.
    _check_structure(parts, selected, issues)
    _check_part_duplication(parts, selected.rules, issues)
    _check_hairpin_candidates(root, parts, selected, issues)

    issues_by_kind = dict(sorted(Counter(item["kind"] for item in issues).items()))
    stats = {
        "part_count": len(parts),
        "measure_count": max((len(part.measures) for part in parts), default=0),
        "note_count": sum(
            1
            for part in parts
            for event in part.events
            if not event.is_rest
        ),
        "duration_violations": duration_violations,
        "voice_leading_violations": voice_leading_violations,
        "issues_by_kind": issues_by_kind,
    }

    if selected.strength == "flag_only":
        output_xml = xml_text
        fixes = []
    else:
        output_xml = _serialize(root, xml_text)

    return RefineResult(
        xml=output_xml,
        issues=issues,
        fixes=fixes,
        stats=stats,
    )
