import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from youtube_draft.beat import (
    BeatError,
    BeatResult,
    analyze_beat,
    main,
)


class BeatTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.wav_path = self.root / "input.wav"
        self.wav_path.touch()
        self.out_dir = self.root / "results"

    def tearDown(self):
        self.temp_dir.cleanup()

    @patch("youtube_draft.beat.librosa.beat.beat_track")
    @patch("youtube_draft.beat.librosa.load")
    def test_success_path(self, mock_load, mock_beat_track):
        mock_load.return_value = ([0.0, 0.1, -0.1, 0.0], 2)
        mock_beat_track.return_value = (120.5, [0.5, 1.0, 1.5])

        result = analyze_beat(self.wav_path, self.out_dir)

        self.assertEqual(result.tempo_bpm, 120.5)
        self.assertEqual(result.beat_count, 3)
        self.assertEqual(result.beat_times, [0.5, 1.0, 1.5])
        self.assertEqual(result.duration_sec, 2.0)
        self.assertEqual(result.status, "ok")
        mock_load.assert_called_once_with(self.wav_path, sr=22050, mono=True)
        mock_beat_track.assert_called_once_with(
            y=[0.0, 0.1, -0.1, 0.0],
            sr=2,
            units="time",
        )

    @patch("youtube_draft.beat.librosa.beat.beat_track")
    @patch("youtube_draft.beat.librosa.load")
    def test_result_is_saved_and_round_trips(
        self, mock_load, mock_beat_track
    ):
        mock_load.return_value = ([0.0] * 10, 5)
        mock_beat_track.return_value = (98.25, [0.25, 0.75])

        result = analyze_beat(self.wav_path, self.out_dir)
        record_path = self.out_dir / f"{result.job_id}.beat.json"

        self.assertTrue(record_path.is_file())
        loaded = BeatResult.load(record_path)
        self.assertEqual(loaded, result)

        second_path = self.root / "nested" / "copy.beat.json"
        result.save(second_path)
        self.assertEqual(BeatResult.load(second_path), result)

    @patch("youtube_draft.beat.librosa.load")
    def test_missing_wav_raises_without_librosa_call(self, mock_load):
        missing_path = self.root / "missing.wav"

        with self.assertRaises(BeatError) as caught:
            analyze_beat(missing_path, self.out_dir)

        self.assertEqual(caught.exception.reason, "wav_not_found")
        self.assertIn("missing.wav", caught.exception.detail)
        mock_load.assert_not_called()

    @patch("youtube_draft.beat.librosa.load")
    def test_librosa_exception_becomes_beat_failed(self, mock_load):
        mock_load.side_effect = RuntimeError("decoder failed")

        with self.assertRaises(BeatError) as caught:
            analyze_beat(self.wav_path, self.out_dir)

        self.assertEqual(caught.exception.reason, "beat_failed")
        self.assertEqual(caught.exception.detail, "decoder failed")

    @patch("youtube_draft.beat.librosa.beat.beat_track")
    @patch("youtube_draft.beat.librosa.load")
    def test_unsorted_beat_times_are_sorted(
        self, mock_load, mock_beat_track
    ):
        mock_load.return_value = ([0.0] * 8, 4)
        mock_beat_track.return_value = (110.0, [1.5, 0.5, 1.0])

        result = analyze_beat(self.wav_path, self.out_dir)

        self.assertEqual(result.beat_times, [0.5, 1.0, 1.5])
        self.assertEqual(result.beat_count, 3)

    @patch("youtube_draft.beat.librosa.beat.beat_track")
    @patch("youtube_draft.beat.librosa.load")
    def test_cli_success_prints_result_json(
        self, mock_load, mock_beat_track
    ):
        mock_load.return_value = ([0.0] * 6, 3)
        mock_beat_track.return_value = (120.5, [0.5, 1.0])
        stdout = io.StringIO()
        stderr = io.StringIO()

        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            main([str(self.wav_path), "--out-dir", str(self.out_dir)])

        output = json.loads(stdout.getvalue())
        self.assertEqual(output["tempo_bpm"], 120.5)
        self.assertEqual(output["beat_count"], 2)
        self.assertEqual(output["beat_times"], [0.5, 1.0])
        self.assertEqual(output["status"], "ok")
        self.assertEqual(stderr.getvalue(), "")

    @patch("youtube_draft.beat.librosa.load")
    def test_cli_error_exits_one_and_prints_error_json(self, mock_load):
        missing_path = self.root / "missing.wav"
        stdout = io.StringIO()
        stderr = io.StringIO()

        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            with self.assertRaises(SystemExit) as caught:
                main([str(missing_path), "--out-dir", str(self.out_dir)])

        self.assertEqual(caught.exception.code, 1)
        self.assertEqual(stdout.getvalue(), "")
        error = json.loads(stderr.getvalue())
        self.assertEqual(error["error"], "wav_not_found")
        self.assertIn("missing.wav", error["detail"])
        mock_load.assert_not_called()

    def test_from_dict_normalizes_string_numbers(self):
        result = BeatResult.from_dict(
            {
                "job_id": 123,
                "source_wav": Path("example.wav"),
                "tempo_bpm": "120.5",
                "beat_count": "3",
                "beat_times": ["0.5", "1.0", "1.5"],
                "duration_sec": "2.25",
                "created_at": "2026-11-30T00:00:00+00:00",
                "status": "ok",
            }
        )

        self.assertEqual(result.job_id, "123")
        self.assertEqual(result.source_wav, "example.wav")
        self.assertIsInstance(result.tempo_bpm, float)
        self.assertEqual(result.tempo_bpm, 120.5)
        self.assertIsInstance(result.beat_count, int)
        self.assertEqual(result.beat_count, 3)
        self.assertEqual(result.beat_times, [0.5, 1.0, 1.5])
        self.assertTrue(all(isinstance(value, float) for value in result.beat_times))
        self.assertEqual(result.duration_sec, 2.25)

    def test_unsupported_error_reason_is_rejected(self):
        with self.assertRaises(ValueError):
            BeatError("unknown_reason", "not supported")


if __name__ == "__main__":
    unittest.main()
