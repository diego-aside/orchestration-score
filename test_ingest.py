import contextlib
import hashlib
import io
import json
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from youtube_draft import ingest


VIDEO_ID = "dQw4w9WgXcQ"
PROBE_PAYLOAD = json.dumps(
    {
        "format": {"duration": "12.500000"},
        "streams": [
            {
                "codec_type": "audio",
                "sample_rate": "44100",
                "duration": "12.500000",
            }
        ],
    }
)


class ExtractVideoIdTests(unittest.TestCase):
    def test_watch_url(self):
        self.assertEqual(
            ingest.extract_video_id(
                f"https://www.youtube.com/watch?v={VIDEO_ID}&feature=share"
            ),
            VIDEO_ID,
        )

    def test_youtu_be_url(self):
        self.assertEqual(
            ingest.extract_video_id(f"https://youtu.be/{VIDEO_ID}?si=example"),
            VIDEO_ID,
        )

    def test_music_youtube_url(self):
        self.assertEqual(
            ingest.extract_video_id(
                f"https://music.youtube.com/watch?v={VIDEO_ID}&list=example"
            ),
            VIDEO_ID,
        )

    def test_shorts_url(self):
        self.assertEqual(
            ingest.extract_video_id(f"https://youtube.com/shorts/{VIDEO_ID}"),
            VIDEO_ID,
        )

    def test_embed_url(self):
        self.assertEqual(
            ingest.extract_video_id(f"https://www.youtube.com/embed/{VIDEO_ID}"),
            VIDEO_ID,
        )

    def test_ytdlp_missing_raises(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            with patch(
                "youtube_draft.ingest.shutil.which", return_value=None
            ), patch("sys.executable", "/nonexistent/bin/python"):
                with self.assertRaises(ingest.IngestError) as raised:
                    ingest.download_youtube_audio(
                        f"https://youtu.be/{VIDEO_ID}",
                        temporary_directory,
                    )

        self.assertEqual(raised.exception.reason, "yt_dlp_missing")

    def test_invalid_urls(self):
        invalid_values = [
            "",
            "not a URL",
            f"https://example.com/watch?v={VIDEO_ID}",
            "https://youtube.com/watch?v=too-short",
            f"ftp://youtube.com/watch?v={VIDEO_ID}",
            "https://youtube.com/",
        ]
        for value in invalid_values:
            with self.subTest(value=value):
                self.assertIsNone(ingest.extract_video_id(value))


class JobRecordTests(unittest.TestCase):
    def test_record_save_and_load_round_trip(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            path = Path(temporary_directory) / "job.json"
            record = ingest.JobRecord(
                job_id="abc123",
                source="upload",
                video_id=None,
                source_url=None,
                title="example",
                uploader=None,
                duration_sec=1.25,
                sample_rate=48000,
                wav_path="/tmp/example.wav",
                sha256="deadbeef",
                created_at="2026-11-29T00:00:00Z",
                status="ok",
            )

            record.save(path)
            loaded = ingest.JobRecord.load(path)

            self.assertEqual(loaded, record)
            self.assertEqual(loaded.to_dict(), record.to_dict())


class DownloadYouTubeAudioTests(unittest.TestCase):
    def test_download_success(self):
        wav_contents = b"RIFF-real-temporary-test-wave-data"

        with tempfile.TemporaryDirectory() as temporary_directory:
            output_dir = Path(temporary_directory)
            cookie_path = output_dir / "cookies.txt"
            cookie_path.write_text("private-cookie-data", encoding="utf-8")

            metadata = json.dumps(
                {
                    "id": VIDEO_ID,
                    "title": "Test title",
                    "uploader": "Test uploader",
                }
            )

            def fake_run(command, **kwargs):
                if Path(command[0]).name == "yt-dlp":
                    (output_dir / f"{VIDEO_ID}.wav").write_bytes(wav_contents)
                    self.assertIn("--no-playlist", command)
                    self.assertIn("bestaudio/best", command)
                    self.assertIn("--cookies", command)
                    self.assertIn(str(cookie_path), command)
                    self.assertIn("--js-runtimes", command)
                    self.assertIn("--remote-components", command)
                    self.assertIn("ejs:github", command)
                    return subprocess.CompletedProcess(command, 0, metadata, "")

                if command[0] == "ffprobe":
                    return subprocess.CompletedProcess(
                        command,
                        0,
                        PROBE_PAYLOAD,
                        "",
                    )

                self.fail(f"Unexpected command: {command}")

            with patch("youtube_draft.ingest.subprocess.run", side_effect=fake_run):
                record = ingest.download_youtube_audio(
                    f"https://youtu.be/{VIDEO_ID}",
                    output_dir,
                    cookie_path,
                )

            self.assertEqual(record.source, "youtube")
            self.assertEqual(record.video_id, VIDEO_ID)
            self.assertEqual(record.title, "Test title")
            self.assertEqual(record.uploader, "Test uploader")
            self.assertEqual(record.duration_sec, 12.5)
            self.assertEqual(record.sample_rate, 44100)
            self.assertEqual(
                record.sha256,
                hashlib.sha256(wav_contents).hexdigest(),
            )
            self.assertTrue(Path(record.wav_path).is_file())

            record_path = output_dir / f"{record.job_id}.json"
            self.assertTrue(record_path.is_file())
            self.assertEqual(ingest.JobRecord.load(record_path), record)

    def test_download_failure(self):
        result = subprocess.CompletedProcess(
            ["yt-dlp"],
            1,
            "",
            "\n".join(
                [
                    "line one",
                    "line two",
                    "line three",
                    "line four",
                    "line five",
                    "final failure",
                ]
            ),
        )

        with tempfile.TemporaryDirectory() as temporary_directory:
            with patch(
                "youtube_draft.ingest.subprocess.run",
                return_value=result,
            ):
                with self.assertRaises(ingest.IngestError) as raised:
                    ingest.download_youtube_audio(
                        f"https://youtu.be/{VIDEO_ID}",
                        temporary_directory,
                    )

        self.assertEqual(raised.exception.reason, "download_failed")
        self.assertNotIn("line one", raised.exception.detail)
        self.assertIn("final failure", raised.exception.detail)

    def test_bot_check_failure(self):
        result = subprocess.CompletedProcess(
            ["yt-dlp"],
            1,
            "",
            "ERROR: Sign in to confirm you’re not a bot",
        )

        with tempfile.TemporaryDirectory() as temporary_directory:
            with patch(
                "youtube_draft.ingest.subprocess.run",
                return_value=result,
            ):
                with self.assertRaises(ingest.IngestError) as raised:
                    ingest.download_youtube_audio(
                        f"https://youtu.be/{VIDEO_ID}",
                        temporary_directory,
                    )

        self.assertEqual(raised.exception.reason, "bot_check")

    def test_invalid_url_does_not_start_subprocess(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            with patch("youtube_draft.ingest.subprocess.run") as mocked_run:
                with self.assertRaises(ingest.IngestError) as raised:
                    ingest.download_youtube_audio(
                        "https://example.com/not-youtube",
                        temporary_directory,
                    )

        self.assertEqual(raised.exception.reason, "invalid_url")
        mocked_run.assert_not_called()

    def test_missing_cookie_file_is_not_passed(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            output_dir = Path(temporary_directory)

            def fake_run(command, **kwargs):
                if Path(command[0]).name == "yt-dlp":
                    (output_dir / f"{VIDEO_ID}.wav").write_bytes(b"wave")
                    self.assertNotIn("--cookies", command)
                    return subprocess.CompletedProcess(
                        command,
                        0,
                        json.dumps({"id": VIDEO_ID}),
                        "",
                    )
                return subprocess.CompletedProcess(command, 0, PROBE_PAYLOAD, "")

            with patch("youtube_draft.ingest.subprocess.run", side_effect=fake_run):
                ingest.download_youtube_audio(
                    f"https://youtu.be/{VIDEO_ID}",
                    output_dir,
                    output_dir / "missing-cookies.txt",
                )


class IngestUploadTests(unittest.TestCase):
    def test_upload_wav_success(self):
        source_contents = b"source-wave-data"
        converted_contents = b"converted-pcm-wave-data"

        with tempfile.TemporaryDirectory() as temporary_directory:
            root = Path(temporary_directory)
            source = root / "input.wav"
            output_dir = root / "jobs"
            source.write_bytes(source_contents)

            def fake_run(command, **kwargs):
                if command[0] == "ffmpeg":
                    Path(command[-1]).write_bytes(converted_contents)
                    self.assertIn("pcm_s16le", command)
                    self.assertNotIn("-ar", command)
                    return subprocess.CompletedProcess(command, 0, "", "")

                if command[0] == "ffprobe":
                    return subprocess.CompletedProcess(
                        command,
                        0,
                        PROBE_PAYLOAD,
                        "",
                    )

                self.fail(f"Unexpected command: {command}")

            with patch("youtube_draft.ingest.subprocess.run", side_effect=fake_run):
                record = ingest.ingest_upload(source, output_dir)

            self.assertEqual(record.source, "upload")
            self.assertIsNone(record.video_id)
            self.assertIsNone(record.source_url)
            self.assertEqual(record.title, "input")
            self.assertEqual(record.duration_sec, 12.5)
            self.assertEqual(record.sample_rate, 44100)
            self.assertEqual(
                record.sha256,
                hashlib.sha256(converted_contents).hexdigest(),
            )
            self.assertTrue((output_dir / f"{record.job_id}.json").is_file())

    def test_unsupported_extension(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            path = Path(temporary_directory) / "input.ogg"
            path.write_bytes(b"audio")

            with patch("youtube_draft.ingest.subprocess.run") as mocked_run:
                with self.assertRaises(ingest.IngestError) as raised:
                    ingest.ingest_upload(path, Path(temporary_directory) / "jobs")

        self.assertEqual(raised.exception.reason, "unsupported_format")
        mocked_run.assert_not_called()

    def test_missing_file(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            path = Path(temporary_directory) / "missing.wav"

            with patch("youtube_draft.ingest.subprocess.run") as mocked_run:
                with self.assertRaises(ingest.IngestError) as raised:
                    ingest.ingest_upload(path, Path(temporary_directory) / "jobs")

        self.assertEqual(raised.exception.reason, "file_not_found")
        mocked_run.assert_not_called()

    def test_file_too_large(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            path = Path(temporary_directory) / "large.wav"
            path.write_bytes(b"x")

            with patch(
                "youtube_draft.ingest.Path.stat",
            ) as mocked_stat:
                # Path.stat is also used by exists()/is_file() inside
                # ingest_upload, so the mock must look like a real file.
                mocked_stat.return_value.st_mode = stat.S_IFREG | 0o644
                mocked_stat.return_value.st_size = ingest.MAX_UPLOAD_SIZE + 1
                with self.assertRaises(ingest.IngestError) as raised:
                    ingest.ingest_upload(path, Path(temporary_directory) / "jobs")

        self.assertEqual(raised.exception.reason, "file_too_large")


class CliTests(unittest.TestCase):
    def test_cli_success_prints_record_json(self):
        record = ingest.JobRecord(
            job_id="cli-job",
            source="youtube",
            video_id=VIDEO_ID,
            source_url=f"https://youtu.be/{VIDEO_ID}",
            title="CLI test",
            uploader="Uploader",
            duration_sec=3.0,
            sample_rate=44100,
            wav_path="/tmp/cli.wav",
            sha256="abc123",
            created_at="2026-11-29T00:00:00Z",
            status="ok",
        )

        stdout = io.StringIO()
        stderr = io.StringIO()

        with patch(
            "youtube_draft.ingest.download_youtube_audio",
            return_value=record,
        ):
            with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                exit_code = ingest.main(
                    [
                        f"https://youtu.be/{VIDEO_ID}",
                        "--out-dir",
                        "/tmp/jobs",
                    ]
                )

        self.assertEqual(exit_code, 0)
        self.assertEqual(json.loads(stdout.getvalue()), record.to_dict())
        self.assertEqual(stderr.getvalue(), "")

    def test_cli_failure_prints_one_line_json(self):
        error = ingest.IngestError("invalid_url", "Unsupported URL")
        stdout = io.StringIO()
        stderr = io.StringIO()

        with patch(
            "youtube_draft.ingest.download_youtube_audio",
            side_effect=error,
        ):
            with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                exit_code = ingest.main(["https://example.com/video"])

        self.assertEqual(exit_code, 1)
        self.assertEqual(stdout.getvalue(), "")
        self.assertEqual(
            json.loads(stderr.getvalue()),
            {"error": "invalid_url", "detail": "Unsupported URL"},
        )
        self.assertEqual(len(stderr.getvalue().splitlines()), 1)


if __name__ == "__main__":
    unittest.main()
