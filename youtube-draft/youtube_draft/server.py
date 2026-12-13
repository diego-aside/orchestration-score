"""Local HTTP sidecar for the YouTube draft pipeline.

The server listens on port 8787 by default. A single worker runs at most one
pipeline job at a time. Failed jobs never create or serve stub MusicXML files.
"""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import queue
import threading
from typing import Any, Literal
import uuid

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from pydantic import BaseModel, Field
import uvicorn

from . import beat, engrave, ingest, omr, transcribe


VERSION = "0.1.0"
PACKAGE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_JOBS_DIR = PACKAGE_DIR / "jobs"
DEFAULT_TRANSCRIPTIONS_DIR = PACKAGE_DIR / "transcriptions"
DEFAULT_ALLOWED_ORIGINS = [
    "http://127.0.0.1:4173",
    "http://localhost:4173",
]

JobStatus = Literal["queued", "running", "done", "failed"]
JobStage = Literal["ingest", "transcribe", "beat", "engrave"]


def _allowed_origins() -> list[str]:
    configured = os.environ.get("SIDECAR_CORS_ORIGINS", "")
    origins = [
        origin.strip()
        for origin in configured.split(",")
        if origin.strip()
    ]
    return origins or DEFAULT_ALLOWED_ORIGINS.copy()


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


@dataclass
class ServerJobRecord:
    """Persistent state for one sidecar pipeline job."""

    job_id: str
    status: JobStatus
    stage: JobStage | None
    source_url: str
    tempo_bpm: float | None
    tempo_source: Literal["measured", "supplied"] | None
    voices_per_hand: int
    error: dict[str, str] | None
    result: dict[str, Any] | None
    created_at: str
    updated_at: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "ServerJobRecord":
        return cls(
            job_id=str(data["job_id"]),
            status=str(data["status"]),
            stage=None if data.get("stage") is None else str(data["stage"]),
            source_url=str(data["source_url"]),
            tempo_bpm=(
                None
                if data.get("tempo_bpm") is None
                else float(data["tempo_bpm"])
            ),
            tempo_source=(
                None
                if data.get("tempo_source") is None
                else str(data["tempo_source"])
            ),
            voices_per_hand=int(data["voices_per_hand"]),
            error=(
                None
                if data.get("error") is None
                else {
                    "reason": str(data["error"]["reason"]),
                    "message": str(data["error"]["message"]),
                }
            ),
            result=(
                None
                if data.get("result") is None
                else {
                    "musicxml_path": str(data["result"]["musicxml_path"]),
                    "note_count": int(data["result"]["note_count"]),
                    "measure_count": int(data["result"]["measure_count"]),
                    "tempo_bpm": float(data["result"]["tempo_bpm"]),
                    "duration_sec": float(data["result"]["duration_sec"]),
                }
            ),
            created_at=str(data["created_at"]),
            updated_at=str(data["updated_at"]),
        )

    def save(self, path: str | Path) -> None:
        destination = Path(path)
        destination.parent.mkdir(parents=True, exist_ok=True)
        temporary = destination.with_suffix(destination.suffix + ".tmp")
        temporary.write_text(
            json.dumps(self.to_dict(), ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        temporary.replace(destination)

    @classmethod
    def load(cls, path: str | Path) -> "ServerJobRecord":
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            raise ValueError("Server job record must contain a JSON object")
        return cls.from_dict(data)


class CreateJobRequest(BaseModel):
    source_url: str
    tempo_bpm: float | None = Field(default=None, gt=0)
    voices_per_hand: int = Field(default=3, ge=1)


class _JobRuntime:
    """Queue, worker, and synchronized state belonging to one app instance."""

    def __init__(
        self,
        jobs_dir: Path,
        transcriptions_dir: Path,
    ) -> None:
        self.jobs_dir = jobs_dir
        self.transcriptions_dir = transcriptions_dir
        self.jobs: dict[str, ServerJobRecord] = {}
        self.lock = threading.RLock()
        self.work_queue: queue.Queue[str] = queue.Queue()
        self.worker: threading.Thread | None = None

    def record_path(self, job_id: str) -> Path:
        return self.jobs_dir / f"{job_id}.job.json"

    def save_locked(self, record: ServerJobRecord) -> None:
        record.save(self.record_path(record.job_id))
        self.jobs[record.job_id] = record

    def create(
        self,
        source_url: str,
        tempo_bpm: float | None,
        voices_per_hand: int,
    ) -> ServerJobRecord:
        now = _utc_now()
        record = ServerJobRecord(
            job_id=uuid.uuid4().hex,
            status="queued",
            stage=None,
            source_url=source_url,
            tempo_bpm=tempo_bpm,
            tempo_source=None,
            voices_per_hand=voices_per_hand,
            error=None,
            result=None,
            created_at=now,
            updated_at=now,
        )
        with self.lock:
            self.save_locked(record)
        return record

    def get(self, job_id: str) -> ServerJobRecord | None:
        with self.lock:
            record = self.jobs.get(job_id)
            if record is not None:
                return record

            path = self.record_path(job_id)
            if not path.is_file():
                return None

            try:
                record = ServerJobRecord.load(path)
            except (OSError, ValueError, KeyError, TypeError, json.JSONDecodeError):
                return None

            self.jobs[job_id] = record
            return record

    def transition(
        self,
        job_id: str,
        *,
        status: JobStatus | None = None,
        stage: JobStage | None = None,
        tempo_bpm: float | None = None,
        tempo_source: Literal["measured", "supplied"] | None = None,
        error: dict[str, str] | None = None,
        result: dict[str, Any] | None = None,
    ) -> None:
        with self.lock:
            record = self.jobs[job_id]
            if status is not None:
                record.status = status
            if stage is not None:
                record.stage = stage
            if tempo_bpm is not None:
                record.tempo_bpm = tempo_bpm
            if tempo_source is not None:
                record.tempo_source = tempo_source
            if error is not None:
                record.error = error
            if result is not None:
                record.result = result
            record.updated_at = _utc_now()
            self.save_locked(record)

    def fail(
        self,
        job_id: str,
        stage: JobStage,
        reason: str,
        message: str,
    ) -> None:
        self.transition(
            job_id,
            status="failed",
            stage=stage,
            error={"reason": reason, "message": message},
        )

    def enqueue(self, job_id: str) -> None:
        self.ensure_worker()
        self.work_queue.put(job_id)

    def ensure_worker(self) -> None:
        with self.lock:
            if self.worker is not None and self.worker.is_alive():
                return
            self.worker = threading.Thread(
                target=self._worker_loop,
                name="youtube-draft-worker",
                daemon=True,
            )
            self.worker.start()

    def _worker_loop(self) -> None:
        while True:
            job_id = self.work_queue.get()
            try:
                self._run_job(job_id)
            finally:
                self.work_queue.task_done()

    def _run_job(self, job_id: str) -> None:
        with self.lock:
            record = self.jobs.get(job_id)
            if record is None:
                return
            source_url = record.source_url
            requested_tempo = record.tempo_bpm
            voices_per_hand = record.voices_per_hand

        self.transition(job_id, status="running", stage="ingest")

        try:
            intake = ingest.download_youtube_audio(
                source_url,
                out_dir=self.jobs_dir,
                cookies_file=ingest._default_cookies_file(),
            )
        except ingest.IngestError as exc:
            self.fail(job_id, "ingest", exc.reason, exc.detail)
            return
        except Exception as exc:
            self.fail(job_id, "ingest", "internal_error", str(exc))
            return

        wav_path = Path(intake.wav_path)

        self.transition(job_id, stage="transcribe")
        try:
            transcription = transcribe.transcribe_wav(
                wav_path,
                out_dir=self.transcriptions_dir,
            )
        except transcribe.TranscriptionError as exc:
            self.fail(job_id, "transcribe", exc.reason, exc.detail)
            return
        except Exception as exc:
            self.fail(job_id, "transcribe", "internal_error", str(exc))
            return

        notes_path = self.transcriptions_dir / f"{transcription.job_id}.json"

        self.transition(job_id, stage="beat")
        try:
            measured_beat = beat.analyze_beat(
                wav_path,
                out_dir=self.transcriptions_dir,
            )
        except beat.BeatError as exc:
            self.fail(job_id, "beat", exc.reason, exc.detail)
            return
        except Exception as exc:
            self.fail(job_id, "beat", "internal_error", str(exc))
            return

        measured_beat_path = (
            self.transcriptions_dir / f"{measured_beat.job_id}.beat.json"
        )
        beat_path = measured_beat_path

        if requested_tempo is None:
            effective_tempo = float(measured_beat.tempo_bpm)
            tempo_source: Literal["measured", "supplied"] = "measured"
        else:
            effective_tempo = float(requested_tempo)
            tempo_source = "supplied"
            override = beat.BeatResult.from_dict(measured_beat.to_dict())
            override.job_id = uuid.uuid4().hex
            override.tempo_bpm = effective_tempo
            beat_path = (
                self.transcriptions_dir
                / f"{override.job_id}.override.beat.json"
            )
            try:
                override.save(beat_path)
            except Exception as exc:
                self.fail(job_id, "beat", "beat_failed", str(exc))
                return

        self.transition(
            job_id,
            stage="engrave",
            tempo_bpm=effective_tempo,
            tempo_source=tempo_source,
        )

        try:
            engraved = engrave.engrave_draft(
                notes_path=notes_path,
                beat_path=beat_path,
                out_dir=self.transcriptions_dir,
                voices_per_hand=voices_per_hand,
            )
        except engrave.EngraveError as exc:
            self.fail(job_id, "engrave", exc.reason, exc.detail)
            return
        except Exception as exc:
            self.fail(job_id, "engrave", "internal_error", str(exc))
            return

        musicxml_path = Path(engraved.musicxml_path)
        if not musicxml_path.is_file():
            self.fail(
                job_id,
                "engrave",
                "write_failed",
                "engraving completed without a MusicXML file",
            )
            return

        result = {
            "musicxml_path": str(musicxml_path.resolve()),
            "note_count": int(engraved.note_count),
            "measure_count": int(engraved.measure_count),
            "tempo_bpm": effective_tempo,
            "duration_sec": float(engraved.duration_sec),
        }
        self.transition(
            job_id,
            status="done",
            stage="engrave",
            result=result,
        )


def _valid_job_id(job_id: str) -> bool:
    return (
        len(job_id) == 32
        and all(character in "0123456789abcdef" for character in job_id)
    )


def create_app(
    *,
    jobs_dir: str | Path | None = None,
    transcriptions_dir: str | Path | None = None,
) -> FastAPI:
    """Build a sidecar application without starting an HTTP server."""

    resolved_jobs_dir = Path(
        DEFAULT_JOBS_DIR if jobs_dir is None else jobs_dir
    ).expanduser().resolve()
    resolved_transcriptions_dir = Path(
        DEFAULT_TRANSCRIPTIONS_DIR
        if transcriptions_dir is None
        else transcriptions_dir
    ).expanduser().resolve()

    runtime = _JobRuntime(
        jobs_dir=resolved_jobs_dir,
        transcriptions_dir=resolved_transcriptions_dir,
    )
    omr_runtime = omr.OmrRuntime(
        jobs_dir=resolved_jobs_dir / "omr",
        work_dir=resolved_jobs_dir / "omr-work",
    )

    application = FastAPI(title="YouTube Draft Sidecar", version=VERSION)
    application.state.runtime = runtime
    application.state.omr_runtime = omr_runtime
    application.add_middleware(
        CORSMiddleware,
        allow_origins=_allowed_origins(),
        allow_credentials=False,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
    )

    @application.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "version": VERSION}

    @application.post("/jobs", status_code=202)
    def create_job(body: CreateJobRequest) -> dict[str, str]:
        source_url = body.source_url.strip()
        if ingest.extract_video_id(source_url) is None:
            return JSONResponse(
                status_code=422,
                content={
                    "detail": {
                        "reason": "invalid_url",
                        "message": "Not a supported YouTube video URL",
                    }
                },
            )

        if body.tempo_bpm is not None and not math.isfinite(body.tempo_bpm):
            raise HTTPException(
                status_code=422,
                detail={
                    "reason": "invalid_tempo",
                    "message": "tempo_bpm must be a positive finite number",
                },
            )

        record = runtime.create(
            source_url=source_url,
            tempo_bpm=body.tempo_bpm,
            voices_per_hand=body.voices_per_hand,
        )
        runtime.enqueue(record.job_id)
        return {"job_id": record.job_id, "status": "queued"}

    @application.get("/jobs/{job_id}")
    def get_job(job_id: str) -> dict[str, Any]:
        if not _valid_job_id(job_id):
            raise HTTPException(status_code=404, detail="job_not_found")

        record = runtime.get(job_id)
        if record is None:
            raise HTTPException(status_code=404, detail="job_not_found")
        return record.to_dict()

    @application.get("/jobs/{job_id}/musicxml")
    def get_musicxml(job_id: str) -> FileResponse:
        if not _valid_job_id(job_id):
            raise HTTPException(status_code=404, detail="job_not_found")

        record = runtime.get(job_id)
        if record is None:
            raise HTTPException(status_code=404, detail="job_not_found")

        if record.status != "done" or record.result is None:
            raise HTTPException(
                status_code=409,
                detail={
                    "detail": "job_not_done",
                    "status": record.status,
                },
            )

        musicxml_path = Path(record.result["musicxml_path"])
        if not musicxml_path.is_file():
            raise HTTPException(
                status_code=409,
                detail={
                    "detail": "job_not_done",
                    "status": record.status,
                },
            )

        return FileResponse(
            path=musicxml_path,
            media_type="application/xml",
            filename=musicxml_path.name,
        )

    @application.post("/omr/jobs", status_code=202)
    async def create_omr_job(
        file: UploadFile = File(...),
        pages: str | None = Form(default=None),
    ) -> dict[str, Any]:
        parsed_pages = None
        if pages:
            try:
                parsed_pages = json.loads(pages)
            except json.JSONDecodeError:
                raise HTTPException(
                    status_code=422,
                    detail={"reason": "invalid_pages", "message": "pages must be JSON"},
                )
        data = await file.read()
        return omr_runtime.create_job(
            data, file.filename or "upload", parsed_pages, None
        )

    @application.get("/omr/jobs/{job_id}")
    def get_omr_job(job_id: str) -> dict[str, Any]:
        record = omr_runtime.get_job(job_id)
        if record is None:
            raise HTTPException(status_code=404, detail="job_not_found")
        return record

    @application.post("/omr/jobs/{job_id}/retry")
    def retry_omr_job(job_id: str) -> dict[str, Any]:
        record = omr_runtime.retry_job(job_id)
        if record is None:
            raise HTTPException(status_code=404, detail="job_not_found")
        return record

    @application.get("/omr/jobs/{job_id}/musicxml")
    def get_omr_musicxml(job_id: str) -> PlainTextResponse:
        record = omr_runtime.get_job(job_id)
        if record is None:
            raise HTTPException(status_code=404, detail="job_not_found")
        xml = omr_runtime.result_xml(job_id)
        if xml is None:
            raise HTTPException(
                status_code=409,
                detail={"detail": "job_not_done", "status": record["status"]},
            )
        return PlainTextResponse(xml, media_type="application/xml")

    return application


app = create_app()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Run the local YouTube draft sidecar."
    )
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8787)
    args = parser.parse_args(argv)

    uvicorn.run(app, host=args.host, port=args.port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
