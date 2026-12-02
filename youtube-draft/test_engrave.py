"""Tests for the y3 two-hand MusicXML engraving stage."""

from __future__ import annotations

from datetime import datetime, timezone
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET

from music21 import chord, converter, stream

from youtube_draft.beat import BeatResult
from youtube_draft.engrave import (
    EngraveError,
    EngraveResult,
    engrave_draft,
    main,
)
from youtube_draft.transcribe import TranscriptionResult


NOW = datetime.now(timezone.utc).isoformat()


class EngraveTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary_directory = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary_directory.name)
        self.notes_path = self.root / "notes.json"
        self.beat_path = self.root / "beat.json"
        self.output_directory = self.root / "output"

    def tearDown(self) -> None:
        self.temporary_directory.cleanup()

    def _write_notes(
        self,
        notes: list[dict[str, int | float]],
    ) -> Path:
        pitches = [int(item["pitch"]) for item in notes]
        result = TranscriptionResult(
            job_id="notes-job",
            source_wav=str(self.root / "source.wav"),
            midi_path=str(self.root / "source.mid"),
            duration_sec=max(
                (float(item["end"]) for item in notes),
                default=0.0,
            ),
            sample_rate=44100,
            note_count=len(notes),
            pitch_min=min(pitches) if pitches else None,
            pitch_max=max(pitches) if pitches else None,
            notes=notes,
            warning=None if notes else "no notes detected",
            created_at=NOW,
            status="ok",
        )
        result.save(self.notes_path)
        return self.notes_path

    def _write_beat(self, tempo_bpm: float = 120.0) -> Path:
        result = BeatResult(
            job_id="beat-job",
            source_wav=str(self.root / "source.wav"),
            tempo_bpm=tempo_bpm,
            beat_count=4,
            beat_times=[0.0, 0.5, 1.0, 1.5],
            duration_sec=2.0,
            created_at=NOW,
            status="ok",
        )
        result.save(self.beat_path)
        return self.beat_path

    @staticmethod
    def _basic_notes() -> list[dict[str, int | float]]:
        return [
            {"pitch": 64, "start": 1.0, "end": 1.5, "velocity": 90},
            {"pitch": 48, "start": 1.0, "end": 2.0, "velocity": 80},
            {"pitch": 67, "start": 2.0, "end": 2.5, "velocity": 88},
            {"pitch": 52, "start": 2.0, "end": 3.0, "velocity": 78},
        ]

    @staticmethod
    def _pitched_count(parsed: stream.Score) -> int:
        count = 0
        for element in parsed.recurse().notes:
            if isinstance(element, chord.Chord):
                count += len(element.pitches)
            else:
                count += 1
        return count

    def test_success_writes_reparseable_two_hand_musicxml(self) -> None:
        self._write_notes(self._basic_notes())
        self._write_beat(120.0)

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
        )

        output = Path(result.musicxml_path)
        self.assertTrue(output.is_file())
        parsed = converter.parse(output)
        self.assertEqual(len(parsed.parts), 2)
        self.assertEqual(parsed.parts[0].partName, "Right Hand")
        self.assertEqual(parsed.parts[1].partName, "Left Hand")
        self.assertEqual(
            parsed.parts[0].recurse().getElementsByClass("TrebleClef")[0].sign,
            "G",
        )
        self.assertEqual(
            parsed.parts[1].recurse().getElementsByClass("BassClef")[0].sign,
            "F",
        )
        self.assertEqual(result.measure_count, 1)
        self.assertEqual(result.note_count, 4)
        self.assertEqual(result.tempo_bpm, 120.0)
        self.assertEqual(result.voices_per_hand, 3)

    def test_tempo_direction_and_divisions_are_present(self) -> None:
        self._write_notes(self._basic_notes())
        self._write_beat(120.0)

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
        )
        root = ET.parse(result.musicxml_path).getroot()

        self.assertEqual(root.get("version"), "4.0")
        divisions = [
            element.text for element in root.findall(".//divisions")
        ]
        self.assertTrue(divisions)
        self.assertEqual(set(divisions), {"24"})
        self.assertEqual(
            root.findtext(
                "./part/measure/direction/direction-type/"
                "metronome/per-minute"
            ),
            "120",
        )
        self.assertEqual(
            root.find("./part/measure/direction/sound").get("tempo"),
            "120",
        )

    def test_measure_count_uses_ceiling_of_elapsed_four_beat_bars(self) -> None:
        notes = [
            {"pitch": 64, "start": 5.0, "end": 5.5, "velocity": 90},
            {"pitch": 67, "start": 9.25, "end": 9.75, "velocity": 90},
        ]
        self._write_notes(notes)
        self._write_beat(120.0)

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
        )

        expected_end_beats = 9.5
        self.assertEqual(result.measure_count, math.ceil(expected_end_beats / 4))
        self.assertEqual(result.measure_count, 3)

    def test_no_beat_uses_internal_120_without_tempo_direction(self) -> None:
        self._write_notes(self._basic_notes())

        result = engrave_draft(
            self.notes_path,
            None,
            self.output_directory,
        )

        self.assertIsNone(result.tempo_bpm)
        root = ET.parse(result.musicxml_path).getroot()
        self.assertIsNone(root.find(".//metronome"))
        self.assertIsNone(root.find(".//sound[@tempo]"))

    def test_zero_notes_raises_empty_notes(self) -> None:
        self._write_notes([])

        with self.assertRaises(EngraveError) as caught:
            engrave_draft(
                self.notes_path,
                None,
                self.output_directory,
            )

        self.assertEqual(caught.exception.reason, "empty_notes")

    def test_missing_notes_file_raises_notes_not_found(self) -> None:
        with self.assertRaises(EngraveError) as caught:
            engrave_draft(
                self.root / "missing.json",
                None,
                self.output_directory,
            )

        self.assertEqual(caught.exception.reason, "notes_not_found")

    def test_invalid_notes_json_raises_notes_invalid(self) -> None:
        self.notes_path.write_text("{bad json", encoding="utf-8")

        with self.assertRaises(EngraveError) as caught:
            engrave_draft(
                self.notes_path,
                None,
                self.output_directory,
            )

        self.assertEqual(caught.exception.reason, "notes_invalid")

    def test_missing_beat_file_raises_beat_not_found(self) -> None:
        self._write_notes(self._basic_notes())

        with self.assertRaises(EngraveError) as caught:
            engrave_draft(
                self.notes_path,
                self.root / "missing.beat.json",
                self.output_directory,
            )

        self.assertEqual(caught.exception.reason, "beat_not_found")

    def test_invalid_beat_json_raises_beat_invalid(self) -> None:
        self._write_notes(self._basic_notes())
        self.beat_path.write_text("[]", encoding="utf-8")

        with self.assertRaises(EngraveError) as caught:
            engrave_draft(
                self.notes_path,
                self.beat_path,
                self.output_directory,
            )

        self.assertEqual(caught.exception.reason, "beat_invalid")

    def test_later_overlapping_note_uses_second_voice(self) -> None:
        # R1 expected the later note to be dropped. R2 and R3 keep it because
        # the hand has more than one voice.
        notes = [
            {"pitch": 60, "start": 0.0, "end": 1.0, "velocity": 90},
            {"pitch": 64, "start": 0.5, "end": 1.5, "velocity": 90},
            {"pitch": 48, "start": 0.0, "end": 0.5, "velocity": 80},
        ]
        self._write_notes(notes)
        self._write_beat()

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
        )

        self.assertEqual(result.dropped_overlaps, 0)
        self.assertEqual(result.note_count, 3)
        parsed = converter.parse(result.musicxml_path)
        pitches = [
            element.pitch.midi
            for element in parsed.parts[0].recurse().getElementsByClass("Note")
        ]
        self.assertIn(60, pitches)
        self.assertIn(64, pitches)

    def test_leading_silence_is_dropped_and_counted(self) -> None:
        notes = [
            {"pitch": 64, "start": 3.25, "end": 3.75, "velocity": 90},
            {"pitch": 48, "start": 3.25, "end": 4.25, "velocity": 80},
        ]
        self._write_notes(notes)

        result = engrave_draft(
            self.notes_path,
            None,
            self.output_directory,
        )

        self.assertAlmostEqual(result.dropped_leading_silence_sec, 3.25)
        parsed = converter.parse(result.musicxml_path)
        first_right_note = (
            parsed.parts[0].recurse().getElementsByClass("Note")[0]
        )
        self.assertEqual(float(first_right_note.offset), 0.0)

    def test_every_measure_in_each_part_sums_to_four_quarters(self) -> None:
        notes = [
            {"pitch": 64, "start": 0.0, "end": 0.5, "velocity": 90},
            {"pitch": 67, "start": 2.5, "end": 3.0, "velocity": 90},
            {"pitch": 71, "start": 4.5, "end": 5.75, "velocity": 90},
            {"pitch": 48, "start": 0.0, "end": 1.0, "velocity": 80},
            {"pitch": 52, "start": 3.0, "end": 4.0, "velocity": 80},
        ]
        self._write_notes(notes)
        self._write_beat()

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
        )
        parsed = converter.parse(result.musicxml_path)

        for part in parsed.parts:
            measures = list(part.getElementsByClass(stream.Measure))
            self.assertEqual(len(measures), result.measure_count)
            for measure in measures:
                voices = list(measure.getElementsByClass(stream.Voice))
                # R3's default adds a third voice, including full-measure
                # rests when that voice has no assigned units.
                self.assertEqual(
                    {str(parsed_voice.id) for parsed_voice in voices},
                    {"1", "2", "3"},
                )
                for parsed_voice in voices:
                    self.assertAlmostEqual(
                        sum(
                            float(element.duration.quarterLength)
                            for element in parsed_voice.notesAndRests
                        ),
                        4.0,
                    )

    def test_result_record_is_written_and_loadable(self) -> None:
        self._write_notes(self._basic_notes())

        result = engrave_draft(
            self.notes_path,
            None,
            self.output_directory,
        )
        record_path = (
            self.output_directory / f"{result.job_id}.engrave.json"
        )

        self.assertTrue(record_path.is_file())
        loaded = EngraveResult.load(record_path)
        self.assertEqual(loaded.to_dict(), result.to_dict())

    def test_cli_success_prints_result_json(self) -> None:
        self._write_notes(self._basic_notes())
        self._write_beat()

        completed = subprocess.run(
            [
                sys.executable,
                "-m",
                "youtube_draft.engrave",
                str(self.notes_path),
                "--beat",
                str(self.beat_path),
                "--out-dir",
                str(self.output_directory),
            ],
            capture_output=True,
            text=True,
            check=False,
        )

        self.assertEqual(completed.returncode, 0, completed.stderr)
        payload = json.loads(completed.stdout)
        self.assertEqual(payload["status"], "ok")
        self.assertEqual(payload["voices_per_hand"], 3)
        self.assertTrue(Path(payload["musicxml_path"]).is_file())
        self.assertIn("lengthened_chord_notes", payload)
        self.assertIn("chord_count", payload)
        self.assertEqual(completed.stderr, "")

    def test_cli_error_prints_error_json_to_stderr(self) -> None:
        completed = subprocess.run(
            [
                sys.executable,
                "-m",
                "youtube_draft.engrave",
                str(self.root / "missing.json"),
                "--out-dir",
                str(self.output_directory),
            ],
            capture_output=True,
            text=True,
            check=False,
        )

        self.assertEqual(completed.returncode, 1)
        self.assertEqual(completed.stdout, "")
        payload = json.loads(completed.stderr)
        self.assertEqual(payload["error"], "notes_not_found")
        self.assertIn("detail", payload)

    def test_same_onset_notes_in_one_hand_become_chord(self) -> None:
        notes = [
            {"pitch": 60, "start": 0.0, "end": 1.0, "velocity": 90},
            {"pitch": 64, "start": 0.0, "end": 1.0, "velocity": 85},
            {"pitch": 67, "start": 0.0, "end": 1.0, "velocity": 80},
        ]
        self._write_notes(notes)
        self._write_beat()

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
        )

        parsed = converter.parse(result.musicxml_path)
        chords = list(
            parsed.parts[0].recurse().getElementsByClass(chord.Chord)
        )
        self.assertEqual(len(chords), 1)
        self.assertEqual(
            [pitch.midi for pitch in chords[0].pitches],
            [60, 64, 67],
        )
        self.assertEqual(result.note_count, 3)
        self.assertEqual(result.chord_count, 1)
        self.assertEqual(result.dropped_overlaps, 0)
        xml_text = Path(result.musicxml_path).read_text(encoding="utf-8")
        self.assertIn("<chord", xml_text)

    def test_staggered_overlaps_are_written_in_two_voices(self) -> None:
        notes = [
            {"pitch": 60, "start": 0.0, "end": 2.0, "velocity": 90},
            {"pitch": 64, "start": 0.5, "end": 1.5, "velocity": 85},
        ]
        self._write_notes(notes)
        self._write_beat()

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
        )
        parsed = converter.parse(result.musicxml_path)
        measure = parsed.parts[0].measure(1)
        voices = {
            str(parsed_voice.id): parsed_voice
            for parsed_voice in measure.getElementsByClass(stream.Voice)
        }

        # R3 retains the R2 assignment while adding an empty third voice.
        self.assertEqual(set(voices), {"1", "2", "3"})
        self.assertEqual(
            [
                element.pitch.midi
                for element in voices["1"].getElementsByClass("Note")
            ],
            [60],
        )
        self.assertEqual(
            [
                element.pitch.midi
                for element in voices["2"].getElementsByClass("Note")
            ],
            [64],
        )
        self.assertEqual(
            list(voices["3"].getElementsByClass("Note")),
            [],
        )
        self.assertEqual(result.note_count, 2)
        self.assertEqual(result.dropped_overlaps, 0)

    def test_third_staggered_overlap_is_dropped_with_two_voices(self) -> None:
        # This R2 behavior is still available when the caller explicitly
        # selects two voices; R3's new default would keep the third note.
        notes = [
            {"pitch": 60, "start": 0.0, "end": 2.0, "velocity": 90},
            {"pitch": 64, "start": 0.5, "end": 2.0, "velocity": 85},
            {"pitch": 67, "start": 1.0, "end": 1.5, "velocity": 80},
        ]
        self._write_notes(notes)
        self._write_beat()

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
            voices_per_hand=2,
        )
        parsed = converter.parse(result.musicxml_path)
        pitches = [
            element.pitch.midi
            for element in parsed.parts[0].recurse().getElementsByClass("Note")
        ]

        self.assertEqual(result.note_count, 2)
        self.assertEqual(result.dropped_overlaps, 1)
        self.assertIn(60, pitches)
        self.assertIn(64, pitches)
        self.assertNotIn(67, pitches)

    def test_dropped_overlapping_chord_counts_all_its_notes(self) -> None:
        notes = [
            {"pitch": 60, "start": 0.0, "end": 2.0, "velocity": 90},
            {"pitch": 64, "start": 0.5, "end": 2.0, "velocity": 85},
            {"pitch": 67, "start": 1.0, "end": 1.5, "velocity": 80},
            {"pitch": 71, "start": 1.0, "end": 1.5, "velocity": 75},
        ]
        self._write_notes(notes)
        self._write_beat()

        # Preserve the R2 assertion by explicitly using the R2 voice count.
        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
            voices_per_hand=2,
        )

        self.assertEqual(result.note_count, 2)
        self.assertEqual(result.dropped_overlaps, 2)
        self.assertEqual(result.chord_count, 0)

    def test_each_voice_each_measure_sums_to_four_in_polyphonic_case(
        self,
    ) -> None:
        notes = [
            {"pitch": 60, "start": 0.0, "end": 3.0, "velocity": 90},
            {"pitch": 64, "start": 0.5, "end": 2.0, "velocity": 85},
            {"pitch": 67, "start": 3.0, "end": 5.0, "velocity": 80},
            {"pitch": 48, "start": 0.0, "end": 2.5, "velocity": 80},
            {"pitch": 52, "start": 0.5, "end": 1.5, "velocity": 75},
            {"pitch": 55, "start": 3.0, "end": 5.0, "velocity": 70},
        ]
        self._write_notes(notes)
        self._write_beat()

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
        )
        parsed = converter.parse(result.musicxml_path)

        for part in parsed.parts:
            for measure in part.getElementsByClass(stream.Measure):
                voices = list(
                    measure.getElementsByClass(stream.Voice)
                )
                # The default changed from two voices in R2 to three in R3.
                self.assertEqual(len(voices), 3)
                for parsed_voice in voices:
                    total = sum(
                        float(element.duration.quarterLength)
                        for element in parsed_voice.notesAndRests
                    )
                    self.assertAlmostEqual(total, 4.0)

    def test_shorter_chord_note_is_lengthened_and_counted(self) -> None:
        notes = [
            {"pitch": 60, "start": 0.0, "end": 0.5, "velocity": 90},
            {"pitch": 64, "start": 0.0, "end": 1.0, "velocity": 85},
            {"pitch": 67, "start": 0.0, "end": 1.5, "velocity": 80},
        ]
        self._write_notes(notes)
        self._write_beat()

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
        )
        parsed = converter.parse(result.musicxml_path)
        written_chord = list(
            parsed.parts[0].recurse().getElementsByClass(chord.Chord)
        )[0]

        self.assertEqual(result.lengthened_chord_notes, 2)
        self.assertEqual(result.chord_count, 1)
        self.assertEqual(result.note_count, 3)
        self.assertAlmostEqual(
            float(written_chord.duration.quarterLength),
            3.0,
        )

    def test_from_dict_accepts_r1_record_without_new_fields(self) -> None:
        record = {
            "job_id": "old-job",
            "source_notes": "/tmp/notes.json",
            "source_beat": None,
            "musicxml_path": "/tmp/old.musicxml",
            "tempo_bpm": None,
            "measure_count": 1,
            "note_count": 2,
            "dropped_overlaps": 1,
            "dropped_leading_silence_sec": 0.0,
            "duration_sec": 1.0,
            "created_at": NOW,
            "status": "ok",
        }

        result = EngraveResult.from_dict(record)

        self.assertEqual(result.lengthened_chord_notes, 0)
        self.assertEqual(result.chord_count, 0)
        self.assertEqual(result.note_count, 2)
        self.assertEqual(result.voices_per_hand, 2)

    def test_chord_tie_across_measure_boundary_ties_every_pitch(self) -> None:
        notes = [
            {"pitch": 60, "start": 0.0, "end": 3.0, "velocity": 90},
            {"pitch": 64, "start": 0.0, "end": 3.0, "velocity": 85},
            {"pitch": 67, "start": 0.0, "end": 3.0, "velocity": 80},
            {"pitch": 72, "start": 3.5, "end": 5.0, "velocity": 75},
            {"pitch": 76, "start": 3.5, "end": 5.0, "velocity": 70},
        ]
        self._write_notes(notes)
        self._write_beat()

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
        )
        parsed = converter.parse(result.musicxml_path)
        right_part = parsed.parts[0]
        # The 72/76 chord runs 3.5-5.0s: at 120 BPM that is steps 28-40,
        # i.e. measure 2 (steps 16-32) and measure 3 (steps 32-48).
        first_measure_chords = list(
            right_part.measure(2).recurse().getElementsByClass(chord.Chord)
        )
        second_measure_chords = list(
            right_part.measure(3).recurse().getElementsByClass(chord.Chord)
        )

        crossing_first = next(
            element
            for element in first_measure_chords
            if [pitch.midi for pitch in element.pitches] == [72, 76]
        )
        crossing_second = next(
            element
            for element in second_measure_chords
            if [pitch.midi for pitch in element.pitches] == [72, 76]
        )

        self.assertTrue(
            all(
                chord_note.tie is not None
                and chord_note.tie.type == "start"
                for chord_note in crossing_first.notes
            )
        )
        self.assertTrue(
            all(
                chord_note.tie is not None
                and chord_note.tie.type == "stop"
                for chord_note in crossing_second.notes
            )
        )
        self.assertEqual(result.chord_count, 2)
        # Chord 1 (3 pitches) crosses one boundary: +3 continuations.
        # Chord 2 (2 pitches) crosses one boundary: +2 continuations.
        # 5 notes + 5 continuations = 10 pitched elements.
        self.assertEqual(self._pitched_count(parsed), result.note_count + 5)

    def test_pitched_count_includes_chord_notes_and_tie_continuations(
        self,
    ) -> None:
        notes = [
            {"pitch": 60, "start": 0.0, "end": 5.0, "velocity": 90},
            {"pitch": 64, "start": 0.0, "end": 5.0, "velocity": 85},
            {"pitch": 48, "start": 0.0, "end": 0.5, "velocity": 80},
        ]
        self._write_notes(notes)
        self._write_beat()

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
        )
        parsed = converter.parse(result.musicxml_path)

        self.assertEqual(result.note_count, 3)
        self.assertEqual(result.chord_count, 1)
        # The 60/64 chord runs 0-5s = steps 0-40 = measures 1, 2, 3, so it
        # contributes 2 continuations per pitch: 3 notes + 4 = 7 elements.
        self.assertEqual(self._pitched_count(parsed), 7)

    def test_musicxml_writes_voice_number_on_notes_and_rests(self) -> None:
        notes = [
            {"pitch": 60, "start": 0.0, "end": 2.0, "velocity": 90},
            {"pitch": 64, "start": 0.5, "end": 1.5, "velocity": 85},
        ]
        self._write_notes(notes)
        self._write_beat()

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
        )
        root = ET.parse(result.musicxml_path).getroot()

        for part in root.findall("./part"):
            for musicxml_note in part.findall("./measure/note"):
                voice_element = musicxml_note.find("./voice")
                self.assertIsNotNone(voice_element)
                self.assertIn(voice_element.text, {"1", "2", "3"})

    def test_three_staggered_overlaps_use_three_voices(self) -> None:
        notes = [
            {"pitch": 60, "start": 0.0, "end": 2.0, "velocity": 90},
            {"pitch": 64, "start": 0.5, "end": 2.0, "velocity": 85},
            {"pitch": 67, "start": 1.0, "end": 1.5, "velocity": 80},
        ]
        self._write_notes(notes)
        self._write_beat()

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
        )
        parsed = converter.parse(result.musicxml_path)
        measure = parsed.parts[0].measure(1)
        voices = {
            str(parsed_voice.id): parsed_voice
            for parsed_voice in measure.getElementsByClass(stream.Voice)
        }

        self.assertEqual(set(voices), {"1", "2", "3"})
        self.assertEqual(
            [
                element.pitch.midi
                for element in voices["1"].getElementsByClass("Note")
            ],
            [60],
        )
        self.assertEqual(
            [
                element.pitch.midi
                for element in voices["2"].getElementsByClass("Note")
            ],
            [64],
        )
        self.assertEqual(
            [
                element.pitch.midi
                for element in voices["3"].getElementsByClass("Note")
            ],
            [67],
        )
        self.assertEqual(result.note_count, 3)
        self.assertEqual(result.dropped_overlaps, 0)

    def test_fourth_staggered_overlap_is_dropped_with_three_voices(self) -> None:
        notes = [
            {"pitch": 60, "start": 0.0, "end": 2.0, "velocity": 90},
            {"pitch": 64, "start": 0.5, "end": 2.0, "velocity": 85},
            {"pitch": 67, "start": 1.0, "end": 2.0, "velocity": 80},
            {"pitch": 71, "start": 1.5, "end": 1.75, "velocity": 75},
        ]
        self._write_notes(notes)
        self._write_beat()

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
        )
        parsed = converter.parse(result.musicxml_path)
        pitches = [
            element.pitch.midi
            for element in parsed.parts[0].recurse().getElementsByClass("Note")
        ]

        self.assertEqual(result.note_count, 3)
        self.assertEqual(result.dropped_overlaps, 1)
        self.assertIn(60, pitches)
        self.assertIn(64, pitches)
        self.assertIn(67, pitches)
        self.assertNotIn(71, pitches)

    def test_one_voice_reproduces_monophonic_overlap_drop(self) -> None:
        notes = [
            {"pitch": 60, "start": 0.0, "end": 2.0, "velocity": 90},
            {"pitch": 64, "start": 0.5, "end": 1.5, "velocity": 85},
        ]
        self._write_notes(notes)
        self._write_beat()

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
            voices_per_hand=1,
        )
        parsed = converter.parse(result.musicxml_path)
        pitches = [
            element.pitch.midi
            for element in parsed.parts[0].recurse().getElementsByClass("Note")
        ]
        measure = parsed.parts[0].measure(1)
        voices = list(measure.getElementsByClass(stream.Voice))

        self.assertEqual(result.voices_per_hand, 1)
        self.assertEqual(result.note_count, 1)
        self.assertEqual(result.dropped_overlaps, 1)
        self.assertEqual(pitches, [60])
        # A single voice is written without any <voice> element, so the
        # re-parsed measure has no Voice streams at all.
        self.assertEqual(voices, [])

    def test_zero_voices_per_hand_raises_write_failed(self) -> None:
        self._write_notes(self._basic_notes())

        with self.assertRaises(EngraveError) as caught:
            engrave_draft(
                self.notes_path,
                None,
                self.output_directory,
                voices_per_hand=0,
            )

        self.assertEqual(caught.exception.reason, "write_failed")
        self.assertIn("integer", caught.exception.detail)
        self.assertIn("1", caught.exception.detail)

    def test_non_integer_voices_per_hand_raises_write_failed(self) -> None:
        self._write_notes(self._basic_notes())

        with self.assertRaises(EngraveError) as caught:
            engrave_draft(
                self.notes_path,
                None,
                self.output_directory,
                voices_per_hand=2.5,
            )

        self.assertEqual(caught.exception.reason, "write_failed")
        self.assertIn("integer", caught.exception.detail)

    def test_cli_zero_voices_per_hand_exits_one(self) -> None:
        self._write_notes(self._basic_notes())

        completed = subprocess.run(
            [
                sys.executable,
                "-m",
                "youtube_draft.engrave",
                str(self.notes_path),
                "--out-dir",
                str(self.output_directory),
                "--voices-per-hand",
                "0",
            ],
            capture_output=True,
            text=True,
            check=False,
        )

        self.assertEqual(completed.returncode, 1)
        self.assertEqual(completed.stdout, "")
        payload = json.loads(completed.stderr)
        self.assertEqual(payload["error"], "write_failed")
        self.assertIn("integer", payload["detail"])

    def test_cli_non_integer_voice_argument_is_rejected(self) -> None:
        self._write_notes(self._basic_notes())

        with self.assertRaises(SystemExit) as caught:
            main(
                [
                    str(self.notes_path),
                    "--out-dir",
                    str(self.output_directory),
                    "--voices-per-hand",
                    "three",
                ]
            )

        self.assertEqual(caught.exception.code, 2)

    def test_default_three_voice_score_reparses_and_sums_to_four(self) -> None:
        notes = [
            {"pitch": 60, "start": 0.0, "end": 3.0, "velocity": 90},
            {"pitch": 64, "start": 0.5, "end": 2.5, "velocity": 85},
            {"pitch": 67, "start": 1.0, "end": 2.0, "velocity": 80},
            {"pitch": 48, "start": 0.0, "end": 3.0, "velocity": 75},
            {"pitch": 52, "start": 0.5, "end": 2.5, "velocity": 70},
            {"pitch": 55, "start": 1.0, "end": 2.0, "velocity": 65},
        ]
        self._write_notes(notes)
        self._write_beat()

        result = engrave_draft(
            self.notes_path,
            self.beat_path,
            self.output_directory,
        )
        parsed = converter.parse(result.musicxml_path)

        self.assertEqual(result.voices_per_hand, 3)
        for part in parsed.parts:
            for measure in part.getElementsByClass(stream.Measure):
                voices = list(measure.getElementsByClass(stream.Voice))
                self.assertEqual(
                    {str(parsed_voice.id) for parsed_voice in voices},
                    {"1", "2", "3"},
                )
                for parsed_voice in voices:
                    total = sum(
                        float(element.duration.quarterLength)
                        for element in parsed_voice.notesAndRests
                    )
                    self.assertAlmostEqual(total, 4.0)

    def test_from_dict_accepts_r2_record_without_voices_per_hand(self) -> None:
        record = {
            "job_id": "r2-job",
            "source_notes": "/tmp/notes.json",
            "source_beat": "/tmp/beat.json",
            "musicxml_path": "/tmp/r2.musicxml",
            "tempo_bpm": 117.45,
            "measure_count": 12,
            "note_count": 149,
            "dropped_overlaps": 20,
            "dropped_leading_silence_sec": 0.5,
            "duration_sec": 22.0,
            "created_at": NOW,
            "lengthened_chord_notes": 4,
            "chord_count": 7,
            "status": "ok",
        }

        result = EngraveResult.from_dict(record)

        self.assertEqual(result.voices_per_hand, 2)
        self.assertEqual(result.note_count, 149)
        self.assertEqual(result.lengthened_chord_notes, 4)
        self.assertEqual(result.chord_count, 7)

    def test_cli_voices_per_hand_flag_is_honored(self) -> None:
        notes = [
            {"pitch": 60, "start": 0.0, "end": 2.0, "velocity": 90},
            {"pitch": 64, "start": 0.5, "end": 2.0, "velocity": 85},
            {"pitch": 67, "start": 1.0, "end": 1.5, "velocity": 80},
        ]
        self._write_notes(notes)
        self._write_beat()

        completed = subprocess.run(
            [
                sys.executable,
                "-m",
                "youtube_draft.engrave",
                str(self.notes_path),
                "--beat",
                str(self.beat_path),
                "--out-dir",
                str(self.output_directory),
                "--voices-per-hand",
                "2",
            ],
            capture_output=True,
            text=True,
            check=False,
        )

        self.assertEqual(completed.returncode, 0, completed.stderr)
        payload = json.loads(completed.stdout)
        self.assertEqual(payload["voices_per_hand"], 2)
        self.assertEqual(payload["note_count"], 2)
        self.assertEqual(payload["dropped_overlaps"], 1)

        record_path = (
            self.output_directory
            / f"{payload['job_id']}.engrave.json"
        )
        record = json.loads(record_path.read_text(encoding="utf-8"))
        self.assertEqual(record["voices_per_hand"], 2)

        parsed = converter.parse(payload["musicxml_path"])
        for part in parsed.parts:
            for measure in part.getElementsByClass(stream.Measure):
                self.assertEqual(
                    {
                        str(parsed_voice.id)
                        for parsed_voice in measure.getElementsByClass(
                            stream.Voice
                        )
                    },
                    {"1", "2"},
                )


if __name__ == "__main__":
    unittest.main()
