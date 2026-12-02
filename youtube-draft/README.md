# YouTube Draft Intake (y1)

This package turns either a supported YouTube URL or an uploaded audio file
into a local PCM WAV file and a JSON job record.

The y1 milestone is intake only. It does not perform transcription (y2) or
produce MusicXML (y3).

## Setup

Python 3.12 and `ffmpeg`/`ffprobe` must be available.

```bash
python3 -m venv venv
venv/bin/pip install -r requirements.txt
```

To run the test suite with pytest, install pytest separately as a development
tool:

```bash
venv/bin/pip install pytest
venv/bin/python -m pytest test_ingest.py -q
```

The tests use mocked subprocesses and do not access the network.

## Usage

From the `youtube-draft` directory:

```bash
venv/bin/python -m youtube_draft.ingest <url-or-path>
```

Examples:

```bash
venv/bin/python -m youtube_draft.ingest \
  "https://www.youtube.com/watch?v=dQw4w9WgXcQ"

venv/bin/python -m youtube_draft.ingest ./recording.m4a

venv/bin/python -m youtube_draft.ingest \
  "https://youtu.be/dQw4w9WgXcQ" \
  --out-dir ./jobs \
  --cookies ~/.config/youtube-cookies.txt
```

The default output directory is `youtube-draft/jobs`. Each successful intake
creates a WAV file and a `<job_id>.json` record in that directory.

Supported upload formats are MP3, WAV, FLAC, and M4A. Uploaded files must not
exceed 500 MB.

## YouTube cookies

When `~/.config/youtube-cookies.txt` exists, the CLI passes it to `yt-dlp`
automatically. The file must use Netscape cookie format.

Never print, log, share, or commit the cookie file or its contents. If a
YouTube download begins failing with a `bot_check` error, re-export fresh
cookies from the user's PC Chrome installation.

## Package layout

The module command requires this layout:

```text
youtube-draft/
├── youtube_draft/
│   ├── __init__.py
│   └── ingest.py
├── test_ingest.py
├── requirements.txt
└── README.md

## Transcribe

Install the transcription dependencies in the existing virtual environment:

```bash
venv/bin/pip install "basic-pitch==0.4.0" --no-deps
venv/bin/pip install onnxruntime librosa pretty_midi resampy scikit-learn scipy mir-eval
```

A plain `pip install -r requirements.txt` fails on Python 3.12: basic-pitch 0.4.0 pins `tensorflow<2.15.1`, which has no Python 3.12 wheel. The wheel bundles the ICASSP 2022 model in all four serializations, so inference runs on the bundled ONNX model instead (no TensorFlow, no separate model download).

Transcribe a WAV file with:

```bash
venv/bin/python -m youtube_draft.transcribe <wav> [--out-dir DIR] [--model MODEL]
```

Use `--out-dir DIR` to choose another output directory or `--model MODEL` to pass an explicit model to Basic Pitch. By default, the command writes the Basic Pitch MIDI file and a `<job_id>.json` notes record under `youtube-draft/transcriptions`.

Inference runs in a separate `basic-pitch` process on the ONNX runtime. That process exits after each run so its inference memory is released. The ONNX path was chosen in y2 R1 because TensorFlow cannot be installed on Python 3.12 (see the install note above); the TensorFlow path is not evaluated further unless the Python version changes.

The y2 R1 output contains detected notes only. Beat tracking and tempo estimation are deferred to y2 R2, and MusicXML generation is deferred to y3.

## Beat and tempo analysis

Estimate the tempo and beat times of a WAV file with:

```bash
venv/bin/python -m youtube_draft.beat <wav> [--out-dir DIR]
```

Use `--out-dir DIR` to select another output directory. By default, the command writes a `<job_id>.beat.json` record to `youtube-draft/transcriptions`. The record includes the measured `tempo_bpm`, ordered `beat_times` in seconds, beat count, source WAV, duration, creation time, and status.

Beat analysis loads mono audio at 22050 Hz and uses `librosa.beat.beat_track`. Tempo and beat-time values are reported as measured: the tempo is not rounded to an integer, and beat times are not snapped to a grid.

This stage does not detect downbeats because librosa does not provide downbeat detection. A downbeat-capable backend such as Beat This! requires PyTorch and is deferred to y6 if it becomes necessary.

In y3, the MusicXML engraving stage will read this beat record together with the transcription record and use its tempo and beat grid to place the piano draft in musical time.

## Engrave a two-hand piano draft

Install music21 in the existing virtual environment:

```bash
venv/bin/pip install music21
```

From the `youtube-draft` directory, engrave a y2 transcription record with an
optional y2 beat record:

```bash
venv/bin/python -m youtube_draft.engrave <notes.json> [--beat <beat.json>] [--out-dir DIR]
```

The default output directory is `youtube-draft/transcriptions`. A successful
run creates `<job_id>.musicxml` and `<job_id>.engrave.json`. The JSON record
contains the source paths, measured tempo when supplied, measure and note
counts, dropped-overlap statistics, dropped leading silence, musical duration,
and the MusicXML path.

The piano draft uses two MusicXML parts named `Right Hand` and `Left Hand`.
The right-hand part uses treble clef and receives pitches at or above middle C
(MIDI 60). The left-hand part uses bass clef and receives pitches below middle
C. Each part is monophonic in this round.

Note onsets and durations are quantized to a sixteenth-note grid using the
measured tempo, or 120 BPM when no beat record is supplied. Notes shorter than
one sixteenth are lengthened to one sixteenth. When quantization causes notes
in the same hand to overlap, the earlier-starting note is retained and the
later note is dropped and counted in `dropped_overlaps`.

The first measure begins at the first source-note onset, so leading silence is
removed and reported as `dropped_leading_silence_sec`. Rests fill every gap and
pad the last measure. The score uses 4/4 time, C major with accidentals as
needed, and 24 MusicXML divisions per quarter note. If a beat record is
provided, its tempo is rounded to the nearest integer for the MusicXML
metronome and sound markings.

The exporter writes MusicXML 4.0 and immediately re-parses the file with
music21. Every voice in every measure totals exactly four quarter notes, which
keeps the draft D13-clean for the editor's measure-duration validation. A
write or verification failure is reported honestly as `write_failed`; no fake
score is produced.

This round does not detect a key, so every draft is labeled C major. It also
does not detect downbeats: the first measure starts at the first note rather
than at a detected musical downbeat. Sparse beat times are not extended or
invented; the beat record contributes its measured tempo only.

### Chords and two voices (R2)

Notes assigned to the same hand with the same quantized onset are grouped into one chord, with pitches sorted ascending. The chord uses the longest member duration, so shorter notes at that onset are lengthened to match and counted in `lengthened_chord_notes`. Each hand now has two voices: a chord or single-note unit is assigned to voice 1 when it is free, otherwise voice 2, and is dropped and counted in `dropped_overlaps` only when both voices are busy. The live-record baseline from R1 kept 84 of 169 notes; R2 targets at least 160 of 169. A third simultaneous staggered note in one hand can still be dropped when both voices are occupied; adding three or more voices is deferred to a later round if the live result shows it is needed.

### Voices per hand (R3)

The number of voices in each hand is now configurable with `--voices-per-hand` and defaults to three. Each chord or single-note unit is assigned to the first voice whose current note has ended; when every configured voice is busy, the unit is dropped and its notes are counted in `dropped_overlaps`. On the live 169-note record, R2 kept 149 notes with two voices, while R3 targets at least 164 of 169 with three voices. Passages requiring four or more simultaneous voices in one hand still drop the fourth unit; the count can be raised further, but additional voices make the draft harder to read, so three remains the default.

## Evaluation harness (y4)

Evaluate a piano draft against a known reference score with `venv/bin/python -m youtube_draft.evaluate <reference.musicxml> <draft.musicxml> [--tempo BPM] [--tolerance SEC] [--out-dir DIR]`, and run its tests with `venv/bin/python -m unittest test_evaluate`. The harness uses `mir_eval.transcription.precision_recall_f1_overlap` with a default 0.05-second onset tolerance and pitch matching; offsets and note durations are not scored. Its reproducible `<job_id>.eval.json` record lands in `youtube-draft/transcriptions` by default. The user-decided accuracy bar is strict pitch F1 0.7; the harness reports metrics without turning that bar into an internal pass/fail result.

## Synth renderer

Render a known MusicXML score for an end-to-end pipeline run with `venv/bin/python -m youtube_draft.synth <score.musicxml> [--tempo BPM] [--out PATH] [--sample-rate HZ]`, and run its tests with `venv/bin/python -m unittest test_synth`. Each note uses a sine harmonic stack with fundamental, second, and third harmonics at amplitudes 1.0, 0.5, and 0.25, plus short attack and release fades. This synthetic sine audio measures the pipeline on clean input, not real-world YouTube audio, so a baseline F1 above the bar on synth audio does not promise the same result on real recordings.

The evaluation harness aligns the draft and reference timelines at their first pitched notes because the draft legitimately begins at its first note after engraving drops leading silence. The applied shift is recorded as `alignment_shift_sec` in the baseline JSON. Tie chains are merged separately per voice because two voices may legitimately hold the same pitch at overlapping times.

## Sidecar server (y5)

Start the local sidecar from the `youtube-draft` directory with:
```bash
venv/bin/python -m youtube_draft.server
```

The server listens on `http://127.0.0.1:8787` by default. It is a loopback-only
local tool and must not be exposed on a public network. The host and port may
be selected explicitly with `--host 127.0.0.1 --port 8787`.

The HTTP API provides four endpoint forms:

- `GET /health` returns `200` with the server status and version.
- `POST /jobs` accepts a YouTube `source_url`, an optional `tempo_bpm`, and an
  optional `voices_per_hand`, then returns `202` with a queued job ID. Invalid
  YouTube URLs return `422`.
- `GET /jobs/{job_id}` returns `200` with the current job record, or `404` when
  the job is unknown.
- `GET /jobs/{job_id}/musicxml` returns the completed draft as an
  `application/xml` attachment with status `200`. It returns `409` while the
  job is queued or running and after a failed job, or `404` for an unknown job.

A single background worker processes jobs in FIFO order, so only one
ingest/transcribe/beat/engrave pipeline runs at a time. Additional submissions
remain queued until the current job finishes.

When `tempo_bpm` is supplied, beat analysis still runs, but the supplied tempo
is used to create the engraving input and is recorded with
`tempo_source: "supplied"`. Without an override, the measured tempo is used and
recorded with `tempo_source: "measured"`.

Pipeline failures are reported honestly. A failed job never produces a stub,
placeholder, or empty MusicXML score, and its MusicXML endpoint returns `409`.
## SATB separation probe (y6)

The y6 feasibility probe assigns the flat Basic Pitch transcription to Soprano, Alto, Tenor, Bass, or an explicit unassigned list. It compares `approach_c`, a deterministic beam-search voice tracker with octave-correction and shared-note unison hypotheses, against `approach_a`, the greedy range-and-continuity baseline.

The evaluation reference is `test-data/jesus/satb-bars31-57-transcription-v2.json`, with the five P3 SOLO notes from `app/public/satb-bars31-57.musicxml` mapped to Soprano. The verified evaluation counts are Soprano 100, Alto 94, Tenor 95, and Bass 94: 383 singing-voice instances. The separate distinct-MusicXML-note count is 310.

Run it with `venv/bin/python -m youtube_draft.separate <notes.json> --reference <transcription.json> [--method approach_c|approach_a]`. The go/no-go rule is min per-voice F1 >= 0.70. No viability claim is made until the probe runs.

## Sidecar deployment (y5-remote)

Docker 호스트 배포와 에디터 연결 절차는 `DEPLOY.md`를 참조하세요.
에디터 빌드에는 `VITE_SIDECAR_URL`로 공개 사이드카 URL을 지정합니다.
사이드카에는 `SIDECAR_CORS_ORIGINS`로 허용할 에디터 오리진을 지정합니다.
