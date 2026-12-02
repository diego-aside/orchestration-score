# SATB voice separation design

Status: design only  
Milestone: y6  
Round: 1  
Chosen scope: SATB four-voice separation  
Out of scope: engraving changes, Demucs implementation, multi-backend transcription fallback, lyric alignment

## Problem statement

SATB separation receives a mixed SATB recording and the flat note list produced by Basic Pitch, then assigns the detected notes to Soprano, Alto, Tenor, Bass, or an explicit unassigned list.  
A detected note may be shared by multiple voice outputs when the source contains a true unison, because Basic Pitch can represent simultaneous same-pitch singers as one flat note.  
The output is four monophonic-per-voice note lists plus one unassigned list; it is not source-separated audio.  
The separator plugs into the pipeline after `transcribe_wav()` and before engraving.  
Changes that make the engraver emit a four-part SATB score belong to R3 or later and are not part of this design.  
Lyric alignment is excluded by constraint C06.

## Inputs and outputs

Input audio: `youtube-draft/transcriptions/satb-golden-synth.wav` for the R2 feasibility experiment.  
Input transcription: `youtube-draft/transcriptions/907a799281484f9dbdb10bca8c0cf939.json`.  
Input transcription size: 368 detected notes.  
Golden reference: `app/public/satb-bars31-57.musicxml`.  
Golden reference size: 310 pitched notes after explicit tie chains are merged.  
Golden duration: 27 bars, bars 31 through 57.  
Golden meter: 4/4.  
Golden key: F major.  
Golden tempo: 75 BPM.

Required output buckets, in fixed order:

1. `soprano`
2. `alto`
3. `tenor`
4. `bass`
5. `unassigned`

Every input note must retain its input note identifier.  
Every input note must appear in at least one output bucket.  
A non-unison note must appear in exactly one voice bucket or in `unassigned`.  
A unison note may appear in two or more voice buckets while retaining one shared input note identifier.  
A note assigned to a voice must not also appear in `unassigned`.  
No input note may be dropped silently.

## Golden per-voice reference extraction

The existing `load_notes_from_musicxml()` function cannot produce the SATB reference split because it deliberately flattens all parts and voices.  
The R2 probe must use a voice-preserving variant of that loader.

The reference extraction rules are:

| MusicXML source | Reference bucket | Rule |
|---|---|---|
| P1 Soprano-Alto, upper staff/voice | Soprano | Select by the actual MusicXML staff and voice identity, not pitch. |
| P1 Soprano-Alto, lower staff/voice | Alto | Select by the actual MusicXML staff and voice identity, not pitch. |
| P2 Tenor-Bass, upper staff/voice | Tenor | Select by the actual MusicXML staff and voice identity, not pitch. |
| P2 Tenor-Bass, lower staff/voice | Bass | Select by the actual MusicXML staff and voice identity, not pitch. |
| P3 SOLO | Soprano | Four-bucket evaluation convention: treat the five upper solo notes in bars 56-57 as Soprano. The probe must verify that the part contains exactly five pitched notes and that this convention is musically consistent with the score metadata. |

Reference extraction must use both `<staff>` and `<voice>` where both are present.  
Reference extraction must not infer a voice from pitch.  
Reference extraction must expand chords into their pitched members.  
Reference extraction must merge explicit tie chains only within the same part, staff, voice, and pitch.  
Reference extraction must preserve separate re-articulations that are not joined by explicit ties.  
Reference extraction must convert quarter offsets to seconds at 75 BPM.  
Reference extraction must sort each voice by start time, pitch, and end time.

Counts derivable without inspecting the MusicXML:

| Bucket or source | Count |
|---|---:|
| P3 SOLO | 5 |
| P1 Soprano-Alto combined | 153 |
| P2 Tenor-Bass combined | 152 |
| All reference notes | 310 |
| Soprano plus Alto, excluding SOLO | 153 |
| Tenor plus Bass | 152 |
| Four evaluation buckets after mapping SOLO to Soprano | 310 |

The individual Soprano, Alto, Tenor, and Bass counts are not derivable from the supplied aggregate facts.  
Their values remain open and must be printed and verified by the feasibility probe.  
The required accounting invariant is:

`Soprano count + Alto count + Tenor count + Bass count == 310`

The required P1 invariant is:

`Soprano count - 5 SOLO notes + Alto count == 153`

The required P2 invariant is:

`Tenor count + Bass count == 152`

If the P3 SOLO part cannot be justified as an upper/Soprano line, the probe must stop with a reference-mapping error rather than silently reclassify or exclude its five notes.

## Voice ranges

Inclusive hard reference ranges:

| Voice | MIDI range | Named range |
|---|---:|---|
| Soprano | 60-79 | C4-G5 |
| Alto | 55-74 | G3-D5 |
| Tenor | 48-67 | C3-G4 |
| Bass | 41-62 | F2-D4 |

The ranges overlap.  
A range match creates a candidate voice; it does not decide the voice.  
A note outside every range is not automatically discarded because it may be an octave error.  
A note outside every range without a plausible one-octave correction is assigned to `unassigned`.

## Approach comparison

| Approach | Mechanism | New dependencies | Hard cases helped | Known failures | Verdict |
|---|---|---|---|---|---|
| A. Greedy flat-list assignment | Process notes in time order; apply range gates; choose the nearest previous pitch; prefer normal S-A-T-B ordering; reject gross out-of-range notes. | None. Existing Python is sufficient. | Removes obvious pitches outside all SATB ranges; gives reasonable assignments in clearly separated registers. | Cannot recover a two-voice unison from one detected note; makes early local mistakes that corrupt later continuity; range overlap remains ambiguous; a strict no-crossing rule mishandles real crossings; nearest-line logic can absorb harmonic false positives; octave errors can jump a tracker into the wrong voice. | Reject as the R2 primary approach. Retain only as a baseline. |
| B. Vocal-stem pre-separation plus A | Run Demucs `htdemucs` to isolate the combined vocal stem, run Basic Pitch, then run A. | PyTorch, Demucs, model weights, and substantially more RAM. Demucs weights are CC BY-NC 4.0 and are permitted only for internal testing under C03. The current venv has no Torch and RAM was already tight at y1. | Can reduce accompaniment notes before transcription when accompaniment exists. | Demucs separates vocals, drums, bass, and other; it does not separate Soprano, Alto, Tenor, and Bass. It does not solve SATB overlap, unison, crossing, or within-vocal harmonics. The golden synth has no accompaniment, so B cannot be evaluated with the R1/R2 evaluation audio. | Do not use in R2. A later internal experiment would require licensed or self-owned choir-plus-accompaniment audio with a clean SATB MusicXML reference and would compare Basic Pitch before and after vocal-stem extraction. |
| C. Global constrained voice tracking with shared-note unison hypotheses | Cluster simultaneous onsets into events; build candidate assignments, including unassigned and shared-note voice subsets; score range, continuity, overlap, duration, ordering, octave correction, and false-note evidence; find the lowest-cost sequence with beam-search dynamic programming. | None required. Python standard library and existing `numpy`, `mir_eval`, `music21`, `pretty_midi`, and `librosa` are sufficient. Optional spectral evidence can be computed with `librosa`; ONNX inference is not required. | Global context resolves overlapping ranges better than greedy tracking; shared-note hypotheses represent one detected note in multiple voices; explicit reject states handle false positives; short crossing and octave-error hypotheses can be accepted without permanently moving a line. | A flat note list contains no direct singer identity; exact unison multiplicity can remain ambiguous; missing notes cannot be reconstructed reliably; octave-error correction can be confused with a genuine leap; beam pruning can discard the correct global path. | Use in R2 as a feasibility probe. It directly addresses every required hard case without adding a model or memory-heavy dependency. Proceed to production implementation only if every voice reaches the go threshold. |

## R2 chosen approach

R2 must test Approach C against Approach A on the same 368-note baseline record.  
Approach C is the candidate implementation.  
Approach A is the required sanity baseline, not the release design.

The experiment must not claim that Approach C is viable before the per-voice results exist.  
Failure to reach the go criterion is a no-go result, not permission to weaken the criterion.

## Assignment algorithm

### 1. Normalize the flat notes

Load the baseline record with `load_notes_from_record()` for pitch, start, and end.  
Load velocity from `TranscriptionResult.load()` and join it to the same ordered input notes.  
Assign each input note a stable zero-based `input_note_id`.  
Reject non-finite times as an input error.  
Reject an end time less than or equal to its start as an input error.  
Do not quantize onsets before evaluation.  
Sort by start, pitch, end, and input note identifier.

The separator operates on the flat note list after note parsing and tie normalization.  
The golden reference loader merges explicit MusicXML ties per part, staff, voice, and pitch before evaluation.  
A Basic Pitch record has no MusicXML tie markers, so its detected note intervals are accepted as the already-flat units of assignment.  
The separator must not split a detected interval at bar lines.  
The separator must not merge adjacent Basic Pitch notes merely because their pitches match.

### 2. Establish one global time alignment

Compute one alignment shift from the pooled reference and pooled estimated notes for the feasibility experiment:

`alignment_shift_sec = first_reference_start - first_estimated_start`

Apply the same shift to every estimated note before separation and evaluation.  
Do not compute a different shift for each voice because that would hide assignment or entry-time errors.  
Print the global shift.

This alignment is evaluation scaffolding for the known leading-silence difference.  
The production separator must not require the golden reference.

### 3. Form onset events

Group notes whose starts differ by at most 0.05 seconds into one onset event.  
Use the earliest note start as the event start.  
Retain each note’s original start and end for scoring and output.  
The 0.05-second grouping width matches the evaluation onset tolerance.  
Do not merge same-pitch notes with distinct input identifiers.

### 4. Generate per-note voice candidates

For each note, create a normal candidate for every voice whose inclusive range contains the detected pitch.  
Create an octave-corrected candidate when pitch minus 12 or pitch plus 12 lies inside a voice range.  
An octave-corrected candidate retains both `observed_pitch` and `assigned_pitch`.  
Limit correction to one octave.  
Give every octave-corrected candidate a substantial fixed penalty.  
Always create an `unassigned` candidate.

A detected pitch outside all four normal ranges is initially reject-preferred.  
It may enter a voice only through a one-octave correction supported by continuity on both sides.  
The pitches 83-96 seen among the baseline harmonic extras therefore do not get forced into Soprano merely because Soprano is the highest voice.

### 5. Generate event assignment hypotheses

Generate mappings from event notes to Soprano, Alto, Tenor, Bass, or unassigned.  
Permit at most one active pitch per voice at an instant.  
Permit overlapping consecutive notes in one voice only within a 0.05-second boundary tolerance.  
Permit one input note to map to a subset of two, three, or four voices for a unison hypothesis.  
Do not clone the input note into independent synthetic notes; all shared assignments retain the same `input_note_id`.

A shared-note hypothesis is eligible only when all of these conditions hold:

1. The observed or one-octave-corrected pitch is legal for every receiving voice.
2. Each receiving voice was active immediately before the event or has a plausible entry at the event.
3. Each receiving voice’s continuity cost to that pitch is no worse than its best unavailable alternative plus the configured unison margin.
4. The event does not contain distinct credible notes for those voices.
5. Sharing does not create two pitches in one receiving voice at the same instant.

The hypothesis generator must include the possibility that one, two, three, or four voices are resting.  
It must not force every event to contain four assigned voices.

### 6. Score local assignments

Use a deterministic weighted cost with these components:

| Component | Required behavior |
|---|---|
| Range cost | Zero inside the normal range; large fixed cost for a one-octave correction; impossible beyond one-octave correction. |
| Continuity cost | Absolute semitone distance from the previous assigned pitch for that voice, with a lower cost for stepwise motion and a growing cost for large leaps. |
| Gap cost | Reduce dependence on the previous pitch as the elapsed rest grows; continuity after a long rest is weaker evidence than continuity between adjacent notes. |
| Duration-overlap cost | Penalize assignments that overlap a different active pitch in the same voice beyond 0.05 seconds. |
| Ordering cost | Penalize S below A, A below T, or T below B while both notes are sounding; do not make these states impossible. |
| Crossing persistence cost | Allow a brief crossing at a finite cost; increase the cost when the crossing persists across later events. |
| Octave correction cost | Penalize each corrected note and penalize repeated toggling between corrected and uncorrected octaves. |
| Rejection cost | Low for implausible harmonic or range-outlier notes; high for a note that fits an active voice’s range and continuity. |
| Unison cost | Penalize each extra voice sharing one note; offset that penalty only when two or more active voice tracks converge on the same pitch. |
| Density cost | Penalize assigning more simultaneous voice pitches than the four-voice model permits. |
| Velocity evidence | Treat unusually weak velocity as supporting evidence for rejection, never as a sufficient rejection rule by itself. |

The exact numeric weights are experiment parameters.  
The probe must print them with its results.  
Weights must be selected without using the held-out per-note voice labels to make individual decisions.  
A small, declared parameter grid may be evaluated against the complete golden benchmark because this round is explicitly a feasibility experiment, but the reported best result must state that it is in-sample and is not a generalization result.

### 7. Search globally

Track state per event:

- Last assigned pitch for each voice.
- Last assigned end time for each voice.
- Time since each voice was active.
- Whether each voice currently participates in a crossing.
- Recent octave-correction state.
- Accumulated cost.
- Assignment history needed to reconstruct the result.

Use beam-search dynamic programming over onset events.  
Keep a deterministic fixed number of lowest-cost states after each event.  
Resolve equal costs by a stable lexical ordering of assignments and input note identifiers.  
Run at least two beam widths in the probe to detect obvious pruning sensitivity.  
If the selected assignments change materially when the beam width increases, report the result as unstable.

### 8. Reject false notes explicitly

A note goes to `unassigned` when its best voice assignment exceeds a fixed maximum assignment cost.  
A note also goes to `unassigned` when the lowest-cost voice assignment is not better than rejection by the configured minimum margin.  
A note outside every normal range goes to `unassigned` unless a one-octave-corrected candidate has continuity support from both the preceding and following assigned notes.  
A weak, short, high note that conflicts with an established lower SATB texture should therefore be rejected rather than appended to Soprano.  
Velocity alone must never reject a note.  
No rejected note may disappear from the result.

### 9. Handle octave errors

Store the detected pitch unchanged as `observed_pitch`.  
Store the pitch used by the voice track as `assigned_pitch`.  
Permit only `observed_pitch`, `observed_pitch - 12`, or `observed_pitch + 12`.  
Require a corrected pitch to reduce two-sided continuity cost enough to overcome the octave penalty.  
At the first or last event, where two-sided evidence is unavailable, require a stricter margin.  
Report every correction with the input note identifier and correction direction.  
The feasibility evaluation uses `assigned_pitch`, while provenance retains `observed_pitch`.

### 10. Handle voice crossing

The normal S-A-T-B order is a soft constraint.  
A crossing is permitted when continuity favors it.  
A crossing incurs a cost for its duration and persistence.  
The algorithm must not swap voice identities merely to restore pitch order.  
After a brief crossing, each track continues from its own pre-crossing and crossing history.

### 11. Handle unisons

One flat input note may be referenced by multiple voice outputs.  
The shared outputs retain identical observed onset, end, velocity, and input note identifier.  
Each voice output may retain a different `assigned_pitch` only for an octave-error hypothesis; such a case is not classified as a unison.  
A true unison requires the same assigned pitch in every receiving voice.  
The result must print the number of input notes shared by two, three, and four voices.

The separator cannot prove unison multiplicity from a flat note alone.  
It may infer multiplicity only from the global voice-track state.  
Incorrect multiplicity will reduce per-voice precision or recall and is therefore exposed by the evaluation.

### 12. Apply the failure-honesty rule

Constraint C01 applies to every note.  
A note that cannot be assigned with sufficient confidence goes to `unassigned`.  
A note is never forced into the nearest voice merely to make the output complete.  
A note is never dropped silently.  
The result reports total input notes, uniquely assigned input notes, shared input notes, unassigned input notes, and octave-corrected input notes.  
The accounting must be checked by input note identifier rather than by the sum of voice-list lengths because unisons intentionally duplicate references across voice lists.

## Evaluation method

### Reference lists

The probe must define a voice-preserving loader named `load_satb_reference_musicxml(path, tempo_bpm)`.  
It must apply the extraction and tie rules in this document.  
It must return a mapping with exactly the keys `soprano`, `alto`, `tenor`, and `bass`.

Required call:

`reference_by_voice = load_satb_reference_musicxml("app/public/satb-bars31-57.musicxml", 75.0)`

The existing call below must be used as an accounting cross-check:

`reference_flat = load_notes_from_musicxml("app/public/satb-bars31-57.musicxml", 75.0)`

The concatenated per-voice count must equal `len(reference_flat) == 310`.  
A mismatch is an experiment error, not an evaluation score.

### Estimated lists

Required input call:

`flat_estimated = load_notes_from_record("youtube-draft/transcriptions/907a799281484f9dbdb10bca8c0cf939.json")`

The Approach A and Approach C probe functions each return:

`estimated_by_voice, unassigned, diagnostics`

Each estimated voice list contains `pitch`, `start`, and `end` fields for `evaluate_notes()`.  
For octave-corrected notes, the evaluated `pitch` is `assigned_pitch`.  
For unisons, the same source interval appears in every inferred receiving voice.

The production sketch later uses:

`result = SeparationResult.load(path)`

The probe need not persist a production-format result.

### Metric calls

For each voice in fixed Soprano, Alto, Tenor, Bass order, call:

`evaluate_notes(reference_by_voice[voice], estimated_by_voice[voice], onset_tolerance=0.05)`

The probe must print:

- Voice name.
- Matched count.
- Reference count.
- Estimated count.
- Precision.
- Recall.
- F1.

The probe must also print a macro F1 equal to the arithmetic mean of the four voice F1 values.  
The probe may print a pooled diagnostic F1 after concatenating the four reference lists and four estimated lists.  
The pooled score is diagnostic only because it can hide a failed inner voice and cannot reliably distinguish voice swaps.

### Threshold

The y4 strict bar of 0.70 applies to every voice separately.  
The R2 go criterion is:

`min(Soprano F1, Alto F1, Tenor F1, Bass F1) >= 0.70`

Additional mandatory go conditions:

- All four reference lists are non-empty.
- The four reference counts sum to 310.
- Every input note identifier is accounted for.
- No note is silently dropped.
- At least two tested beam widths produce the same per-voice assignments or per-voice F1 values within 0.01.
- Approach C is not worse than Approach A on any voice by more than 0.01.
- The run completes within the existing machine’s memory without adding Torch or another large runtime.

The per-voice threshold is required because a pooled score can be dominated by Soprano and Bass, conceal poor Alto/Tenor separation, and count a note assigned to the wrong voice as musically acceptable.  
Macro F1 is reported for comparison but does not replace the minimum per-voice threshold.

A result below 0.70 for any voice is no-go for production SATB separation.  
A no-go result means the flat Basic Pitch representation is insufficient under this algorithm and benchmark.  
The next investigation would require a model that preserves simultaneous pitch salience or singer identity, a score-informed alignment approach, or additional supervised SATB data; it must not be presented as an implemented fallback.

## Feasibility experiment plan

### Files

Probe script: `youtube-draft/research/satb_separation_probe.py`  
Golden MusicXML: `app/public/satb-bars31-57.musicxml`  
Golden synth WAV: `youtube-draft/transcriptions/satb-golden-synth.wav`  
Starting flat record: `youtube-draft/transcriptions/907a799281484f9dbdb10bca8c0cf939.json`  
Python: `youtube-draft/venv/bin/python`

The probe is throwaway experiment code.  
It must not create `youtube_draft/separate.py`.  
It must not modify `transcribe.py`, `evaluate.py`, or the engraver.  
The WAV is supplied for provenance and optional spectral diagnostics; the assignments must start from the existing 368-note JSON so the transcription input is fixed.

### Environment checks

Run from the project root:

```text
youtube-draft/venv/bin/python --version
youtube-draft/venv/bin/python -c "import librosa, mir_eval, music21, numpy, pretty_midi; print('satb-probe-dependencies:ok')"
youtube-draft/venv/bin/python -c "from youtube_draft.transcribe import TranscriptionResult; r=TranscriptionResult.load('youtube-draft/transcriptions/907a799281484f9dbdb10bca8c0cf939.json'); print(r.note_count, len(r.notes), r.pitch_min, r.pitch_max)"
## Verification note (2026-12-01, worker — independent check of the golden files)

- P3 SOLO verified: exactly 5 pitched notes, MIDI 74-77 (F5/E5/D5/E5/F5), bars 56-57.
- MusicXML `<voice>` does NOT separate S/A/T/B in the golden file: P1 voice 1 holds 152 of 153 notes, P2 voice 1 holds 151 of 152 notes. The only voice-2 notes are the two known i7 bars (P1 m51 G4, P2 m47 A3).
- MusicXML `<stem>` does NOT separate voices either: it follows pitch height, and P2 has zero stem-up notes.
- Correction: the per-voice reference MUST come from `test-data/jesus/satb-bars31-57-transcription-v2.json` (per-bar S/A/T/B lists, the user-dictated ground truth), not from MusicXML `<voice>` or `<stem>`.
- Verified per-voice reference counts (JSON instances): S 95, A 94, T 95, B 94 = 378. With the design's SOLO-to-Soprano convention: S 100, A 94, T 95, B 94 = 383 instances.
- The design's `== 310` invariant is wrong for per-voice evaluation: 310 is the distinct-XML-note count; unison notes count once per singing voice (68 unison doublings: 378 - 310). Correct invariants: S + A + T + B == 383 instances; distinct XML notes == 310. P1 instances (S 95 + A 94 = 189) vs P1 XML notes (153) differ by 36 unison doublings.
- The golden MusicXML has zero ties, so no tie-merge ambiguity in the reference.
- R2 must use the corrected counts and the JSON reference source above.
