import {
  parseMusicXML,
  serializeMusicXML,
  type Item,
  type Note,
  type Score,
} from "./musicxml.ts";
import {
  applyTransaction as executeTransaction,
  commitTransaction,
  createHistoryState,
  listEventIds,
  redo as executeRedo,
  undo as executeUndo,
  type EditorCommandEnvelope,
  type HistoryOperationResult,
  type HistoryState,
  type Transaction,
} from "./commands.ts";
import type {
  BackupIdParts,
  DocumentItemId,
  DocumentItemKind,
  StableItemIdParts,
} from "./selection.ts";
import {
  validateScore,
  type Violation,
} from "./validate.ts";

export interface DocumentItemLocation {
  id: DocumentItemId;
  idParts: StableItemIdParts;
  partIndex: number;
  measureIndex: number;
  itemIndex: number;
  onset: number;
  item: Note;
}

export interface BackupLocation {
  id: DocumentItemId;
  idParts: BackupIdParts;
  partIndex: number;
  measureIndex: number;
  itemIndex: number;
  item: Extract<Item, { kind: "backup" }>;
}

export interface DocumentMeasureLocation {
  partId: string;
  measureNumber: string;
  partIndex: number;
  measureIndex: number;
}

export interface IdSidecarItem {
  id: DocumentItemId;
  partId: string;
  measureNumber: string;
  staff: number;
  voice: number;
  onset: number;
  ordinal: number;
  itemOrdinal: number;
}

export interface IdSidecarBackup {
  id: DocumentItemId;
  partId: string;
  measureNumber: string;
  itemOrdinal: number;
}

export interface IdSidecar {
  version: 1;
  items: IdSidecarItem[];
  backups: IdSidecarBackup[];
}

export interface DocumentBundle {
  xml: string;
  ids: IdSidecar;
}

export interface DocumentIndex {
  itemsById: ReadonlyMap<DocumentItemId, DocumentItemLocation>;
  backupsById: ReadonlyMap<DocumentItemId, BackupLocation>;
  measuresByKey: ReadonlyMap<string, DocumentMeasureLocation>;
  itemIds: readonly DocumentItemId[];
  backupIds: readonly DocumentItemId[];
}

interface MutableDocumentIndex {
  itemsById: Map<DocumentItemId, DocumentItemLocation>;
  backupsById: Map<DocumentItemId, BackupLocation>;
  measuresByKey: Map<string, DocumentMeasureLocation>;
  itemIds: DocumentItemId[];
  backupIds: DocumentItemId[];
}

interface IndexedNote {
  idParts: StableItemIdParts;
  partIndex: number;
  measureIndex: number;
  itemIndex: number;
  item: Note;
}

interface IndexedBackup {
  idParts: BackupIdParts;
  partIndex: number;
  measureIndex: number;
  itemIndex: number;
  item: Extract<Item, { kind: "backup" }>;
}

export class DocumentSession {
  private currentScore: Score;
  private currentRevision: number;
  private currentHistory: HistoryState;
  private currentIndex: MutableDocumentIndex;

  public constructor(
    score: Score,
    revision = 0,
    history: HistoryState = createHistoryState(),
    ids?: IdSidecar,
  ) {
    if (!Number.isInteger(revision) || revision < 0) {
      throw new Error(
        "Document revision must be a non-negative integer.",
      );
    }

    this.currentScore = score;
    this.currentRevision = revision;
    this.currentHistory = cloneHistoryState(history);
    this.currentIndex = buildDocumentIndex(score, ids);
  }

  public static fromXML(xml: string): DocumentSession {
    return new DocumentSession(parseMusicXML(xml));
  }

  public static fromBundle(
    xml: string,
    ids: IdSidecar,
  ): DocumentSession {
    assertIdSidecar(ids);

    return new DocumentSession(
      parseMusicXML(xml),
      0,
      createHistoryState(),
      ids,
    );
  }

  public get score(): Score {
    return this.currentScore;
  }

  public get revision(): number {
    return this.currentRevision;
  }

  public get history(): HistoryState {
    return this.currentHistory;
  }

  public get index(): DocumentIndex {
    return this.currentIndex;
  }

  public get canUndo(): boolean {
    return this.currentHistory.undo.length > 0;
  }

  public get canRedo(): boolean {
    return this.currentHistory.redo.length > 0;
  }

  public findItem(
    id: DocumentItemId,
  ): DocumentItemLocation | undefined {
    return this.currentIndex.itemsById.get(id);
  }

  public findBackup(
    id: DocumentItemId,
  ): BackupLocation | undefined {
    return this.currentIndex.backupsById.get(id);
  }

  public findMeasure(
    partId: string,
    measureNumber: string,
  ): DocumentMeasureLocation | undefined {
    return this.currentIndex.measuresByKey.get(
      measureKey(partId, measureNumber),
    );
  }

  public listItemIds(): DocumentItemId[] {
    return [...this.currentIndex.itemIds];
  }

  public listBackupIds(): DocumentItemId[] {
    return [...this.currentIndex.backupIds];
  }

  public applyCommand(
    envelope: EditorCommandEnvelope,
  ): HistoryOperationResult {
    const transaction: Transaction = {
      id: `command:${envelope.id}`,
      baseRevision: this.currentRevision,
      commands: [envelope],
      metadata: {
        source: envelope.command.metadata.source,
        label: envelope.command.metadata.label,
      },
    };

    return this.commit(transaction);
  }

  public applyTransaction(
    transaction: Transaction,
  ): HistoryOperationResult {
    return this.commit(transaction);
  }

  public previewTransaction(
    transaction: Transaction,
  ): ReturnType<typeof executeTransaction> {
    return executeTransaction(
      this.currentScore,
      this.currentRevision,
      transaction,
    );
  }

  public undo(): HistoryOperationResult {
    const result = executeUndo(
      this.currentScore,
      this.currentRevision,
      this.currentHistory,
    );

    if (result.ok) {
      this.acceptHistoryResult(result);
    }

    return result;
  }

  public redo(): HistoryOperationResult {
    const result = executeRedo(
      this.currentScore,
      this.currentRevision,
      this.currentHistory,
    );

    if (result.ok) {
      this.acceptHistoryResult(result);
    }

    return result;
  }

  public validate(): Violation[] {
    return validateScore(this.currentScore);
  }

  public serialize(): string {
    return serializeMusicXML(this.currentScore);
  }

  public serializeBundle(): DocumentBundle {
    return {
      xml: this.serialize(),
      ids: createIdSidecar(this.currentIndex),
    };
  }

  private commit(
    transaction: Transaction,
  ): HistoryOperationResult {
    const result = commitTransaction(
      this.currentScore,
      this.currentRevision,
      this.currentHistory,
      transaction,
    );

    if (result.ok) {
      this.acceptHistoryResult(result);
    }

    return result;
  }

  private acceptHistoryResult(
    result: Extract<HistoryOperationResult, { ok: true }>,
  ): void {
    // The command layer already rejects commands that introduce new
    // violations. This invariant only guards against a NEW violation
    // slipping through; pre-existing violations (for example the two
    // known i7 voice-duration defects in the golden sample) are tolerated.
    // Compare violations by code and message only, not by target, so that
    // a pre-existing defect moved to a new measure number by
    // InsertMeasure/DeleteMeasure renumbering is not mistaken for a new
    // violation.
    const violationsBefore = validateScore(this.currentScore);
    const violationsBeforeKeys = new Set(
      violationsBefore.map((violation) =>
        JSON.stringify({
          code: violation.code,
          message: violation.message,
        }),
      ),
    );
    const violationsAfter = validateScore(result.score);
    const newViolations = violationsAfter.filter(
      (violation) =>
        !violationsBeforeKeys.has(
          JSON.stringify({
            code: violation.code,
            message: violation.message,
          }),
        ),
    );

    if (newViolations.length > 0) {
      throw new Error(
        "Invariant violation: command infrastructure accepted an invalid score.",
      );
    }

    const previousIds = createIdSidecar(this.currentIndex);

    this.currentScore = result.score;
    this.currentRevision = result.revision;
    this.currentHistory = result.history;
    this.currentIndex = buildDocumentIndex(
      result.score,
      previousIds,
    );
  }
}

export function buildDocumentIndex(
  score: Score,
  ids?: IdSidecar,
): MutableDocumentIndex {
  if (ids !== undefined) {
    assertIdSidecar(ids);
  }

  const sidecarItemIds = new Map<string, DocumentItemId>();
  const sidecarBackupIds = new Map<string, DocumentItemId>();

  for (const entry of ids?.items ?? []) {
    sidecarItemIds.set(itemSidecarKey(entry), entry.id);
  }

  for (const entry of ids?.backups ?? []) {
    sidecarBackupIds.set(backupSidecarKey(entry), entry.id);
  }

  const index: MutableDocumentIndex = {
    itemsById: new Map(),
    backupsById: new Map(),
    measuresByKey: new Map(),
    itemIds: [],
    backupIds: [],
  };

  score.parts.forEach((part, partIndex) => {
    part.measures.forEach((measure, measureIndex) => {
      const key = measureKey(part.id, measure.number);

      if (!index.measuresByKey.has(key)) {
        index.measuresByKey.set(key, {
          partId: part.id,
          measureNumber: measure.number,
          partIndex,
          measureIndex,
        });
      }

      const indexed = indexMeasure(
        part.id,
        measure.number,
        partIndex,
        measureIndex,
        measure.items,
      );

      for (const entry of indexed.notes) {
        const sidecarKey = itemSidecarKey({
          ...entry.idParts,
          itemOrdinal: entry.itemIndex,
        });

        const id =
          sidecarItemIds.get(sidecarKey) ??
          stableItemId(entry.idParts);

        addItemLocation(index, {
          id,
          idParts: entry.idParts,
          partIndex: entry.partIndex,
          measureIndex: entry.measureIndex,
          itemIndex: entry.itemIndex,
          onset: entry.idParts.onset,
          item: entry.item,
        });
      }

      for (const entry of indexed.backups) {
        const sidecarKey = backupSidecarKey({
          ...entry.idParts,
        });

        const id =
          sidecarBackupIds.get(sidecarKey) ??
          backupItemId(entry.idParts);

        addBackupLocation(index, {
          id,
          idParts: entry.idParts,
          partIndex: entry.partIndex,
          measureIndex: entry.measureIndex,
          itemIndex: entry.itemIndex,
          item: entry.item,
        });
      }
    });
  });

  reconcileCommandEventIds(score, index);

  return index;
}

function indexMeasure(
  partId: string,
  measureNumber: string,
  partIndex: number,
  measureIndex: number,
  items: readonly Item[],
): {
  notes: IndexedNote[];
  backups: IndexedBackup[];
} {
  const notes: IndexedNote[] = [];
  const backups: IndexedBackup[] = [];
  const ordinals = new Map<string, number>();
  let cursor = 0;
  let previousNonChordOnset: number | undefined;

  items.forEach((item, itemIndex) => {
    if (item.kind === "backup") {
      backups.push({
        idParts: {
          partId,
          measureNumber,
          itemOrdinal: itemIndex,
        },
        partIndex,
        measureIndex,
        itemIndex,
        item,
      });

      cursor -= item.duration;
      previousNonChordOnset = undefined;
      return;
    }

    if (item.kind === "raw") {
      const forwardDuration = parseForwardDuration(item.xml);

      if (
        forwardDuration !== undefined &&
        Number.isFinite(forwardDuration)
      ) {
        cursor += forwardDuration;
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
    // D41: the ordinal counts EVERY item at (staff, voice, onset) in
    // document order, grace notes included — the same rule enumerateEvents
    // (commands.ts) uses (D4). The old grace special-case (ordinal =
    // itemIndex) made stable ids disagree with command ids, so
    // reconcileCommandEventIds renamed ids onto already-renamed slots,
    // silently dropping notes from the index (present-b1-2: 30 notes -> 28
    // indexed) and leaving duplicate ids in itemIds, which made the next
    // command throw "Duplicate id ... in document id sidecar".
    const ordinal = ordinals.get(ordinalKey) ?? 0;
    ordinals.set(ordinalKey, ordinal + 1);

    notes.push({
      idParts: {
        partId,
        measureNumber,
        staff: item.staff,
        voice: item.voice,
        onset,
        ordinal,
      },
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

  return {
    notes,
    backups,
  };
}

function reconcileCommandEventIds(
  score: Score,
  index: MutableDocumentIndex,
): void {
  // listEventIds performs enumerateEvents exactly once and returns events
  // in document-slot order. Build the slot lookup once, then pair those
  // event ids with the same single document-order traversal.
  const commandIds = listEventIds(score);
  const locationsBySlot = new Map<
    string,
    DocumentItemLocation
  >();

  for (const location of index.itemsById.values()) {
    locationsBySlot.set(
      itemLocationKey(
        location.partIndex,
        location.measureIndex,
        location.itemIndex,
      ),
      location,
    );
  }

  let commandIndex = 0;

  score.parts.forEach((part, partIndex) => {
    part.measures.forEach((measure, measureIndex) => {
      measure.items.forEach((item, itemIndex) => {
        if (item.kind === "backup" || item.kind === "raw") {
          return;
        }

        const commandId = commandIds[commandIndex];
        commandIndex += 1;

        if (commandId === undefined) {
          return;
        }

        const existing = locationsBySlot.get(
          itemLocationKey(partIndex, measureIndex, itemIndex),
        );

        if (existing === undefined || existing.id === commandId) {
          return;
        }

        index.itemsById.delete(existing.id);

        // Locations and itemIds are created in the same document order as
        // listEventIds, so the command-event ordinal is also the itemIds
        // slot. This avoids a linear indexOf scan for every rename.
        if (index.itemIds[commandIndex - 1] === existing.id) {
          index.itemIds[commandIndex - 1] = commandId;
        } else {
          const listIndex = index.itemIds.indexOf(existing.id);

          if (listIndex >= 0) {
            index.itemIds[listIndex] = commandId;
          }
        }

        existing.id = commandId;
        index.itemsById.set(commandId, existing);
      });
    });
  });
}

function itemLocationKey(
  partIndex: number,
  measureIndex: number,
  itemIndex: number,
): string {
  return `${partIndex}\u0000${measureIndex}\u0000${itemIndex}`;
}

function addItemLocation(
  index: MutableDocumentIndex,
  location: DocumentItemLocation,
): void {
  if (index.itemsById.has(location.id)) {
    throw new Error(
      `Duplicate document item id "${location.id}".`,
    );
  }

  index.itemsById.set(location.id, location);
  index.itemIds.push(location.id);
}

function addBackupLocation(
  index: MutableDocumentIndex,
  location: BackupLocation,
): void {
  if (index.backupsById.has(location.id)) {
    throw new Error(
      `Duplicate backup id "${location.id}".`,
    );
  }

  index.backupsById.set(location.id, location);
  index.backupIds.push(location.id);
}

function createIdSidecar(
  index: DocumentIndex,
): IdSidecar {
  return {
    version: 1,
    items: index.itemIds.map((id) => {
      const location = index.itemsById.get(id);

      if (location === undefined) {
        throw new Error(
          `Document index does not contain item "${id}".`,
        );
      }

      return {
        id: location.id,
        partId: location.idParts.partId,
        measureNumber: location.idParts.measureNumber,
        staff: location.idParts.staff,
        voice: location.idParts.voice,
        onset: location.idParts.onset,
        ordinal: location.idParts.ordinal,
        itemOrdinal: location.itemIndex,
      };
    }),
    backups: index.backupIds.map((id) => {
      const location = index.backupsById.get(id);

      if (location === undefined) {
        throw new Error(
          `Document index does not contain backup "${id}".`,
        );
      }

      return {
        id: location.id,
        partId: location.idParts.partId,
        measureNumber: location.idParts.measureNumber,
        itemOrdinal: location.idParts.itemOrdinal,
      };
    }),
  };
}

function stableItemId(
  parts: StableItemIdParts,
): DocumentItemId {
  return [
    encodeURIComponent(parts.partId),
    encodeURIComponent(parts.measureNumber),
    `s${parts.staff}`,
    `v${parts.voice}`,
    `o${canonicalNumber(parts.onset)}`,
    parts.ordinal,
  ].join(":");
}

function backupItemId(
  parts: BackupIdParts,
): DocumentItemId {
  return [
    encodeURIComponent(parts.partId),
    encodeURIComponent(parts.measureNumber),
    "backup",
    parts.itemOrdinal,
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

function parseForwardDuration(
  xml: string,
): number | undefined {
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

function itemSidecarKey(
  entry: Pick<
    IdSidecarItem,
    | "partId"
    | "measureNumber"
    | "staff"
    | "voice"
    | "onset"
    | "ordinal"
    | "itemOrdinal"
  >,
): string {
  return [
    entry.partId,
    entry.measureNumber,
    entry.staff,
    entry.voice,
    canonicalNumber(entry.onset),
    entry.ordinal,
    entry.itemOrdinal,
  ].join("\u0000");
}

function backupSidecarKey(
  entry: Pick<
    IdSidecarBackup,
    "partId" | "measureNumber" | "itemOrdinal"
  >,
): string {
  return [
    entry.partId,
    entry.measureNumber,
    entry.itemOrdinal,
  ].join("\u0000");
}

function measureKey(
  partId: string,
  measureNumber: string,
): string {
  return `${partId}\u0000${measureNumber}`;
}

function canonicalNumber(value: number): string {
  return Object.is(value, -0) ? "0" : String(value);
}

function cloneHistoryState(
  history: HistoryState,
): HistoryState {
  return {
    undo: [...history.undo],
    redo: [...history.redo],
  };
}

function assertIdSidecar(
  value: IdSidecar,
): void {
  if (
    typeof value !== "object" ||
    value === null ||
    value.version !== 1 ||
    !Array.isArray(value.items) ||
    !Array.isArray(value.backups)
  ) {
    throw new Error("Invalid document id sidecar.");
  }

  const ids = new Set<string>();

  for (const entry of value.items) {
    if (
      !isNonEmptyString(entry.id) ||
      !isNonEmptyString(entry.partId) ||
      !isNonEmptyString(entry.measureNumber) ||
      !Number.isInteger(entry.staff) ||
      entry.staff <= 0 ||
      !Number.isInteger(entry.voice) ||
      entry.voice <= 0 ||
      !Number.isFinite(entry.onset) ||
      !Number.isInteger(entry.ordinal) ||
      entry.ordinal < 0 ||
      !Number.isInteger(entry.itemOrdinal) ||
      entry.itemOrdinal < 0
    ) {
      throw new Error("Invalid item entry in document id sidecar.");
    }

    if (ids.has(entry.id)) {
      throw new Error(
        `Duplicate id "${entry.id}" in document id sidecar.`,
      );
    }

    ids.add(entry.id);
  }

  for (const entry of value.backups) {
    if (
      !isNonEmptyString(entry.id) ||
      !isNonEmptyString(entry.partId) ||
      !isNonEmptyString(entry.measureNumber) ||
      !Number.isInteger(entry.itemOrdinal) ||
      entry.itemOrdinal < 0
    ) {
      throw new Error(
        "Invalid backup entry in document id sidecar.",
      );
    }

    if (ids.has(entry.id)) {
      throw new Error(
        `Duplicate id "${entry.id}" in document id sidecar.`,
      );
    }

    ids.add(entry.id);
  }
}

function isNonEmptyString(
  value: unknown,
): value is string {
  return typeof value === "string" && value.length > 0;
}
