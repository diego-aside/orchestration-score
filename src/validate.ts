import type {
  Beam,
  Measure,
  Note,
  Part,
  Raw,
  Score,
  Slur,
  Tie,
} from "./musicxml.ts";
import type { Selection } from "./selection.ts";

export type ViolationCode =
  | "duplicate-part-id"
  | "empty-part-id"
  | "duplicate-measure-number"
  | "invalid-measure-number"
  | "nonconsecutive-measure-number"
  | "invalid-divisions"
  | "invalid-time-signature"
  | "missing-divisions"
  | "missing-time-signature"
  | "invalid-backup-duration"
  | "negative-document-cursor"
  | "invalid-note-duration"
  | "invalid-note-voice"
  | "invalid-note-staff"
  | "invalid-pitch"
  | "voice-duration-mismatch"
  | "orphan-chord-note"
  | "chord-onset-mismatch"
  | "chord-duration-mismatch"
  | "unmatched-tie-start"
  | "unmatched-tie-stop"
  | "unmatched-slur-start"
  | "unmatched-slur-stop"
  | "invalid-beam-value"
  | "beam-continue-without-begin"
  | "beam-end-without-begin"
  | "unclosed-beam"
  | "duplicate-item-id"
  | "invalid-raw-xml";

export type ValidationNoticeCode =
  | "pickup-measure"
  | "implicit-measure"
  | "senza-misura"
  | "duration-check-skipped";

export interface ScoreTarget {
  type: "score";
}

export interface PartTarget {
  type: "part";
  partId: string;
}

export interface MeasureTarget {
  type: "measure";
  partId: string;
  measureNumber: string;
}

export interface ItemTarget {
  type: "item";
  partId: string;
  measureNumber: string;
  itemOrdinal: number;
  itemId?: string;
}

export interface VoiceTarget {
  type: "voice";
  partId: string;
  measureNumber: string;
  staff: number;
  voice: number;
}

export type ValidationTarget =
  | ScoreTarget
  | PartTarget
  | MeasureTarget
  | ItemTarget
  | VoiceTarget;

export interface Violation {
  code: ViolationCode;
  message: string;
  target: ValidationTarget;
}

export interface ValidationNotice {
  code: ValidationNoticeCode;
  message: string;
  target: ValidationTarget;
}

export interface ValidationResult {
  valid: boolean;
  violations: Violation[];
  notices: ValidationNotice[];
}

export interface TimeSignature {
  beats: number;
  beatType: number;
}

export interface MeasureContext {
  divisions?: number;
  time?: TimeSignature;
  implicit: boolean;
  senzaMisura: boolean;
}

export interface CommandEnvelope {
  id: string;
  baseRevision: number;
  command: {
    type: string;
    [key: string]: unknown;
  };
  selection?: Selection;
}

export const commandEnvelopeSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://score-editor.local/schema/command-envelope.json",
  title: "Score editor command envelope",
  description:
    "Envelope used by the score editor and AI copilot to request one atomic document command.",
  type: "object",
  additionalProperties: false,
  required: ["id", "baseRevision", "command"],
  properties: {
    id: {
      type: "string",
      minLength: 1,
      description: "Client-generated idempotency key.",
    },
    baseRevision: {
      type: "integer",
      minimum: 0,
      description: "Document revision against which the command was created.",
    },
    command: {
      type: "object",
      additionalProperties: true,
      required: ["type"],
      properties: {
        type: {
          type: "string",
          minLength: 1,
        },
      },
      description:
        "Command payload. commands.ts validates the payload selected by type.",
    },
    selection: {
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["type", "target"],
          properties: {
            type: {
              const: "note",
            },
            target: {
              type: "string",
              minLength: 1,
            },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["type", "target"],
          properties: {
            type: {
              const: "chord",
            },
            target: {
              type: "string",
              minLength: 1,
            },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["type", "target"],
          properties: {
            type: {
              const: "rest",
            },
            target: {
              type: "string",
              minLength: 1,
            },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["type", "partId", "measureNumber"],
          properties: {
            type: {
              const: "measure",
            },
            partId: {
              type: "string",
              minLength: 1,
            },
            measureNumber: {
              type: "string",
              minLength: 1,
            },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: [
            "type",
            "partId",
            "startMeasureNumber",
            "endMeasureNumber",
            "staff",
            "voice",
          ],
          properties: {
            type: {
              const: "range",
            },
            partId: {
              type: "string",
              minLength: 1,
            },
            startMeasureNumber: {
              type: "string",
              minLength: 1,
            },
            endMeasureNumber: {
              type: "string",
              minLength: 1,
            },
            staff: {
              type: "integer",
              minimum: 1,
            },
            voice: {
              type: "integer",
              minimum: 1,
            },
          },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["type", "partId"],
          properties: {
            type: {
              const: "part",
            },
            partId: {
              type: "string",
              minLength: 1,
            },
          },
        },
      ],
    },
  },
} as const;

interface TimedNote {
  note: Note;
  itemOrdinal: number;
  onset: number;
  itemId: string;
}

interface OpenReference {
  target: ItemTarget;
}

interface OpenBeam {
  target: ItemTarget;
}

interface MutableContext {
  divisions?: number;
  time?: TimeSignature;
}

interface RawAttributesResult {
  divisions?: number;
  time?: TimeSignature;
  hasDivisions: boolean;
  hasTime: boolean;
  senzaMisura: boolean;
  invalidDivisions: boolean;
  invalidTime: boolean;
}

interface MeasureWithMetadata extends Measure {
  implicit?: boolean;
}

const BEAM_VALUES = new Set([
  "begin",
  "continue",
  "end",
  "forward hook",
  "backward hook",
]);

export function validateScore(score: Score): Violation[] {
  return validateScoreDetailed(score).violations;
}

export function validateScoreDetailed(score: Score): ValidationResult {
  const violations: Violation[] = [];
  const notices: ValidationNotice[] = [];
  const partIds = new Set<string>();
  const itemIds = new Set<string>();

  for (const part of score.parts) {
    if (part.id.length === 0) {
      violations.push({
        code: "empty-part-id",
        message: "Part id must not be empty.",
        target: partTarget(part),
      });
    }

    if (partIds.has(part.id)) {
      violations.push({
        code: "duplicate-part-id",
        message: `Part id "${part.id}" is not unique.`,
        target: partTarget(part),
      });
    } else {
      partIds.add(part.id);
    }

    validatePart(part, violations, notices, itemIds);
  }

  return {
    valid: violations.length === 0,
    violations,
    notices,
  };
}

function validatePart(
  part: Part,
  violations: Violation[],
  notices: ValidationNotice[],
  itemIds: Set<string>,
): void {
  validateMeasureNumbers(part, violations);

  const context: MutableContext = {};
  const openTies = new Map<string, OpenReference[]>();
  const openSlurs = new Map<string, OpenReference[]>();
  const openBeams = new Map<string, OpenBeam>();

  part.measures.forEach((measure, measureIndex) => {
    const measureContext = updateMeasureContext(
      part,
      measure,
      context,
      violations,
    );

    const timedNotes = calculateTimedNotes(
      part,
      measure,
      violations,
      itemIds,
    );

    validateVoiceDurations(
      part,
      measure,
      measureIndex,
      measureContext,
      timedNotes,
      violations,
      notices,
    );

    validateChords(part, measure, timedNotes, violations);
    validateTies(part, measure, timedNotes, openTies, violations);
    validateSlurs(part, measure, timedNotes, openSlurs, violations);
    validateBeams(part, measure, timedNotes, openBeams, violations);
  });

  for (const references of openTies.values()) {
    for (const reference of references) {
      violations.push({
        code: "unmatched-tie-start",
        message: "Tie start has no matching later tie stop.",
        target: reference.target,
      });
    }
  }

  for (const references of openSlurs.values()) {
    for (const reference of references) {
      violations.push({
        code: "unmatched-slur-start",
        message: "Slur start has no matching later slur stop.",
        target: reference.target,
      });
    }
  }

  for (const beam of openBeams.values()) {
    violations.push({
      code: "unclosed-beam",
      message: "Beam begin has no matching beam end.",
      target: beam.target,
    });
  }
}

function validateMeasureNumbers(
  part: Part,
  violations: Violation[],
): void {
  const seen = new Set<string>();
  let previousNumber: number | undefined;

  for (const measure of part.measures) {
    const target = measureTarget(part, measure);

    if (seen.has(measure.number)) {
      violations.push({
        code: "duplicate-measure-number",
        message:
          `Measure number "${measure.number}" is duplicated in part ` +
          `"${part.id}".`,
        target,
      });
    } else {
      seen.add(measure.number);
    }

    const number = strictInteger(measure.number);

    if (number === undefined) {
      violations.push({
        code: "invalid-measure-number",
        message:
          `Measure number "${measure.number}" must be an integer string.`,
        target,
      });
      previousNumber = undefined;
      continue;
    }

    if (
      previousNumber !== undefined &&
      number !== previousNumber + 1
    ) {
      violations.push({
        code: "nonconsecutive-measure-number",
        message:
          `Measure ${measure.number} must immediately follow measure ` +
          `${previousNumber}.`,
        target,
      });
    }

    previousNumber = number;
  }
}

function updateMeasureContext(
  part: Part,
  measure: Measure,
  inherited: MutableContext,
  violations: Violation[],
): MeasureContext {
  let senzaMisura = false;

  measure.items.forEach((item, itemOrdinal) => {
    if (item.kind !== "raw") {
      return;
    }

    const result = parseRawAttributes(item);

    if (result === undefined) {
      return;
    }

    if (result.invalidDivisions) {
      violations.push({
        code: "invalid-divisions",
        message: "MusicXML divisions must be a positive finite number.",
        target: itemTarget(part, measure, itemOrdinal),
      });
    } else if (result.hasDivisions && result.divisions !== undefined) {
      inherited.divisions = result.divisions;
    }

    if (result.invalidTime) {
      violations.push({
        code: "invalid-time-signature",
        message:
          "MusicXML time requires positive integer beats and beat-type values.",
        target: itemTarget(part, measure, itemOrdinal),
      });
    } else if (result.hasTime && result.time !== undefined) {
      inherited.time = result.time;
    }

    senzaMisura = senzaMisura || result.senzaMisura;
  });

  return {
    divisions: inherited.divisions,
    time: inherited.time,
    implicit: measureIsImplicit(measure),
    senzaMisura,
  };
}

function parseRawAttributes(
  raw: Raw,
): RawAttributesResult | undefined {
  const element = parseRawElement(raw.xml);

  if (element === null || element.tagName !== "attributes") {
    return undefined;
  }

  const divisionsElement = directChild(element, "divisions");
  const timeElement = directChild(element, "time");
  const senzaMisuraElement =
    timeElement === null
      ? null
      : directChild(timeElement, "senza-misura");

  const result: RawAttributesResult = {
    hasDivisions: divisionsElement !== null,
    hasTime: timeElement !== null,
    senzaMisura: senzaMisuraElement !== null,
    invalidDivisions: false,
    invalidTime: false,
  };

  if (divisionsElement !== null) {
    const divisions = Number(elementText(divisionsElement));

    if (!Number.isFinite(divisions) || divisions <= 0) {
      result.invalidDivisions = true;
    } else {
      result.divisions = divisions;
    }
  }

  if (timeElement !== null && senzaMisuraElement === null) {
    const beatsText = elementText(directChild(timeElement, "beats"));
    const beatTypeText = elementText(
      directChild(timeElement, "beat-type"),
    );
    const beats = Number(beatsText);
    const beatType = Number(beatTypeText);

    if (
      !Number.isInteger(beats) ||
      beats <= 0 ||
      !Number.isInteger(beatType) ||
      beatType <= 0
    ) {
      result.invalidTime = true;
    } else {
      result.time = {
        beats,
        beatType,
      };
    }
  }

  return result;
}

function calculateTimedNotes(
  part: Part,
  measure: Measure,
  violations: Violation[],
  itemIds: Set<string>,
): TimedNote[] {
  const timedNotes: TimedNote[] = [];
  let cursor = 0;
  let previousNonChord: TimedNote | undefined;
  const onsetOrdinals = new Map<string, number>();

  measure.items.forEach((item, itemOrdinal) => {
    if (item.kind === "backup") {
      if (!isPositiveFiniteNumber(item.duration)) {
        violations.push({
          code: "invalid-backup-duration",
          message: "Backup duration must be a positive finite number.",
          target: itemTarget(part, measure, itemOrdinal),
        });
        return;
      }

      cursor -= item.duration;

      if (cursor < 0) {
        violations.push({
          code: "negative-document-cursor",
          message:
            "Backup moves the MusicXML document cursor before the measure start.",
          target: itemTarget(part, measure, itemOrdinal),
        });
      }

      previousNonChord = undefined;
      return;
    }

    if (item.kind === "raw") {
      const forwardDuration = parseForwardDuration(item.xml);

      if (forwardDuration !== undefined) {
        if (isPositiveFiniteNumber(forwardDuration)) {
          cursor += forwardDuration;
        } else {
          violations.push({
            code: "invalid-note-duration",
            message: "Forward duration must be a positive finite number.",
            target: itemTarget(part, measure, itemOrdinal),
          });
        }
      }

      previousNonChord = undefined;
      return;
    }

    validateNoteFields(part, measure, item, itemOrdinal, violations);

    const onset =
      item.chord && previousNonChord !== undefined
        ? previousNonChord.onset
        : cursor;
    const ordinalKey = [
      item.staff,
      item.voice,
      onset,
    ].join("/");
    const ordinal = onsetOrdinals.get(ordinalKey) ?? 0;

    onsetOrdinals.set(ordinalKey, ordinal + 1);

    const itemId = stableItemId(
      part.id,
      measure.number,
      item.staff,
      item.voice,
      onset,
      ordinal,
    );

    const timed: TimedNote = {
      note: item,
      itemOrdinal,
      onset,
      itemId,
    };

    timedNotes.push(timed);

    if (itemIds.has(itemId)) {
      violations.push({
        code: "duplicate-item-id",
        message: `Stable item id "${itemId}" is not unique.`,
        target: timedTarget(part, measure, timed),
      });
    } else {
      itemIds.add(itemId);
    }

    if (!item.chord) {
      previousNonChord = timed;

      if (!item.grace && isNonNegativeFiniteNumber(item.duration)) {
        cursor += item.duration ?? 0;
      }
    }
  });

  return timedNotes;
}

function validateNoteFields(
  part: Part,
  measure: Measure,
  note: Note,
  itemOrdinal: number,
  violations: Violation[],
): void {
  const target = itemTarget(part, measure, itemOrdinal);

  if (!Number.isInteger(note.voice) || note.voice <= 0) {
    violations.push({
      code: "invalid-note-voice",
      message: "Note voice must be a positive integer.",
      target,
    });
  }

  if (!Number.isInteger(note.staff) || note.staff <= 0) {
    violations.push({
      code: "invalid-note-staff",
      message: "Note staff must be a positive integer.",
      target,
    });
  }

  if (
    !note.grace &&
    !isPositiveFiniteNumber(note.duration)
  ) {
    violations.push({
      code: "invalid-note-duration",
      message:
        "Every non-grace note or rest must have a positive finite duration.",
      target,
    });
  }

  if (note.grace && note.duration !== undefined) {
    if (!isNonNegativeFiniteNumber(note.duration)) {
      violations.push({
        code: "invalid-note-duration",
        message:
          "A grace-note duration, when present, must be a non-negative finite number.",
        target,
      });
    }
  }

  if (
    !note.rest &&
    (
      note.step === undefined ||
      !/^[A-G]$/.test(note.step) ||
      !Number.isInteger(note.octave)
    )
  ) {
    violations.push({
      code: "invalid-pitch",
      message:
        "A pitched note requires step A through G and an integer octave.",
      target,
    });
  }
}

function validateVoiceDurations(
  part: Part,
  measure: Measure,
  measureIndex: number,
  context: MeasureContext,
  timedNotes: TimedNote[],
  violations: Violation[],
  notices: ValidationNotice[],
): void {
  const totals = new Map<string, number>();
  const voices = new Map<
    string,
    {
      staff: number;
      voice: number;
    }
  >();

  for (const timed of timedNotes) {
    const note = timed.note;

    if (
      note.chord ||
      note.grace ||
      !isNonNegativeFiniteNumber(note.duration)
    ) {
      continue;
    }

    const key = voiceKey(note.staff, note.voice);

    totals.set(key, (totals.get(key) ?? 0) + (note.duration ?? 0));
    voices.set(key, {
      staff: note.staff,
      voice: note.voice,
    });
  }

  if (context.senzaMisura) {
    notices.push({
      code: "senza-misura",
      message:
        "Strict voice-duration validation was skipped for a senza-misura measure.",
      target: measureTarget(part, measure),
    });
    return;
  }

  if (context.implicit) {
    notices.push({
      code: "implicit-measure",
      message:
        "Strict voice-duration validation was skipped for an implicit measure.",
      target: measureTarget(part, measure),
    });
    return;
  }

  if (context.divisions === undefined) {
    violations.push({
      code: "missing-divisions",
      message:
        "No inherited MusicXML divisions value is available for this measure.",
      target: measureTarget(part, measure),
    });
    return;
  }

  if (context.time === undefined) {
    violations.push({
      code: "missing-time-signature",
      message:
        "No inherited MusicXML time signature is available for this measure.",
      target: measureTarget(part, measure),
    });
    return;
  }

  const expected =
    context.divisions *
    context.time.beats *
    (4 / context.time.beatType);

  const isPickup =
    measureIndex === 0 &&
    totals.size > 0 &&
    Array.from(totals.values()).every(
      (total) => total > 0 && total < expected,
    );

  if (isPickup) {
    notices.push({
      code: "pickup-measure",
      message:
        "The first measure is shorter than the inherited time signature and is treated as a pickup.",
      target: measureTarget(part, measure),
    });
    return;
  }

  for (const [key, total] of totals) {
    const voice = voices.get(key);

    if (voice === undefined || nearlyEqual(total, expected)) {
      continue;
    }

    violations.push({
      code: "voice-duration-mismatch",
      message:
        `Duration total ${total} does not equal expected measure ` +
        `duration ${expected} for staff ${voice.staff}, ` +
        `voice ${voice.voice}.`,
      target: voiceTarget(
        part,
        measure,
        voice.staff,
        voice.voice,
      ),
    });
  }
}

function validateChords(
  part: Part,
  measure: Measure,
  timedNotes: TimedNote[],
  violations: Violation[],
): void {
  let previousNonChord: TimedNote | undefined;

  for (const timed of timedNotes) {
    if (!timed.note.chord) {
      previousNonChord = timed;
      continue;
    }

    const target = timedTarget(part, measure, timed);

    if (previousNonChord === undefined) {
      violations.push({
        code: "orphan-chord-note",
        message:
          "Chord note must follow a non-chord note in the same MusicXML cursor group.",
        target,
      });
      continue;
    }

    if (
      previousNonChord.note.staff !== timed.note.staff ||
      previousNonChord.note.voice !== timed.note.voice
    ) {
      violations.push({
        code: "orphan-chord-note",
        message:
          "Chord note must share staff and voice with its preceding non-chord note.",
        target,
      });
    }

    if (!nearlyEqual(previousNonChord.onset, timed.onset)) {
      violations.push({
        code: "chord-onset-mismatch",
        message:
          "Chord note must share the onset of its preceding non-chord note.",
        target,
      });
    }

    if (
      previousNonChord.note.duration !== timed.note.duration
    ) {
      violations.push({
        code: "chord-duration-mismatch",
        message:
          "Chord note must share the duration of its preceding non-chord note.",
        target,
      });
    }
  }
}

function validateTies(
  part: Part,
  measure: Measure,
  timedNotes: TimedNote[],
  openTies: Map<string, OpenReference[]>,
  violations: Violation[],
): void {
  for (const timed of timedNotes) {
    const note = timed.note;
    const target = timedTarget(part, measure, timed);

    for (const tie of note.ties ?? []) {
      const key = tieKey(note, tie);

      if (tie.type === "stop") {
        const open = openTies.get(key);

        if (open === undefined || open.length === 0) {
          violations.push({
            code: "unmatched-tie-stop",
            message:
              "Tie stop has no matching earlier tie start with the same pitch, staff, voice, and number.",
            target,
          });
        } else {
          open.shift();

          if (open.length === 0) {
            openTies.delete(key);
          }
        }
      }
    }

    for (const tie of note.ties ?? []) {
      if (tie.type !== "start") {
        continue;
      }

      const key = tieKey(note, tie);
      const open = openTies.get(key) ?? [];

      open.push({ target });
      openTies.set(key, open);
    }
  }
}

function validateSlurs(
  part: Part,
  measure: Measure,
  timedNotes: TimedNote[],
  openSlurs: Map<string, OpenReference[]>,
  violations: Violation[],
): void {
  for (const timed of timedNotes) {
    const note = timed.note;
    const target = timedTarget(part, measure, timed);
    const slurs = effectiveSlurs(note);

    for (const slur of slurs) {
      const key = slurKey(note, slur);

      if (slur.type === "stop") {
        const open = openSlurs.get(key);

        if (open === undefined || open.length === 0) {
          violations.push({
            code: "unmatched-slur-stop",
            message:
              "Slur stop has no matching earlier slur start with the same staff, voice, and number.",
            target,
          });
        } else {
          open.shift();

          if (open.length === 0) {
            openSlurs.delete(key);
          }
        }
      }
    }

    for (const slur of slurs) {
      if (slur.type !== "start") {
        continue;
      }

      const key = slurKey(note, slur);
      const open = openSlurs.get(key) ?? [];

      open.push({ target });
      openSlurs.set(key, open);
    }
  }
}

function validateBeams(
  part: Part,
  measure: Measure,
  timedNotes: TimedNote[],
  openBeams: Map<string, OpenBeam>,
  violations: Violation[],
): void {
  for (const timed of timedNotes) {
    const note = timed.note;
    const target = timedTarget(part, measure, timed);

    for (const beam of effectiveBeams(note)) {
      const value = beam.value.trim().toLowerCase();
      const key = beamKey(note, beam);

      if (!BEAM_VALUES.has(value)) {
        violations.push({
          code: "invalid-beam-value",
          message: `Beam value "${beam.value}" is not valid.`,
          target,
        });
        continue;
      }

      if (value === "begin") {
        const existing = openBeams.get(key);

        if (existing !== undefined) {
          violations.push({
            code: "unclosed-beam",
            message:
              "A new beam begins before the preceding beam of the same number ends.",
            target: existing.target,
          });
        }

        openBeams.set(key, { target });
        continue;
      }

      if (value === "continue") {
        if (!openBeams.has(key)) {
          violations.push({
            code: "beam-continue-without-begin",
            message:
              "Beam continue has no preceding beam begin for the same staff, voice, and number.",
            target,
          });
        }

        continue;
      }

      if (value === "end") {
        if (!openBeams.has(key)) {
          violations.push({
            code: "beam-end-without-begin",
            message:
              "Beam end has no preceding beam begin for the same staff, voice, and number.",
            target,
          });
        } else {
          openBeams.delete(key);
        }

        continue;
      }

      if (
        (value === "forward hook" || value === "backward hook") &&
        openBeams.has(key)
      ) {
        violations.push({
          code: "unclosed-beam",
          message:
            "A beam hook cannot replace the end of an already open beam.",
          target,
        });
      }
    }
  }
}

function effectiveSlurs(note: Note): Slur[] {
  if (note.slurs !== undefined) {
    return note.slurs;
  }

  if (note.slur === "start" || note.slur === "stop") {
    return [
      {
        type: note.slur,
        number: 1,
      },
    ];
  }

  return [];
}

function effectiveBeams(note: Note): Beam[] {
  if (note.beams !== undefined) {
    return note.beams;
  }

  if (note.beam !== undefined) {
    return [
      {
        number: 1,
        value: note.beam,
      },
    ];
  }

  return [];
}

function tieKey(note: Note, tie: Tie): string {
  return [
    note.staff,
    note.voice,
    pitchKey(note),
    tie.number ?? 1,
  ].join("/");
}

function slurKey(note: Note, slur: Slur): string {
  return [
    note.staff,
    note.voice,
    slur.number ?? 1,
  ].join("/");
}

function beamKey(note: Note, beam: Beam): string {
  return [
    note.staff,
    note.voice,
    beam.number,
  ].join("/");
}

function pitchKey(note: Note): string {
  if (note.rest) {
    return "rest";
  }

  return [
    note.step ?? "",
    note.alter ?? 0,
    note.octave ?? "",
  ].join(":");
}

function stableItemId(
  partId: string,
  measureNumber: string,
  staff: number,
  voice: number,
  onset: number,
  ordinal: number,
): string {
  return [
    encodeURIComponent(partId),
    encodeURIComponent(measureNumber),
    `s${staff}`,
    `v${voice}`,
    `o${canonicalNumber(onset)}`,
    ordinal,
  ].join(":");
}

function canonicalNumber(value: number): string {
  if (Object.is(value, -0)) {
    return "0";
  }

  return String(value);
}

function parseForwardDuration(xml: string): number | undefined {
  const element = parseRawElement(xml);

  if (element === null || element.tagName !== "forward") {
    return undefined;
  }

  const duration = directChild(element, "duration");

  if (duration === null) {
    return Number.NaN;
  }

  return Number(elementText(duration));
}

function parseRawElement(xml: string): Element | null {
  const document = new DOMParser().parseFromString(
    xml,
    "application/xml",
  );

  if (document.getElementsByTagName("parsererror").length > 0) {
    return null;
  }

  return document.documentElement;
}

function directChild(
  element: Element,
  name: string,
): Element | null {
  return (
    Array.from(element.children).find(
      (candidate) => candidate.tagName === name,
    ) ?? null
  );
}

function elementText(
  element: Element | null,
): string {
  return element?.textContent?.trim() ?? "";
}

function measureIsImplicit(measure: Measure): boolean {
  const extended = measure as MeasureWithMetadata;

  return extended.implicit === true;
}

function strictInteger(value: string): number | undefined {
  if (!/^-?\d+$/.test(value)) {
    return undefined;
  }

  const parsed = Number(value);

  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

function nearlyEqual(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));

  return Math.abs(left - right) <= Number.EPSILON * scale * 8;
}

function isPositiveFiniteNumber(
  value: number | undefined,
): value is number {
  return (
    value !== undefined &&
    Number.isFinite(value) &&
    value > 0
  );
}

function isNonNegativeFiniteNumber(
  value: number | undefined,
): value is number {
  return (
    value !== undefined &&
    Number.isFinite(value) &&
    value >= 0
  );
}

function voiceKey(staff: number, voice: number): string {
  return `${staff}/${voice}`;
}

function partTarget(part: Part): PartTarget {
  return {
    type: "part",
    partId: part.id,
  };
}

function measureTarget(
  part: Part,
  measure: Measure,
): MeasureTarget {
  return {
    type: "measure",
    partId: part.id,
    measureNumber: measure.number,
  };
}

function itemTarget(
  part: Part,
  measure: Measure,
  itemOrdinal: number,
  itemId?: string,
): ItemTarget {
  const target: ItemTarget = {
    type: "item",
    partId: part.id,
    measureNumber: measure.number,
    itemOrdinal,
  };

  if (itemId !== undefined) {
    target.itemId = itemId;
  }

  return target;
}

function timedTarget(
  part: Part,
  measure: Measure,
  timed: TimedNote,
): ItemTarget {
  return itemTarget(
    part,
    measure,
    timed.itemOrdinal,
    timed.itemId,
  );
}

function voiceTarget(
  part: Part,
  measure: Measure,
  staff: number,
  voice: number,
): VoiceTarget {
  return {
    type: "voice",
    partId: part.id,
    measureNumber: measure.number,
    staff,
    voice,
  };
}
