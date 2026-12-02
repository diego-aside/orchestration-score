from __future__ import annotations

import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from music21 import chord, meter, note, stream, tempo, tie

from youtube_draft.evaluate import (
    EvalError,
    EvalResult,
    evaluate_draft,
    evaluate_notes,
    load_notes_from_musicxml,
)


def make_note(pitch: int, start: float, end: float) -> dict[str, int | float]:
    return {"pitch": pitch, "start": start, "end": end}


def write_score(
    path: Path,
    events: list[tuple[float, int | tuple[int, ...], float]],
    bpm: float | None = 75.0,
) -> None:
    score = stream.Score()
    part = stream.Part()
    part.insert(0, meter.TimeSignature("4/4"))
    if bpm is not None:
        part.insert(0, tempo.MetronomeMark(number=bpm))
    for offset, pitch, duration in events:
        element = (
            chord.Chord(pitch)
            if isinstance(pitch, tuple)
            else note.Note(pitch)
        )
        element.duration.quarterLength = duration
        part.insert(offset, element)
    score.insert(0, part)
    score.write("musicxml", fp=str(path))


class EvaluateNotesTests(unittest.TestCase):
    def setUp(self) -> None:
        self.reference = [
            make_note(60, 0.0, 0.4),
            make_note(64, 1.0, 1.4),
        ]

    def test_perfect_match(self) -> None:
        precision, recall, f1, matched = evaluate_notes(
            self.reference,
            list(self.reference),
        )
        self.assertEqual((precision, recall, f1, matched), (1.0, 1.0, 1.0, 2))

    def test_missing_note_drops_recall(self) -> None:
        precision, recall, f1, matched = evaluate_notes(
            self.reference,
            self.reference[:1],
        )
        self.assertEqual(precision, 1.0)
        self.assertEqual(recall, 0.5)
        self.assertEqual(matched, 1)
        self.assertLess(f1, 1.0)

    def test_extra_note_drops_precision(self) -> None:
        estimated = self.reference + [make_note(67, 2.0, 2.4)]
        precision, recall, f1, matched = evaluate_notes(
            self.reference,
            estimated,
        )
        self.assertAlmostEqual(precision, 2 / 3)
        self.assertEqual(recall, 1.0)
        self.assertEqual(matched, 2)
        self.assertLess(f1, 1.0)

    def test_wrong_pitch_drops_precision_and_recall(self) -> None:
        estimated = [
            self.reference[0],
            make_note(65, 1.0, 1.4),
        ]
        precision, recall, f1, matched = evaluate_notes(
            self.reference,
            estimated,
        )
        self.assertEqual(precision, 0.5)
        self.assertEqual(recall, 0.5)
        self.assertEqual(f1, 0.5)
        self.assertEqual(matched, 1)

    def test_onset_shift_inside_tolerance_matches(self) -> None:
        estimated = [make_note(60, 0.03, 0.4), self.reference[1]]
        _, _, f1, matched = evaluate_notes(
            self.reference,
            estimated,
            onset_tolerance=0.05,
        )
        self.assertEqual(f1, 1.0)
        self.assertEqual(matched, 2)

    def test_onset_shift_outside_tolerance_does_not_match(self) -> None:
        estimated = [make_note(60, 0.1, 0.4), self.reference[1]]
        precision, recall, f1, matched = evaluate_notes(
            self.reference,
            estimated,
            onset_tolerance=0.05,
        )
        self.assertEqual((precision, recall, f1, matched), (0.5, 0.5, 0.5, 1))

    def test_empty_estimated_scores_zero(self) -> None:
        self.assertEqual(
            evaluate_notes(self.reference, []),
            (0.0, 0.0, 0.0, 0),
        )

    def test_empty_reference_raises(self) -> None:
        with self.assertRaises(EvalError) as raised:
            evaluate_notes([], self.reference)
        self.assertEqual(raised.exception.reason, "empty_reference")


class MusicXMLLoaderTests(unittest.TestCase):
    def test_tie_across_measure_boundary_is_merged(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "tie.musicxml"
            score = stream.Score()
            part = stream.Part()
            part.append(meter.TimeSignature("4/4"))

            first_measure = stream.Measure(number=1)
            first_measure.append(note.Rest(quarterLength=3))
            first = note.Note(60, quarterLength=1)
            first.tie = tie.Tie("start")
            first_measure.append(first)

            second_measure = stream.Measure(number=2)
            second = note.Note(60, quarterLength=1)
            second.tie = tie.Tie("stop")
            second_measure.append(second)
            second_measure.append(note.Rest(quarterLength=3))

            part.append(first_measure)
            part.append(second_measure)
            score.insert(0, part)
            score.write("musicxml", fp=str(path))

            notes = load_notes_from_musicxml(path, 60)
            self.assertEqual(len(notes), 1)
            self.assertEqual(notes[0]["pitch"], 60)
            self.assertAlmostEqual(notes[0]["start"], 3.0)
            self.assertAlmostEqual(notes[0]["end"], 5.0)

    def test_chord_expands_to_two_notes(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "chord.musicxml"
            write_score(path, [(0.0, (60, 64), 1.0)])
            notes = load_notes_from_musicxml(path, 75)
            self.assertEqual(len(notes), 2)
            self.assertEqual([item["pitch"] for item in notes], [60, 64])

    def test_tempo_conversion_at_75_bpm(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "offset.musicxml"
            write_score(path, [(4.0, 60, 1.0)])
            notes = load_notes_from_musicxml(path, 75)
            self.assertEqual(len(notes), 1)
            self.assertAlmostEqual(notes[0]["start"], 3.2)

    def test_loader_sorts_by_start_then_pitch(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "sorted.musicxml"
            write_score(path, [(1.0, 67, 1.0), (0.0, (64, 60), 1.0)])
            notes = load_notes_from_musicxml(path, 75)
            self.assertEqual(
                [(item["start"], item["pitch"]) for item in notes],
                [(0.0, 60), (0.0, 64), (0.8, 67)],
            )

    def test_golden_sample_has_310_notes(self) -> None:
        path = Path("../app/public/satb-bars31-57.musicxml")
        notes = load_notes_from_musicxml(path, 75)
        self.assertEqual(len(notes), 310)

    def test_voice_aware_tie_merge_keeps_overlapping_rearticulation(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "two-voice-tie.musicxml"
            score = stream.Score()
            part = stream.Part()
            part.append(meter.TimeSignature("4/4"))

            first_measure = stream.Measure(number=1)
            first_voice = stream.Voice(id="1")
            first_voice.append(note.Rest(quarterLength=3))
            tied_start = note.Note(60, quarterLength=1)
            tied_start.tie = tie.Tie("start")
            first_voice.append(tied_start)

            second_voice = stream.Voice(id="2")
            second_voice.append(note.Rest(quarterLength=2))
            second_voice.append(note.Note(60, quarterLength=2))

            first_measure.insert(0, first_voice)
            first_measure.insert(0, second_voice)

            second_measure = stream.Measure(number=2)
            first_voice_continuation = stream.Voice(id="1")
            tied_stop = note.Note(60, quarterLength=1)
            tied_stop.tie = tie.Tie("stop")
            first_voice_continuation.append(tied_stop)
            first_voice_continuation.append(note.Rest(quarterLength=3))

            second_voice_continuation = stream.Voice(id="2")
            second_voice_continuation.append(note.Rest(quarterLength=4))

            second_measure.insert(0, first_voice_continuation)
            second_measure.insert(0, second_voice_continuation)

            part.append(first_measure)
            part.append(second_measure)
            score.insert(0, part)
            score.write("musicxml", fp=str(path))

            notes = load_notes_from_musicxml(path, 60)

            self.assertEqual(len(notes), 2)
            self.assertEqual(
                [
                    (item["pitch"], item["start"], item["end"])
                    for item in notes
                ],
                [
                    (60, 2.0, 4.0),
                    (60, 3.0, 5.0),
                ],
            )

    def test_single_voice_without_voice_stream_still_merges_ties(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "single-voice-tie.musicxml"
            score = stream.Score()
            part = stream.Part()
            part.append(meter.TimeSignature("4/4"))

            first_measure = stream.Measure(number=1)
            first_measure.append(note.Rest(quarterLength=3))
            tied_start = note.Note(62, quarterLength=1)
            tied_start.tie = tie.Tie("start")
            first_measure.append(tied_start)

            second_measure = stream.Measure(number=2)
            tied_stop = note.Note(62, quarterLength=1)
            tied_stop.tie = tie.Tie("stop")
            second_measure.append(tied_stop)
            second_measure.append(note.Rest(quarterLength=3))

            part.append(first_measure)
            part.append(second_measure)
            score.insert(0, part)
            score.write("musicxml", fp=str(path))

            notes = load_notes_from_musicxml(path, 60)

            self.assertEqual(
                notes,
                [{"pitch": 62, "start": 3.0, "end": 5.0}],
            )


class EvalResultTests(unittest.TestCase):
    def make_result(self) -> EvalResult:
        return EvalResult(
            job_id="job",
            reference_path="/reference.musicxml",
            draft_path="/draft.musicxml",
            reference_sha256="a" * 64,
            draft_sha256="b" * 64,
            onset_tolerance=0.05,
            alignment_shift_sec=0.0,
            tempo_bpm=75.0,
            precision=0.8,
            recall=0.75,
            f1=0.774,
            matched_count=3,
            reference_count=4,
            estimated_count=5,
            created_at="2026-11-30T00:00:00+00:00",
            status="ok",
        )

    def test_to_dict_from_dict_round_trip(self) -> None:
        result = self.make_result()
        self.assertEqual(EvalResult.from_dict(result.to_dict()), result)

    def test_save_load_round_trip(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "result.eval.json"
            result = self.make_result()
            result.save(path)
            self.assertEqual(EvalResult.load(path), result)

    def test_missing_onset_tolerance_defaults_to_point_zero_five(self) -> None:
        data = self.make_result().to_dict()
        del data["onset_tolerance"]
        self.assertEqual(EvalResult.from_dict(data).onset_tolerance, 0.05)

    def test_missing_alignment_shift_defaults_to_zero(self) -> None:
        data = self.make_result().to_dict()
        del data["alignment_shift_sec"]
        self.assertEqual(EvalResult.from_dict(data).alignment_shift_sec, 0.0)


class EvaluateDraftTests(unittest.TestCase):
    def test_end_to_end_writes_hashes(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            reference = root / "reference.musicxml"
            draft = root / "draft.musicxml"
            output = root / "results"
            events = [(0.0, 60, 1.0), (1.0, 64, 1.0)]
            write_score(reference, events)
            write_score(draft, events)

            result = evaluate_draft(reference, draft, output)

            expected_reference_hash = hashlib.sha256(
                reference.read_bytes()
            ).hexdigest()
            expected_draft_hash = hashlib.sha256(draft.read_bytes()).hexdigest()
            record_path = output / f"{result.job_id}.eval.json"
            payload = json.loads(record_path.read_text(encoding="utf-8"))

            self.assertEqual(result.reference_sha256, expected_reference_hash)
            self.assertEqual(result.draft_sha256, expected_draft_hash)
            self.assertEqual(payload["reference_sha256"], expected_reference_hash)
            self.assertEqual(payload["draft_sha256"], expected_draft_hash)
            self.assertEqual(result.f1, 1.0)
            self.assertTrue(record_path.is_file())

    def test_missing_reference_raises(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            draft = root / "draft.musicxml"
            write_score(draft, [(0.0, 60, 1.0)])
            with self.assertRaises(EvalError) as raised:
                evaluate_draft(root / "missing.musicxml", draft, root)
            self.assertEqual(raised.exception.reason, "reference_not_found")

    def test_missing_draft_raises(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            reference = root / "reference.musicxml"
            write_score(reference, [(0.0, 60, 1.0)])
            with self.assertRaises(EvalError) as raised:
                evaluate_draft(reference, root / "missing.musicxml", root)
            self.assertEqual(raised.exception.reason, "draft_not_found")

    def test_no_tempo_raises(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            reference = root / "reference.musicxml"
            draft = root / "draft.musicxml"
            write_score(reference, [(0.0, 60, 1.0)], bpm=None)
            write_score(draft, [(0.0, 60, 1.0)], bpm=None)
            with self.assertRaises(EvalError) as raised:
                evaluate_draft(reference, draft, root / "out")
            self.assertEqual(raised.exception.reason, "tempo_not_found")

    def test_explicit_tempo_allows_score_without_tempo(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            reference = root / "reference.musicxml"
            draft = root / "draft.musicxml"
            write_score(reference, [(0.0, 60, 1.0)], bpm=None)
            write_score(draft, [(0.0, 60, 1.0)], bpm=None)
            result = evaluate_draft(
                reference,
                draft,
                root / "out",
                tempo_bpm=75,
            )
            self.assertEqual(result.f1, 1.0)
            self.assertEqual(result.tempo_bpm, 75.0)

    def test_alignment_of_draft_point_eight_seconds_early_scores_perfectly(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            reference = root / "reference.musicxml"
            draft = root / "draft.musicxml"

            write_score(
                reference,
                [(1.0, 60, 1.0), (2.0, 64, 1.0)],
                bpm=75,
            )
            write_score(
                draft,
                [(0.0, 60, 1.0), (1.0, 64, 1.0)],
                bpm=75,
            )

            result = evaluate_draft(reference, draft, root / "out")

            self.assertEqual(result.f1, 1.0)
            self.assertAlmostEqual(result.alignment_shift_sec, 0.8, delta=1e-9)

    def test_identical_first_onsets_record_zero_alignment_shift(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            reference = root / "reference.musicxml"
            draft = root / "draft.musicxml"
            events = [(1.0, 60, 1.0), (2.0, 64, 1.0)]
            write_score(reference, events, bpm=75)
            write_score(draft, events, bpm=75)

            result = evaluate_draft(reference, draft, root / "out")

            self.assertEqual(result.f1, 1.0)
            self.assertEqual(result.alignment_shift_sec, 0.0)

    def test_late_draft_records_negative_alignment_shift(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            reference = root / "reference.musicxml"
            draft = root / "draft.musicxml"

            write_score(
                reference,
                [(0.0, 60, 1.0), (1.0, 64, 1.0)],
                bpm=75,
            )
            write_score(
                draft,
                [(1.0, 60, 1.0), (2.0, 64, 1.0)],
                bpm=75,
            )

            result = evaluate_draft(reference, draft, root / "out")

            self.assertEqual(result.f1, 1.0)
            self.assertAlmostEqual(result.alignment_shift_sec, -0.8, delta=1e-9)


class EvaluateCliTests(unittest.TestCase):
    def run_cli(
        self,
        reference: Path,
        draft: Path,
        output: Path,
        *extra: str,
    ) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [
                sys.executable,
                "-m",
                "youtube_draft.evaluate",
                str(reference),
                str(draft),
                "--out-dir",
                str(output),
                *extra,
            ],
            capture_output=True,
            text=True,
            check=False,
        )

    def test_cli_success_prints_json(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            reference = root / "reference.musicxml"
            draft = root / "draft.musicxml"
            write_score(reference, [(0.0, 60, 1.0)])
            write_score(draft, [(0.0, 60, 1.0)])

            completed = self.run_cli(reference, draft, root / "out")

            self.assertEqual(completed.returncode, 0, completed.stderr)
            payload = json.loads(completed.stdout)
            self.assertEqual(payload["f1"], 1.0)
            self.assertEqual(payload["alignment_shift_sec"], 0.0)

    def test_cli_missing_file_prints_eval_error(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            draft = root / "draft.musicxml"
            write_score(draft, [(0.0, 60, 1.0)])

            completed = self.run_cli(
                root / "missing.musicxml",
                draft,
                root / "out",
            )

            self.assertEqual(completed.returncode, 1)
            self.assertIn("EVAL_ERROR:reference_not_found", completed.stderr)

    def test_cli_tolerance_is_honored(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            reference = root / "reference.musicxml"
            draft = root / "draft.musicxml"

            # Alignment now removes the first-onset difference, so the shared
            # first note anchors both timelines and only the second note shifts.
            write_score(
                reference,
                [(0.0, 60, 0.5), (1.0, 64, 0.5)],
                bpm=60,
            )
            write_score(
                draft,
                [(0.0, 60, 0.5), (1.03, 64, 0.5)],
                bpm=60,
            )

            loose = self.run_cli(
                reference,
                draft,
                root / "loose",
                "--tolerance",
                "0.05",
            )
            strict = self.run_cli(
                reference,
                draft,
                root / "strict",
                "--tolerance",
                "0.01",
            )

            self.assertEqual(loose.returncode, 0, loose.stderr)
            self.assertEqual(strict.returncode, 0, strict.stderr)
            self.assertEqual(json.loads(loose.stdout)["f1"], 1.0)
            self.assertLess(json.loads(strict.stdout)["f1"], 1.0)


if __name__ == "__main__":
    unittest.main()