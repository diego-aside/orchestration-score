import type {
  Beam,
  Item,
  Measure,
  Note,
  Part,
  Score,
} from "./musicxml.ts";
import type {
  DocumentItemId,
  DocumentItemKind,
  Selection,
  StableItemIdParts,
} from "./selection.ts";
import {
  commandEnvelopeSchema,
  validateScore,
  type CommandEnvelope as ValidationCommandEnvelope,
  type Violation,
} from "./validate.ts";

export { commandEnvelopeSchema };

export const MAX_HISTORY_SIZE = 100;

export type CommandType =
  | "InsertNote"
  | "DeleteEvent"
  | "SetPitch"
  | "SetDuration"
  | "SetAccidental"
  | "InsertMeasure"
  | "DeleteMeasure"
  | "MoveToVoice"
  | "TransposeRange";

export type InternalCommandType = "RestoreEvent";

export interface CommandMetadata {
  source?: "user" | "copilot" | "undo" | "redo" | "system";
  createdAt?: string;
  label?: string;
  [key: string]: unknown;
}

export interface CommandPreconditions {
  expectedRevision?: number;
  eventExists?: boolean;
  eventKind?: DocumentItemKind;
  expectedPartId?: string;
  expectedMeasureNumber?: string;
  expectedStaff?: number;
  expectedVoice?: number;
  expectedOnset?: number;
  expectedDuration?: number;
  expectedPitch?: {
    step: string;
    alter?: number;
    octave: number;
  };
}

export interface BaseCommand<
  TType extends CommandType | InternalCommandType,
  TTarget,
  TParameters,
> {
  type: TType;
  target: TTarget;
  parameters: TParameters;
  preconditions: CommandPreconditions;
  metadata: CommandMetadata;
  internal?: boolean;
}

export interface MeasureInsertionTarget {
  type: "measure";
  partId: string;
  measureNumber: string;
  staff: number;
  voice: number;
  onset: number;
}

export interface EventTarget {
  type: "event";
  eventId: DocumentItemId;
}

export type InsertNoteTarget =
  | MeasureInsertionTarget
  | EventTarget;

export interface InsertNoteParameters {
  note: Note;
  itemIndex?: number;
}

export type InsertNoteCommand = BaseCommand<
  "InsertNote",
  InsertNoteTarget,
  InsertNoteParameters
>;

export interface DeleteEventParameters {
  fillWithRest?: boolean;
}

export type DeleteEventCommand = BaseCommand<
  "DeleteEvent",
  EventTarget,
  DeleteEventParameters
>;

export interface SetPitchParameters {
  step: string;
  octave: number;
  alter?: number;
}

export type SetPitchCommand = BaseCommand<
  "SetPitch",
  EventTarget,
  SetPitchParameters
>;

export interface SetDurationParameters {
  duration: number;
  compensationEventId?: DocumentItemId;
}

export type SetDurationCommand = BaseCommand<
  "SetDuration",
  EventTarget,
  SetDurationParameters
>;

export interface SetAccidentalParameters {
  alter?: number;
}

export type SetAccidentalCommand = BaseCommand<
  "SetAccidental",
  EventTarget,
  SetAccidentalParameters
>;

export interface MeasureTarget {
  type: "measure";
  partId: string;
  measureNumber: string;
}

export interface RangeTarget {
  type: "range";
  partId: string;
  startMeasureNumber: string;
  endMeasureNumber: string;
  staff: number;
  voice: number;
}

export interface InsertMeasureParameters {
  measureNumber: string;
  position?: "after" | "before";
  restDuration?: number;
  measure?: Measure;
}

export type InsertMeasureCommand = BaseCommand<
  "InsertMeasure",
  MeasureTarget,
  InsertMeasureParameters
>;

export type DeleteMeasureParameters = Record<string, never>;

export type DeleteMeasureCommand = BaseCommand<
  "DeleteMeasure",
  MeasureTarget,
  DeleteMeasureParameters
>;

export interface MoveToVoiceParameters {
  voice: number;
  staff?: number;
}

export type MoveToVoiceCommand = BaseCommand<
  "MoveToVoice",
  EventTarget,
  MoveToVoiceParameters
>;

export interface TransposeRangeParameters {
  semitones: number;
}

export type TransposeRangeCommand = BaseCommand<
  "TransposeRange",
  RangeTarget,
  TransposeRangeParameters
>;

export interface RestoreEventRepair {
  eventId: DocumentItemId;
  event: Item;
}

export interface RestoreEventParameters {
  partId: string;
  measureNumber: string;
  itemIndex: number;
  event: Item;
  replaceEventId?: DocumentItemId;
  /*
   * Beam-group repairs undone together with the restored event: when
   * the forward DeleteEvent stripped or converted a beam partner's
   * beam tag to keep the score valid, the inverse restores the
   * partner's original item here, so undo returns the beam group
   * exactly. Resolved by event id, not by index.
   */
  repairs?: RestoreEventRepair[];
}

export type RestoreEventCommand = BaseCommand<
  "RestoreEvent",
  EventTarget | MeasureInsertionTarget,
  RestoreEventParameters
> & {
  internal: true;
};

export type PublicCommand =
  | InsertNoteCommand
  | DeleteEventCommand
  | SetPitchCommand
  | SetDurationCommand
  | SetAccidentalCommand
  | InsertMeasureCommand
  | DeleteMeasureCommand
  | MoveToVoiceCommand
  | TransposeRangeCommand;

export type Command =
  | PublicCommand
  | RestoreEventCommand;

export interface EditorCommandEnvelope<
  TCommand extends Command = Command,
> extends Omit<ValidationCommandEnvelope, "command"> {
  command: TCommand;
  selection?: Selection;
}

export type PublicCommandEnvelope =
  EditorCommandEnvelope<PublicCommand>;

export type InternalCommandEnvelope =
  EditorCommandEnvelope<RestoreEventCommand>;

export interface CommandError {
  code:
    | "invalid-envelope"
    | "invalid-command"
    | "internal-command-forbidden"
    | "revision-conflict"
    | "precondition-failed"
    | "target-not-found"
    | "invalid-target"
    | "invalid-parameters"
    | "duration-overflow"
    | "compensation-required"
    | "invalid-compensation"
    | "validation-failed"
    | "transaction-failed"
    | "nothing-to-undo"
    | "nothing-to-redo";
  message: string;
  commandId?: string;
  commandIndex?: number;
  violations?: Violation[];
}

export interface AppliedCommand {
  envelope: EditorCommandEnvelope;
  inverse: EditorCommandEnvelope;
}

export interface ApplyCommandSuccess {
  ok: true;
  score: Score;
  revision: number;
  applied: AppliedCommand;
}

export interface ApplyCommandFailure {
  ok: false;
  score: Score;
  revision: number;
  error: CommandError;
}

export type ApplyCommandResult =
  | ApplyCommandSuccess
  | ApplyCommandFailure;

export interface ApplyTransactionSuccess {
  ok: true;
  score: Score;
  revision: number;
  applied: AppliedCommand[];
  inverse: EditorCommandEnvelope[];
}

export interface ApplyTransactionFailure {
  ok: false;
  score: Score;
  revision: number;
  error: CommandError;
}

export type ApplyTransactionResult =
  | ApplyTransactionSuccess
  | ApplyTransactionFailure;

export interface Transaction {
  id: string;
  baseRevision: number;
  commands: EditorCommandEnvelope[];
  metadata?: CommandMetadata;
}

export interface HistoryEntry {
  forward: EditorCommandEnvelope[];
  inverse: EditorCommandEnvelope[];
  beforeRevision: number;
  afterRevision: number;
}

export interface HistoryState {
  undo: HistoryEntry[];
  redo: HistoryEntry[];
}

export interface HistoryOperationSuccess {
  ok: true;
  score: Score;
  revision: number;
  history: HistoryState;
}

export interface HistoryOperationFailure {
  ok: false;
  score: Score;
  revision: number;
  history: HistoryState;
  error: CommandError;
}

export type HistoryOperationResult =
  | HistoryOperationSuccess
  | HistoryOperationFailure;

interface EventLocation {
  eventId: DocumentItemId;
  idParts: StableItemIdParts;
  partIndex: number;
  measureIndex: number;
  itemIndex: number;
  item: Note;
}

interface MeasureLocation {
  partIndex: number;
  measureIndex: number;
  part: Part;
  measure: Measure;
}

interface CommandMutation {
  score: Score;
  inverseCommand: Command;
}

interface MutationSuccess {
  ok: true;
  value: CommandMutation;
}

interface MutationFailure {
  ok: false;
  error: CommandError;
}

type MutationResult =
  | MutationSuccess
  | MutationFailure;

export const publicCommandSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://score-editor.local/schema/public-command.json",
  title: "Score editor public command",
  oneOf: [
    commandSchema("InsertNote"),
    commandSchema("DeleteEvent"),
    commandSchema("SetPitch"),
    commandSchema("SetDuration"),
    commandSchema("SetAccidental"),
    commandSchema("InsertMeasure"),
    commandSchema("DeleteMeasure"),
    commandSchema("MoveToVoice"),
    commandSchema("TransposeRange"),
  ],
} as const;

export function applyCommand(
  score: Score,
  revision: number,
  envelope: EditorCommandEnvelope,
  options: {
    allowInternal?: boolean;
    skipRevisionCheck?: boolean;
  } = {},
): ApplyCommandResult {
  const envelopeError = validateEnvelope(
    envelope,
    revision,
    options.skipRevisionCheck === true,
  );

  if (envelopeError !== undefined) {
    return {
      ok: false,
      score,
      revision,
      error: envelopeError,
    };
  }

  if (
    envelope.command.internal === true &&
    options.allowInternal !== true
  ) {
    return {
      ok: false,
      score,
      revision,
      error: {
        code: "internal-command-forbidden",
        message:
          "Internal commands may only be executed by undo, redo, or transaction infrastructure.",
        commandId: envelope.id,
      },
    };
  }

  const violationsBefore = validateScore(score);
  // Compare violations by code and message only, not by target. The
  // target carries the measure number, and InsertMeasure/DeleteMeasure
  // renumber measures, which moves a pre-existing defect (for example the
  // known i7 voice-duration defect) to a new measure number. Comparing
  // the full target would mistake that moved defect for a new violation
  // and reject a valid renumbering command. The message already encodes
  // the duration, staff, and voice, so code + message identifies the
  // defect.
  const violationsBeforeKeys = new Set(
    violationsBefore.map((violation) =>
      JSON.stringify({ code: violation.code, message: violation.message }),
    ),
  );

  const mutation = mutateCommand(score, revision, envelope.command);

  if (!mutation.ok) {
    return {
      ok: false,
      score,
      revision,
      error: {
        ...mutation.error,
        commandId: envelope.id,
      },
    };
  }

  // A command is rejected only when it introduces a NEW violation.
  // Pre-existing violations (for example the two known i7 voice-duration
  // defects in the golden sample) are tolerated: they are data defects,
  // not caused by this command, and rejecting on them would make the
  // score uneditable.
  const violationsAfter = validateScore(mutation.value.score);
  const newViolations = violationsAfter.filter(
    (violation) =>
      !violationsBeforeKeys.has(
        JSON.stringify({ code: violation.code, message: violation.message }),
      ),
  );

  if (newViolations.length > 0) {
    return {
      ok: false,
      score,
      revision,
      error: {
        code: "validation-failed",
        message:
          "The command was rejected because the resulting score is invalid.",
        commandId: envelope.id,
        violations: newViolations,
      },
    };
  }

  const nextRevision = revision + 1;
  const inverse = makeEnvelope(
    inverseId(envelope.id),
    nextRevision,
    mutation.value.inverseCommand,
    envelope.selection,
  );

  return {
    ok: true,
    score: mutation.value.score,
    revision: nextRevision,
    applied: {
      envelope,
      inverse,
    },
  };
}

export function applyTransaction(
  score: Score,
  revision: number,
  transaction: Transaction,
  options: {
    allowInternal?: boolean;
  } = {},
): ApplyTransactionResult {
  if (!isNonEmptyString(transaction.id)) {
    return transactionFailure(
      score,
      revision,
      "invalid-envelope",
      "Transaction id must be a non-empty string.",
    );
  }

  if (
    !Number.isInteger(transaction.baseRevision) ||
    transaction.baseRevision < 0
  ) {
    return transactionFailure(
      score,
      revision,
      "invalid-envelope",
      "Transaction baseRevision must be a non-negative integer.",
    );
  }

  if (transaction.baseRevision !== revision) {
    return transactionFailure(
      score,
      revision,
      "revision-conflict",
      `Transaction base revision ${transaction.baseRevision} does not match current revision ${revision}.`,
    );
  }

  if (
    !Array.isArray(transaction.commands) ||
    transaction.commands.length === 0
  ) {
    return transactionFailure(
      score,
      revision,
      "invalid-envelope",
      "A transaction must contain at least one command.",
    );
  }

  let workingScore = score;
  let workingRevision = revision;
  const applied: AppliedCommand[] = [];

  for (
    let commandIndex = 0;
    commandIndex < transaction.commands.length;
    commandIndex += 1
  ) {
    const source = transaction.commands[commandIndex];
    const envelope: EditorCommandEnvelope = {
      ...source,
      baseRevision: workingRevision,
    };

    const result = applyCommand(
      workingScore,
      workingRevision,
      envelope,
      {
        allowInternal: options.allowInternal,
      },
    );

    if (!result.ok) {
      return {
        ok: false,
        score,
        revision,
        error: {
          ...result.error,
          code: "transaction-failed",
          message:
            `Transaction failed at command ${commandIndex}: ` +
            result.error.message,
          commandIndex,
        },
      };
    }

    workingScore = result.score;
    workingRevision = result.revision;
    applied.push(result.applied);
  }

  return {
    ok: true,
    score: workingScore,
    revision: workingRevision,
    applied,
    inverse: applied
      .slice()
      .reverse()
      .map((entry, index) => ({
        ...entry.inverse,
        id: `${transaction.id}:undo:${index}`,
        baseRevision: workingRevision + index,
      })),
  };
}

export function createHistoryState(): HistoryState {
  return {
    undo: [],
    redo: [],
  };
}

export function commitTransaction(
  score: Score,
  revision: number,
  history: HistoryState,
  transaction: Transaction,
): HistoryOperationResult {
  const result = applyTransaction(score, revision, transaction);

  if (!result.ok) {
    return {
      ...result,
      history,
    };
  }

  const entry: HistoryEntry = {
    forward: result.applied.map((item) => item.envelope),
    inverse: result.inverse,
    beforeRevision: revision,
    afterRevision: result.revision,
  };

  return {
    ok: true,
    score: result.score,
    revision: result.revision,
    history: {
      undo: pushLimited(history.undo, entry),
      redo: [],
    },
  };
}

export function undo(
  score: Score,
  revision: number,
  history: HistoryState,
): HistoryOperationResult {
  const entry = history.undo[history.undo.length - 1];

  if (entry === undefined) {
    return {
      ok: false,
      score,
      revision,
      history,
      error: {
        code: "nothing-to-undo",
        message: "There is no transaction to undo.",
      },
    };
  }

  const transaction: Transaction = {
    id: `undo:${revision}`,
    baseRevision: revision,
    commands: rebaseEnvelopes(entry.inverse, revision, "undo"),
    metadata: {
      source: "undo",
    },
  };

  const result = applyTransaction(
    score,
    revision,
    transaction,
    {
      allowInternal: true,
    },
  );

  if (!result.ok) {
    return {
      ...result,
      history,
    };
  }

  return {
    ok: true,
    score: result.score,
    revision: result.revision,
    history: {
      undo: history.undo.slice(0, -1),
      redo: pushLimited(history.redo, entry),
    },
  };
}

export function redo(
  score: Score,
  revision: number,
  history: HistoryState,
): HistoryOperationResult {
  const entry = history.redo[history.redo.length - 1];

  if (entry === undefined) {
    return {
      ok: false,
      score,
      revision,
      history,
      error: {
        code: "nothing-to-redo",
        message: "There is no transaction to redo.",
      },
    };
  }

  const transaction: Transaction = {
    id: `redo:${revision}`,
    baseRevision: revision,
    commands: rebaseEnvelopes(entry.forward, revision, "redo"),
    metadata: {
      source: "redo",
    },
  };

  const result = applyTransaction(
    score,
    revision,
    transaction,
    {
      allowInternal: false,
    },
  );

  if (!result.ok) {
    return {
      ...result,
      history,
    };
  }

  return {
    ok: true,
    score: result.score,
    revision: result.revision,
    history: {
      undo: pushLimited(history.undo, entry),
      redo: history.redo.slice(0, -1),
    },
  };
}

export function resolveEvent(
  score: Score,
  eventId: DocumentItemId,
): EventLocation | undefined {
  return enumerateEvents(score).find(
    (location) => location.eventId === eventId,
  );
}

export function listEventIds(score: Score): DocumentItemId[] {
  return enumerateEvents(score).map((location) => location.eventId);
}

function mutateCommand(
  score: Score,
  revision: number,
  command: Command,
): MutationResult {
  const commandError = validateCommandShape(command);

  if (commandError !== undefined) {
    return {
      ok: false,
      error: commandError,
    };
  }

  const revisionError = checkCommandRevisionPrecondition(
    command,
    revision,
  );

  if (revisionError !== undefined) {
    return {
      ok: false,
      error: revisionError,
    };
  }

  switch (command.type) {
    case "InsertNote":
      return insertNote(score, command);

    case "DeleteEvent":
      return deleteEvent(score, command);

    case "SetPitch":
      return setPitch(score, command);

    case "SetDuration":
      return setDuration(score, command);

    case "SetAccidental":
      return setAccidental(score, command);

    case "InsertMeasure":
      return insertMeasure(score, command);

    case "DeleteMeasure":
      return deleteMeasure(score, command);

    case "MoveToVoice":
      return moveToVoice(score, command);

    case "TransposeRange":
      return transposeRange(score, command);

    case "RestoreEvent":
      return restoreEvent(score, command);
  }
}

function insertNote(
  score: Score,
  command: InsertNoteCommand,
): MutationResult {
  const noteError = validateInsertableNote(command.parameters.note);

  if (noteError !== undefined) {
    return failure("invalid-parameters", noteError);
  }

  const inserted = cloneNote(command.parameters.note);

  if (command.target.type === "event") {
    const location = resolveEvent(score, command.target.eventId);

    if (location === undefined) {
      return failure(
        "target-not-found",
        `Event "${command.target.eventId}" was not found.`,
      );
    }

    const preconditionError = checkEventPreconditions(
      command.preconditions,
      location,
    );

    if (preconditionError !== undefined) {
      return {
        ok: false,
        error: preconditionError,
      };
    }

    if (
      !location.item.rest ||
      location.item.chord ||
      location.item.grace
    ) {
      return failure(
        "precondition-failed",
        "InsertNote may replace only a non-chord, non-grace rest.",
      );
    }

    if (location.item.duration !== inserted.duration) {
      return failure(
        "precondition-failed",
        "A replaced rest must have the same duration as the inserted note.",
      );
    }

    if (
      location.item.staff !== inserted.staff ||
      location.item.voice !== inserted.voice
    ) {
      return failure(
        "precondition-failed",
        "The inserted note must use the replaced rest's staff and voice.",
      );
    }

    const next = replaceItem(
      score,
      location.partIndex,
      location.measureIndex,
      location.itemIndex,
      inserted,
    );

    // D16: the rest was REPLACED by the inserted note, so the inverse
    // must replace the inserted note back with the rest. Passing
    // undefined here made RestoreEvent INSERT the rest alongside the
    // note (voice total 96+duration), which D13 rejected — so undo of
    // any InsertNote rest replacement (and of every replace transaction
    // built on it) failed. Mirrors the DeleteEvent fillWithRest:true
    // inverse, which passes the replacement id.
    const insertedId = eventIdAtItemIndex(
      next,
      location.partIndex,
      location.measureIndex,
      location.itemIndex,
    );

    return success(next, restoreCommand(
      location,
      location.item,
      insertedId,
      "Restore rest replaced by InsertNote",
    ));
  }

  const measureLocation = findMeasure(score, command.target);

  if (measureLocation === undefined) {
    return failure(
      "target-not-found",
      `Measure "${command.target.measureNumber}" in part "${command.target.partId}" was not found.`,
    );
  }

  if (
    inserted.staff !== command.target.staff ||
    inserted.voice !== command.target.voice
  ) {
    return failure(
      "precondition-failed",
      "The inserted note must use the target staff and voice.",
    );
  }

  const insertionIndex = determineInsertionIndex(
    score,
    measureLocation,
    command.target,
    command.parameters.itemIndex,
  );

  if (insertionIndex === undefined) {
    return failure(
      "invalid-target",
      "The requested insertion onset does not match a valid document cursor position.",
    );
  }

  if (
    !inserted.chord &&
    !inserted.grace &&
    (inserted.duration ?? 0) > 0
  ) {
    return failure(
      "duration-overflow",
      "Insertion without replacing a rest would change the voice duration total.",
    );
  }

  const next = insertItem(
    score,
    measureLocation.partIndex,
    measureLocation.measureIndex,
    insertionIndex,
    inserted,
  );

  const insertedId = eventIdAtItemIndex(
    next,
    measureLocation.partIndex,
    measureLocation.measureIndex,
    insertionIndex,
  );

  if (insertedId === undefined) {
    return failure(
      "invalid-target",
      "The inserted event could not be assigned a stable event id.",
    );
  }

  const inverse: DeleteEventCommand = {
    type: "DeleteEvent",
    target: {
      type: "event",
      eventId: insertedId,
    },
    parameters: {
      fillWithRest: false,
    },
    preconditions: {
      eventExists: true,
    },
    metadata: {
      source: "undo",
      label: "Delete inserted note",
    },
  };

  return success(next, inverse);
}

/*
 * Beams live on the note as either the single `beam` field (number 1)
 * or the `beams` array; read them the same way the parser does.
 */
function noteBeams(note: Note): Beam[] {
  if (note.beams !== undefined) {
    return note.beams;
  }

  return note.beam !== undefined
    ? [{ number: 1, value: note.beam }]
    : [];
}

/*
 * Return a copy of the note with one beam number set to a value, or
 * stripped when value is null. Both the `beam` and `beams` fields
 * stay in sync, as the parser keeps them.
 */
function setBeamValue(
  note: Note,
  number: number,
  value: string | null,
): Note {
  const changed = cloneNote(note);
  let beams = noteBeams(note);

  if (value === null) {
    beams = beams.filter((beam) => beam.number !== number);
  } else if (beams.some((beam) => beam.number === number)) {
    beams = beams.map((beam) =>
      beam.number === number ? { ...beam, value } : beam,
    );
  } else {
    beams = [...beams, { number, value }];
  }

  changed.beams = beams.length > 0 ? beams : undefined;
  changed.beam = beams.find((beam) => beam.number === 1)?.value;
  return changed;
}

interface BeamRepairPlan {
  partnerIndex: number;
  repaired: Note;
}

/*
 * Beam-group repair for deleting one note. A beam begin without its
 * end (or an end without its begin) is a validation violation, so
 * deleting a beamed note must repair the partner in the same command:
 * a 2-note group loses the beam on the survivor, a longer group
 * re-anchors on the next (or previous) beamed note. Only the same
 * measure, staff, voice, and beam number are considered — beams do
 * not cross barlines, and the validator tracks them per measure. A
 * "continue" note needs no repair: the begin and end around it stay
 * paired. Repairs are computed per beam number and composed per
 * partner, so a 16th-note pair sharing beams 1 and 2 is repaired as
 * one note change.
 */
function beamPartnerRepairs(
  score: Score,
  location: EventLocation,
): BeamRepairPlan[] {
  const item = location.item;
  const measure =
    score.parts[location.partIndex]?.measures[location.measureIndex];
  if (measure === undefined) {
    return [];
  }

  const changesByPartner = new Map<
    number,
    { number: number; value: string | null }[]
  >();
  for (const beam of noteBeams(item)) {
    const value = beam.value.trim().toLowerCase();
    if (value !== "begin" && value !== "end") {
      continue;
    }

    const direction = value === "begin" ? 1 : -1;
    for (
      let index = location.itemIndex + direction;
      index >= 0 && index < measure.items.length;
      index += direction
    ) {
      const candidate = measure.items[index];
      if (candidate.kind !== "note") {
        continue;
      }
      if (
        candidate.staff !== item.staff ||
        candidate.voice !== item.voice
      ) {
        continue;
      }
      const partnerBeam = noteBeams(candidate).find(
        (candidateBeam) => candidateBeam.number === beam.number,
      );
      if (partnerBeam === undefined) {
        continue;
      }

      const partnerValue = partnerBeam.value.trim().toLowerCase();
      let change: { number: number; value: string | null } | undefined;
      if (value === "begin") {
        if (partnerValue === "end") {
          change = { number: beam.number, value: null };
        } else if (partnerValue === "continue") {
          change = { number: beam.number, value: "begin" };
        }
      } else if (partnerValue === "begin") {
        change = { number: beam.number, value: null };
      } else if (partnerValue === "continue") {
        change = { number: beam.number, value: "end" };
      }

      if (change !== undefined) {
        const changes = changesByPartner.get(index) ?? [];
        changes.push(change);
        changesByPartner.set(index, changes);
      }
      break;
    }
  }

  const plans: BeamRepairPlan[] = [];
  for (const [partnerIndex, changes] of changesByPartner) {
    const candidate = measure.items[partnerIndex];
    if (candidate.kind !== "note") {
      continue;
    }
    let repaired = candidate;
    for (const change of changes) {
      repaired = setBeamValue(repaired, change.number, change.value);
    }
    plans.push({ partnerIndex, repaired });
  }
  return plans;
}

function deleteEvent(
  score: Score,
  command: DeleteEventCommand,
): MutationResult {
  const location = resolveEvent(score, command.target.eventId);

  if (location === undefined) {
    return failure(
      "target-not-found",
      `Event "${command.target.eventId}" was not found.`,
    );
  }

  const preconditionError = checkEventPreconditions(
    command.preconditions,
    location,
  );

  if (preconditionError !== undefined) {
    return {
      ok: false,
      error: preconditionError,
    };
  }

  const fillWithRest = command.parameters.fillWithRest ?? true;

  if (
    !fillWithRest &&
    !location.item.chord &&
    !location.item.grace
  ) {
    return failure(
      "precondition-failed",
      "A duration-bearing non-chord event must be replaced by an equal-duration rest.",
    );
  }

  if (fillWithRest) {
    if (
      location.item.chord ||
      location.item.grace ||
      location.item.duration === undefined
    ) {
      return failure(
        "precondition-failed",
        "Chord and grace events must be deleted with fillWithRest false.",
      );
    }

    const rest = makeReplacementRest(location.item);
    let next = replaceItem(
      score,
      location.partIndex,
      location.measureIndex,
      location.itemIndex,
      rest,
    );

    /*
     * Deleting a beamed note orphans its beam partner, which the
     * validator rejects. Repair the partner in this same command (a
     * 2-note group loses the beam, a longer group re-anchors), and
     * record the partner's original item in the inverse so undo
     * restores the beam group exactly. Only the fillWithRest branch
     * repairs: chord and grace members are removed without a rest,
     * and their inverse is an insert whose reverse is a plain delete
     * that cannot carry repairs.
     */
    const plans = beamPartnerRepairs(score, location);
    const inverseRepairs: RestoreEventRepair[] = [];
    for (const plan of plans) {
      next = replaceItem(
        next,
        location.partIndex,
        location.measureIndex,
        plan.partnerIndex,
        plan.repaired,
      );
      const partnerEventId = eventIdAtItemIndex(
        next,
        location.partIndex,
        location.measureIndex,
        plan.partnerIndex,
      );
      const original =
        score.parts[location.partIndex].measures[location.measureIndex]
          .items[plan.partnerIndex];
      if (partnerEventId !== undefined && original !== undefined) {
        inverseRepairs.push({
          eventId: partnerEventId,
          event: cloneItem(original),
        });
      }
    }

    const replacementId = eventIdAtItemIndex(
      next,
      location.partIndex,
      location.measureIndex,
      location.itemIndex,
    );

    return success(next, restoreCommand(
      location,
      location.item,
      replacementId,
      "Restore deleted event",
      inverseRepairs.length > 0 ? inverseRepairs : undefined,
    ));
  }

  const next = removeItem(
    score,
    location.partIndex,
    location.measureIndex,
    location.itemIndex,
  );

  return success(next, restoreCommand(
    location,
    location.item,
    undefined,
    "Restore deleted event",
  ));
}

function setPitch(
  score: Score,
  command: SetPitchCommand,
): MutationResult {
  if (
    !/^[A-G]$/.test(command.parameters.step) ||
    !Number.isInteger(command.parameters.octave) ||
    (
      command.parameters.alter !== undefined &&
      !Number.isFinite(command.parameters.alter)
    )
  ) {
    return failure(
      "invalid-parameters",
      "SetPitch requires step A through G, an integer octave, and an optional finite alter.",
    );
  }

  const locationResult = requirePitchedEvent(
    score,
    command.target.eventId,
    command.preconditions,
  );

  if (!locationResult.ok) {
    return locationResult;
  }

  const location = locationResult.location;
  const previous = {
    step: location.item.step as string,
    octave: location.item.octave as number,
    alter: location.item.alter,
  };
  const changed = cloneNote(location.item);

  changed.step = command.parameters.step;
  changed.octave = command.parameters.octave;
  changed.alter = command.parameters.alter;

  const next = replaceItem(
    score,
    location.partIndex,
    location.measureIndex,
    location.itemIndex,
    changed,
  );
  const nextId = requiredEventIdAtLocation(next, location);

  const inverse: SetPitchCommand = {
    type: "SetPitch",
    target: {
      type: "event",
      eventId: nextId,
    },
    parameters: previous,
    preconditions: {
      eventExists: true,
    },
    metadata: {
      source: "undo",
      label: "Restore pitch",
    },
  };

  return success(next, inverse);
}

function setAccidental(
  score: Score,
  command: SetAccidentalCommand,
): MutationResult {
  if (
    command.parameters.alter !== undefined &&
    !Number.isFinite(command.parameters.alter)
  ) {
    return failure(
      "invalid-parameters",
      "SetAccidental alter must be finite or omitted.",
    );
  }

  const locationResult = requirePitchedEvent(
    score,
    command.target.eventId,
    command.preconditions,
  );

  if (!locationResult.ok) {
    return locationResult;
  }

  const location = locationResult.location;
  const previousAlter = location.item.alter;
  const changed = cloneNote(location.item);

  changed.alter = command.parameters.alter;

  const next = replaceItem(
    score,
    location.partIndex,
    location.measureIndex,
    location.itemIndex,
    changed,
  );
  const nextId = requiredEventIdAtLocation(next, location);

  const inverse: SetAccidentalCommand = {
    type: "SetAccidental",
    target: {
      type: "event",
      eventId: nextId,
    },
    parameters: {
      alter: previousAlter,
    },
    preconditions: {
      eventExists: true,
    },
    metadata: {
      source: "undo",
      label: "Restore accidental",
    },
  };

  return success(next, inverse);
}

function setDuration(
  score: Score,
  command: SetDurationCommand,
): MutationResult {
  const duration = command.parameters.duration;

  if (!Number.isFinite(duration) || duration <= 0) {
    return failure(
      "invalid-parameters",
      "SetDuration duration must be a positive finite number.",
    );
  }

  const location = resolveEvent(score, command.target.eventId);

  if (location === undefined) {
    return failure(
      "target-not-found",
      `Event "${command.target.eventId}" was not found.`,
    );
  }

  const preconditionError = checkEventPreconditions(
    command.preconditions,
    location,
  );

  if (preconditionError !== undefined) {
    return {
      ok: false,
      error: preconditionError,
    };
  }

  if (
    location.item.grace ||
    location.item.duration === undefined
  ) {
    return failure(
      "precondition-failed",
      "SetDuration cannot change a grace event or an event without duration.",
    );
  }

  const oldDuration = location.item.duration;
  const difference = duration - oldDuration;

  if (difference === 0) {
    const inverse: SetDurationCommand = {
      ...command,
      metadata: {
        source: "undo",
        label: "Restore duration",
      },
    };

    return success(score, inverse);
  }

  const compensationId = command.parameters.compensationEventId;

  if (compensationId === undefined) {
    return failure(
      "compensation-required",
      "Changing duration requires an adjacent rest in the same voice.",
    );
  }

  const compensation = resolveEvent(score, compensationId);

  if (compensation === undefined) {
    return failure(
      "target-not-found",
      `Compensation event "${compensationId}" was not found.`,
    );
  }

  const compensationError = validateCompensation(
    location,
    compensation,
    difference,
  );

  if (compensationError !== undefined) {
    return {
      ok: false,
      error: compensationError,
    };
  }

  const compensationDuration =
    (compensation.item.duration as number) - difference;

  if (compensationDuration <= 0) {
    return failure(
      "invalid-compensation",
      "Compensation would make the adjacent rest duration non-positive.",
    );
  }

  let next = cloneScore(score);
  const changedEvent = cloneNote(location.item);
  const changedRest = cloneNote(compensation.item);

  changedEvent.duration = duration;
  changedRest.duration = compensationDuration;

  next.parts[location.partIndex]
    .measures[location.measureIndex]
    .items[location.itemIndex] = changedEvent;

  next.parts[compensation.partIndex]
    .measures[compensation.measureIndex]
    .items[compensation.itemIndex] = changedRest;

  const nextEventId = requiredEventIdAtLocation(next, location);
  const nextCompensationId = requiredEventIdAtLocation(
    next,
    compensation,
  );

  const inverse: SetDurationCommand = {
    type: "SetDuration",
    target: {
      type: "event",
      eventId: nextEventId,
    },
    parameters: {
      duration: oldDuration,
      compensationEventId: nextCompensationId,
    },
    preconditions: {
      eventExists: true,
      expectedDuration: duration,
    },
    metadata: {
      source: "undo",
      label: "Restore duration",
    },
  };

  return success(next, inverse);
}

const STEP_SEMITONES: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const SHARP_SPELLING: Array<{ step: string; alter: number }> = [
  { step: "C", alter: 0 },
  { step: "C", alter: 1 },
  { step: "D", alter: 0 },
  { step: "D", alter: 1 },
  { step: "E", alter: 0 },
  { step: "F", alter: 0 },
  { step: "F", alter: 1 },
  { step: "G", alter: 0 },
  { step: "G", alter: 1 },
  { step: "A", alter: 0 },
  { step: "A", alter: 1 },
  { step: "B", alter: 0 },
];

function transposePitch(
  step: string,
  alter: number | undefined,
  octave: number,
  semitones: number,
): { step: string; alter: number | undefined; octave: number } {
  const midi =
    (octave + 1) * 12 +
    (STEP_SEMITONES[step] ?? 0) +
    (alter ?? 0) +
    semitones;
  const newOctave = Math.floor(midi / 12) - 1;
  const pitchClass = ((midi % 12) + 12) % 12;
  const spelling = SHARP_SPELLING[pitchClass];
  return {
    step: spelling.step,
    alter: spelling.alter === 0 ? undefined : spelling.alter,
    octave: newOctave,
  };
}

function insertMeasure(
  score: Score,
  command: InsertMeasureCommand,
): MutationResult {
  if (
    typeof command.parameters.measureNumber !== "string" ||
    command.parameters.measureNumber.length === 0
  ) {
    return failure(
      "invalid-parameters",
      "InsertMeasure requires a non-empty measureNumber.",
    );
  }

  const position = command.parameters.position ?? "after";

  if (position !== "after" && position !== "before") {
    return failure(
      "invalid-parameters",
      "InsertMeasure position must be \"after\" or \"before\".",
    );
  }

  const location = findMeasure(score, command.target);

  if (location === undefined) {
    return failure(
      "target-not-found",
      `Measure "${command.target.measureNumber}" in part "${command.target.partId}" was not found.`,
    );
  }

  const targetNum = Number(command.target.measureNumber);

  if (!Number.isInteger(targetNum)) {
    return failure(
      "invalid-parameters",
      `Target measure number "${command.target.measureNumber}" must be an integer string.`,
    );
  }

  // Measure numbers are consecutive integers, so inserting a measure
  // renumbers the measures after the insertion point. After the target,
  // the new measure is targetNum + 1; before the target, it takes the
  // target's number and pushes the target (and everything after it) up.
  const newNum = position === "after" ? targetNum + 1 : targetNum;

  if (command.parameters.measureNumber !== String(newNum)) {
    return failure(
      "invalid-parameters",
      `InsertMeasure ${position} measure "${command.target.measureNumber}" creates measure "${newNum}".`,
    );
  }

  let inserted: Measure;

  if (command.parameters.measure !== undefined) {
    inserted = {
      number: String(newNum),
      items: command.parameters.measure.items.map(cloneItem),
    };
  } else {
    const restDuration = command.parameters.restDuration;

    if (
      restDuration === undefined ||
      !Number.isFinite(restDuration) ||
      restDuration <= 0
    ) {
      return failure(
        "invalid-parameters",
        "InsertMeasure requires a positive finite restDuration when no measure is provided.",
      );
    }

    inserted = {
      number: String(newNum),
      items: [
        {
          kind: "note",
          rest: true,
          duration: restDuration,
          type: "whole",
          voice: 1,
          staff: 1,
          chord: false,
          grace: false,
        },
      ],
    };
  }

  const next = cloneScore(score);
  const part = next.parts[location.partIndex];

  for (const measure of part.measures) {
    const num = Number(measure.number);

    if (
      Number.isInteger(num) &&
      (position === "after" ? num > targetNum : num >= targetNum)
    ) {
      measure.number = String(num + 1);
    }
  }

  const insertIndex =
    position === "before"
      ? location.measureIndex
      : location.measureIndex + 1;

  part.measures.splice(insertIndex, 0, inserted);

  const inverse: DeleteMeasureCommand = {
    type: "DeleteMeasure",
    target: {
      type: "measure",
      partId: command.target.partId,
      measureNumber: String(newNum),
    },
    parameters: {},
    preconditions: {},
    metadata: {
      source: "undo",
      label: "Remove inserted measure",
    },
  };

  return success(next, inverse);
}

function deleteMeasure(
  score: Score,
  command: DeleteMeasureCommand,
): MutationResult {
  const location = findMeasure(score, command.target);

  if (location === undefined) {
    return failure(
      "target-not-found",
      `Measure "${command.target.measureNumber}" in part "${command.target.partId}" was not found.`,
    );
  }

  if (location.part.measures.length <= 1) {
    return failure(
      "precondition-failed",
      "Cannot delete the only measure in a part.",
    );
  }

  const targetNum = Number(command.target.measureNumber);

  if (!Number.isInteger(targetNum)) {
    return failure(
      "invalid-parameters",
      `Target measure number "${command.target.measureNumber}" must be an integer string.`,
    );
  }

  const deleted = location.measure;
  const previousNumber =
    location.measureIndex > 0
      ? location.part.measures[location.measureIndex - 1].number
      : undefined;

  const next = cloneScore(score);
  const part = next.parts[location.partIndex];

  part.measures.splice(location.measureIndex, 1);

  // Close the gap: measures after the deleted one shift down by one.
  for (const measure of part.measures) {
    const num = Number(measure.number);

    if (Number.isInteger(num) && num > targetNum) {
      measure.number = String(num - 1);
    }
  }

  const restoredMeasure: Measure = {
    number: String(targetNum),
    items: deleted.items.map(cloneItem),
  };

  let inverse: InsertMeasureCommand;

  if (previousNumber !== undefined) {
    inverse = {
      type: "InsertMeasure",
      target: {
        type: "measure",
        partId: command.target.partId,
        measureNumber: previousNumber,
      },
      parameters: {
        measureNumber: String(targetNum),
        measure: restoredMeasure,
      },
      preconditions: {},
      metadata: {
        source: "undo",
        label: "Restore deleted measure",
      },
    };
  } else {
    // The deleted measure was first. After renumbering, the measure that
    // followed it now carries the deleted number, so the inverse inserts
    // before that measure with the deleted number.
    inverse = {
      type: "InsertMeasure",
      target: {
        type: "measure",
        partId: command.target.partId,
        measureNumber: String(targetNum),
      },
      parameters: {
        measureNumber: String(targetNum),
        position: "before",
        measure: restoredMeasure,
      },
      preconditions: {},
      metadata: {
        source: "undo",
        label: "Restore deleted measure",
      },
    };
  }

  return success(next, inverse);
}

function moveToVoice(
  score: Score,
  command: MoveToVoiceCommand,
): MutationResult {
  if (
    !Number.isInteger(command.parameters.voice) ||
    command.parameters.voice <= 0
  ) {
    return failure(
      "invalid-parameters",
      "MoveToVoice requires a positive integer voice.",
    );
  }

  if (
    command.parameters.staff !== undefined &&
    (
      !Number.isInteger(command.parameters.staff) ||
      command.parameters.staff <= 0
    )
  ) {
    return failure(
      "invalid-parameters",
      "MoveToVoice staff must be a positive integer.",
    );
  }

  const location = resolveEvent(score, command.target.eventId);

  if (location === undefined) {
    return failure(
      "target-not-found",
      `Event "${command.target.eventId}" was not found.`,
    );
  }

  const preconditionError = checkEventPreconditions(
    command.preconditions,
    location,
  );

  if (preconditionError !== undefined) {
    return {
      ok: false,
      error: preconditionError,
    };
  }

  if (location.item.chord) {
    return failure(
      "precondition-failed",
      "MoveToVoice cannot move a chord member note on its own.",
    );
  }

  const previousVoice = location.item.voice;
  const previousStaff = location.item.staff;
  const changed = cloneNote(location.item);

  changed.voice = command.parameters.voice;

  if (command.parameters.staff !== undefined) {
    changed.staff = command.parameters.staff;
  }

  const next = replaceItem(
    score,
    location.partIndex,
    location.measureIndex,
    location.itemIndex,
    changed,
  );
  const nextId = requiredEventIdAtLocation(next, location);

  const inverse: MoveToVoiceCommand = {
    type: "MoveToVoice",
    target: {
      type: "event",
      eventId: nextId,
    },
    parameters: {
      voice: previousVoice,
      staff: previousStaff,
    },
    preconditions: {
      eventExists: true,
    },
    metadata: {
      source: "undo",
      label: "Restore voice",
    },
  };

  return success(next, inverse);
}

function transposeRange(
  score: Score,
  command: TransposeRangeCommand,
): MutationResult {
  if (!Number.isInteger(command.parameters.semitones)) {
    return failure(
      "invalid-parameters",
      "TransposeRange requires an integer semitones.",
    );
  }

  if (command.parameters.semitones === 0) {
    return failure(
      "invalid-parameters",
      "TransposeRange semitones must not be zero.",
    );
  }

  const partIndex = score.parts.findIndex(
    (part) => part.id === command.target.partId,
  );

  if (partIndex < 0) {
    return failure(
      "target-not-found",
      `Part "${command.target.partId}" was not found.`,
    );
  }

  const part = score.parts[partIndex];
  const startIndex = part.measures.findIndex(
    (measure) => measure.number === command.target.startMeasureNumber,
  );
  const endIndex = part.measures.findIndex(
    (measure) => measure.number === command.target.endMeasureNumber,
  );

  if (startIndex < 0 || endIndex < 0 || startIndex > endIndex) {
    return failure(
      "target-not-found",
      `Measure range "${command.target.startMeasureNumber}" to "${command.target.endMeasureNumber}" was not found.`,
    );
  }

  const events = enumerateEvents(score).filter(
    (event) =>
      event.partIndex === partIndex &&
      event.measureIndex >= startIndex &&
      event.measureIndex <= endIndex &&
      event.idParts.staff === command.target.staff &&
      event.idParts.voice === command.target.voice &&
      !event.item.rest &&
      event.item.step !== undefined &&
      event.item.octave !== undefined,
  );

  if (events.length === 0) {
    return failure(
      "target-not-found",
      "No pitched notes found in the range.",
    );
  }

  const next = cloneScore(score);

  for (const event of events) {
    const item =
      next.parts[event.partIndex]
        .measures[event.measureIndex]
        .items[event.itemIndex];

    if (
      item.kind !== "note" ||
      item.rest ||
      item.step === undefined ||
      item.octave === undefined
    ) {
      continue;
    }

    const transposed = transposePitch(
      item.step,
      item.alter,
      item.octave,
      command.parameters.semitones,
    );

    item.step = transposed.step;
    item.alter = transposed.alter;
    item.octave = transposed.octave;
  }

  const inverse: TransposeRangeCommand = {
    type: "TransposeRange",
    target: command.target,
    parameters: {
      semitones: -command.parameters.semitones,
    },
    preconditions: {},
    metadata: {
      source: "undo",
      label: "Transpose back",
    },
  };

  return success(next, inverse);
}

/*
 * Apply a RestoreEvent's beam repairs: each repair replaces one beam
 * partner with its original item (the state before the forward
 * DeleteEvent stripped or converted it). Returns the reverse repairs
 * — the partner's state before this restore — so redo restores the
 * stripped state again. Resolved by event id, so measure renumbering
 * and item shifts between delete and undo do not matter.
 */
function applyRestoreRepairs(
  score: Score,
  repairs: RestoreEventRepair[] | undefined,
):
  | {
      ok: true;
      score: Score;
      reverseRepairs: RestoreEventRepair[];
    }
  | MutationFailure {
  let next = score;
  const reverseRepairs: RestoreEventRepair[] = [];
  for (const repair of repairs ?? []) {
    const target = resolveEvent(next, repair.eventId);
    if (target === undefined) {
      return failure(
        "target-not-found",
        `Restore repair event "${repair.eventId}" was not found.`,
      );
    }
    reverseRepairs.push({
      eventId: repair.eventId,
      event: cloneItem(target.item),
    });
    next = replaceItem(
      next,
      target.partIndex,
      target.measureIndex,
      target.itemIndex,
      cloneItem(repair.event),
    );
  }
  return { ok: true, score: next, reverseRepairs };
}

function restoreEvent(
  score: Score,
  command: RestoreEventCommand,
): MutationResult {
  const parameters = command.parameters;
  const measureLocation = findMeasure(score, {
    partId: parameters.partId,
    measureNumber: parameters.measureNumber,
  });

  if (measureLocation === undefined) {
    return failure(
      "target-not-found",
      `Restore target measure "${parameters.measureNumber}" in part "${parameters.partId}" was not found.`,
    );
  }

  if (
    !Number.isInteger(parameters.itemIndex) ||
    parameters.itemIndex < 0 ||
    parameters.itemIndex > measureLocation.measure.items.length
  ) {
    return failure(
      "invalid-parameters",
      "RestoreEvent itemIndex is outside the target measure.",
    );
  }

  if (parameters.replaceEventId !== undefined) {
    const replacement = resolveEvent(
      score,
      parameters.replaceEventId,
    );

    if (replacement === undefined) {
      return failure(
        "target-not-found",
        `Restore replacement event "${parameters.replaceEventId}" was not found.`,
      );
    }

    if (
      replacement.partIndex !== measureLocation.partIndex ||
      replacement.measureIndex !== measureLocation.measureIndex
    ) {
      return failure(
        "invalid-target",
        "Restore replacement event is not in the requested measure.",
      );
    }

    const restoredBase = replaceItem(
      score,
      replacement.partIndex,
      replacement.measureIndex,
      replacement.itemIndex,
      cloneItem(parameters.event),
    );
    const repaired = applyRestoreRepairs(
      restoredBase,
      parameters.repairs,
    );
    if (!repaired.ok) {
      return repaired;
    }
    const next = repaired.score;
    const reverseRepairs = repaired.reverseRepairs;
    const restoredId = eventIdAtItemIndex(
      next,
      replacement.partIndex,
      replacement.measureIndex,
      replacement.itemIndex,
    );

    return success(next, {
      type: "RestoreEvent",
      target: command.target,
      parameters: {
        partId: parameters.partId,
        measureNumber: parameters.measureNumber,
        itemIndex: replacement.itemIndex,
        event: cloneItem(replacement.item),
        replaceEventId: restoredId,
        repairs: reverseRepairs.length > 0 ? reverseRepairs : undefined,
      },
      preconditions: {},
      metadata: {
        source: "redo",
        label: "Reverse RestoreEvent",
      },
      internal: true,
    });
  }

  if (parameters.repairs !== undefined && parameters.repairs.length > 0) {
    return failure(
      "invalid-parameters",
      "RestoreEvent repairs require a replacement event to restore into.",
    );
  }

  const next = insertItem(
    score,
    measureLocation.partIndex,
    measureLocation.measureIndex,
    parameters.itemIndex,
    cloneItem(parameters.event),
  );
  const restoredId = eventIdAtItemIndex(
    next,
    measureLocation.partIndex,
    measureLocation.measureIndex,
    parameters.itemIndex,
  );

  if (restoredId === undefined) {
    return failure(
      "invalid-target",
      "RestoreEvent restored an item that has no event id.",
    );
  }

  const inverse: DeleteEventCommand = {
    type: "DeleteEvent",
    target: {
      type: "event",
      eventId: restoredId,
    },
    parameters: {
      fillWithRest: false,
    },
    preconditions: {
      eventExists: true,
    },
    metadata: {
      source: "redo",
      label: "Reverse RestoreEvent",
    },
  };

  return success(next, inverse);
}

function validateEnvelope(
  envelope: EditorCommandEnvelope,
  revision: number,
  skipRevisionCheck: boolean,
): CommandError | undefined {
  if (
    !isRecord(envelope) ||
    !isNonEmptyString(envelope.id)
  ) {
    return {
      code: "invalid-envelope",
      message: "Command envelope id must be a non-empty string.",
    };
  }

  if (
    !Number.isInteger(envelope.baseRevision) ||
    envelope.baseRevision < 0
  ) {
    return {
      code: "invalid-envelope",
      message:
        "Command envelope baseRevision must be a non-negative integer.",
      commandId: envelope.id,
    };
  }

  if (
    !skipRevisionCheck &&
    envelope.baseRevision !== revision
  ) {
    return {
      code: "revision-conflict",
      message:
        `Command base revision ${envelope.baseRevision} does not match current revision ${revision}.`,
      commandId: envelope.id,
    };
  }

  if (!isRecord(envelope.command)) {
    return {
      code: "invalid-envelope",
      message: "Command envelope command must be an object.",
      commandId: envelope.id,
    };
  }

  return undefined;
}

function validateCommandShape(
  command: Command,
): CommandError | undefined {
  if (
    !isRecord(command) ||
    !isNonEmptyString(command.type) ||
    !isRecord(command.target) ||
    !isRecord(command.parameters) ||
    !isRecord(command.preconditions) ||
    !isRecord(command.metadata)
  ) {
    return {
      code: "invalid-command",
      message:
        "A command requires type, target, parameters, preconditions, and metadata.",
    };
  }

  const supported = new Set<string>([
    "InsertNote",
    "DeleteEvent",
    "SetPitch",
    "SetDuration",
    "SetAccidental",
    "InsertMeasure",
    "DeleteMeasure",
    "MoveToVoice",
    "TransposeRange",
    "RestoreEvent",
  ]);

  if (!supported.has(command.type)) {
    return {
      code: "invalid-command",
      message: `Unsupported command type "${command.type}".`,
    };
  }

  if (
    command.type === "RestoreEvent" &&
    command.internal !== true
  ) {
    return {
      code: "invalid-command",
      message: "RestoreEvent must be marked internal.",
    };
  }

  if (
    command.type !== "RestoreEvent" &&
    command.internal === true
  ) {
    return {
      code: "invalid-command",
      message: "Public commands cannot be marked internal.",
    };
  }

  return undefined;
}

function checkCommandRevisionPrecondition(
  command: Command,
  revision: number,
): CommandError | undefined {
  const expected = command.preconditions.expectedRevision;

  if (
    expected !== undefined &&
    expected !== revision
  ) {
    return {
      code: "precondition-failed",
      message:
        `Expected revision ${expected}, but current revision is ${revision}.`,
    };
  }

  return undefined;
}

function checkEventPreconditions(
  preconditions: CommandPreconditions,
  location: EventLocation,
): CommandError | undefined {
  if (
    preconditions.eventExists === false
  ) {
    return {
      code: "precondition-failed",
      message: "The command requires the target event not to exist.",
    };
  }

  const parts = location.idParts;
  const kind = noteKind(location.item);

  if (
    preconditions.eventKind !== undefined &&
    preconditions.eventKind !== kind
  ) {
    return preconditionMismatch(
      "event kind",
      preconditions.eventKind,
      kind,
    );
  }

  if (
    preconditions.expectedPartId !== undefined &&
    preconditions.expectedPartId !== parts.partId
  ) {
    return preconditionMismatch(
      "part id",
      preconditions.expectedPartId,
      parts.partId,
    );
  }

  if (
    preconditions.expectedMeasureNumber !== undefined &&
    preconditions.expectedMeasureNumber !== parts.measureNumber
  ) {
    return preconditionMismatch(
      "measure number",
      preconditions.expectedMeasureNumber,
      parts.measureNumber,
    );
  }

  if (
    preconditions.expectedStaff !== undefined &&
    preconditions.expectedStaff !== parts.staff
  ) {
    return preconditionMismatch(
      "staff",
      preconditions.expectedStaff,
      parts.staff,
    );
  }

  if (
    preconditions.expectedVoice !== undefined &&
    preconditions.expectedVoice !== parts.voice
  ) {
    return preconditionMismatch(
      "voice",
      preconditions.expectedVoice,
      parts.voice,
    );
  }

  if (
    preconditions.expectedOnset !== undefined &&
    preconditions.expectedOnset !== parts.onset
  ) {
    return preconditionMismatch(
      "onset",
      preconditions.expectedOnset,
      parts.onset,
    );
  }

  if (
    preconditions.expectedDuration !== undefined &&
    preconditions.expectedDuration !== location.item.duration
  ) {
    return preconditionMismatch(
      "duration",
      preconditions.expectedDuration,
      location.item.duration,
    );
  }

  const pitch = preconditions.expectedPitch;

  if (
    pitch !== undefined &&
    (
      pitch.step !== location.item.step ||
      pitch.octave !== location.item.octave ||
      pitch.alter !== location.item.alter
    )
  ) {
    return {
      code: "precondition-failed",
      message: "The target event pitch does not match the expected pitch.",
    };
  }

  return undefined;
}

function validateCompensation(
  target: EventLocation,
  compensation: EventLocation,
  difference: number,
): CommandError | undefined {
  if (
    target.partIndex !== compensation.partIndex ||
    target.measureIndex !== compensation.measureIndex
  ) {
    return {
      code: "invalid-compensation",
      message:
        "The compensation rest must be in the same measure as the target event.",
    };
  }

  if (
    target.item.staff !== compensation.item.staff ||
    target.item.voice !== compensation.item.voice
  ) {
    return {
      code: "invalid-compensation",
      message:
        "The compensation rest must use the target event's staff and voice.",
    };
  }

  if (
    !compensation.item.rest ||
    compensation.item.chord ||
    compensation.item.grace ||
    compensation.item.duration === undefined
  ) {
    return {
      code: "invalid-compensation",
      message:
        "The compensation event must be a duration-bearing non-chord rest.",
    };
  }

  if (
    Math.abs(target.itemIndex - compensation.itemIndex) !== 1
  ) {
    return {
      code: "invalid-compensation",
      message:
        "The compensation rest must be adjacent to the target event.",
    };
  }

  if (compensation.item.duration - difference <= 0) {
    return {
      code: "invalid-compensation",
      message:
        "The compensation rest does not have enough duration.",
    };
  }

  return undefined;
}

function requirePitchedEvent(
  score: Score,
  eventId: string,
  preconditions: CommandPreconditions,
):
  | {
      ok: true;
      location: EventLocation;
    }
  | MutationFailure {
  const location = resolveEvent(score, eventId);

  if (location === undefined) {
    return {
      ok: false,
      error: {
        code: "target-not-found",
        message: `Event "${eventId}" was not found.`,
      },
    };
  }

  const preconditionError = checkEventPreconditions(
    preconditions,
    location,
  );

  if (preconditionError !== undefined) {
    return {
      ok: false,
      error: preconditionError,
    };
  }

  if (
    location.item.rest ||
    location.item.step === undefined ||
    location.item.octave === undefined
  ) {
    return {
      ok: false,
      error: {
        code: "precondition-failed",
        message: "The target event must be a pitched note.",
      },
    };
  }

  return {
    ok: true,
    location,
  };
}

function enumerateEvents(score: Score): EventLocation[] {
  const locations: EventLocation[] = [];

  score.parts.forEach((part, partIndex) => {
    part.measures.forEach((measure, measureIndex) => {
      let cursor = 0;
      let previousNonChordOnset: number | undefined;
      const ordinals = new Map<string, number>();

      measure.items.forEach((item, itemIndex) => {
        if (item.kind === "backup") {
          cursor -= item.duration;
          previousNonChordOnset = undefined;
          return;
        }

        if (item.kind === "raw") {
          const forward = parseForwardDuration(item.xml);

          if (forward !== undefined && Number.isFinite(forward)) {
            cursor += forward;
          }

          previousNonChordOnset = undefined;
          return;
        }

        const onset =
          item.chord && previousNonChordOnset !== undefined
            ? previousNonChordOnset
            : cursor;
        const ordinalKey = [
          item.staff,
          item.voice,
          canonicalNumber(onset),
        ].join("/");
        const ordinal = ordinals.get(ordinalKey) ?? 0;

        ordinals.set(ordinalKey, ordinal + 1);

        const idParts: StableItemIdParts = {
          partId: part.id,
          measureNumber: measure.number,
          staff: item.staff,
          voice: item.voice,
          onset,
          ordinal,
        };

        locations.push({
          eventId: stableItemId(idParts),
          idParts,
          partIndex,
          measureIndex,
          itemIndex,
          item,
        });

        if (!item.chord) {
          previousNonChordOnset = onset;

          if (
            !item.grace &&
            item.duration !== undefined &&
            Number.isFinite(item.duration)
          ) {
            cursor += item.duration;
          }
        }
      });
    });
  });

  return locations;
}

function determineInsertionIndex(
  score: Score,
  location: MeasureLocation,
  target: MeasureInsertionTarget,
  requestedIndex: number | undefined,
): number | undefined {
  if (requestedIndex !== undefined) {
    if (
      !Number.isInteger(requestedIndex) ||
      requestedIndex < 0 ||
      requestedIndex > location.measure.items.length
    ) {
      return undefined;
    }

    return requestedIndex;
  }

  const events = enumerateEvents(score).filter(
    (event) =>
      event.partIndex === location.partIndex &&
      event.measureIndex === location.measureIndex,
  );

  const event = events.find(
    (candidate) =>
      candidate.idParts.staff === target.staff &&
      candidate.idParts.voice === target.voice &&
      candidate.idParts.onset === target.onset,
  );

  if (event !== undefined) {
    return event.itemIndex;
  }

  if (target.onset === voiceEndOnset(
    location.measure,
    target.staff,
    target.voice,
  )) {
    return location.measure.items.length;
  }

  return undefined;
}

function voiceEndOnset(
  measure: Measure,
  staff: number,
  voice: number,
): number {
  let total = 0;

  for (const item of measure.items) {
    if (
      item.kind === "note" &&
      item.staff === staff &&
      item.voice === voice &&
      !item.chord &&
      !item.grace
    ) {
      total += item.duration ?? 0;
    }
  }

  return total;
}

function findMeasure(
  score: Score,
  target: {
    partId: string;
    measureNumber: string;
  },
): MeasureLocation | undefined {
  const partIndex = score.parts.findIndex(
    (part) => part.id === target.partId,
  );

  if (partIndex < 0) {
    return undefined;
  }

  const measureIndex = score.parts[partIndex].measures.findIndex(
    (measure) => measure.number === target.measureNumber,
  );

  if (measureIndex < 0) {
    return undefined;
  }

  return {
    partIndex,
    measureIndex,
    part: score.parts[partIndex],
    measure: score.parts[partIndex].measures[measureIndex],
  };
}

function restoreCommand(
  location: EventLocation,
  event: Item,
  replaceEventId: string | undefined,
  label: string,
  repairs?: RestoreEventRepair[],
): RestoreEventCommand {
  return {
    type: "RestoreEvent",
    target: {
      type: "event",
      eventId: replaceEventId ?? location.eventId,
    },
    parameters: {
      partId: location.idParts.partId,
      measureNumber: location.idParts.measureNumber,
      itemIndex: location.itemIndex,
      event: cloneItem(event),
      replaceEventId,
      repairs,
    },
    preconditions: {},
    metadata: {
      source: "undo",
      label,
    },
    internal: true,
  };
}

function makeReplacementRest(note: Note): Note {
  return {
    kind: "note",
    rest: true,
    duration: note.duration,
    type: note.type,
    voice: note.voice,
    staff: note.staff,
    chord: false,
    grace: false,
    dots: note.dots,
  };
}

function validateInsertableNote(
  note: Note,
): string | undefined {
  if (!isRecord(note) || note.kind !== "note") {
    return "InsertNote parameters.note must be a Note.";
  }

  if (
    !Number.isInteger(note.staff) ||
    note.staff <= 0 ||
    !Number.isInteger(note.voice) ||
    note.voice <= 0
  ) {
    return "Inserted note staff and voice must be positive integers.";
  }

  if (
    !note.grace &&
    (
      note.duration === undefined ||
      !Number.isFinite(note.duration) ||
      note.duration <= 0
    )
  ) {
    return "A non-grace inserted note requires a positive finite duration.";
  }

  if (
    !note.rest &&
    (
      note.step === undefined ||
      !/^[A-G]$/.test(note.step) ||
      !Number.isInteger(note.octave)
    )
  ) {
    return "A pitched inserted note requires step A through G and an integer octave.";
  }

  return undefined;
}

function replaceItem(
  score: Score,
  partIndex: number,
  measureIndex: number,
  itemIndex: number,
  item: Item,
): Score {
  const next = cloneScore(score);

  next.parts[partIndex]
    .measures[measureIndex]
    .items[itemIndex] = cloneItem(item);

  return next;
}

function insertItem(
  score: Score,
  partIndex: number,
  measureIndex: number,
  itemIndex: number,
  item: Item,
): Score {
  const next = cloneScore(score);

  next.parts[partIndex]
    .measures[measureIndex]
    .items.splice(itemIndex, 0, cloneItem(item));

  return next;
}

function removeItem(
  score: Score,
  partIndex: number,
  measureIndex: number,
  itemIndex: number,
): Score {
  const next = cloneScore(score);

  next.parts[partIndex]
    .measures[measureIndex]
    .items.splice(itemIndex, 1);

  return next;
}

function cloneScore(score: Score): Score {
  return {
    title: score.title,
    movementTitle: score.movementTitle,
    composer: score.composer,
    parts: score.parts.map((part) => ({
      id: part.id,
      name: part.name,
      measures: part.measures.map((measure) => ({
        ...measure,
        items: measure.items.map(cloneItem),
      })),
    })),
  };
}

function cloneItem(item: Item): Item {
  if (item.kind === "note") {
    return cloneNote(item);
  }

  return {
    ...item,
  };
}

function cloneNote(note: Note): Note {
  return {
    ...note,
    ties: note.ties?.map((tie) => ({ ...tie })),
    slurs: note.slurs?.map((slur) => ({ ...slur })),
    beams: note.beams?.map((beam) => ({ ...beam })),
  };
}

function eventIdAtItemIndex(
  score: Score,
  partIndex: number,
  measureIndex: number,
  itemIndex: number,
): string | undefined {
  return enumerateEvents(score).find(
    (location) =>
      location.partIndex === partIndex &&
      location.measureIndex === measureIndex &&
      location.itemIndex === itemIndex,
  )?.eventId;
}

function requiredEventIdAtLocation(
  score: Score,
  location: EventLocation,
): string {
  const eventId = eventIdAtItemIndex(
    score,
    location.partIndex,
    location.measureIndex,
    location.itemIndex,
  );

  if (eventId === undefined) {
    throw new Error(
      "Invariant violation: note location has no stable event id.",
    );
  }

  return eventId;
}

function stableItemId(parts: StableItemIdParts): string {
  return [
    encodeURIComponent(parts.partId),
    encodeURIComponent(parts.measureNumber),
    `s${parts.staff}`,
    `v${parts.voice}`,
    `o${canonicalNumber(parts.onset)}`,
    parts.ordinal,
  ].join(":");
}

function noteKind(note: Note): DocumentItemKind {
  if (note.grace) {
    return "grace";
  }

  if (note.rest) {
    return "rest";
  }

  if (note.chord) {
    return "chord";
  }

  return "note";
}

function canonicalNumber(value: number): string {
  return Object.is(value, -0) ? "0" : String(value);
}

function parseForwardDuration(xml: string): number | undefined {
  const document = new DOMParser().parseFromString(
    xml,
    "application/xml",
  );

  if (
    document.getElementsByTagName("parsererror").length > 0 ||
    document.documentElement.tagName !== "forward"
  ) {
    return undefined;
  }

  const duration = Array.from(
    document.documentElement.children,
  ).find((element) => element.tagName === "duration");

  return duration === undefined
    ? Number.NaN
    : Number(duration.textContent?.trim() ?? "");
}

function rebaseEnvelopes(
  envelopes: EditorCommandEnvelope[],
  revision: number,
  source: "undo" | "redo",
): EditorCommandEnvelope[] {
  return envelopes.map((envelope, index) => ({
    ...envelope,
    id: `${source}:${revision}:${index}:${envelope.id}`,
    baseRevision: revision + index,
    command: {
      ...envelope.command,
      metadata: {
        ...envelope.command.metadata,
        source,
      },
    } as Command,
  }));
}

function makeEnvelope(
  id: string,
  baseRevision: number,
  command: Command,
  selection?: Selection,
): EditorCommandEnvelope {
  const envelope: EditorCommandEnvelope = {
    id,
    baseRevision,
    command,
  };

  if (selection !== undefined) {
    envelope.selection = selection;
  }

  return envelope;
}

function inverseId(id: string): string {
  return `${id}:inverse`;
}

function pushLimited<T>(
  entries: readonly T[],
  value: T,
): T[] {
  const next = [...entries, value];

  return next.length <= MAX_HISTORY_SIZE
    ? next
    : next.slice(next.length - MAX_HISTORY_SIZE);
}

function preconditionMismatch(
  field: string,
  expected: unknown,
  actual: unknown,
): CommandError {
  return {
    code: "precondition-failed",
    message:
      `Expected ${field} ${String(expected)}, but found ${String(actual)}.`,
  };
}

function success(
  score: Score,
  inverseCommand: Command,
): MutationSuccess {
  return {
    ok: true,
    value: {
      score,
      inverseCommand,
    },
  };
}

function failure(
  code: CommandError["code"],
  message: string,
): MutationFailure {
  return {
    ok: false,
    error: {
      code,
      message,
    },
  };
}

function transactionFailure(
  score: Score,
  revision: number,
  code: CommandError["code"],
  message: string,
): ApplyTransactionFailure {
  return {
    ok: false,
    score,
    revision,
    error: {
      code,
      message,
    },
  };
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

function isNonEmptyString(
  value: unknown,
): value is string {
  return typeof value === "string" && value.length > 0;
}

function commandSchema(type: CommandType) {
  return {
    type: "object",
    additionalProperties: false,
    required: [
      "type",
      "target",
      "parameters",
      "preconditions",
      "metadata",
    ],
    properties: {
      type: {
        const: type,
      },
      target: {
        type: "object",
      },
      parameters: {
        type: "object",
      },
      preconditions: {
        type: "object",
      },
      metadata: {
        type: "object",
      },
      internal: {
        const: false,
      },
    },
  } as const;
}
