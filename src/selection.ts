import type {
  Item,
  Measure,
  Note,
  Part,
  Score,
} from "./musicxml.ts";

export type SelectionScore = Score;
export type SelectionPart = Part;
export type SelectionMeasure = Measure;
export type SelectionItem = Item;
export type SelectionNote = Note;

export type SelectionType =
  | "note"
  | "chord"
  | "rest"
  | "measure"
  | "range"
  | "part";

export type DocumentItemKind =
  | "note"
  | "chord"
  | "rest"
  | "grace";

export type DocumentItemId = string;

export interface NoteSelection {
  type: "note";
  target: DocumentItemId;
}

export interface ChordSelection {
  type: "chord";
  target: DocumentItemId;
}

export interface RestSelection {
  type: "rest";
  target: DocumentItemId;
}

export interface MeasureSelection {
  type: "measure";
  partId: string;
  measureNumber: string;
}

export interface RangeSelection {
  type: "range";
  partId: string;
  startMeasureNumber: string;
  endMeasureNumber: string;
  staff: number;
  voice: number;
}

export interface PartSelection {
  type: "part";
  partId: string;
}

export type Selection =
  | NoteSelection
  | ChordSelection
  | RestSelection
  | MeasureSelection
  | RangeSelection
  | PartSelection;

export interface StableItemIdParts {
  partId: string;
  measureNumber: string;
  staff: number;
  voice: number;
  onset: number;
  ordinal: number;
}

export interface BackupIdParts {
  partId: string;
  measureNumber: string;
  itemOrdinal: number;
}

export function selectNote(
  target: DocumentItemId,
  _note?: Note,
): NoteSelection {
  return {
    type: "note",
    target,
  };
}

export function selectChord(
  target: DocumentItemId,
  _notes?: readonly Note[],
): ChordSelection {
  return {
    type: "chord",
    target,
  };
}

export function selectRest(
  target: DocumentItemId,
  _item?: Item,
): RestSelection {
  return {
    type: "rest",
    target,
  };
}

export function selectMeasure(
  part: Part,
  measure: Measure,
): MeasureSelection {
  return {
    type: "measure",
    partId: part.id,
    measureNumber: measure.number,
  };
}

export function selectRange(
  part: Part,
  startMeasure: Measure,
  endMeasure: Measure,
  staff: number,
  voice: number,
): RangeSelection {
  return {
    type: "range",
    partId: part.id,
    startMeasureNumber: startMeasure.number,
    endMeasureNumber: endMeasure.number,
    staff,
    voice,
  };
}

export function selectPart(
  part: Part,
  _score?: Score,
): PartSelection {
  return {
    type: "part",
    partId: part.id,
  };
}

export function selectionToJSON(selection: Selection): string {
  return JSON.stringify(selection);
}

export function selectionFromJSON(json: string): Selection {
  const value: unknown = JSON.parse(json);

  if (!isSelection(value)) {
    throw new Error("Invalid selection JSON");
  }

  return value;
}

export function isSelection(value: unknown): value is Selection {
  if (!isRecord(value) || typeof value.type !== "string") {
    return false;
  }

  switch (value.type) {
    case "note":
    case "chord":
    case "rest":
      return (
        hasOnlyKeys(value, ["type", "target"]) &&
        typeof value.target === "string" &&
        value.target.length > 0
      );

    case "measure":
      return (
        hasOnlyKeys(value, [
          "type",
          "partId",
          "measureNumber",
        ]) &&
        isNonEmptyString(value.partId) &&
        isNonEmptyString(value.measureNumber)
      );

    case "range":
      return (
        hasOnlyKeys(value, [
          "type",
          "partId",
          "startMeasureNumber",
          "endMeasureNumber",
          "staff",
          "voice",
        ]) &&
        isNonEmptyString(value.partId) &&
        isNonEmptyString(value.startMeasureNumber) &&
        isNonEmptyString(value.endMeasureNumber) &&
        isPositiveInteger(value.staff) &&
        isPositiveInteger(value.voice)
      );

    case "part":
      return (
        hasOnlyKeys(value, ["type", "partId"]) &&
        isNonEmptyString(value.partId)
      );

    default:
      return false;
  }
}

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowedKeys: readonly string[],
): boolean {
  const allowed = new Set(allowedKeys);

  return Object.keys(value).every((key) => allowed.has(key));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isPositiveInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value > 0
  );
}
