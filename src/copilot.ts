// app/src/copilot.ts

import type {
  EditorCommandEnvelope,
  PublicCommand,
  Transaction,
} from "./commands.ts";
import { DocumentSession, type DocumentItemLocation } from "./document.ts";
import { durationDivisions, type NoteType } from "./input.ts";
import type { Note, Score } from "./musicxml.ts";
import type { DocumentItemId, Selection } from "./selection.ts";
import { validateScore, type Violation } from "./validate.ts";

export type CopilotPermission = "read" | "propose" | "apply";

export interface SetPitchToolCall {
  tool: "setPitch";
  eventId: DocumentItemId;
  step: string;
  octave: number;
  alter?: number;
}

export interface SetAccidentalToolCall {
  tool: "setAccidental";
  eventId: DocumentItemId;
  alter?: number;
}

export interface SetDurationToolCall {
  tool: "setDuration";
  eventId: DocumentItemId;
  duration: number;
  compensationEventId?: DocumentItemId;
}

export interface InsertNoteToolCall {
  tool: "insertNote";
  target:
    | {
        type: "event";
        eventId: DocumentItemId;
      }
    | {
        type: "measure";
        partId: string;
        measureNumber: string;
        staff: number;
        voice: number;
        onset: number;
      };
  note: {
    step: string;
    octave: number;
    alter?: number;
    duration: number;
    dots?: number;
  };
}

export interface DeleteEventToolCall {
  tool: "deleteEvent";
  eventId: DocumentItemId;
  fillWithRest?: boolean;
}

export interface TransposeRangeToolCall {
  tool: "transposeRange";
  partId: string;
  startMeasureNumber: string;
  endMeasureNumber: string;
  staff: number;
  voice: number;
  semitones: number;
}

export type CopilotToolCall =
  | SetPitchToolCall
  | SetAccidentalToolCall
  | SetDurationToolCall
  | InsertNoteToolCall
  | DeleteEventToolCall
  | TransposeRangeToolCall;

export interface ToolPropertySchema {
  type: "string" | "integer" | "boolean" | "object";
  description?: string;
  enum?: readonly (string | number)[];
  minimum?: number;
  maximum?: number;
  required?: readonly string[];
  properties?: Readonly<Record<string, ToolPropertySchema>>;
  oneOf?: readonly ToolPropertySchema[];
}

export interface CopilotToolSchema {
  type: "object";
  required: readonly string[];
  additionalProperties: false;
  properties: Readonly<Record<string, ToolPropertySchema>>;
}

const STEP_VALUES = ["A", "B", "C", "D", "E", "F", "G"] as const;
const ALTER_VALUES = [-1, 0, 1] as const;

const eventTargetSchema: ToolPropertySchema = {
  type: "object",
  required: ["type", "eventId"],
  properties: {
    type: {
      type: "string",
      enum: ["event"],
    },
    eventId: {
      type: "string",
      description: "Stable document item id.",
    },
  },
};

const measureInsertionTargetSchema: ToolPropertySchema = {
  type: "object",
  required: [
    "type",
    "partId",
    "measureNumber",
    "staff",
    "voice",
    "onset",
  ],
  properties: {
    type: {
      type: "string",
      enum: ["measure"],
    },
    partId: {
      type: "string",
    },
    measureNumber: {
      type: "string",
    },
    staff: {
      type: "integer",
      minimum: 1,
    },
    voice: {
      type: "integer",
      minimum: 1,
    },
    onset: {
      type: "integer",
      minimum: 0,
    },
  },
};

const noteSchema: ToolPropertySchema = {
  type: "object",
  required: ["step", "octave", "duration"],
  properties: {
    step: {
      type: "string",
      enum: STEP_VALUES,
    },
    octave: {
      type: "integer",
      minimum: 0,
      maximum: 9,
    },
    alter: {
      type: "integer",
      enum: ALTER_VALUES,
    },
    duration: {
      type: "integer",
      minimum: 1,
      description: "Positive duration in score divisions.",
    },
    dots: {
      type: "integer",
      minimum: 0,
    },
  },
};

export const TOOL_SCHEMAS: Readonly<
  Record<CopilotToolCall["tool"], CopilotToolSchema>
> = {
  setPitch: {
    type: "object",
    required: ["tool", "eventId", "step", "octave"],
    additionalProperties: false,
    properties: {
      tool: {
        type: "string",
        enum: ["setPitch"],
      },
      eventId: {
        type: "string",
      },
      step: {
        type: "string",
        enum: STEP_VALUES,
      },
      octave: {
        type: "integer",
        minimum: 0,
        maximum: 9,
      },
      alter: {
        type: "integer",
        enum: ALTER_VALUES,
      },
    },
  },
  setAccidental: {
    type: "object",
    required: ["tool", "eventId"],
    additionalProperties: false,
    properties: {
      tool: {
        type: "string",
        enum: ["setAccidental"],
      },
      eventId: {
        type: "string",
      },
      alter: {
        type: "integer",
        enum: ALTER_VALUES,
      },
    },
  },
  setDuration: {
    type: "object",
    required: ["tool", "eventId", "duration"],
    additionalProperties: false,
    properties: {
      tool: {
        type: "string",
        enum: ["setDuration"],
      },
      eventId: {
        type: "string",
      },
      duration: {
        type: "integer",
        minimum: 1,
        description: "Positive duration in score divisions.",
      },
      compensationEventId: {
        type: "string",
      },
    },
  },
  insertNote: {
    type: "object",
    required: ["tool", "target", "note"],
    additionalProperties: false,
    properties: {
      tool: {
        type: "string",
        enum: ["insertNote"],
      },
      target: {
        type: "object",
        oneOf: [eventTargetSchema, measureInsertionTargetSchema],
      },
      note: noteSchema,
    },
  },
  deleteEvent: {
    type: "object",
    required: ["tool", "eventId"],
    additionalProperties: false,
    properties: {
      tool: {
        type: "string",
        enum: ["deleteEvent"],
      },
      eventId: {
        type: "string",
      },
      fillWithRest: {
        type: "boolean",
      },
    },
  },
  transposeRange: {
    type: "object",
    required: [
      "tool",
      "partId",
      "startMeasureNumber",
      "endMeasureNumber",
      "staff",
      "voice",
      "semitones",
    ],
    additionalProperties: false,
    properties: {
      tool: {
        type: "string",
        enum: ["transposeRange"],
      },
      partId: {
        type: "string",
      },
      startMeasureNumber: {
        type: "string",
      },
      endMeasureNumber: {
        type: "string",
      },
      staff: {
        type: "integer",
        minimum: 1,
      },
      voice: {
        type: "integer",
        minimum: 1,
      },
      semitones: {
        type: "integer",
        minimum: -12,
        maximum: 12,
      },
    },
  },
};

export interface CopilotScorePartSummary {
  id: string;
  measureCount: number;
}

export interface CopilotScoreSummary {
  parts: CopilotScorePartSummary[];
  divisions?: number;
  fifths?: number;
  timeSignature?: {
    beats: number;
    beatType: number;
  };
}

export interface CopilotItemRow {
  id: DocumentItemId;
  step?: string;
  alter?: number;
  octave?: number;
  duration?: number;
  rest?: boolean;
  chord?: boolean;
}

export interface CopilotMeasureCount {
  partId: string;
  measureNumber: string;
  count: number;
}

export interface CopilotScope {
  selection: Selection | null;
  itemIds: DocumentItemId[];
  items: CopilotItemRow[];
  truncated: boolean;
  measureCounts?: CopilotMeasureCount[];
}

export interface CopilotContext {
  score: CopilotScoreSummary;
  scope: CopilotScope;
  knownViolations: Violation[];
}

export interface CopilotError {
  code:
    | "PERMISSION_DENIED"
    | "INVALID_TOOL_CALL"
    | "UNKNOWN_TOOL"
    | "MISSING_FIELD"
    | "INVALID_VALUE"
    | "TARGET_NOT_FOUND"
    | "DURATION_MISMATCH"
    | "VALIDATION_FAILED"
    | "PREVIEW_FAILED"
    | "PENDING_LIMIT"
    | "PATCH_NOT_FOUND"
    | "APPROVAL_REQUIRED"
    | "APPLY_FAILED";
  message: string;
  violations?: Violation[];
}

export interface PatchPreview {
  id: string;
  label: string;
  tool: CopilotToolCall["tool"];
  summary: string;
  beforeRevision: number;
  afterRevision: number;
  resultXml: string;
  changeCount: number;
}

interface PendingPatch {
  preview: PatchPreview;
  commands: EditorCommandEnvelope[];
}

export interface CopilotSession {
  readonly document: DocumentSession;
  readonly permission: CopilotPermission;
  readonly pending: PendingPatch[];
}

export interface ProposeSuccess {
  ok: true;
  patch: PatchPreview;
}

export interface ProposeFailure {
  ok: false;
  error: CopilotError;
}

export type ProposeResult = ProposeSuccess | ProposeFailure;

export interface ApplySuccess {
  ok: true;
  patchId: string;
  revision: number;
}

export interface ApplyFailure {
  ok: false;
  error: CopilotError;
}

export type ApplyResult = ApplySuccess | ApplyFailure;

interface BuildCommandsSuccess {
  ok: true;
  commands: EditorCommandEnvelope[];
  label: string;
  summary: string;
}

interface BuildCommandsFailure {
  ok: false;
  error: CopilotError;
}

type BuildCommandsResult = BuildCommandsSuccess | BuildCommandsFailure;

interface ValidationSuccess {
  ok: true;
  value: CopilotToolCall;
}

interface ValidationFailure {
  ok: false;
  error: CopilotError;
}

type ToolCallValidationResult = ValidationSuccess | ValidationFailure;

interface ScoreMetadataShape {
  divisions?: number;
  fifths?: number;
  time?: {
    beats?: number;
    beatType?: number;
  };
  beats?: number;
  beatType?: number;
}

interface MeasureMetadataShape {
  divisions?: number;
  fifths?: number;
  beats?: number;
  beatType?: number;
  time?: {
    beats?: number;
    beatType?: number;
  };
}

let generatedId = 0;

function nextId(prefix: string): string {
  generatedId += 1;
  return `${prefix}-${Date.now().toString(36)}-${generatedId.toString(36)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function invalidValue(field: string, rule: string): ValidationFailure {
  return {
    ok: false,
    error: {
      code: "INVALID_VALUE",
      message: `Field "${field}" ${rule}.`,
    },
  };
}

function requireFields(
  value: Record<string, unknown>,
  fields: readonly string[],
): ValidationFailure | null {
  for (const field of fields) {
    if (!(field in value)) {
      return {
        ok: false,
        error: {
          code: "MISSING_FIELD",
          message: `Missing required field "${field}".`,
        },
      };
    }
  }
  return null;
}

function rejectUnknownFields(
  value: Record<string, unknown>,
  fields: readonly string[],
  path = "tool call",
): ValidationFailure | null {
  const allowed = new Set(fields);
  for (const field of Object.keys(value)) {
    if (!allowed.has(field)) {
      return {
        ok: false,
        error: {
          code: "INVALID_VALUE",
          message: `Unknown field "${field}" in ${path}.`,
        },
      };
    }
  }
  return null;
}

function validateStep(value: unknown, field: string): ValidationFailure | null {
  if (
    typeof value !== "string"
    || !STEP_VALUES.includes(value as (typeof STEP_VALUES)[number])
  ) {
    return invalidValue(field, "must be one of A, B, C, D, E, F, or G");
  }
  return null;
}

function validateOctave(value: unknown, field: string): ValidationFailure | null {
  if (!isInteger(value) || value < 0 || value > 9) {
    return invalidValue(field, "must be an integer from 0 through 9");
  }
  return null;
}

function validateAlter(
  value: unknown,
  field: string,
  optional: boolean,
): ValidationFailure | null {
  if (optional && value === undefined) {
    return null;
  }
  if (
    !isInteger(value)
    || !ALTER_VALUES.includes(value as (typeof ALTER_VALUES)[number])
  ) {
    return invalidValue(field, "must be -1, 0, or 1");
  }
  return null;
}

function validatePositiveInteger(
  value: unknown,
  field: string,
): ValidationFailure | null {
  if (!isInteger(value) || value < 1) {
    return invalidValue(field, "must be a positive integer");
  }
  return null;
}

function validateNonNegativeInteger(
  value: unknown,
  field: string,
): ValidationFailure | null {
  if (!isInteger(value) || value < 0) {
    return invalidValue(field, "must be a non-negative integer");
  }
  return null;
}

function validateEventId(
  value: unknown,
  field = "eventId",
): ValidationFailure | null {
  if (!isNonEmptyString(value)) {
    return invalidValue(field, "must be a non-empty string");
  }
  return null;
}

function validateSetPitch(
  value: Record<string, unknown>,
): ToolCallValidationResult {
  const required = requireFields(value, ["tool", "eventId", "step", "octave"]);
  if (required !== null) {
    return required;
  }

  const unknown = rejectUnknownFields(
    value,
    ["tool", "eventId", "step", "octave", "alter"],
  );
  if (unknown !== null) {
    return unknown;
  }

  const error =
    validateEventId(value.eventId)
    ?? validateStep(value.step, "step")
    ?? validateOctave(value.octave, "octave")
    ?? validateAlter(value.alter, "alter", true);
  if (error !== null) {
    return error;
  }

  return {
    ok: true,
    value: {
      tool: "setPitch",
      eventId: value.eventId as DocumentItemId,
      step: value.step as string,
      octave: value.octave as number,
      ...(value.alter === undefined
        ? {}
        : { alter: value.alter as number }),
    },
  };
}

function validateSetAccidental(
  value: Record<string, unknown>,
): ToolCallValidationResult {
  const required = requireFields(value, ["tool", "eventId"]);
  if (required !== null) {
    return required;
  }

  const unknown = rejectUnknownFields(value, ["tool", "eventId", "alter"]);
  if (unknown !== null) {
    return unknown;
  }

  const error =
    validateEventId(value.eventId)
    ?? validateAlter(value.alter, "alter", true);
  if (error !== null) {
    return error;
  }

  return {
    ok: true,
    value: {
      tool: "setAccidental",
      eventId: value.eventId as DocumentItemId,
      ...(value.alter === undefined
        ? {}
        : { alter: value.alter as number }),
    },
  };
}

function validateSetDuration(
  value: Record<string, unknown>,
): ToolCallValidationResult {
  const required = requireFields(value, ["tool", "eventId", "duration"]);
  if (required !== null) {
    return required;
  }

  const unknown = rejectUnknownFields(
    value,
    ["tool", "eventId", "duration", "compensationEventId"],
  );
  if (unknown !== null) {
    return unknown;
  }

  const error =
    validateEventId(value.eventId)
    ?? validatePositiveInteger(value.duration, "duration")
    ?? (
      value.compensationEventId === undefined
        ? null
        : validateEventId(value.compensationEventId, "compensationEventId")
    );
  if (error !== null) {
    return error;
  }

  return {
    ok: true,
    value: {
      tool: "setDuration",
      eventId: value.eventId as DocumentItemId,
      duration: value.duration as number,
      ...(value.compensationEventId === undefined
        ? {}
        : {
            compensationEventId:
              value.compensationEventId as DocumentItemId,
          }),
    },
  };
}

function validateInsertTarget(
  value: unknown,
): ValidationFailure | null {
  if (!isRecord(value)) {
    return invalidValue("target", "must be an object");
  }

  if (value.type === "event") {
    const required = requireFields(value, ["type", "eventId"]);
    if (required !== null) {
      return required;
    }
    return rejectUnknownFields(value, ["type", "eventId"], "target")
      ?? validateEventId(value.eventId, "target.eventId");
  }

  if (value.type === "measure") {
    const required = requireFields(value, [
      "type",
      "partId",
      "measureNumber",
      "staff",
      "voice",
      "onset",
    ]);
    if (required !== null) {
      return required;
    }

    const unknown = rejectUnknownFields(
      value,
      [
        "type",
        "partId",
        "measureNumber",
        "staff",
        "voice",
        "onset",
      ],
      "target",
    );
    if (unknown !== null) {
      return unknown;
    }

    if (!isNonEmptyString(value.partId)) {
      return invalidValue("target.partId", "must be a non-empty string");
    }
    if (!isNonEmptyString(value.measureNumber)) {
      return invalidValue(
        "target.measureNumber",
        "must be a non-empty string",
      );
    }
    if (!isInteger(value.staff) || value.staff < 1) {
      return invalidValue("target.staff", "must be a positive integer");
    }
    if (!isInteger(value.voice) || value.voice < 1) {
      return invalidValue("target.voice", "must be a positive integer");
    }
    return validateNonNegativeInteger(value.onset, "target.onset");
  }

  return invalidValue(
    "target.type",
    'must be either "event" or "measure"',
  );
}

function validateInsertNoteValue(
  value: unknown,
): ValidationFailure | null {
  if (!isRecord(value)) {
    return invalidValue("note", "must be an object");
  }

  const required = requireFields(value, ["step", "octave", "duration"]);
  if (required !== null) {
    return required;
  }

  const unknown = rejectUnknownFields(
    value,
    ["step", "octave", "alter", "duration", "dots"],
    "note",
  );
  if (unknown !== null) {
    return unknown;
  }

  return validateStep(value.step, "note.step")
    ?? validateOctave(value.octave, "note.octave")
    ?? validateAlter(value.alter, "note.alter", true)
    ?? validatePositiveInteger(value.duration, "note.duration")
    ?? (
      value.dots === undefined
        ? null
        : validateNonNegativeInteger(value.dots, "note.dots")
    );
}

function validateInsertNote(
  value: Record<string, unknown>,
): ToolCallValidationResult {
  const required = requireFields(value, ["tool", "target", "note"]);
  if (required !== null) {
    return required;
  }

  const unknown = rejectUnknownFields(value, ["tool", "target", "note"]);
  if (unknown !== null) {
    return unknown;
  }

  const error =
    validateInsertTarget(value.target)
    ?? validateInsertNoteValue(value.note);
  if (error !== null) {
    return error;
  }

  return {
    ok: true,
    value: value as unknown as InsertNoteToolCall,
  };
}

function validateDeleteEvent(
  value: Record<string, unknown>,
): ToolCallValidationResult {
  const required = requireFields(value, ["tool", "eventId"]);
  if (required !== null) {
    return required;
  }

  const unknown = rejectUnknownFields(
    value,
    ["tool", "eventId", "fillWithRest"],
  );
  if (unknown !== null) {
    return unknown;
  }

  const eventError = validateEventId(value.eventId);
  if (eventError !== null) {
    return eventError;
  }

  if (
    value.fillWithRest !== undefined
    && typeof value.fillWithRest !== "boolean"
  ) {
    return invalidValue("fillWithRest", "must be a boolean");
  }

  return {
    ok: true,
    value: {
      tool: "deleteEvent",
      eventId: value.eventId as DocumentItemId,
      ...(value.fillWithRest === undefined
        ? {}
        : { fillWithRest: value.fillWithRest }),
    },
  };
}

function validateTransposeRange(
  value: Record<string, unknown>,
): ToolCallValidationResult {
  const required = requireFields(value, [
    "tool",
    "partId",
    "startMeasureNumber",
    "endMeasureNumber",
    "staff",
    "voice",
    "semitones",
  ]);
  if (required !== null) {
    return required;
  }

  const unknown = rejectUnknownFields(value, [
    "tool",
    "partId",
    "startMeasureNumber",
    "endMeasureNumber",
    "staff",
    "voice",
    "semitones",
  ]);
  if (unknown !== null) {
    return unknown;
  }

  if (!isNonEmptyString(value.partId)) {
    return invalidValue("partId", "must be a non-empty string");
  }
  if (!isNonEmptyString(value.startMeasureNumber)) {
    return invalidValue(
      "startMeasureNumber",
      "must be a non-empty string",
    );
  }
  if (!isNonEmptyString(value.endMeasureNumber)) {
    return invalidValue("endMeasureNumber", "must be a non-empty string");
  }
  if (!isInteger(value.staff) || value.staff < 1) {
    return invalidValue("staff", "must be a positive integer");
  }
  if (!isInteger(value.voice) || value.voice < 1) {
    return invalidValue("voice", "must be a positive integer");
  }
  if (
    !isInteger(value.semitones)
    || value.semitones < -12
    || value.semitones > 12
  ) {
    return invalidValue(
      "semitones",
      "must be an integer from -12 through 12",
    );
  }

  return {
    ok: true,
    value: value as unknown as TransposeRangeToolCall,
  };
}

function validateToolCall(value: unknown): ToolCallValidationResult {
  if (!isRecord(value)) {
    return {
      ok: false,
      error: {
        code: "INVALID_TOOL_CALL",
        message: "The tool call must be an object.",
      },
    };
  }

  if (!("tool" in value)) {
    return {
      ok: false,
      error: {
        code: "MISSING_FIELD",
        message: 'Missing required field "tool".',
      },
    };
  }

  if (typeof value.tool !== "string") {
    return invalidValue("tool", "must be a string");
  }

  switch (value.tool) {
    case "setPitch":
      return validateSetPitch(value);
    case "setAccidental":
      return validateSetAccidental(value);
    case "setDuration":
      return validateSetDuration(value);
    case "insertNote":
      return validateInsertNote(value);
    case "deleteEvent":
      return validateDeleteEvent(value);
    case "transposeRange":
      return validateTransposeRange(value);
    default:
      return {
        ok: false,
        error: {
          code: "UNKNOWN_TOOL",
          message: `Unknown copilot tool "${value.tool}".`,
        },
      };
  }
}

function permissionRank(permission: CopilotPermission): number {
  switch (permission) {
    case "read":
      return 0;
    case "propose":
      return 1;
    case "apply":
      return 2;
  }
}

function noteFromLocation(location: DocumentItemLocation): Note {
  return location.item as Note;
}

function eventKind(location: DocumentItemLocation): "note" | "chord" | "rest" {
  const note = noteFromLocation(location);
  if (note.rest === true) {
    return "rest";
  }
  return note.chord === true ? "chord" : "note";
}

function currentPitch(
  location: DocumentItemLocation,
): { step: string; alter?: number; octave: number } | undefined {
  const note = noteFromLocation(location);
  if (
    note.rest === true
    || typeof note.step !== "string"
    || typeof note.octave !== "number"
  ) {
    return undefined;
  }

  return {
    step: note.step,
    octave: note.octave,
    ...(note.alter === undefined ? {} : { alter: note.alter }),
  };
}

function eventPreconditions(
  session: DocumentSession,
  location: DocumentItemLocation,
  includePitch: boolean,
): PublicCommand["preconditions"] {
  const pitch = includePitch ? currentPitch(location) : undefined;
  return {
    expectedRevision: session.revision,
    eventExists: true,
    eventKind: eventKind(location),
    expectedPartId: location.idParts.partId,
    expectedMeasureNumber: location.idParts.measureNumber,
    expectedStaff: location.idParts.staff,
    expectedVoice: location.idParts.voice,
    expectedOnset: location.idParts.onset,
    ...(pitch === undefined ? {} : { expectedPitch: pitch }),
  };
}

function envelope(
  command: PublicCommand,
  baseRevision: number,
): EditorCommandEnvelope {
  return {
    id: nextId("copilot-command"),
    baseRevision,
    command,
  };
}

function pitchText(note: Note): string {
  if (
    note.rest === true
    || typeof note.step !== "string"
    || typeof note.octave !== "number"
  ) {
    return "rest";
  }

  const accidental =
    note.alter === -1 ? "b" : note.alter === 1 ? "#" : "";
  return `${note.step}${accidental}${note.octave}`;
}

function requestedPitchText(
  step: string,
  octave: number,
  alter?: number,
): string {
  const accidental = alter === -1 ? "b" : alter === 1 ? "#" : "";
  return `${step}${accidental}${octave}`;
}

function locationPrefix(location: DocumentItemLocation): string {
  return `${location.idParts.partId}:${location.idParts.measureNumber}`;
}

function findEvent(
  session: DocumentSession,
  eventId: DocumentItemId,
): DocumentItemLocation | BuildCommandsFailure {
  const location = session.findItem(eventId);
  if (location === undefined) {
    return {
      ok: false,
      error: {
        code: "TARGET_NOT_FOUND",
        message: `Event "${eventId}" was not found.`,
      },
    };
  }
  return location;
}

function buildSetPitch(
  session: DocumentSession,
  call: SetPitchToolCall,
): BuildCommandsResult {
  const found = findEvent(session, call.eventId);
  if ("ok" in found) {
    return found;
  }

  const note = noteFromLocation(found);
  const command: PublicCommand = {
    type: "SetPitch",
    target: {
      type: "event",
      eventId: call.eventId,
    },
    parameters: {
      step: call.step,
      octave: call.octave,
      ...(call.alter === undefined ? {} : { alter: call.alter }),
    },
    preconditions: eventPreconditions(session, found, true),
    metadata: {
      source: "copilot",
      label: "Set pitch",
    },
  };

  const before = pitchText(note);
  const after = requestedPitchText(call.step, call.octave, call.alter);
  return {
    ok: true,
    commands: [envelope(command, session.revision)],
    label: "Set pitch",
    summary: `${locationPrefix(found)} ${before} -> ${after}`,
  };
}

function buildSetAccidental(
  session: DocumentSession,
  call: SetAccidentalToolCall,
): BuildCommandsResult {
  const found = findEvent(session, call.eventId);
  if ("ok" in found) {
    return found;
  }

  const note = noteFromLocation(found);
  const before = pitchText(note);
  const after = requestedPitchText(
    note.step ?? "?",
    note.octave ?? 0,
    call.alter,
  );

  const command: PublicCommand = {
    type: "SetAccidental",
    target: {
      type: "event",
      eventId: call.eventId,
    },
    parameters: {
      ...(call.alter === undefined ? {} : { alter: call.alter }),
    },
    preconditions: eventPreconditions(session, found, true),
    metadata: {
      source: "copilot",
      label: "Set accidental",
    },
  };

  return {
    ok: true,
    commands: [envelope(command, session.revision)],
    label: "Set accidental",
    summary: `${locationPrefix(found)} ${before} -> ${after}`,
  };
}

function buildSetDuration(
  session: DocumentSession,
  call: SetDurationToolCall,
): BuildCommandsResult {
  const found = findEvent(session, call.eventId);
  if ("ok" in found) {
    return found;
  }

  if (call.compensationEventId !== undefined) {
    const compensation = findEvent(session, call.compensationEventId);
    if ("ok" in compensation) {
      return compensation;
    }
  }

  const note = noteFromLocation(found);
  const command: PublicCommand = {
    type: "SetDuration",
    target: {
      type: "event",
      eventId: call.eventId,
    },
    parameters: {
      duration: call.duration,
      ...(call.compensationEventId === undefined
        ? {}
        : { compensationEventId: call.compensationEventId }),
    },
    preconditions: {
      ...eventPreconditions(session, found, false),
      ...(note.duration === undefined
        ? {}
        : { expectedDuration: note.duration }),
    },
    metadata: {
      source: "copilot",
      label: "Set duration",
    },
  };

  return {
    ok: true,
    commands: [envelope(command, session.revision)],
    label: "Set duration",
    summary:
      `${locationPrefix(found)} duration ${note.duration ?? "?"}`
      + ` -> ${call.duration}`,
  };
}

function buildDeleteEvent(
  session: DocumentSession,
  call: DeleteEventToolCall,
): BuildCommandsResult {
  const found = findEvent(session, call.eventId);
  if ("ok" in found) {
    return found;
  }

  const command: PublicCommand = {
    type: "DeleteEvent",
    target: {
      type: "event",
      eventId: call.eventId,
    },
    parameters: {
      ...(call.fillWithRest === undefined
        ? {}
        : { fillWithRest: call.fillWithRest }),
    },
    preconditions: eventPreconditions(session, found, false),
    metadata: {
      source: "copilot",
      label: "Delete event",
    },
  };

  return {
    ok: true,
    commands: [envelope(command, session.revision)],
    label: "Delete event",
    summary: `${locationPrefix(found)} delete ${pitchText(
      noteFromLocation(found),
    )}`,
  };
}

function findPart(score: Score, partId: string): Score["parts"][number] | undefined {
  return score.parts.find((part) => part.id === partId);
}

function measureExists(
  score: Score,
  partId: string,
  measureNumber: string,
): boolean {
  return findPart(score, partId)?.measures.some(
    (measure) => measure.number === measureNumber,
  ) ?? false;
}

function buildTransposeRange(
  session: DocumentSession,
  call: TransposeRangeToolCall,
): BuildCommandsResult {
  const part = findPart(session.score, call.partId);
  if (part === undefined) {
    return {
      ok: false,
      error: {
        code: "TARGET_NOT_FOUND",
        message: `Part "${call.partId}" was not found.`,
      },
    };
  }

  if (!measureExists(session.score, call.partId, call.startMeasureNumber)) {
    return {
      ok: false,
      error: {
        code: "TARGET_NOT_FOUND",
        message:
          `Start measure "${call.startMeasureNumber}" was not found`
          + ` in part "${call.partId}".`,
      },
    };
  }

  if (!measureExists(session.score, call.partId, call.endMeasureNumber)) {
    return {
      ok: false,
      error: {
        code: "TARGET_NOT_FOUND",
        message:
          `End measure "${call.endMeasureNumber}" was not found`
          + ` in part "${call.partId}".`,
      },
    };
  }

  const command: PublicCommand = {
    type: "TransposeRange",
    target: {
      type: "range",
      partId: call.partId,
      startMeasureNumber: call.startMeasureNumber,
      endMeasureNumber: call.endMeasureNumber,
      staff: call.staff,
      voice: call.voice,
    },
    parameters: {
      semitones: call.semitones,
    },
    preconditions: {
      expectedRevision: session.revision,
    },
    metadata: {
      source: "copilot",
      label: "Transpose range",
    },
  };

  const direction = call.semitones >= 0 ? "+" : "";
  return {
    ok: true,
    commands: [envelope(command, session.revision)],
    label: "Transpose range",
    summary:
      `${call.partId}:${call.startMeasureNumber}-${call.endMeasureNumber}`
      + ` staff ${call.staff} voice ${call.voice}`
      + ` transpose ${direction}${call.semitones}`,
  };
}

function sameSlot(
  left: DocumentItemLocation,
  right: DocumentItemLocation,
): boolean {
  return left.idParts.partId === right.idParts.partId
    && left.idParts.measureNumber === right.idParts.measureNumber
    && left.idParts.staff === right.idParts.staff
    && left.idParts.voice === right.idParts.voice
    && left.idParts.onset === right.idParts.onset;
}

function chordGroup(
  session: DocumentSession,
  target: DocumentItemLocation,
): DocumentItemLocation[] {
  const matches: DocumentItemLocation[] = [];
  for (const location of session.index.itemsById.values()) {
    if (sameSlot(location, target)) {
      matches.push(location);
    }
  }
  matches.sort((left, right) => left.itemIndex - right.itemIndex);
  return matches;
}

function noteTypeForDuration(
  duration: number,
  dots: number,
  divisions?: number,
): string {
  if (divisions === undefined) {
    return "quarter";
  }
  const types: NoteType[] = [
    "whole",
    "half",
    "quarter",
    "eighth",
    "16th",
    "32nd",
  ];
  for (const type of types) {
    try {
      if (durationDivisions(type, dots, divisions) === duration) {
        return type;
      }
    } catch {
      continue;
    }
  }
  return "quarter";
}

function minimalNote(
  call: InsertNoteToolCall,
  staff: number,
  voice: number,
  type: string,
): Note {
  return {
    kind: "note",
    rest: false,
    step: call.note.step,
    octave: call.note.octave,
    duration: call.note.duration,
    type,
    voice,
    staff,
    chord: false,
    grace: false,
    ...(call.note.alter === undefined
      ? {}
      : { alter: call.note.alter }),
    ...(call.note.dots === undefined ? {} : { dots: call.note.dots }),
  };
}

function buildInsertIntoMeasure(
  session: DocumentSession,
  call: InsertNoteToolCall,
): BuildCommandsResult {
  if (call.target.type !== "measure") {
    throw new Error("Expected a measure insertion target.");
  }

  if (
    !measureExists(
      session.score,
      call.target.partId,
      call.target.measureNumber,
    )
  ) {
    return {
      ok: false,
      error: {
        code: "TARGET_NOT_FOUND",
        message:
          `Measure "${call.target.measureNumber}" was not found`
          + ` in part "${call.target.partId}".`,
      },
    };
  }

  const command: PublicCommand = {
    type: "InsertNote",
    target: {
      type: "measure",
      partId: call.target.partId,
      measureNumber: call.target.measureNumber,
      staff: call.target.staff,
      voice: call.target.voice,
      onset: call.target.onset,
    },
    parameters: {
      note: minimalNote(
        call,
        call.target.staff,
        call.target.voice,
        noteTypeForDuration(
          call.note.duration,
          call.note.dots ?? 0,
          metadataFromScore(session.score).divisions,
        ),
      ),
    },
    preconditions: {
      expectedRevision: session.revision,
      expectedPartId: call.target.partId,
      expectedMeasureNumber: call.target.measureNumber,
      expectedStaff: call.target.staff,
      expectedVoice: call.target.voice,
      expectedOnset: call.target.onset,
    },
    metadata: {
      source: "copilot",
      label: "Insert note",
    },
  };

  return {
    ok: true,
    commands: [envelope(command, session.revision)],
    label: "Insert note",
    summary:
      `${call.target.partId}:${call.target.measureNumber}`
      + ` insert ${requestedPitchText(
        call.note.step,
        call.note.octave,
        call.note.alter,
      )} at ${call.target.onset}`,
  };
}

function buildInsertIntoEvent(
  session: DocumentSession,
  call: InsertNoteToolCall,
): BuildCommandsResult {
  if (call.target.type !== "event") {
    throw new Error("Expected an event insertion target.");
  }

  const found = findEvent(session, call.target.eventId);
  if ("ok" in found) {
    return found;
  }

  const existing = noteFromLocation(found);
  const replacement = minimalNote(
    call,
    existing.staff,
    existing.voice,
    existing.type,
  );
  const summary =
    `${locationPrefix(found)} ${pitchText(existing)}`
    + ` -> ${pitchText(replacement)}`;

  if (existing.rest === true) {
    const command: PublicCommand = {
      type: "InsertNote",
      target: {
        type: "event",
        eventId: call.target.eventId,
      },
      parameters: {
        note: replacement,
        itemIndex: found.itemIndex,
      },
      preconditions: {
        ...eventPreconditions(session, found, false),
        eventKind: "rest",
        ...(existing.duration === undefined
          ? {}
          : { expectedDuration: existing.duration }),
      },
      metadata: {
        source: "copilot",
        label: "Replace rest",
      },
    };

    return {
      ok: true,
      commands: [envelope(command, session.revision)],
      label: "Replace rest",
      summary,
    };
  }

  if (
    existing.duration === undefined
    || existing.duration !== call.note.duration
  ) {
    return {
      ok: false,
      error: {
        code: "DURATION_MISMATCH",
        message:
          `Replacement duration ${call.note.duration} does not match`
          + ` existing duration ${existing.duration ?? "unknown"}.`,
      },
    };
  }

  const group = chordGroup(session, found);
  const head = group.find(
    (location) => noteFromLocation(location).chord !== true,
  ) ?? found;
  const members = group.filter((location) => location.id !== head.id);

  const commands: EditorCommandEnvelope[] = [];

  const deleteHead: PublicCommand = {
    type: "DeleteEvent",
    target: {
      type: "event",
      eventId: head.id,
    },
    parameters: {
      fillWithRest: true,
    },
    preconditions: eventPreconditions(session, head, false),
    metadata: {
      source: "copilot",
      label: "Replace pitched event",
    },
  };
  commands.push(envelope(deleteHead, session.revision));

  for (const member of members) {
    const deleteMember: PublicCommand = {
      type: "DeleteEvent",
      target: {
        type: "event",
        eventId: member.id,
      },
      parameters: {
        fillWithRest: false,
      },
      preconditions: eventPreconditions(session, member, false),
      metadata: {
        source: "copilot",
        label: "Replace pitched event",
      },
    };
    commands.push(envelope(deleteMember, session.revision));
  }

  const insert: PublicCommand = {
    type: "InsertNote",
    target: {
      type: "event",
      eventId: head.id,
    },
    parameters: {
      note: replacement,
      itemIndex: head.itemIndex,
    },
    preconditions: {
      expectedRevision: session.revision,
      eventExists: true,
      eventKind: "rest",
      expectedPartId: head.idParts.partId,
      expectedMeasureNumber: head.idParts.measureNumber,
      expectedStaff: head.idParts.staff,
      expectedVoice: head.idParts.voice,
      expectedOnset: head.idParts.onset,
      expectedDuration: existing.duration,
    },
    metadata: {
      source: "copilot",
      label: "Replace pitched event",
    },
  };
  commands.push(envelope(insert, session.revision));

  return {
    ok: true,
    commands,
    label: "Replace pitched event",
    summary,
  };
}

function buildInsertNote(
  session: DocumentSession,
  call: InsertNoteToolCall,
): BuildCommandsResult {
  return call.target.type === "event"
    ? buildInsertIntoEvent(session, call)
    : buildInsertIntoMeasure(session, call);
}

function buildCommands(
  session: DocumentSession,
  call: CopilotToolCall,
): BuildCommandsResult {
  switch (call.tool) {
    case "setPitch":
      return buildSetPitch(session, call);
    case "setAccidental":
      return buildSetAccidental(session, call);
    case "setDuration":
      return buildSetDuration(session, call);
    case "insertNote":
      return buildInsertNote(session, call);
    case "deleteEvent":
      return buildDeleteEvent(session, call);
    case "transposeRange":
      return buildTransposeRange(session, call);
  }
}

function violationKey(violation: Violation): string {
  return `${violation.code}\u0000${violation.message}`;
}

function newViolations(
  before: readonly Violation[],
  after: readonly Violation[],
): Violation[] {
  const known = new Set(before.map(violationKey));
  return after.filter((violation) => !known.has(violationKey(violation)));
}

function metadataFromScore(score: Score): CopilotScoreSummary {
  const scoreMetadata = score as Score & ScoreMetadataShape;
  const firstMeasure = score.parts[0]?.measures[0] as
    | (Score["parts"][number]["measures"][number] & MeasureMetadataShape)
    | undefined;

  const divisions =
    scoreMetadata.divisions
    ?? firstMeasure?.divisions;
  const fifths =
    scoreMetadata.fifths
    ?? firstMeasure?.fifths;
  const beats =
    scoreMetadata.time?.beats
    ?? scoreMetadata.beats
    ?? firstMeasure?.time?.beats
    ?? firstMeasure?.beats;
  const beatType =
    scoreMetadata.time?.beatType
    ?? scoreMetadata.beatType
    ?? firstMeasure?.time?.beatType
    ?? firstMeasure?.beatType;

  return {
    parts: score.parts.map((part) => ({
      id: part.id,
      measureCount: part.measures.length,
    })),
    ...(typeof divisions === "number" ? { divisions } : {}),
    ...(typeof fifths === "number" ? { fifths } : {}),
    ...(typeof beats === "number" && typeof beatType === "number"
      ? {
          timeSignature: {
            beats,
            beatType,
          },
        }
      : {}),
  };
}

function selectionContains(
  selection: Selection,
  location: DocumentItemLocation,
  score: Score,
): boolean {
  switch (selection.type) {
    case "note":
    case "chord":
    case "rest":
      return location.id === selection.target;

    case "measure":
      return location.idParts.partId === selection.partId
        && location.idParts.measureNumber === selection.measureNumber;

    case "part":
      return location.idParts.partId === selection.partId;

    case "range": {
      if (
        location.idParts.partId !== selection.partId
        || location.idParts.staff !== selection.staff
        || location.idParts.voice !== selection.voice
      ) {
        return false;
      }

      const part = findPart(score, selection.partId);
      if (part === undefined) {
        return false;
      }

      const startIndex = part.measures.findIndex(
        (measure) => measure.number === selection.startMeasureNumber,
      );
      const endIndex = part.measures.findIndex(
        (measure) => measure.number === selection.endMeasureNumber,
      );
      const locationIndex = part.measures.findIndex(
        (measure) => measure.number === location.idParts.measureNumber,
      );

      if (startIndex < 0 || endIndex < 0 || locationIndex < 0) {
        return false;
      }

      const minimum = Math.min(startIndex, endIndex);
      const maximum = Math.max(startIndex, endIndex);
      return locationIndex >= minimum && locationIndex <= maximum;
    }
  }
}

function compareLocations(
  left: DocumentItemLocation,
  right: DocumentItemLocation,
): number {
  return left.partIndex - right.partIndex
    || left.measureIndex - right.measureIndex
    || left.itemIndex - right.itemIndex
    || left.id.localeCompare(right.id);
}

function compactRow(location: DocumentItemLocation): CopilotItemRow {
  const note = noteFromLocation(location);
  return {
    id: location.id,
    ...(note.step === undefined ? {} : { step: note.step }),
    ...(note.alter === undefined ? {} : { alter: note.alter }),
    ...(note.octave === undefined ? {} : { octave: note.octave }),
    ...(note.duration === undefined ? {} : { duration: note.duration }),
    ...(note.rest === undefined ? {} : { rest: note.rest }),
    ...(note.chord === undefined ? {} : { chord: note.chord }),
  };
}

function countByMeasure(
  locations: readonly DocumentItemLocation[],
): CopilotMeasureCount[] {
  const counts = new Map<string, CopilotMeasureCount>();

  for (const location of locations) {
    const key =
      `${location.idParts.partId}\u0000${location.idParts.measureNumber}`;
    const existing = counts.get(key);
    if (existing === undefined) {
      counts.set(key, {
        partId: location.idParts.partId,
        measureNumber: location.idParts.measureNumber,
        count: 1,
      });
    } else {
      existing.count += 1;
    }
  }

  return [...counts.values()];
}

export function buildCopilotContext(
  session: DocumentSession,
  selection: Selection | null,
): CopilotContext {
  const allLocations = [...session.index.itemsById.values()]
    .sort(compareLocations);
  const scopedLocations = selection === null
    ? []
    : allLocations.filter((location) =>
        selectionContains(selection, location, session.score)
      );
  const truncated = scopedLocations.length > 200;
  const visibleLocations = scopedLocations.slice(0, 200);

  return {
    score: metadataFromScore(session.score),
    scope: {
      selection,
      itemIds: visibleLocations.map((location) => location.id),
      items: visibleLocations.map(compactRow),
      truncated,
      ...(truncated
        ? { measureCounts: countByMeasure(scopedLocations) }
        : {}),
    },
    knownViolations: validateScore(session.score),
  };
}

export function createCopilotSession(
  session: DocumentSession,
  options: { permission: CopilotPermission },
): CopilotSession {
  return {
    document: session,
    permission: options.permission,
    pending: [],
  };
}

/**
 * D33: re-base stored patch commands to the revision of the session they
 * are about to run on. The preview clone always starts at revision 0 and
 * the live document may have moved on since the patch was proposed, so
 * the expectedRevision stamped at build time is stale by construction.
 * The event preconditions (existence, part, measure, staff, voice, onset,
 * pitch) are left untouched — they are the real staleness guard.
 */
function rebaseCommands(
  commands: EditorCommandEnvelope[],
  revision: number,
): EditorCommandEnvelope[] {
  return commands.map((envelope) => ({
    ...envelope,
    baseRevision: revision,
    command: {
      ...envelope.command,
      preconditions: {
        ...envelope.command.preconditions,
        ...(envelope.command.preconditions.expectedRevision === undefined
          ? {}
          : { expectedRevision: revision }),
      },
    },
  }));
}

export function proposePatch(
  copilot: CopilotSession,
  toolCall: unknown,
): ProposeResult {
  if (permissionRank(copilot.permission) < permissionRank("propose")) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "Proposing patches requires propose or apply permission.",
      },
    };
  }

  if (copilot.pending.length >= 20) {
    return {
      ok: false,
      error: {
        code: "PENDING_LIMIT",
        message: "The pending patch limit of 20 has been reached.",
      },
    };
  }

  const validated = validateToolCall(toolCall);
  if (!validated.ok) {
    return validated;
  }

  const built = buildCommands(copilot.document, validated.value);
  if (!built.ok) {
    return built;
  }

  const beforeViolations = validateScore(copilot.document.score);
  const clone = DocumentSession.fromXML(copilot.document.serialize());
  const transaction: Transaction = {
    id: nextId("copilot-preview"),
    baseRevision: clone.revision,
    commands: rebaseCommands(built.commands, clone.revision),
    metadata: {
      source: "copilot",
      label: built.label,
    },
  };
  const previewResult = clone.applyTransaction(transaction);

  if (!previewResult.ok) {
    return {
      ok: false,
      error: {
        code: "PREVIEW_FAILED",
        message: previewResult.error.message,
        ...(previewResult.error.violations === undefined
          ? {}
          : { violations: previewResult.error.violations }),
      },
    };
  }

  const introduced = newViolations(
    beforeViolations,
    validateScore(clone.score),
  );
  if (introduced.length > 0) {
    return {
      ok: false,
      error: {
        code: "VALIDATION_FAILED",
        message: "The proposed patch introduces new score violations.",
        violations: introduced,
      },
    };
  }

  const patch: PatchPreview = {
    id: nextId("copilot-patch"),
    label: built.label,
    tool: validated.value.tool,
    summary: built.summary,
    beforeRevision: copilot.document.revision,
    // Predicted live revision after apply: each command adds 1 (D27).
    // clone.revision would be wrong here — the clone starts at 0, so on a
    // moved session it reads lower than beforeRevision (probe 2026-11-29
    // showed "revision 2 → 1" for a 1-command patch).
    afterRevision: copilot.document.revision + built.commands.length,
    resultXml: clone.serialize(),
    changeCount: built.commands.length,
  };

  copilot.pending.push({
    preview: patch,
    commands: built.commands,
  });

  return {
    ok: true,
    patch,
  };
}

export function applyPatch(
  copilot: CopilotSession,
  patchId: string,
  options: { approved: boolean },
): ApplyResult {
  if (copilot.permission !== "apply") {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        message: "Applying patches requires apply permission.",
      },
    };
  }

  if (options.approved !== true) {
    return {
      ok: false,
      error: {
        code: "APPROVAL_REQUIRED",
        message: "A patch can be applied only after explicit approval.",
      },
    };
  }

  const patchIndex = copilot.pending.findIndex(
    (entry) => entry.preview.id === patchId,
  );
  if (patchIndex < 0) {
    return {
      ok: false,
      error: {
        code: "PATCH_NOT_FOUND",
        message: `Pending patch "${patchId}" was not found.`,
      },
    };
  }

  const pending = copilot.pending[patchIndex];
  const transaction: Transaction = {
    id: nextId("copilot-apply"),
    baseRevision: copilot.document.revision,
    commands: rebaseCommands(pending.commands, copilot.document.revision),
    metadata: {
      source: "copilot",
      label: pending.preview.label,
    },
  };
  const result = copilot.document.applyTransaction(transaction);

  if (!result.ok) {
    return {
      ok: false,
      error: {
        code: "APPLY_FAILED",
        message: result.error.message,
        ...(result.error.violations === undefined
          ? {}
          : { violations: result.error.violations }),
      },
    };
  }

  copilot.pending.splice(patchIndex, 1);
  return {
    ok: true,
    patchId,
    revision: copilot.document.revision,
  };
}

export function cancelPatch(
  copilot: CopilotSession,
  patchId: string,
): boolean {
  const index = copilot.pending.findIndex(
    (entry) => entry.preview.id === patchId,
  );
  if (index < 0) {
    return false;
  }

  copilot.pending.splice(index, 1);
  return true;
}

export function listPatches(
  copilot: CopilotSession,
): PatchPreview[] {
  return copilot.pending.map((entry) => entry.preview);
}
