from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import json
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
import uuid

from fastapi.testclient import TestClient

from youtube_draft import beat, engrave, ingest, server, transcribe


VALID_URL = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
XML_BYTES = b'<?xml version="1.0"?><score-partwise version="4.0"/>'
POLL_TIMEOUT = 10.0


class ServerTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.jobs_dir = self.root / "jobs"
        self.transcriptions_dir = self.root / "transcriptions"
        self.jobs_dir.mkdir()
        self.transcriptions_dir.mkdir()

        self.measured_tempo = 123.5
        self.engrave_tempos: list[float] = []
        self.engrave_calls: list[dict[str, object]] = []

        self.patchers = [
            patch.object(
                server.ingest,
                "download_youtube_audio",
                side_effect=self.fake_ingest,
            ),
            patch.object(
                server.ingest,
                "_default_cookies_file",
                return_value=None,
            ),
            patch.object(
                server.transcribe,
                "transcribe_wav",
                side_effect=self.fake_transcribe,
            ),
            patch.object(
                server.beat,
                "analyze_beat",
                side_effect=self.fake_beat,
            ),
            patch.object(
                server.engrave,
                "engrave_draft",
                side_effect=self.fake_engrave,
            ),
        ]
        for patcher in self.patchers:
            patcher.start()

        self.app = server.create_app(
            jobs_dir=self.jobs_dir,
            transcriptions_dir=self.transcriptions_dir,
        )
        self.client = TestClient(self.app)

    def tearDown(self) -> None:
        self.client.close()
        for patcher in reversed(self.patchers):
            patcher.stop()
        self.temporary.cleanup()

    @staticmethod
    def now() -> str:
        return datetime.now(timezone.utc).isoformat()

    def fake_ingest(
        self,
        url: str,
        out_dir: str | Path,
        cookies_file: str | Path | None = None,
    ) -> ingest.JobRecord:
        output = Path(out_dir)
        output.mkdir(parents=True, exist_ok=True)
        wav_path = output / "dQw4w9WgXcQ.wav"
        wav_path.write_bytes(b"RIFF-fake-wav")
        record = ingest.JobRecord(
            job_id=uuid.uuid4().hex,
            source="youtube",
            video_id="dQw4w9WgXcQ",
            source_url=url,
            title="Test video",
            uploader="Test uploader",
            duration_sec=8.0,
            sample_rate=44100,
            wav_path=str(wav_path.resolve()),
            sha256="0" * 64,
            created_at=self.now(),
        )
        record.save(output / f"{record.job_id}.json")
        return record

    def fake_transcribe(
        self,
        wav_path: str | Path,
        out_dir: str | Path,
        model: str | Path | None = None,
    ) -> transcribe.TranscriptionResult:
        output = Path(out_dir)
        output.mkdir(parents=True, exist_ok=True)
        job_id = uuid.uuid4().hex
        midi_path = output / f"{job_id}_basic_pitch.mid"
        midi_path.write_bytes(b"MThd")
        result = transcribe.TranscriptionResult(
            job_id=job_id,
            source_wav=str(Path(wav_path).resolve()),
            midi_path=str(midi_path.resolve()),
            duration_sec=8.0,
            sample_rate=44100,
            note_count=2,
            pitch_min=48,
            pitch_max=64,
            notes=[
                {
                    "pitch": 48,
                    "start": 0.0,
                    "end": 0.5,
                    "velocity": 80,
                },
                {
                    "pitch": 64,
                    "start": 0.5,
                    "end": 1.0,
                    "velocity": 90,
                },
            ],
            warning=None,
            created_at=self.now(),
        )
        result.save(output / f"{job_id}.json")
        return result

    def fake_beat(
        self,
        wav_path: str | Path,
        out_dir: str | Path,
    ) -> beat.BeatResult:
        output = Path(out_dir)
        output.mkdir(parents=True, exist_ok=True)
        result = beat.BeatResult(
            job_id=uuid.uuid4().hex,
            source_wav=str(Path(wav_path).resolve()),
            tempo_bpm=self.measured_tempo,
            beat_count=4,
            beat_times=[0.0, 0.5, 1.0, 1.5],
            duration_sec=8.0,
            created_at=self.now(),
        )
        result.save(output / f"{result.job_id}.beat.json")
        return result

    def fake_engrave(
        self,
        notes_path: str | Path,
        beat_path: str | Path | None,
        out_dir: str | Path,
        voices_per_hand: int = 3,
    ) -> engrave.EngraveResult:
        self.assertIsNotNone(beat_path)
        loaded_beat = beat.BeatResult.load(beat_path)
        self.engrave_tempos.append(loaded_beat.tempo_bpm)
        self.engrave_calls.append(
            {
                "notes_path": str(notes_path),
                "beat_path": str(beat_path),
                "voices_per_hand": voices_per_hand,
            }
        )

        output = Path(out_dir)
        output.mkdir(parents=True, exist_ok=True)
        job_id = uuid.uuid4().hex
        musicxml_path = output / f"{job_id}.musicxml"
        musicxml_path.write_bytes(XML_BYTES)

        result = engrave.EngraveResult(
            job_id=job_id,
            source_notes=str(Path(notes_path).resolve()),
            source_beat=str(Path(beat_path).resolve()),
            musicxml_path=str(musicxml_path.resolve()),
            tempo_bpm=loaded_beat.tempo_bpm,
            measure_count=2,
            note_count=2,
            dropped_overlaps=0,
            dropped_leading_silence_sec=0.0,
            duration_sec=4.0,
            created_at=self.now(),
            voices_per_hand=voices_per_hand,
        )
        result.save(output / f"{job_id}.engrave.json")
        return result

    def submit(self, **overrides: object) -> str:
        body: dict[str, object] = {"source_url": VALID_URL}
        body.update(overrides)
        response = self.client.post("/jobs", json=body)
        self.assertEqual(response.status_code, 202, response.text)
        return response.json()["job_id"]

    def wait_for_status(
        self,
        job_id: str,
        expected: str,
        timeout: float = POLL_TIMEOUT,
    ) -> dict[str, object]:
        deadline = time.monotonic() + timeout
        last: dict[str, object] | None = None
        while time.monotonic() < deadline:
            response = self.client.get(f"/jobs/{job_id}")
            self.assertEqual(response.status_code, 200, response.text)
            last = response.json()
            if last["status"] == expected:
                return last
            time.sleep(0.01)
        self.fail(
            f"job {job_id} did not reach {expected}; last record was {last}"
        )

    def test_01_health_returns_ok(self) -> None:
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {"status": "ok", "version": "0.1.0"},
        )

    def test_02_create_job_returns_202_and_queued(self) -> None:
        response = self.client.post(
            "/jobs",
            json={"source_url": VALID_URL},
        )
        self.assertEqual(response.status_code, 202)
        payload = response.json()
        self.assertEqual(payload["status"], "queued")
        self.assertEqual(len(payload["job_id"]), 32)

    def test_03_invalid_url_returns_422_with_ingest_reason(self) -> None:
        response = self.client.post(
            "/jobs",
            json={"source_url": "https://example.com/not-youtube"},
        )
        self.assertEqual(response.status_code, 422)
        detail = response.json()["detail"]
        self.assertEqual(detail["reason"], "invalid_url")
        self.assertEqual(
            detail["message"],
            "Not a supported YouTube video URL",
        )

    def test_04_done_result_contains_required_fields(self) -> None:
        job_id = self.submit()
        record = self.wait_for_status(job_id, "done")
        self.assertEqual(record["stage"], "engrave")
        self.assertEqual(record["tempo_source"], "measured")
        self.assertEqual(record["tempo_bpm"], self.measured_tempo)
        self.assertEqual(record["result"]["note_count"], 2)
        self.assertEqual(record["result"]["measure_count"], 2)
        self.assertEqual(
            record["result"]["tempo_bpm"],
            self.measured_tempo,
        )
        self.assertTrue(record["result"]["musicxml_path"])

    def test_05_musicxml_returns_draft_bytes(self) -> None:
        job_id = self.submit()
        self.wait_for_status(job_id, "done")
        response = self.client.get(f"/jobs/{job_id}/musicxml")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.content, XML_BYTES)
        self.assertTrue(
            response.headers["content-type"].startswith("application/xml")
        )

    def test_06_musicxml_has_attachment_filename(self) -> None:
        job_id = self.submit()
        record = self.wait_for_status(job_id, "done")
        response = self.client.get(f"/jobs/{job_id}/musicxml")
        filename = Path(record["result"]["musicxml_path"]).name
        self.assertIn("attachment", response.headers["content-disposition"])
        self.assertIn(filename, response.headers["content-disposition"])

    def test_07_musicxml_for_queued_job_returns_409(self) -> None:
        entered = threading.Event()
        release = threading.Event()
        original = self.fake_ingest

        def blocking_ingest(*args: object, **kwargs: object) -> ingest.JobRecord:
            entered.set()
            self.assertTrue(release.wait(POLL_TIMEOUT))
            return original(*args, **kwargs)

        with patch.object(
            server.ingest,
            "download_youtube_audio",
            side_effect=blocking_ingest,
        ):
            first_id = self.submit()
            self.assertTrue(entered.wait(POLL_TIMEOUT))
            second_id = self.submit()
            record = self.client.get(f"/jobs/{second_id}").json()
            self.assertEqual(record["status"], "queued")

            response = self.client.get(f"/jobs/{second_id}/musicxml")
            self.assertEqual(response.status_code, 409)
            self.assertEqual(
                response.json()["detail"]["detail"],
                "job_not_done",
            )
            self.assertEqual(
                response.json()["detail"]["status"],
                "queued",
            )
            release.set()
            self.wait_for_status(first_id, "done")
            self.wait_for_status(second_id, "done")

    def test_08_musicxml_for_running_job_returns_409(self) -> None:
        entered = threading.Event()
        release = threading.Event()
        original = self.fake_ingest

        def blocking_ingest(*args: object, **kwargs: object) -> ingest.JobRecord:
            entered.set()
            self.assertTrue(release.wait(POLL_TIMEOUT))
            return original(*args, **kwargs)

        with patch.object(
            server.ingest,
            "download_youtube_audio",
            side_effect=blocking_ingest,
        ):
            job_id = self.submit()
            self.assertTrue(entered.wait(POLL_TIMEOUT))
            record = self.wait_for_status(job_id, "running")
            self.assertEqual(record["stage"], "ingest")

            response = self.client.get(f"/jobs/{job_id}/musicxml")
            self.assertEqual(response.status_code, 409)
            self.assertEqual(
                response.json()["detail"]["status"],
                "running",
            )
            release.set()
            self.wait_for_status(job_id, "done")

    def test_09_unknown_job_get_returns_404(self) -> None:
        response = self.client.get(f"/jobs/{'f' * 32}")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {"detail": "job_not_found"})

    def test_10_unknown_job_musicxml_returns_404(self) -> None:
        response = self.client.get(f"/jobs/{'e' * 32}/musicxml")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {"detail": "job_not_found"})

    def test_11_transcription_failure_is_honest(self) -> None:
        failure = transcribe.TranscriptionError(
            "transcription_failed",
            "exact fake failure",
        )
        with patch.object(
            server.transcribe,
            "transcribe_wav",
            side_effect=failure,
        ):
            job_id = self.submit()
            record = self.wait_for_status(job_id, "failed")

        self.assertEqual(record["stage"], "transcribe")
        self.assertEqual(
            record["error"],
            {
                "reason": "transcription_failed",
                "message": "exact fake failure",
            },
        )
        self.assertIsNone(record["result"])
        response = self.client.get(f"/jobs/{job_id}/musicxml")
        self.assertEqual(response.status_code, 409)
        self.assertEqual(
            response.json()["detail"]["status"],
            "failed",
        )
        self.assertEqual(
            list(self.transcriptions_dir.glob("*.musicxml")),
            [],
        )

    def test_12_supplied_tempo_is_used_for_engraving(self) -> None:
        job_id = self.submit(tempo_bpm=90.0)
        record = self.wait_for_status(job_id, "done")
        self.assertEqual(record["tempo_source"], "supplied")
        self.assertEqual(record["tempo_bpm"], 90.0)
        self.assertEqual(record["result"]["tempo_bpm"], 90.0)
        self.assertIn(90.0, self.engrave_tempos)

    def test_13_measured_tempo_is_used_when_unsupplied(self) -> None:
        job_id = self.submit()
        record = self.wait_for_status(job_id, "done")
        self.assertEqual(record["tempo_source"], "measured")
        self.assertEqual(record["tempo_bpm"], self.measured_tempo)
        self.assertIn(self.measured_tempo, self.engrave_tempos)

    def test_14_tempo_override_does_not_rewrite_measured_record(self) -> None:
        job_id = self.submit(tempo_bpm=88.0)
        self.wait_for_status(job_id, "done")

        measured_records = list(
            self.transcriptions_dir.glob("*.beat.json")
        )
        regular_records = [
            path
            for path in measured_records
            if not path.name.endswith(".override.beat.json")
        ]
        override_records = list(
            self.transcriptions_dir.glob("*.override.beat.json")
        )
        self.assertEqual(len(regular_records), 1)
        self.assertEqual(len(override_records), 1)
        self.assertEqual(
            beat.BeatResult.load(regular_records[0]).tempo_bpm,
            self.measured_tempo,
        )
        self.assertEqual(
            beat.BeatResult.load(override_records[0]).tempo_bpm,
            88.0,
        )

    def test_15_single_worker_keeps_second_job_queued(self) -> None:
        entered = threading.Event()
        release = threading.Event()
        call_count = 0
        call_lock = threading.Lock()
        original = self.fake_ingest

        def first_ingest_blocks(
            *args: object,
            **kwargs: object,
        ) -> ingest.JobRecord:
            nonlocal call_count
            with call_lock:
                call_count += 1
                current = call_count
            if current == 1:
                entered.set()
                self.assertTrue(release.wait(POLL_TIMEOUT))
            return original(*args, **kwargs)

        with patch.object(
            server.ingest,
            "download_youtube_audio",
            side_effect=first_ingest_blocks,
        ):
            first_id = self.submit()
            self.assertTrue(entered.wait(POLL_TIMEOUT))
            second_id = self.submit()

            first = self.client.get(f"/jobs/{first_id}").json()
            second = self.client.get(f"/jobs/{second_id}").json()
            self.assertEqual(first["status"], "running")
            self.assertEqual(second["status"], "queued")
            self.assertEqual(call_count, 1)

            release.set()
            self.wait_for_status(first_id, "done")
            self.wait_for_status(second_id, "done")
            self.assertEqual(call_count, 2)

    def test_16_job_record_is_persisted(self) -> None:
        job_id = self.submit()
        expected = self.wait_for_status(job_id, "done")
        record_path = self.jobs_dir / f"{job_id}.job.json"
        self.assertTrue(record_path.is_file())

        stored = json.loads(record_path.read_text(encoding="utf-8"))
        self.assertEqual(stored, expected)

    def test_17_second_app_reloads_job_from_disk(self) -> None:
        job_id = self.submit(voices_per_hand=4)
        expected = self.wait_for_status(job_id, "done")

        second_app = server.create_app(
            jobs_dir=self.jobs_dir,
            transcriptions_dir=self.transcriptions_dir,
        )
        with TestClient(second_app) as second_client:
            response = second_client.get(f"/jobs/{job_id}")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), expected)
        self.assertEqual(response.json()["voices_per_hand"], 4)

    def test_18_requested_voice_count_reaches_engraver(self) -> None:
        job_id = self.submit(voices_per_hand=5)
        self.wait_for_status(job_id, "done")
        self.assertEqual(self.engrave_calls[-1]["voices_per_hand"], 5)

    def test_19_job_response_has_complete_shape(self) -> None:
        job_id = self.submit()
        record = self.wait_for_status(job_id, "done")
        self.assertEqual(
            set(record),
            {
                "job_id",
                "status",
                "stage",
                "source_url",
                "tempo_bpm",
                "tempo_source",
                "voices_per_hand",
                "error",
                "result",
                "created_at",
                "updated_at",
            },
        )
        self.assertEqual(record["source_url"], VALID_URL)
        self.assertIsNone(record["error"])

    def test_20_configured_cors_origin_replaces_defaults(self) -> None:
        test_origin = "https://editor.example.test"
        with patch.dict(
            "os.environ",
            {"SIDECAR_CORS_ORIGINS": f"  {test_origin},,  "},
        ):
            cors_app = server.create_app(
                jobs_dir=self.jobs_dir,
                transcriptions_dir=self.transcriptions_dir,
            )

        with TestClient(cors_app) as cors_client:
            preflight = cors_client.options(
                "/health",
                headers={
                    "Origin": test_origin,
                    "Access-Control-Request-Method": "GET",
                },
            )
            self.assertEqual(preflight.status_code, 200)
            self.assertEqual(
                preflight.headers.get("access-control-allow-origin"),
                test_origin,
            )

            response = cors_client.get(
                "/health",
                headers={"Origin": test_origin},
            )
            self.assertEqual(
                response.headers.get("access-control-allow-origin"),
                test_origin,
            )

            localhost_response = cors_client.get(
                "/health",
                headers={"Origin": "http://localhost:4173"},
            )
            self.assertIsNone(
                localhost_response.headers.get(
                    "access-control-allow-origin"
                )
            )


if __name__ == "__main__":
    unittest.main()
