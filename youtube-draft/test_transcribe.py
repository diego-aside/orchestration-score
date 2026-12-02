import contextlib
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest import mock

import pretty_midi

from youtube_draft import transcribe


def write_midi(path, note_specs):
    midi = pretty_midi.PrettyMIDI()
    instrument = pretty_midi.Instrument(program=0)
    for pitch, start, end, velocity in note_specs:
        instrument.notes.append(
            pretty_midi.Note(
                pitch=pitch,
                start=start,
                end=end,
                velocity=velocity,
            )
        )
    midi.instruments.append(instrument)
    midi.write(str(path))


class TranscribeTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.wav = self.root / "input.wav"
        self.wav.write_bytes(b"fake wav")
        self.out_dir = self.root / "out"

    def tearDown(self):
        self.temp_dir.cleanup()

    def fake_successful_run(self, note_specs):
        def run(command, **kwargs):
            output_dir = Path(command[-2])
            output_dir.mkdir(parents=True, exist_ok=True)
            write_midi(
                output_dir / "generated_basic_pitch.mid",
                note_specs,
            )
            return subprocess.CompletedProcess(
                command,
                returncode=0,
                stdout="done",
                stderr="",
            )

        return run

    @mock.patch.object(transcribe, "_probe_wav", return_value=(12.5, 48000))
    @mock.patch.object(
        transcribe,
        "_resolve_tool",
        return_value="/venv/bin/basic-pitch",
    )
    def test_success_parses_and_sorts_notes(self, _resolve, _probe):
        note_specs = [
            (72, 1.0, 1.5, 80),
            (67, 0.25, 0.75, 90),
            (60, 1.0, 2.0, 70),
        ]
        with mock.patch.object(
            transcribe.subprocess,
            "run",
            side_effect=self.fake_successful_run(note_specs),
        ):
            result = transcribe.transcribe_wav(self.wav, self.out_dir)

        self.assertEqual(result.note_count, 3)
        self.assertEqual(result.pitch_min, 60)
        self.assertEqual(result.pitch_max, 72)
        self.assertEqual(
            [(note["start"], note["pitch"]) for note in result.notes],
            [(0.25, 67), (1.0, 60), (1.0, 72)],
        )
        self.assertEqual(result.duration_sec, 12.5)
        self.assertEqual(result.sample_rate, 48000)
        self.assertEqual(result.status, "ok")
        self.assertIsNone(result.warning)
        self.assertTrue(Path(result.midi_path).is_file())

    @mock.patch.object(transcribe, "_probe_wav", return_value=(3.0, 44100))
    @mock.patch.object(
        transcribe,
        "_resolve_tool",
        return_value="/venv/bin/basic-pitch",
    )
    def test_success_saves_json_and_round_trips(self, _resolve, _probe):
        with mock.patch.object(
            transcribe.subprocess,
            "run",
            side_effect=self.fake_successful_run(
                [(64, 0.1, 0.9, 100)]
            ),
        ):
            result = transcribe.transcribe_wav(self.wav, self.out_dir)

        record_path = self.out_dir / f"{result.job_id}.json"
        self.assertTrue(record_path.is_file())
        loaded = transcribe.TranscriptionResult.load(record_path)
        self.assertEqual(loaded.to_dict(), result.to_dict())

        second_path = self.root / "copy.json"
        loaded.save(second_path)
        copied = transcribe.TranscriptionResult.load(second_path)
        self.assertEqual(copied.to_dict(), result.to_dict())

    @mock.patch.object(transcribe.subprocess, "run")
    def test_missing_wav_does_not_run_subprocess(self, run):
        with self.assertRaises(transcribe.TranscriptionError) as raised:
            transcribe.transcribe_wav(
                self.root / "missing.wav",
                self.out_dir,
            )

        self.assertEqual(raised.exception.reason, "wav_not_found")
        run.assert_not_called()

    @mock.patch.object(transcribe, "_probe_wav", return_value=(1.0, 48000))
    @mock.patch.object(transcribe, "_resolve_tool", return_value=None)
    @mock.patch.object(transcribe.subprocess, "run")
    def test_missing_basic_pitch_binary(self, run, _resolve, _probe):
        with self.assertRaises(transcribe.TranscriptionError) as raised:
            transcribe.transcribe_wav(self.wav, self.out_dir)

        self.assertEqual(raised.exception.reason, "basic_pitch_missing")
        self.assertIn(
            "venv/bin/pip install -r requirements.txt",
            raised.exception.detail,
        )
        run.assert_not_called()

    @mock.patch.object(transcribe, "_probe_wav", return_value=(1.0, 48000))
    @mock.patch.object(
        transcribe,
        "_resolve_tool",
        return_value="/venv/bin/basic-pitch",
    )
    def test_nonzero_exit_reports_only_last_five_stderr_lines(
        self,
        _resolve,
        _probe,
    ):
        stderr = "\n".join(f"line {number}" for number in range(1, 8))
        completed = subprocess.CompletedProcess(
            ["basic-pitch"],
            returncode=2,
            stdout="",
            stderr=stderr,
        )
        with mock.patch.object(
            transcribe.subprocess,
            "run",
            return_value=completed,
        ):
            with self.assertRaises(transcribe.TranscriptionError) as raised:
                transcribe.transcribe_wav(self.wav, self.out_dir)

        self.assertEqual(raised.exception.reason, "transcription_failed")
        self.assertNotIn("line 2\n", raised.exception.detail)
        self.assertEqual(
            raised.exception.detail.splitlines(),
            ["line 3", "line 4", "line 5", "line 6", "line 7"],
        )

    @mock.patch.object(transcribe, "_probe_wav", return_value=(1.0, 48000))
    @mock.patch.object(
        transcribe,
        "_resolve_tool",
        return_value="/venv/bin/basic-pitch",
    )
    def test_timeout_has_stable_reason(self, _resolve, _probe):
        with mock.patch.object(
            transcribe.subprocess,
            "run",
            side_effect=subprocess.TimeoutExpired(
                cmd=["basic-pitch"],
                timeout=1800,
            ),
        ):
            with self.assertRaises(transcribe.TranscriptionError) as raised:
                transcribe.transcribe_wav(self.wav, self.out_dir)

        self.assertEqual(raised.exception.reason, "transcription_timeout")

    @mock.patch.object(transcribe, "_probe_wav", return_value=(1.0, 48000))
    @mock.patch.object(
        transcribe,
        "_resolve_tool",
        return_value="/venv/bin/basic-pitch",
    )
    def test_success_without_midi_is_error(self, _resolve, _probe):
        completed = subprocess.CompletedProcess(
            ["basic-pitch"],
            returncode=0,
            stdout="done",
            stderr="",
        )
        with mock.patch.object(
            transcribe.subprocess,
            "run",
            return_value=completed,
        ):
            with self.assertRaises(transcribe.TranscriptionError) as raised:
                transcribe.transcribe_wav(self.wav, self.out_dir)

        self.assertEqual(raised.exception.reason, "midi_not_found")

    @mock.patch.object(transcribe, "_probe_wav", return_value=(1.0, 48000))
    @mock.patch.object(
        transcribe,
        "_resolve_tool",
        return_value="/venv/bin/basic-pitch",
    )
    def test_multiple_matching_midis_are_rejected(self, _resolve, _probe):
        def fake_run(command, **kwargs):
            output_dir = Path(command[-2])
            output_dir.mkdir(parents=True, exist_ok=True)
            write_midi(output_dir / "one_basic_pitch.mid", [])
            write_midi(output_dir / "two_basic_pitch.mid", [])
            return subprocess.CompletedProcess(
                command,
                returncode=0,
                stdout="",
                stderr="",
            )

        with mock.patch.object(
            transcribe.subprocess,
            "run",
            side_effect=fake_run,
        ):
            with self.assertRaises(transcribe.TranscriptionError) as raised:
                transcribe.transcribe_wav(self.wav, self.out_dir)

        self.assertEqual(raised.exception.reason, "midi_not_found")
        self.assertIn("found 2", raised.exception.detail)

    @mock.patch.object(transcribe, "_probe_wav", return_value=(1.0, 48000))
    @mock.patch.object(
        transcribe,
        "_resolve_tool",
        return_value="/venv/bin/basic-pitch",
    )
    def test_second_run_in_same_out_dir_succeeds(self, _resolve, _probe):
        """A stale MIDI from an earlier run must not reject the next run."""
        first_wav = self.root / "first.wav"
        first_wav.write_bytes(b"fake wav")
        second_wav = self.root / "second.wav"
        second_wav.write_bytes(b"fake wav")

        def fake_run(command, **kwargs):
            output_dir = Path(command[-2])
            output_dir.mkdir(parents=True, exist_ok=True)
            source = Path(command[-1])
            write_midi(
                output_dir / f"{source.stem}_basic_pitch.mid",
                [(60, 0.0, 1.0, 90)],
            )
            return subprocess.CompletedProcess(
                command,
                returncode=0,
                stdout="done",
                stderr="",
            )

        with mock.patch.object(
            transcribe.subprocess,
            "run",
            side_effect=fake_run,
        ):
            first = transcribe.transcribe_wav(first_wav, self.out_dir)
            second = transcribe.transcribe_wav(second_wav, self.out_dir)

        self.assertEqual(first.note_count, 1)
        self.assertEqual(second.note_count, 1)
        self.assertNotEqual(first.midi_path, second.midi_path)
        self.assertTrue(Path(first.midi_path).is_file())
        self.assertTrue(Path(second.midi_path).is_file())

    @mock.patch.object(transcribe, "_probe_wav", return_value=(1.0, 48000))
    @mock.patch.object(
        transcribe,
        "_resolve_tool",
        return_value="/venv/bin/basic-pitch",
    )
    def test_same_file_retranscription_overwrites(self, _resolve, _probe):
        """Basic Pitch refuses to overwrite an existing output MIDI.

        It still exits 0, so without a pre-delete the second run of the
        same file would fail with midi_not_found. The fake mimics the
        skip: it only writes when the target file is absent.
        """
        target = self.out_dir / "input_basic_pitch.mid"

        def fake_run(command, **kwargs):
            output_dir = Path(command[-2])
            output_dir.mkdir(parents=True, exist_ok=True)
            if not target.is_file():
                write_midi(target, [(60, 0.0, 1.0, 90)])
            return subprocess.CompletedProcess(
                command,
                returncode=0,
                stdout="done",
                stderr="",
            )

        with mock.patch.object(
            transcribe.subprocess,
            "run",
            side_effect=fake_run,
        ):
            first = transcribe.transcribe_wav(self.wav, self.out_dir)
            second = transcribe.transcribe_wav(self.wav, self.out_dir)

        self.assertEqual(first.note_count, 1)
        self.assertEqual(second.note_count, 1)
        self.assertEqual(first.midi_path, second.midi_path)

    @mock.patch.object(transcribe, "_probe_wav", return_value=(1.0, 48000))
    @mock.patch.object(
        transcribe,
        "_resolve_tool",
        return_value="/venv/bin/basic-pitch",
    )
    def test_invalid_midi_is_parse_error(self, _resolve, _probe):
        def fake_run(command, **kwargs):
            output_dir = Path(command[-2])
            output_dir.mkdir(parents=True, exist_ok=True)
            (output_dir / "bad_basic_pitch.mid").write_bytes(b"not midi")
            return subprocess.CompletedProcess(
                command,
                returncode=0,
                stdout="",
                stderr="",
            )

        with mock.patch.object(
            transcribe.subprocess,
            "run",
            side_effect=fake_run,
        ):
            with self.assertRaises(transcribe.TranscriptionError) as raised:
                transcribe.transcribe_wav(self.wav, self.out_dir)

        self.assertEqual(raised.exception.reason, "midi_parse_failed")

    @mock.patch.object(transcribe, "_probe_wav", return_value=(2.0, 48000))
    @mock.patch.object(
        transcribe,
        "_resolve_tool",
        return_value="/venv/bin/basic-pitch",
    )
    def test_zero_notes_is_valid_with_warning(self, _resolve, _probe):
        with mock.patch.object(
            transcribe.subprocess,
            "run",
            side_effect=self.fake_successful_run([]),
        ):
            result = transcribe.transcribe_wav(self.wav, self.out_dir)

        self.assertEqual(result.note_count, 0)
        self.assertIsNone(result.pitch_min)
        self.assertIsNone(result.pitch_max)
        self.assertEqual(result.notes, [])
        self.assertEqual(result.warning, "no notes detected")

    @mock.patch.object(transcribe, "_probe_wav", return_value=(1.0, 48000))
    @mock.patch.object(
        transcribe,
        "_resolve_tool",
        return_value="/venv/bin/basic-pitch",
    )
    def test_model_option_is_added_only_when_given(self, _resolve, _probe):
        commands = []

        def fake_run(command, **kwargs):
            commands.append(command)
            output_dir = Path(command[-2])
            output_dir.mkdir(parents=True, exist_ok=True)
            write_midi(output_dir / "result_basic_pitch.mid", [])
            return subprocess.CompletedProcess(
                command,
                returncode=0,
                stdout="",
                stderr="",
            )

        with mock.patch.object(
            transcribe.subprocess,
            "run",
            side_effect=fake_run,
        ):
            transcribe.transcribe_wav(
                self.wav,
                self.out_dir,
                model="custom-model.tflite",
            )

        self.assertEqual(
            commands[0][:3],
            [
                "/venv/bin/basic-pitch",
                "--model",
                "custom-model.tflite",
            ],
        )
        self.assertEqual(commands[0][-2], str(self.out_dir.resolve()))
        self.assertEqual(commands[0][-1], str(self.wav.resolve()))

    @mock.patch.object(transcribe, "_probe_wav", return_value=(1.0, 48000))
    @mock.patch.object(
        transcribe,
        "_resolve_tool",
        return_value="/venv/bin/basic-pitch",
    )
    def test_default_run_uses_onnx_serialization(self, _resolve, _probe):
        """Without an explicit model, the bundled ONNX model is forced.

        Basic Pitch 0.4.0 pins tensorflow<2.15.1, which has no Python 3.12
        wheel, so the TensorFlow path cannot be installed on this machine.
        """
        commands = []

        def fake_run(command, **kwargs):
            commands.append(command)
            output_dir = Path(command[-2])
            output_dir.mkdir(parents=True, exist_ok=True)
            write_midi(output_dir / "result_basic_pitch.mid", [])
            return subprocess.CompletedProcess(
                command,
                returncode=0,
                stdout="",
                stderr="",
            )

        with mock.patch.object(
            transcribe.subprocess,
            "run",
            side_effect=fake_run,
        ):
            transcribe.transcribe_wav(self.wav, self.out_dir)

        self.assertEqual(
            commands[0][:3],
            [
                "/venv/bin/basic-pitch",
                "--model-serialization",
                "onnx",
            ],
        )
        self.assertNotIn("--model", commands[0])

    def test_result_from_dict_normalizes_note_types(self):
        data = {
            "job_id": "abc",
            "source_wav": "/tmp/source.wav",
            "midi_path": "/tmp/output.mid",
            "duration_sec": "2.5",
            "sample_rate": "48000",
            "note_count": "1",
            "pitch_min": "60",
            "pitch_max": "60",
            "notes": [
                {
                    "pitch": "60",
                    "start": "0.25",
                    "end": "1.0",
                    "velocity": "90",
                }
            ],
            "warning": None,
            "created_at": "2026-11-30T00:00:00+00:00",
            "status": "ok",
        }

        result = transcribe.TranscriptionResult.from_dict(data)

        self.assertEqual(result.duration_sec, 2.5)
        self.assertEqual(result.sample_rate, 48000)
        self.assertEqual(
            result.notes,
            [
                {
                    "pitch": 60,
                    "start": 0.25,
                    "end": 1.0,
                    "velocity": 90,
                }
            ],
        )

    def test_cli_success_prints_result_json(self):
        expected = transcribe.TranscriptionResult(
            job_id="job123",
            source_wav=str(self.wav),
            midi_path=str(self.root / "output.mid"),
            duration_sec=2.0,
            sample_rate=48000,
            note_count=1,
            pitch_min=60,
            pitch_max=60,
            notes=[
                {
                    "pitch": 60,
                    "start": 0.0,
                    "end": 1.0,
                    "velocity": 100,
                }
            ],
            warning=None,
            created_at="2026-11-30T00:00:00+00:00",
            status="ok",
        )
        stdout = io.StringIO()
        stderr = io.StringIO()

        with mock.patch.object(
            transcribe,
            "transcribe_wav",
            return_value=expected,
        ):
            with contextlib.redirect_stdout(stdout):
                with contextlib.redirect_stderr(stderr):
                    exit_code = transcribe.main(
                        [
                            str(self.wav),
                            "--out-dir",
                            str(self.out_dir),
                        ]
                    )

        self.assertEqual(exit_code, 0)
        self.assertEqual(json.loads(stdout.getvalue()), expected.to_dict())
        self.assertEqual(stderr.getvalue(), "")

    def test_cli_error_prints_error_json_to_stderr(self):
        stdout = io.StringIO()
        stderr = io.StringIO()

        with mock.patch.object(
            transcribe,
            "transcribe_wav",
            side_effect=transcribe.TranscriptionError(
                "wav_not_found",
                "missing input",
            ),
        ):
            with contextlib.redirect_stdout(stdout):
                with contextlib.redirect_stderr(stderr):
                    exit_code = transcribe.main([str(self.wav)])

        self.assertEqual(exit_code, 1)
        self.assertEqual(stdout.getvalue(), "")
        self.assertEqual(
            json.loads(stderr.getvalue()),
            {"error": "wav_not_found", "detail": "missing input"},
        )


if __name__ == "__main__":
    unittest.main()
