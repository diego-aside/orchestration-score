from __future__ import annotations

from pathlib import Path
import tempfile
import unittest
import wave

from music21 import meter, note, stream, tempo
import numpy as np
from scipy.io import wavfile

from youtube_draft.synth import (
    render_musicxml_to_wav,
    render_notes_to_wav,
)


class SynthTests(unittest.TestCase):
    def test_a4_dominant_frequency_is_440_hz(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "a4.wav"
            render_notes_to_wav(
                [{"pitch": 69, "start": 0.0, "end": 1.0}],
                path,
                sample_rate=44100,
            )
            sample_rate, samples = wavfile.read(path)
            signal = samples.astype(np.float64)
            spectrum = np.abs(np.fft.rfft(signal))
            frequencies = np.fft.rfftfreq(len(signal), 1.0 / sample_rate)
            dominant = frequencies[int(np.argmax(spectrum))]
            self.assertLessEqual(abs(dominant - 440.0), 5.0)

    def test_written_file_is_valid_16_bit_pcm(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "note.wav"
            render_notes_to_wav(
                [{"pitch": 60, "start": 0.0, "end": 0.25}],
                path,
                sample_rate=22050,
            )

            sample_rate, samples = wavfile.read(path)
            self.assertEqual(sample_rate, 22050)
            self.assertEqual(samples.dtype, np.dtype("int16"))

            with wave.open(str(path), "rb") as wav_file:
                self.assertEqual(wav_file.getnchannels(), 1)
                self.assertEqual(wav_file.getsampwidth(), 2)
                self.assertEqual(wav_file.getframerate(), 22050)

    def test_many_notes_normalize_to_point_eight_nine_without_clipping(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "chord.wav"
            notes = [
                {"pitch": pitch, "start": 0.0, "end": 1.0}
                for pitch in range(48, 73)
            ]
            result = render_notes_to_wav(notes, path)
            _, samples = wavfile.read(path)
            measured_peak = float(np.max(np.abs(samples.astype(np.float64)))) / 32767

            self.assertLessEqual(measured_peak, 1.0)
            self.assertAlmostEqual(result["peak"], 0.89, places=10)
            self.assertAlmostEqual(measured_peak, 0.89, places=4)

    def test_duration_matches_last_note_end(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "duration.wav"
            result = render_notes_to_wav(
                [
                    {"pitch": 60, "start": 0.0, "end": 0.5},
                    {"pitch": 64, "start": 0.4, "end": 1.25},
                ],
                path,
                sample_rate=8000,
            )
            self.assertEqual(result["duration_sec"], 1.25)
            with wave.open(str(path), "rb") as wav_file:
                self.assertEqual(wav_file.getnframes(), 10000)

    def test_empty_notes_raise_value_error(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            with self.assertRaises(ValueError):
                render_notes_to_wav([], Path(temporary) / "empty.wav")

    def test_musicxml_render_has_expected_count_and_duration(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            xml_path = root / "fixture.musicxml"
            wav_path = root / "fixture.wav"

            score = stream.Score()
            part = stream.Part()
            part.insert(0, meter.TimeSignature("4/4"))
            part.insert(0, tempo.MetronomeMark(number=60))
            part.insert(0.0, note.Note(60, quarterLength=1))
            part.insert(1.0, note.Note(64, quarterLength=2))
            score.insert(0, part)
            score.write("musicxml", fp=str(xml_path))

            result = render_musicxml_to_wav(xml_path, wav_path)

            self.assertEqual(result["note_count"], 2)
            self.assertAlmostEqual(result["duration_sec"], 3.0)
            self.assertTrue(wav_path.is_file())

    def test_musicxml_without_tempo_raises_value_error(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            xml_path = root / "fixture.musicxml"
            score = stream.Score()
            part = stream.Part()
            part.insert(0, note.Note(60, quarterLength=1))
            score.insert(0, part)
            score.write("musicxml", fp=str(xml_path))

            with self.assertRaises(ValueError):
                render_musicxml_to_wav(xml_path, root / "fixture.wav")


if __name__ == "__main__":
    unittest.main()
