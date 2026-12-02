"""Tests for the y6 SATB separation feasibility probe."""

from __future__ import annotations

from dataclasses import replace
import json
from pathlib import Path
import os
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

from youtube_draft.separate import (
    EXPECTED_REFERENCE_COUNTS,
    SeparationError,
    SeparationResult,
    load_reference,
    separate_approach_a,
    separate_approach_c,
    separate_voices,
)
from youtube_draft.transcribe import TranscriptionResult


PROJECT_ROOT = Path(__file__).resolve().parents[1]
REFERENCE = (
    PROJECT_ROOT
    / "test-data"
    / "jesus"
    / "satb-bars31-57-transcription-v2.json"
)


def note(
    pitch: int,
    start: float,
    end: float,
    velocity: int = 80,
) -> dict[str, int | float]:
    return {
        "pitch": pitch,
        "start": start,
        "end": end,
        "velocity": velocity,
    }


def synthetic_record(
    path: Path,
    notes: list[dict[str, int | float]],
) -> TranscriptionResult:
    pitches = [int(item["pitch"]) for item in notes]
    result = TranscriptionResult(
        job_id="synthetic-job",
        source_wav="synthetic.wav",
        midi_path="synthetic.mid",
        duration_sec=max(
            (float(item["end"]) for item in notes),
            default=0.0,
        ),
        sample_rate=44100,
        note_count=len(notes),
        pitch_min=min(pitches) if pitches else None,
        pitch_max=max(pitches) if pitches else None,
        notes=notes,
        warning=None,
        created_at="2026-12-01T00:00:00+00:00",
        status="ok",
    )
    result.save(path)
    return result


class ReferenceLoaderTests(unittest.TestCase):
    def test_reference_loader_verified_counts(self) -> None:
        loaded = load_reference(REFERENCE)
        self.assertEqual(
            {voice: len(values) for voice, values in loaded.items()},
            EXPECTED_REFERENCE_COUNTS,
        )

    def test_reference_instance_total_is_383(self) -> None:
        loaded = load_reference(REFERENCE)
        self.assertEqual(sum(map(len, loaded.values())), 383)

    def test_distinct_xml_fact_is_not_instance_total(self) -> None:
        loaded = load_reference(REFERENCE)
        # The distinct MusicXML count is 310. The JSON-derived evaluation
        # reference intentionally contains 383 singing-voice instances.
        self.assertNotEqual(sum(map(len, loaded.values())), 310)
        self.assertEqual(383 - 310, 73)

    def test_reference_lists_are_sorted(self) -> None:
        loaded = load_reference(REFERENCE)
        for values in loaded.values():
            self.assertEqual(
                values,
                sorted(
                    values,
                    key=lambda item: (
                        float(item["start"]),
                        int(item["pitch"]),
                        float(item["end"]),
                    ),
                ),
            )

    def test_missing_reference_has_stable_reason(self) -> None:
        with self.assertRaises(SeparationError) as raised:
            load_reference(PROJECT_ROOT / "does-not-exist.json")
        self.assertEqual(raised.exception.reason, "reference_not_found")

    def test_tampered_reference_is_invalid(self) -> None:
        payload = json.loads(REFERENCE.read_text(encoding="utf-8"))

        def remove_first_note(value: object) -> bool:
            if isinstance(value, dict):
                for key, child in value.items():
                    if key in {
                        "soprano",
                        "Soprano",
                        "S",
                        "s",
                    }:
                        if isinstance(child, list) and child:
                            child.pop()
                            return True
                        if isinstance(child, dict):
                            for notes_key in (
                                "notes",
                                "note_list",
                                "events",
                                "sequence",
                            ):
                                notes = child.get(notes_key)
                                if isinstance(notes, list) and notes:
                                    notes.pop()
                                    return True
                    if remove_first_note(child):
                        return True
            elif isinstance(value, list):
                for child in value:
                    if remove_first_note(child):
                        return True
            return False

        self.assertTrue(remove_first_note(payload))
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "tampered.json"
            path.write_text(
                json.dumps(payload, ensure_ascii=False),
                encoding="utf-8",
            )
            with self.assertRaises(SeparationError) as raised:
                load_reference(path)
        self.assertEqual(raised.exception.reason, "reference_invalid")


class ApproachATests(unittest.TestCase):
    def test_every_note_enters_exactly_one_bucket(self) -> None:
        source = [
            note(72, 0.0, 0.5),
            note(67, 0.0, 0.5),
            note(60, 0.0, 0.5),
            note(48, 0.0, 0.5),
            note(100, 0.5, 1.0),
        ]
        voices, unassigned = separate_approach_a(source)
        identifiers = [
            int(item["input_note_id"])
            for values in voices.values()
            for item in values
        ] + [int(item["input_note_id"]) for item in unassigned]
        self.assertCountEqual(identifiers, range(len(source)))
        self.assertEqual(len(identifiers), len(set(identifiers)))

    def test_gross_out_of_range_note_is_unassigned(self) -> None:
        voices, unassigned = separate_approach_a([note(100, 0.0, 0.5)])
        self.assertEqual(sum(map(len, voices.values())), 0)
        self.assertEqual(len(unassigned), 1)
        self.assertEqual(unassigned[0]["pitch"], 100)

    def test_approach_a_is_deterministic(self) -> None:
        source = [
            note(72, 0.0, 0.4),
            note(64, 0.0, 0.4),
            note(57, 0.0, 0.4),
            note(48, 0.0, 0.4),
            note(74, 0.8, 1.2),
            note(65, 0.8, 1.2),
        ]
        self.assertEqual(
            separate_approach_a(source),
            separate_approach_a(source),
        )


class ApproachCTests(unittest.TestCase):
    def test_shared_note_can_appear_in_two_voices(self) -> None:
        # Establish converging Alto and Tenor tracks, then supply one shared
        # pitch without a distinct alternative at the following onset.
        source = [
            note(60, 0.0, 0.6),
            note(59, 0.0, 0.6),
            note(60, 0.8, 1.4),
        ]
        voices, unassigned = separate_approach_c(source, beam_width=128)
        shared_id = 2
        receiving = [
            voice
            for voice, values in voices.items()
            if any(
                int(item["input_note_id"]) == shared_id for item in values
            )
        ]
        self.assertGreaterEqual(len(receiving), 2)
        self.assertFalse(
            any(
                int(item["input_note_id"]) == shared_id
                for item in unassigned
            )
        )

    def test_outlier_is_not_silently_dropped(self) -> None:
        voices, unassigned = separate_approach_c(
            [note(110, 0.0, 0.1, velocity=30)]
        )
        self.assertEqual(sum(map(len, voices.values())), 0)
        self.assertEqual(
            [int(item["input_note_id"]) for item in unassigned],
            [0],
        )

    def test_all_input_identifiers_are_accounted_for(self) -> None:
        source = [
            note(76, 0.0, 0.5),
            note(69, 0.0, 0.5),
            note(60, 0.0, 0.5),
            note(48, 0.0, 0.5),
            note(92, 0.3, 0.4, velocity=25),
        ]
        voices, unassigned = separate_approach_c(source)
        accounted = {
            int(item["input_note_id"])
            for values in voices.values()
            for item in values
        }
        accounted.update(
            int(item["input_note_id"]) for item in unassigned
        )
        self.assertEqual(accounted, set(range(len(source))))

    def test_approach_c_is_deterministic(self) -> None:
        source = [
            note(72, 0.0, 0.7),
            note(65, 0.0, 0.7),
            note(57, 0.0, 0.7),
            note(48, 0.0, 0.7),
            note(74, 0.8, 1.5),
            note(67, 0.8, 1.5),
            note(59, 0.8, 1.5),
            note(50, 0.8, 1.5),
        ]
        first = separate_approach_c(source, beam_width=64)
        second = separate_approach_c(source, beam_width=64)
        self.assertEqual(first, second)

    def test_invalid_interval_fails_honestly(self) -> None:
        with self.assertRaises(SeparationError) as raised:
            separate_approach_c([note(60, 1.0, 1.0)])
        self.assertEqual(raised.exception.reason, "separation_failed")

    def test_nonfinite_time_fails_honestly(self) -> None:
        with self.assertRaises(SeparationError) as raised:
            separate_approach_c([note(60, float("nan"), 1.0)])
        self.assertEqual(raised.exception.reason, "separation_failed")


class PersistenceAndCliTests(unittest.TestCase):
    def test_result_round_trip(self) -> None:
        result = SeparationResult(
            job_id="round-trip",
            source_notes_path="notes.json",
            reference_path="reference.json",
            method="approach_a",
            voices={
                "soprano": [note(72, 0.0, 0.5)],
                "alto": [],
                "tenor": [],
                "bass": [],
            },
            unassigned=[note(100, 0.0, 0.1)],
            per_voice_eval=None,
            created_at="2026-12-01T00:00:00+00:00",
            warning="evaluation unavailable",
        )
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "result.separate.json"
            result.save(path)
            loaded = SeparationResult.load(path)
        self.assertEqual(loaded.to_dict(), result.to_dict())

    def test_evaluation_failure_still_saves(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            notes_path = root / "notes.json"
            synthetic_record(notes_path, [note(72, 0.0, 0.5)])

            fake_reference = {
                voice: [
                    {
                        "pitch": 72,
                        "start": 0.0,
                        "end": 0.5,
                    }
                ]
                for voice in (
                    "soprano",
                    "alto",
                    "tenor",
                    "bass",
                )
            }
            with (
                mock.patch(
                    "youtube_draft.separate.load_reference",
                    return_value=fake_reference,
                ),
                mock.patch(
                    "youtube_draft.separate.evaluate_notes",
                    side_effect=RuntimeError("mir_eval unavailable"),
                ),
            ):
                result = separate_voices(
                    notes_path,
                    root / "reference.json",
                    root,
                    method="approach_a",
                )

            self.assertIsNone(result.per_voice_eval)
            self.assertIn("evaluation_failed", result.warning or "")
            self.assertTrue(
                (root / f"{result.job_id}.separate.json").is_file()
            )

    def test_cli_smoke_with_tiny_synthetic_record(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            notes_path = root / "notes.json"
            synthetic_record(
                notes_path,
                [
                    note(72, 0.0, 0.5),
                    note(64, 0.0, 0.5),
                    note(57, 0.0, 0.5),
                    note(48, 0.0, 0.5),
                ],
            )
            environment = os.environ.copy()
            package_dir = PROJECT_ROOT / "youtube-draft"
            existing = environment.get("PYTHONPATH")
            environment["PYTHONPATH"] = (
                str(package_dir)
                if not existing
                else str(package_dir) + os.pathsep + existing
            )
            completed = subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "youtube_draft.separate",
                    str(notes_path),
                    "--reference",
                    str(REFERENCE),
                    "--method",
                    "approach_a",
                    "--out-dir",
                    str(root),
                ],
                cwd=PROJECT_ROOT,
                env=environment,
                capture_output=True,
                text=True,
                timeout=60,
                check=False,
            )

        self.assertEqual(
            completed.returncode,
            0,
            msg=f"stdout:\n{completed.stdout}\nstderr:\n{completed.stderr}",
        )
        self.assertIn("voice", completed.stdout)
        self.assertIn("unassigned=", completed.stdout)
        self.assertIn("verdict=", completed.stdout)

    def test_missing_notes_cli_is_nonzero_and_prints_reason(self) -> None:
        environment = os.environ.copy()
        package_dir = PROJECT_ROOT / "youtube-draft"
        environment["PYTHONPATH"] = str(package_dir)
        completed = subprocess.run(
            [
                sys.executable,
                "-m",
                "youtube_draft.separate",
                str(PROJECT_ROOT / "missing-notes.json"),
                "--reference",
                str(REFERENCE),
                "--method",
                "approach_a",
            ],
            cwd=PROJECT_ROOT,
            env=environment,
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
        self.assertNotEqual(completed.returncode, 0)
        self.assertIn("notes_not_found", completed.stderr)


if __name__ == "__main__":
    unittest.main()