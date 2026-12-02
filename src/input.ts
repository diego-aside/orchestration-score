/**
 * Sibelius-style step-time note input.
 *
 * Rules:
 * - A-G replaces the event at the caret and advances by the selected duration.
 * - Space enters a rest; rests are explicit score events, never gaps.
 * - Duration keys change the input duration without moving the caret.
 * - Entries never bypass DocumentSession validation. A rejected edit leaves the
 *   score and InputState unchanged.
 * - Successful entry continues into the next measure when it reaches the
 *   current measure boundary.
 * - Replacing a pitched event uses one DeleteEvent + InsertNote transaction, so
 *   undo treats the replacement as one operation.
 * - Selection remains the editor's sole public selection representation.
 *   InputCaret is always derived from a Selection or pointer placement.
 * - Octave selection uses the octave nearest lastPitch. When lastPitch is null,
 *   the caller-provided staff clef chooses treble octave 4 or bass octave 2.
 *
 * Duration keypad:
 * - 1 = 32nd
 * - 2 = 16th
 * - 3 = eighth
 * - 4 = quarter
 * - 5 = half
 * - 6 = whole
 * - . = one dot
 * - : = two dots
 * - # = sharp, - = flat, n = natural
 * - Space = rest
 *
 * Round 2 OSMD geometry-provider runtime probe checklist:
 * [ ] GraphicSheet.MusicPages[] exposes each rendered page.
 * [ ] MusicPage.MusicSystems[] exposes the systems on that page.
 * [ ] MusicSystem.StaffLines[] (or the runtime equivalent) identifies each
 *     rendered part/staff and exposes PositionAndShape.AbsolutePosition.y.
 * [ ] Each staff line exposes its five line-relative y positions, or exposes a
 *     bounding box from which topLineY and lineGap can be measured.
 * [ ] OSMD coordinates convert to SVG CSS pixels using 10 * osmd.zoom, matching
 *     the existing canvas adapter.
 * [ ] The system/staff object can be associated with MusicXML partId and staff
 *     number without relying only on array position.
 * [ ] The current clef is available per measure/staff through the graphical
 *     staff entry or source-measure expression and resolves to treble or bass.
 * [ ] The current key signature is available per measure/staff and exposes its
 *     MusicXML fifths value.
 */

import type {
  DeleteEventCommand,
  EditorCommandEnvelope,
  InsertNoteCommand,
  PublicCommandEnvelope,
} from "./commands.ts";
import type {
  DocumentIndex,
  DocumentItemLocation,
  DocumentSession,
} from "./document.ts";
import type { Note } from "./musicxml.ts";
import type { CanvasPoint, HitTestIndex } from "./canvas.ts";
import { hitTest } from "./canvas.ts";
import type { Selection } from "./selection.ts";

export type NoteType =
  | "whole"
  | "half"
  | "quarter"
  | "eighth"
  | "16th"
  | "32nd";

export interface InputCaret {
  partId: string;
  measureNumber: string;
  staff: number;
  voice: number;
  onset: number;
  duration: number;
  dots: number;
}

export interface InputPitch {
  step: string;
  octave: number;
  alter: number;
}

export interface InputState {
  caret: InputCaret;
  currentType: NoteType;
  currentDots: number;
  pendingAlter: number | null;
  lastPitch: InputPitch | null;
  caretAtEnd?: boolean;
  clef?: "treble" | "bass";
}

export interface StaffGeometry {
  topLineY: number;
  lineGap: number;
  clef: "treble" | "bass";
  fifths: number;
}

export type GeometryProvider = (
  partId: string,
  measureNumber: string,
  staff: number,
) => StaffGeometry | null;

export interface DurationKeyBinding {
  key: string;
  type: NoteType;
}

export const DURATION_KEYS: readonly DurationKeyBinding[] = [
  { key: "1", type: "32nd" },
  { key: "2", type: "16th" },
  { key: "3", type: "eighth" },
  { key: "4", type: "quarter" },
  { key: "5", type: "half" },
  { key: "6", type: "whole" },
] as const;

export const DOT_KEY = ".";
export const DOUBLE_DOT_KEY = ":";

export type InputMovementKey =
  | "ArrowLeft"
  | "ArrowRight"
  | "ArrowUp"
  | "ArrowDown"
  | "Home"
  | "End"
  | "Escape";

export type InputAction =
  | { kind: "pitch"; step: string }
  | { kind: "rest" }
  | { kind: "duration"; type: NoteType; dots: number }
  | { kind: "alter"; alter: number }
  | { kind: "move"; key: InputMovementKey }
  | { kind: "none" };

export interface InputError {
  code: string;
  message: string;
}

export type InputResult =
  | { ok: true; state: InputState }
  | { ok: false; state: InputState; error: InputError };

interface CaretLocation {
  location: DocumentItemLocation;
  duration: number;
  dots: number;
}

const DIATONIC_STEPS = [
  "C",
  "D",
  "E",
  "F",
  "G",
  "A",
  "B",
] as const;

const SHARP_ORDER = ["F", "C", "G", "D", "A", "E", "B"];
const FLAT_ORDER = ["B", "E", "A", "D", "G", "C", "F"];

export function durationDivisions(
  type: NoteType,
  dots: number,
  divisions: number,
): number {
  if (!Number.isFinite(divisions) || divisions <= 0) {
    throw new RangeError("divisions must be positive");
  }

  if (!Number.isInteger(dots) || dots < 0 || dots > 2) {
    throw new RangeError("dots must be 0, 1, or 2");
  }

  const multiplier: Record<NoteType, number> = {
    whole: 4,
    half: 2,
    quarter: 1,
    eighth: 1 / 2,
    "16th": 1 / 4,
    "32nd": 1 / 8,
  };
  const undotted = divisions * multiplier[type];
  const dotMultiplier = dots === 0 ? 1 : dots === 1 ? 3 / 2 : 7 / 4;
  const result = undotted * dotMultiplier;

  if (!Number.isInteger(result) || result <= 0) {
    throw new RangeError(
      `${type} with ${dots} dots is not integral at divisions=${divisions}`,
    );
  }

  return result;
}

export function setDuration(
  state: InputState,
  type: NoteType,
  dots: number,
  divisions?: number,
): InputState {
  const duration =
    divisions === undefined
      ? state.caret.duration
      : durationDivisions(type, dots, divisions);

  return {
    ...state,
    currentType: type,
    currentDots: dots,
    caret: {
      ...state.caret,
      duration,
      dots,
    },
  };
}

export function caretFromSelection(
  selection: Selection,
  index: DocumentIndex,
  divisions: number,
): InputCaret | null {
  switch (selection.type) {
    case "note":
    case "chord":
    case "rest": {
      const location = index.itemsById.get(selection.target);
      return location ? caretFromLocation(location, divisions) : null;
    }

    case "measure":
      return caretForMeasure(
        index,
        selection.partId,
        selection.measureNumber,
        undefined,
        undefined,
        divisions,
      );

    case "range":
      return caretForMeasure(
        index,
        selection.partId,
        selection.startMeasureNumber,
        selection.staff,
        selection.voice,
        divisions,
      );

    case "part": {
      const locations = locationsForPart(index, selection.partId);
      const first = locations[0];
      if (!first) return null;

      return caretForMeasure(
        index,
        selection.partId,
        first.idParts.measureNumber,
        first.idParts.staff,
        first.idParts.voice,
        divisions,
      );
    }
  }
}

export function caretFromPoint(
  index: HitTestIndex,
  point: CanvasPoint,
  geometryFor: GeometryProvider,
  currentDuration: number,
  currentDots = 0,
): InputCaret | null {
  const hit = hitTest(index, point);
  if (!hit) return null;

  if (
    !geometryFor(
      hit.partId,
      hit.measureNumber,
      hit.staff,
    )
  ) {
    return null;
  }

  const candidates = index.items
    .filter(
      (item) =>
        item.partId === hit.partId &&
        item.measureNumber === hit.measureNumber &&
        item.staff === hit.staff &&
        item.voice === hit.voice,
    )
    .sort((left, right) => {
      const xDifference = left.rect.left - right.rect.left;
      return xDifference || left.onset - right.onset;
    });

  let onset = 0;
  for (const item of candidates) {
    const centerX = (item.rect.left + item.rect.right) / 2;
    if (centerX > point.x) break;
    onset = item.onset;
  }

  return {
    partId: hit.partId,
    measureNumber: hit.measureNumber,
    staff: hit.staff,
    voice: hit.voice,
    onset,
    duration: currentDuration,
    dots: currentDots,
  };
}

export function pitchAtPosition(
  geometry: StaffGeometry,
  y: number,
): InputPitch {
  if (
    !Number.isFinite(geometry.lineGap) ||
    geometry.lineGap <= 0
  ) {
    throw new RangeError("lineGap must be positive");
  }

  const topStep = geometry.clef === "treble" ? "F" : "A";
  const topOctave = geometry.clef === "treble" ? 5 : 3;
  const stepsDown = Math.round(
    (y - geometry.topLineY) / (geometry.lineGap / 2),
  );
  const pitch = transposeDiatonically(
    topStep,
    topOctave,
    -stepsDown,
  );

  return {
    ...pitch,
    alter: keySignatureAlter(pitch.step, geometry.fifths),
  };
}

export function moveCaret(
  state: InputState,
  index: DocumentIndex,
  key: InputMovementKey,
): InputState {
  if (key === "Escape") {
    return {
      ...state,
      pendingAlter: null,
    };
  }

  const current = state.caret;
  const sameLane = locationsForLane(
    index,
    current.partId,
    current.measureNumber,
    current.staff,
    current.voice,
  );
  const onsets = uniqueSortedOnsets(sameLane);

  if (key === "Home" || key === "End") {
    if (onsets.length === 0) return state;

    return withCaretOnset(
      state,
      key === "Home" ? onsets[0] : onsets[onsets.length - 1],
    );
  }

  if (key === "ArrowLeft" || key === "ArrowRight") {
    const candidate =
      key === "ArrowLeft"
        ? previousNumber(onsets, current.onset)
        : nextNumber(onsets, current.onset);

    if (candidate !== null) {
      return withCaretOnset(state, candidate);
    }

    return moveAcrossMeasure(
      state,
      index,
      key === "ArrowLeft" ? -1 : 1,
    );
  }

  const measureLocations = locationsForMeasure(
    index,
    current.partId,
    current.measureNumber,
  );
  const lanes = uniqueLanes(measureLocations);
  const currentLaneIndex = lanes.findIndex(
    (lane) =>
      lane.staff === current.staff &&
      lane.voice === current.voice,
  );
  if (currentLaneIndex < 0) return state;

  const nextLaneIndex =
    key === "ArrowUp"
      ? currentLaneIndex - 1
      : currentLaneIndex + 1;
  const lane = lanes[nextLaneIndex];
  if (!lane) return state;

  const laneLocations = locationsForLane(
    index,
    current.partId,
    current.measureNumber,
    lane.staff,
    lane.voice,
  );
  const laneOnsets = uniqueSortedOnsets(laneLocations);
  const onset =
    nearestNumber(laneOnsets, current.onset) ?? current.onset;

  return {
    ...state,
    caretAtEnd: false,
    caret: {
      ...current,
      staff: lane.staff,
      voice: lane.voice,
      onset,
    },
  };
}

export function isInputKey(key: string): boolean {
  if (/^[a-gA-G]$/.test(key)) return true;
  if (DURATION_KEYS.some((binding) => binding.key === key)) {
    return true;
  }

  return (
    key === DOT_KEY ||
    key === DOUBLE_DOT_KEY ||
    key === "#" ||
    key === "-" ||
    key === "n" ||
    key === "N" ||
    key === " "
  );
}

export function actionForKey(
  key: string,
  state: InputState,
): InputAction {
  if (/^[a-gA-G]$/.test(key)) {
    return {
      kind: "pitch",
      step: key.toUpperCase(),
    };
  }

  const durationBinding = DURATION_KEYS.find(
    (binding) => binding.key === key,
  );
  if (durationBinding) {
    return {
      kind: "duration",
      type: durationBinding.type,
      dots: state.currentDots,
    };
  }

  if (key === DOT_KEY) {
    return {
      kind: "duration",
      type: state.currentType,
      dots: 1,
    };
  }

  if (key === DOUBLE_DOT_KEY) {
    return {
      kind: "duration",
      type: state.currentType,
      dots: 2,
    };
  }

  if (key === "#") return { kind: "alter", alter: 1 };
  // D15: flat is "-" (Sibelius keypad convention). "b"/"B" is pitch B and
  // is routed as a pitch above, so it must never reach this branch.
  if (key === "-") {
    return { kind: "alter", alter: -1 };
  }
  if (key === "n" || key === "N") {
    return { kind: "alter", alter: 0 };
  }
  if (key === " ") return { kind: "rest" };

  if (isMovementKey(key)) {
    return {
      kind: "move",
      key,
    };
  }

  return { kind: "none" };
}

export function enterPitch(
  session: DocumentSession,
  state: InputState,
  step: string,
  divisions: number,
): InputResult {
  const normalizedStep = step.toUpperCase();
  if (!DIATONIC_STEPS.includes(
    normalizedStep as (typeof DIATONIC_STEPS)[number],
  )) {
    return failure(
      state,
      "INVALID_PITCH",
      `Unsupported pitch step: ${step}`,
    );
  }

  const octave = nearestOctave(
    normalizedStep,
    state.lastPitch,
    state.clef ?? "treble",
  );
  const alter = state.pendingAlter ?? 0;
  return enterPitchAt(
    session,
    state,
    { step: normalizedStep, octave, alter },
    divisions,
  );
}

export interface AbsolutePitch {
  step: string;
  octave: number;
  alter: number;
}

/*
 * Enter an exact pitch at the caret: the octave and accidental come
 * from the caller (the on-screen keyboard), not from the nearest-
 * octave rule or the pending accidental. The pending accidental is
 * still cleared on entry, like enterPitch.
 */
export function enterPitchAt(
  session: DocumentSession,
  state: InputState,
  pitch: AbsolutePitch,
  divisions: number,
): InputResult {
  if (!DIATONIC_STEPS.includes(
    pitch.step as (typeof DIATONIC_STEPS)[number],
  )) {
    return failure(
      state,
      "INVALID_PITCH",
      `Unsupported pitch step: ${pitch.step}`,
    );
  }

  let duration: number;
  try {
    duration = durationDivisions(
      state.currentType,
      state.currentDots,
      divisions,
    );
  } catch (error) {
    return failure(
      state,
      "INVALID_DURATION",
      errorMessage(error),
    );
  }

  const note = makePitchedNote(
    pitch.step,
    pitch.octave,
    pitch.alter,
    duration,
    state,
  );
  const slot = locationsAtCaret(session.index, state.caret);
  const commandResult = applyReplacement(
    session,
    state,
    note,
    slot,
  );

  if (!commandResult.ok) {
    return {
      ok: false,
      state,
      error: commandResult.error,
    };
  }

  return {
    ok: true,
    state: advanceAfterEntry(
      session,
      {
        ...state,
        pendingAlter: null,
        lastPitch: {
          step: pitch.step,
          octave: pitch.octave,
          alter: pitch.alter,
        },
        caret: {
          ...state.caret,
          duration,
          dots: state.currentDots,
        },
      },
      duration,
    ),
  };
}

export function enterRest(
  session: DocumentSession,
  state: InputState,
  divisions: number,
): InputResult {
  let duration: number;
  try {
    duration = durationDivisions(
      state.currentType,
      state.currentDots,
      divisions,
    );
  } catch (error) {
    return failure(
      state,
      "INVALID_DURATION",
      errorMessage(error),
    );
  }

  const slot = locationsAtCaret(session.index, state.caret);
  const existingRest = slot.find(
    (location) => location.item.kind === "note" &&
      location.item.rest,
  );

  if (
    existingRest &&
    slot.every(
      (location) =>
        location.item.kind !== "note" || location.item.rest,
    ) &&
    (existingRest.item.duration ?? 0) === duration
  ) {
    return {
      ok: true,
      state: advanceAfterEntry(
        session,
        {
          ...state,
          pendingAlter: null,
          caret: {
            ...state.caret,
            duration,
            dots: state.currentDots,
          },
        },
        duration,
      ),
    };
  }

  const note = makeRest(duration, state);
  const commandResult = applyReplacement(
    session,
    state,
    note,
    slot,
  );

  if (!commandResult.ok) {
    return {
      ok: false,
      state,
      error: commandResult.error,
    };
  }

  return {
    ok: true,
    state: advanceAfterEntry(
      session,
      {
        ...state,
        pendingAlter: null,
        caret: {
          ...state.caret,
          duration,
          dots: state.currentDots,
        },
      },
      duration,
    ),
  };
}

function caretFromLocation(
  location: DocumentItemLocation,
  divisions: number,
): InputCaret {
  const duration =
    location.item.kind === "note" &&
    typeof location.item.duration === "number"
      ? location.item.duration
      : divisions;
  const dots =
    location.item.kind === "note"
      ? location.item.dots ?? 0
      : 0;

  return {
    partId: location.idParts.partId,
    measureNumber: location.idParts.measureNumber,
    staff: location.idParts.staff,
    voice: location.idParts.voice,
    onset: location.idParts.onset,
    duration,
    dots,
  };
}

function caretForMeasure(
  index: DocumentIndex,
  partId: string,
  measureNumber: string,
  requestedStaff: number | undefined,
  requestedVoice: number | undefined,
  divisions: number,
): InputCaret | null {
  const all = locationsForMeasure(index, partId, measureNumber);
  const first = all[0];

  const staff = requestedStaff ?? first?.idParts.staff ?? 1;
  const voice = requestedVoice ?? first?.idParts.voice ?? 1;
  const lane = locationsForLane(
    index,
    partId,
    measureNumber,
    staff,
    voice,
  );
  const laneFirst = lane[0];

  return {
    partId,
    measureNumber,
    staff,
    voice,
    onset: laneFirst?.idParts.onset ?? 0,
    duration:
      laneFirst?.item.kind === "note"
        ? laneFirst.item.duration ?? divisions
        : divisions,
    dots:
      laneFirst?.item.kind === "note"
        ? laneFirst.item.dots ?? 0
        : 0,
  };
}

function makePitchedNote(
  step: string,
  octave: number,
  alter: number,
  duration: number,
  state: InputState,
): Note {
  return {
    kind: "note",
    rest: false,
    step,
    octave,
    alter,
    duration,
    type: state.currentType,
    voice: state.caret.voice,
    staff: state.caret.staff,
    chord: false,
    grace: false,
    dots: state.currentDots || undefined,
  };
}

function makeRest(
  duration: number,
  state: InputState,
): Note {
  return {
    kind: "note",
    rest: true,
    duration,
    type: state.currentType,
    voice: state.caret.voice,
    staff: state.caret.staff,
    chord: false,
    grace: false,
    dots: state.currentDots || undefined,
  };
}

function applyReplacement(
  session: DocumentSession,
  state: InputState,
  note: Note,
  slot: readonly DocumentItemLocation[],
): { ok: true } | { ok: false; error: InputError } {
  const existingRest = slot.find(
    (location) => location.item.kind === "note" &&
      location.item.rest,
  );
  const pitched = slot.filter(
    (location) => location.item.kind === "note" &&
      !location.item.rest,
  );

  if (existingRest && pitched.length === 0) {
    const envelope = insertAtEventEnvelope(
      session,
      state,
      existingRest,
      note,
      "Replace rest",
    );
    return normalizeCommandResult(session.applyCommand(envelope));
  }

  if (pitched.length > 0) {
    // D14: the command layer replaces a rest only with a note of the same
    // duration, and DeleteEvent only removes a plain note by turning it
    // into a rest of its own duration (D8). Replacement is therefore a
    // [DeleteEvent(fillWithRest:true) on the chord head, DeleteEvent
    // (fillWithRest:false) on chord members, InsertNote(event target =
    // head slot)] transaction, and it requires the entered duration to
    // match the existing item's duration. Verified against the golden
    // sample 2026-11-29 (verify_replace_tmp.ts): plain-note and chord
    // same-duration replacement both apply with the voice total intact;
    // a different duration is rejected by InsertNote. Different-duration
    // replacement (Sibelius rest-fill remainder) needs SetDuration
    // compensation design, so it is rejected with a clear error for now
    // (open issue i29).
    const head =
      pitched.find((location) => !location.item.chord) ?? pitched[0];
    const members = pitched.filter((location) => location !== head);
    if ((head.item.duration ?? 0) !== note.duration) {
      return {
        ok: false,
        error: {
          code: "DURATION_MISMATCH",
          message:
            `Cannot replace a ${head.item.duration ?? 0}-division event ` +
            `with a ${note.duration}-division note yet. ` +
            "Select the matching duration first.",
        },
      };
    }

    const envelopes: PublicCommandEnvelope[] = [];
    envelopes.push(
      deleteEnvelope(session.revision, state, head, 0, true),
    );
    for (const member of members) {
      envelopes.push(
        deleteEnvelope(
          session.revision,
          state,
          member,
          envelopes.length,
          false,
        ),
      );
    }
    envelopes.push(
      insertAtEventEnvelope(
        session,
        state,
        head,
        note,
        "Replace pitched event",
      ),
    );

    return normalizeCommandResult(
      session.applyTransaction({
        id: inputCommandId(session.revision, state, "replace", 0),
        baseRevision: session.revision,
        commands: envelopes,
        metadata: { source: "user", label: "Replace pitched event" },
      }),
    );
  }

  const envelope = insertAtMeasureEnvelope(
    session.revision,
    state,
    note,
    0,
    "Insert event",
  );
  return normalizeCommandResult(session.applyCommand(envelope));
}

function insertAtEventEnvelope(
  session: DocumentSession,
  state: InputState,
  location: DocumentItemLocation,
  note: Note,
  label: string,
): EditorCommandEnvelope<InsertNoteCommand> {
  return {
    id: inputCommandId(session.revision, state, "insert-event", 0),
    baseRevision: session.revision,
    command: {
      type: "InsertNote",
      target: {
        type: "event",
        eventId: location.id,
      },
      parameters: { note },
      preconditions: {
        eventExists: true,
        eventKind: "rest",
        expectedPartId: state.caret.partId,
        expectedMeasureNumber: state.caret.measureNumber,
        expectedStaff: state.caret.staff,
        expectedVoice: state.caret.voice,
        expectedOnset: state.caret.onset,
      },
      metadata: {
        source: "user",
        label,
      },
    },
  };
}

function insertAtMeasureEnvelope(
  revision: number,
  state: InputState,
  note: Note,
  sequence: number,
  label: string,
): EditorCommandEnvelope<InsertNoteCommand> {
  return {
    id: inputCommandId(
      revision,
      state,
      "insert-measure",
      sequence,
    ),
    baseRevision: revision,
    command: {
      type: "InsertNote",
      target: {
        type: "measure",
        partId: state.caret.partId,
        measureNumber: state.caret.measureNumber,
        staff: state.caret.staff,
        voice: state.caret.voice,
        onset: state.caret.onset,
      },
      parameters: { note },
      preconditions: {},
      metadata: {
        source: "user",
        label,
      },
    },
  };
}

function deleteEnvelope(
  revision: number,
  state: InputState,
  location: DocumentItemLocation,
  sequence: number,
  fillWithRest: boolean,
): EditorCommandEnvelope<DeleteEventCommand> {
  return {
    id: inputCommandId(revision, state, "delete", sequence),
    baseRevision: revision,
    command: {
      type: "DeleteEvent",
      target: {
        type: "event",
        eventId: location.id,
      },
      parameters: {
        fillWithRest,
      },
      preconditions: {
        eventExists: true,
        expectedPartId: location.idParts.partId,
        expectedMeasureNumber: location.idParts.measureNumber,
        expectedStaff: location.idParts.staff,
        expectedVoice: location.idParts.voice,
        expectedOnset: location.idParts.onset,
      },
      metadata: {
        source: "user",
        label: "Replace event",
      },
    },
  };
}

/*
 * Standalone delete (keypad Delete button): the same envelope as the
 * replacement flow, but labelled as a delete. Chord members go through
 * the same envelope with fillWithRest false (D14 pattern); the caller
 * builds one envelope per member with a distinct sequence.
 */
export function deleteEventEnvelope(
  revision: number,
  state: InputState,
  location: DocumentItemLocation,
  fillWithRest: boolean,
  sequence = 0,
): EditorCommandEnvelope<DeleteEventCommand> {
  const envelope = deleteEnvelope(
    revision,
    state,
    location,
    sequence,
    fillWithRest,
  );
  return {
    ...envelope,
    command: {
      ...envelope.command,
      metadata: {
        ...envelope.command.metadata,
        label: "Delete event",
      },
    },
  };
}

function inputCommandId(
  revision: number,
  state: InputState,
  operation: string,
  sequence: number,
): string {
  const caret = state.caret;
  return [
    "input",
    revision,
    operation,
    caret.partId,
    caret.measureNumber,
    caret.staff,
    caret.voice,
    caret.onset,
    sequence,
  ].join(":");
}

function normalizeCommandResult(
  result: {
    ok: boolean;
    error?: { code: string; message: string };
  },
): { ok: true } | { ok: false; error: InputError } {
  if (result.ok) return { ok: true };

  return {
    ok: false,
    error: result.error ?? {
      code: "COMMAND_REJECTED",
      message: "The input command was rejected",
    },
  };
}

function advanceAfterEntry(
  session: DocumentSession,
  state: InputState,
  duration: number,
): InputState {
  const caret = state.caret;
  const total = measureTotal(
    session.index,
    caret.partId,
    caret.measureNumber,
  );
  const nextOnset = caret.onset + duration;

  if (total > 0 && nextOnset < total) {
    return {
      ...state,
      caretAtEnd: false,
      caret: {
        ...caret,
        onset: nextOnset,
      },
    };
  }

  const measureNumbers = partMeasureNumbers(
    session.index,
    caret.partId,
  );
  const currentIndex = measureNumbers.indexOf(caret.measureNumber);
  const nextMeasureNumber = measureNumbers[currentIndex + 1];

  if (nextMeasureNumber !== undefined) {
    const lane = locationsForLane(
      session.index,
      caret.partId,
      nextMeasureNumber,
      caret.staff,
      caret.voice,
    );

    return {
      ...state,
      caretAtEnd: false,
      caret: {
        ...caret,
        measureNumber: nextMeasureNumber,
        onset: lane[0]?.idParts.onset ?? 0,
      },
    };
  }

  return {
    ...state,
    caretAtEnd: true,
    caret: {
      ...caret,
      onset: total > 0 ? total : nextOnset,
    },
  };
}

function measureTotal(
  index: DocumentIndex,
  partId: string,
  measureNumber: string,
): number {
  let total = 0;

  for (const location of locationsForMeasure(
    index,
    partId,
    measureNumber,
  )) {
    if (
      location.item.kind !== "note" ||
      location.item.grace ||
      location.item.chord
    ) {
      continue;
    }

    total = Math.max(
      total,
      location.idParts.onset + (location.item.duration ?? 0),
    );
  }

  return total;
}

function nearestOctave(
  step: string,
  lastPitch: InputPitch | null,
  clef: "treble" | "bass",
): number {
  if (!lastPitch) return clef === "treble" ? 4 : 2;

  let bestOctave = lastPitch.octave;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (
    let octave = lastPitch.octave - 2;
    octave <= lastPitch.octave + 2;
    octave += 1
  ) {
    const distance = Math.abs(
      diatonicNumber(step, octave) -
        diatonicNumber(lastPitch.step, lastPitch.octave),
    );

    if (
      distance < bestDistance ||
      (
        distance === bestDistance &&
        octave === lastPitch.octave
      )
    ) {
      bestDistance = distance;
      bestOctave = octave;
    }
  }

  return bestOctave;
}

function transposeDiatonically(
  step: string,
  octave: number,
  distance: number,
): { step: string; octave: number } {
  const target = diatonicNumber(step, octave) + distance;
  const normalizedIndex = modulo(target, DIATONIC_STEPS.length);

  return {
    step: DIATONIC_STEPS[normalizedIndex],
    octave: Math.floor(target / DIATONIC_STEPS.length),
  };
}

function diatonicNumber(step: string, octave: number): number {
  const index = DIATONIC_STEPS.indexOf(
    step as (typeof DIATONIC_STEPS)[number],
  );
  if (index < 0) {
    throw new RangeError(`Invalid diatonic step: ${step}`);
  }

  return octave * DIATONIC_STEPS.length + index;
}

function keySignatureAlter(
  step: string,
  fifths: number,
): number {
  if (fifths > 0) {
    return SHARP_ORDER
      .slice(0, Math.min(7, fifths))
      .includes(step)
      ? 1
      : 0;
  }

  if (fifths < 0) {
    return FLAT_ORDER
      .slice(0, Math.min(7, -fifths))
      .includes(step)
      ? -1
      : 0;
  }

  return 0;
}

function locationsAtCaret(
  index: DocumentIndex,
  caret: InputCaret,
): DocumentItemLocation[] {
  return Array.from(index.itemsById.values())
    .filter(
      (location) =>
        location.idParts.partId === caret.partId &&
        location.idParts.measureNumber === caret.measureNumber &&
        location.idParts.staff === caret.staff &&
        location.idParts.voice === caret.voice &&
        location.idParts.onset === caret.onset,
    )
    .sort(
      (left, right) =>
        left.idParts.ordinal - right.idParts.ordinal,
    );
}

function locationsForPart(
  index: DocumentIndex,
  partId: string,
): DocumentItemLocation[] {
  return sortLocations(
    Array.from(index.itemsById.values()).filter(
      (location) => location.idParts.partId === partId,
    ),
  );
}

function locationsForMeasure(
  index: DocumentIndex,
  partId: string,
  measureNumber: string,
): DocumentItemLocation[] {
  return sortLocations(
    Array.from(index.itemsById.values()).filter(
      (location) =>
        location.idParts.partId === partId &&
        location.idParts.measureNumber === measureNumber,
    ),
  );
}

function locationsForLane(
  index: DocumentIndex,
  partId: string,
  measureNumber: string,
  staff: number,
  voice: number,
): DocumentItemLocation[] {
  return sortLocations(
    Array.from(index.itemsById.values()).filter(
      (location) =>
        location.idParts.partId === partId &&
        location.idParts.measureNumber === measureNumber &&
        location.idParts.staff === staff &&
        location.idParts.voice === voice,
    ),
  );
}

function sortLocations(
  locations: DocumentItemLocation[],
): DocumentItemLocation[] {
  return locations.sort((left, right) => {
    const measureDifference = compareMeasureNumbers(
      left.idParts.measureNumber,
      right.idParts.measureNumber,
    );
    return (
      measureDifference ||
      left.idParts.staff - right.idParts.staff ||
      left.idParts.voice - right.idParts.voice ||
      left.idParts.onset - right.idParts.onset ||
      left.idParts.ordinal - right.idParts.ordinal
    );
  });
}

function partMeasureNumbers(
  index: DocumentIndex,
  partId: string,
): string[] {
  const result: string[] = [];

  for (const location of locationsForPart(index, partId)) {
    const number = location.idParts.measureNumber;
    if (!result.includes(number)) result.push(number);
  }

  return result;
}

function compareMeasureNumbers(
  left: string,
  right: string,
): number {
  const leftNumber = Number(left);
  const rightNumber = Number(right);

  if (
    Number.isFinite(leftNumber) &&
    Number.isFinite(rightNumber) &&
    leftNumber !== rightNumber
  ) {
    return leftNumber - rightNumber;
  }

  return left.localeCompare(right, undefined, {
    numeric: true,
  });
}

function uniqueSortedOnsets(
  locations: readonly DocumentItemLocation[],
): number[] {
  return Array.from(
    new Set(locations.map((location) => location.idParts.onset)),
  ).sort((left, right) => left - right);
}

function uniqueLanes(
  locations: readonly DocumentItemLocation[],
): Array<{ staff: number; voice: number }> {
  const result: Array<{ staff: number; voice: number }> = [];

  for (const location of locations) {
    const staff = location.idParts.staff;
    const voice = location.idParts.voice;
    if (
      !result.some(
        (lane) =>
          lane.staff === staff && lane.voice === voice,
      )
    ) {
      result.push({ staff, voice });
    }
  }

  return result.sort(
    (left, right) =>
      left.staff - right.staff || left.voice - right.voice,
  );
}

function moveAcrossMeasure(
  state: InputState,
  index: DocumentIndex,
  direction: -1 | 1,
): InputState {
  const caret = state.caret;
  const measures = partMeasureNumbers(index, caret.partId);
  const currentIndex = measures.indexOf(caret.measureNumber);
  const targetMeasure = measures[currentIndex + direction];
  if (targetMeasure === undefined) return state;

  const lane = locationsForLane(
    index,
    caret.partId,
    targetMeasure,
    caret.staff,
    caret.voice,
  );
  if (lane.length === 0) return state;

  const onsets = uniqueSortedOnsets(lane);
  return {
    ...state,
    caretAtEnd: false,
    caret: {
      ...caret,
      measureNumber: targetMeasure,
      onset:
        direction < 0
          ? onsets[onsets.length - 1]
          : onsets[0],
    },
  };
}

function withCaretOnset(
  state: InputState,
  onset: number,
): InputState {
  return {
    ...state,
    caretAtEnd: false,
    caret: {
      ...state.caret,
      onset,
    },
  };
}

function previousNumber(
  values: readonly number[],
  value: number,
): number | null {
  for (let index = values.length - 1; index >= 0; index -= 1) {
    if (values[index] < value) return values[index];
  }
  return null;
}

function nextNumber(
  values: readonly number[],
  value: number,
): number | null {
  return values.find((candidate) => candidate > value) ?? null;
}

function nearestNumber(
  values: readonly number[],
  value: number,
): number | null {
  let result: number | null = null;
  let distance = Number.POSITIVE_INFINITY;

  for (const candidate of values) {
    const candidateDistance = Math.abs(candidate - value);
    if (
      candidateDistance < distance ||
      (
        candidateDistance === distance &&
        (result === null || candidate < result)
      )
    ) {
      result = candidate;
      distance = candidateDistance;
    }
  }

  return result;
}

function modulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

function isMovementKey(key: string): key is InputMovementKey {
  return (
    key === "ArrowLeft" ||
    key === "ArrowRight" ||
    key === "ArrowUp" ||
    key === "ArrowDown" ||
    key === "Home" ||
    key === "End" ||
    key === "Escape"
  );
}

function failure(
  state: InputState,
  code: string,
  message: string,
): InputResult {
  return {
    ok: false,
    state,
    error: { code, message },
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
