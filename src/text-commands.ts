import type { Measure, Note, Raw, Score } from "./musicxml.ts";

export type TextCommandType =
  | "AddLyric"
  | "RemoveLyric"
  | "AddChordSymbol"
  | "RemoveChordSymbol"
  | "AddRehearsalMark"
  | "RemoveRehearsalMark"
  | "AddText"
  | "RemoveText";

export type Syllabic = "single" | "begin" | "middle" | "end";

export interface AddLyricParameters {
  eventId: string;
  text: string;
  syllabic?: Syllabic;
  number?: number;
}

export interface RemoveLyricParameters {
  eventId: string;
  number?: number;
}

export type ChordKind =
  | "major"
  | "minor"
  | "dominant"
  | "major-seventh"
  | "minor-seventh"
  | "dominant-seventh"
  | "diminished"
  | "augmented"
  | "half-diminished"
  | "major-sixth";

export interface AddChordSymbolParameters {
  eventId: string;
  rootStep: string;
  rootAlter?: number;
  kind: ChordKind;
  kindText?: string;
  bassStep?: string;
  bassAlter?: number;
}

export interface RemoveChordSymbolParameters {
  eventId: string;
}

export interface AddRehearsalMarkParameters {
  partId: string;
  measureNumber: string;
  text: string;
}

export interface RemoveRehearsalMarkParameters {
  partId: string;
  measureNumber: string;
}

export interface AddTextParameters {
  partId: string;
  measureNumber: string;
  text: string;
  placement?: "above" | "below";
}

export interface RemoveTextParameters {
  partId: string;
  measureNumber: string;
  text: string;
}

export type TextCommand =
  | { type: "AddLyric"; parameters: AddLyricParameters }
  | { type: "RemoveLyric"; parameters: RemoveLyricParameters }
  | { type: "AddChordSymbol"; parameters: AddChordSymbolParameters }
  | { type: "RemoveChordSymbol"; parameters: RemoveChordSymbolParameters }
  | { type: "AddRehearsalMark"; parameters: AddRehearsalMarkParameters }
  | { type: "RemoveRehearsalMark"; parameters: RemoveRehearsalMarkParameters }
  | { type: "AddText"; parameters: AddTextParameters }
  | { type: "RemoveText"; parameters: RemoveTextParameters };

export type TextApplyResult =
  | { ok: true; score: Score; inverse: TextCommand }
  | { ok: false; error: { code: string; message: string } };

export interface ResolvedTextEvent {
  partIndex: number;
  measureIndex: number;
  itemIndex: number;
  item: Note;
}

interface EnumeratedEvent extends ResolvedTextEvent {
  eventId: string;
}

interface XmlElementLike extends Node {
  readonly tagName: string;
  readonly textContent: string | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  hasAttribute(name: string): boolean;
  getElementsByTagName(name: string): HTMLCollectionOf<Element>;
}

const SYLLABIC_VALUES: readonly Syllabic[] = [
  "single",
  "begin",
  "middle",
  "end",
];

const CHORD_KINDS: readonly ChordKind[] = [
  "major",
  "minor",
  "dominant",
  "major-seventh",
  "minor-seventh",
  "dominant-seventh",
  "diminished",
  "augmented",
  "half-diminished",
  "major-sixth",
];

const ALTER_VALUES = new Set([-2, -1, 1, 2]);
const STEP_VALUES = new Set(["A", "B", "C", "D", "E", "F", "G"]);

function failure(code: string, message: string): TextApplyResult {
  return { ok: false, error: { code, message } };
}

function canonicalNumber(value: number): string {
  return Object.is(value, -0) ? "0" : String(value);
}

function isElement(node: Node): node is XmlElementLike {
  return node.nodeType === 1;
}

function elementName(element: XmlElementLike): string {
  const colonIndex = element.tagName.indexOf(":");
  return colonIndex < 0
    ? element.tagName
    : element.tagName.slice(colonIndex + 1);
}

function directChildren(
  parent: Node,
  name?: string,
): XmlElementLike[] {
  const result: XmlElementLike[] = [];

  for (let index = 0; index < parent.childNodes.length; index += 1) {
    const child = parent.childNodes.item(index);
    if (
      child !== null &&
      isElement(child) &&
      (name === undefined || elementName(child) === name)
    ) {
      result.push(child);
    }
  }

  return result;
}

function firstDirectChild(
  parent: Node,
  name: string,
): XmlElementLike | undefined {
  return directChildren(parent, name)[0];
}

function parseXmlRoot(xml: string): XmlElementLike | undefined {
  try {
    const document = new DOMParser().parseFromString(
      xml,
      "application/xml",
    );
    const root = document.documentElement;
    if (root === null || elementName(root as XmlElementLike) === "parsererror") {
      return undefined;
    }
    return root as XmlElementLike;
  } catch {
    return undefined;
  }
}

function rawRoot(raw: Raw): XmlElementLike | undefined {
  return parseXmlRoot(raw.xml);
}

function rawHasRootName(raw: Raw, name: string): boolean {
  const root = rawRoot(raw);
  return root !== undefined && elementName(root) === name;
}

function readForwardDuration(raw: Raw): number {
  const root = rawRoot(raw);
  if (root === undefined || elementName(root) !== "forward") {
    return 0;
  }

  const durationElement = firstDirectChild(root, "duration");
  if (durationElement === undefined) {
    return 0;
  }

  const duration = Number(durationElement.textContent);
  return Number.isFinite(duration) ? duration : 0;
}

function enumerateTextEvents(score: Score): EnumeratedEvent[] {
  const events: EnumeratedEvent[] = [];

  score.parts.forEach((part, partIndex) => {
    part.measures.forEach((measure, measureIndex) => {
      let cursor = 0;
      let chordAnchor: number | undefined;
      const ordinals = new Map<string, number>();

      measure.items.forEach((item, itemIndex) => {
        if (item.kind === "backup") {
          cursor -= item.duration;
          chordAnchor = undefined;
          return;
        }

        if (item.kind === "raw") {
          cursor += readForwardDuration(item);
          chordAnchor = undefined;
          return;
        }

        const onset =
          item.chord && chordAnchor !== undefined ? chordAnchor : cursor;
        const ordinalKey = [
          canonicalNumber(item.staff),
          canonicalNumber(item.voice),
          canonicalNumber(onset),
        ].join(":");
        const ordinal = ordinals.get(ordinalKey) ?? 0;
        ordinals.set(ordinalKey, ordinal + 1);

        const eventId = [
          encodeURIComponent(part.id),
          encodeURIComponent(measure.number),
          `s${canonicalNumber(item.staff)}`,
          `v${canonicalNumber(item.voice)}`,
          `o${canonicalNumber(onset)}`,
          canonicalNumber(ordinal),
        ].join(":");

        events.push({
          eventId,
          partIndex,
          measureIndex,
          itemIndex,
          item,
        });

        if (!item.chord) {
          chordAnchor = onset;
          cursor += item.duration ?? 0;
        }
      });
    });
  });

  return events;
}

export function listTextEventIds(score: Score): string[] {
  return enumerateTextEvents(score).map((event) => event.eventId);
}

export function resolveTextEvent(
  score: Score,
  eventId: string,
): ResolvedTextEvent | undefined {
  const event = enumerateTextEvents(score).find(
    (candidate) => candidate.eventId === eventId,
  );

  if (event === undefined) {
    return undefined;
  }

  return {
    partIndex: event.partIndex,
    measureIndex: event.measureIndex,
    itemIndex: event.itemIndex,
    item: event.item,
  };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isValidLyricNumber(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}

function isValidSyllabic(value: unknown): value is Syllabic {
  return (
    typeof value === "string" &&
    (SYLLABIC_VALUES as readonly string[]).includes(value)
  );
}

function isValidChordKind(value: unknown): value is ChordKind {
  return (
    typeof value === "string" &&
    (CHORD_KINDS as readonly string[]).includes(value)
  );
}

function isValidStep(value: unknown): value is string {
  return typeof value === "string" && STEP_VALUES.has(value);
}

function isValidAlter(value: unknown): value is number {
  return typeof value === "number" && ALTER_VALUES.has(value);
}

function invalidNoteTarget(note: Note): boolean {
  return note.rest || note.grace || note.chord || note.step === undefined;
}

function findMeasure(
  score: Score,
  partId: string,
  measureNumber: string,
): { partIndex: number; measureIndex: number; measure: Measure } | undefined {
  const partIndex = score.parts.findIndex((part) => part.id === partId);
  if (partIndex < 0) {
    return undefined;
  }

  const measureIndex = score.parts[partIndex].measures.findIndex(
    (measure) => measure.number === measureNumber,
  );
  if (measureIndex < 0) {
    return undefined;
  }

  return {
    partIndex,
    measureIndex,
    measure: score.parts[partIndex].measures[measureIndex],
  };
}

function measureStartInsertionIndex(measure: Measure): number {
  let index = 0;
  while (
    index < measure.items.length &&
    measure.items[index].kind === "raw"
  ) {
    index += 1;
  }
  return index;
}

function lyricNumber(element: XmlElementLike): number {
  const attribute = element.getAttribute("number");
  if (attribute === null || attribute.length === 0) {
    return 1;
  }
  return Number(attribute);
}

function addLyric(
  score: Score,
  parameters: AddLyricParameters,
): TextApplyResult {
  const resolved = resolveTextEvent(score, parameters.eventId);
  if (resolved === undefined) {
    return failure("target-not-found", "대상 음표를 찾을 수 없습니다.");
  }

  if (invalidNoteTarget(resolved.item)) {
    return failure(
      "invalid-target",
      "가사는 일반 독립 유효음에만 추가할 수 있습니다.",
    );
  }

  if (!isNonEmptyString(parameters.text)) {
    return failure("invalid-parameters", "가사 텍스트가 비어 있습니다.");
  }

  const syllabic = parameters.syllabic ?? "single";
  if (!isValidSyllabic(syllabic)) {
    return failure("invalid-parameters", "올바르지 않은 음절 형식입니다.");
  }

  const number = parameters.number ?? 1;
  if (!isValidLyricNumber(number)) {
    return failure("invalid-parameters", "가사 번호는 양의 정수여야 합니다.");
  }

  if (resolved.item.rawXml === undefined) {
    return failure(
      "unsupported-note",
      "원본 XML이 없는 음표에는 가사를 편집할 수 없습니다.",
    );
  }

  const root = parseXmlRoot(resolved.item.rawXml);
  if (root === undefined || elementName(root) !== "note") {
    return failure(
      "unsupported-note",
      "음표의 원본 XML을 읽을 수 없습니다.",
    );
  }

  const duplicate = directChildren(root, "lyric").some(
    (element) => lyricNumber(element) === number,
  );
  if (duplicate) {
    return failure(
      "lyric-already-exists",
      "같은 번호의 가사가 이미 있습니다.",
    );
  }

  const document = root.ownerDocument;
  if (document === null) {
    return failure(
      "unsupported-note",
      "음표의 원본 XML을 편집할 수 없습니다.",
    );
  }

  const lyric = document.createElement("lyric");
  lyric.setAttribute("number", String(number));

  const syllabicElement = document.createElement("syllabic");
  syllabicElement.appendChild(document.createTextNode(syllabic));
  lyric.appendChild(syllabicElement);

  const textElement = document.createElement("text");
  textElement.appendChild(document.createTextNode(parameters.text));
  lyric.appendChild(textElement);

  root.appendChild(lyric);

  const nextScore = structuredClone(score);
  const nextNote = nextScore.parts[resolved.partIndex].measures[
    resolved.measureIndex
  ].items[resolved.itemIndex];

  if (nextNote.kind !== "note") {
    return failure("target-not-found", "대상 음표를 찾을 수 없습니다.");
  }

  nextNote.rawXml = new XMLSerializer().serializeToString(root);

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "RemoveLyric",
      parameters: {
        eventId: parameters.eventId,
        number,
      },
    },
  };
}

function removeLyric(
  score: Score,
  parameters: RemoveLyricParameters,
): TextApplyResult {
  const resolved = resolveTextEvent(score, parameters.eventId);
  if (resolved === undefined) {
    return failure("target-not-found", "대상 음표를 찾을 수 없습니다.");
  }

  if (invalidNoteTarget(resolved.item)) {
    return failure(
      "invalid-target",
      "가사는 일반 독립 유효음에서만 제거할 수 있습니다.",
    );
  }

  const number = parameters.number ?? 1;
  if (!isValidLyricNumber(number)) {
    return failure("invalid-parameters", "가사 번호는 양의 정수여야 합니다.");
  }

  if (resolved.item.rawXml === undefined) {
    return failure(
      "unsupported-note",
      "원본 XML이 없는 음표에는 가사를 편집할 수 없습니다.",
    );
  }

  const root = parseXmlRoot(resolved.item.rawXml);
  if (root === undefined || elementName(root) !== "note") {
    return failure(
      "unsupported-note",
      "음표의 원본 XML을 읽을 수 없습니다.",
    );
  }

  const lyric = directChildren(root, "lyric").find(
    (element) => lyricNumber(element) === number,
  );
  if (lyric === undefined) {
    return failure("lyric-not-found", "제거할 가사를 찾을 수 없습니다.");
  }

  const textElement = firstDirectChild(lyric, "text");
  const syllabicElement = firstDirectChild(lyric, "syllabic");
  const text = textElement?.textContent ?? "";
  const parsedSyllabic = syllabicElement?.textContent ?? "single";
  const syllabic = isValidSyllabic(parsedSyllabic)
    ? parsedSyllabic
    : "single";

  root.removeChild(lyric);

  const nextScore = structuredClone(score);
  const nextNote = nextScore.parts[resolved.partIndex].measures[
    resolved.measureIndex
  ].items[resolved.itemIndex];

  if (nextNote.kind !== "note") {
    return failure("target-not-found", "대상 음표를 찾을 수 없습니다.");
  }

  nextNote.rawXml = new XMLSerializer().serializeToString(root);

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "AddLyric",
      parameters: {
        eventId: parameters.eventId,
        text,
        syllabic,
        number,
      },
    },
  };
}

function createHarmonyXml(parameters: {
  rootStep: string;
  rootAlter?: number;
  kind: ChordKind;
  kindText?: string;
  bassStep?: string;
  bassAlter?: number;
}): string {
  const document = new DOMParser().parseFromString(
    "<harmony/>",
    "application/xml",
  );
  const harmony = document.documentElement;

  const root = document.createElement("root");
  const rootStep = document.createElement("root-step");
  rootStep.appendChild(document.createTextNode(parameters.rootStep));
  root.appendChild(rootStep);

  if (parameters.rootAlter !== undefined) {
    const rootAlter = document.createElement("root-alter");
    rootAlter.appendChild(
      document.createTextNode(canonicalNumber(parameters.rootAlter)),
    );
    root.appendChild(rootAlter);
  }

  harmony.appendChild(root);

  const kind = document.createElement("kind");
  if (parameters.kindText !== undefined) {
    kind.setAttribute("text", parameters.kindText);
  }
  kind.appendChild(document.createTextNode(parameters.kind));
  harmony.appendChild(kind);

  if (parameters.bassStep !== undefined) {
    const bass = document.createElement("bass");
    const bassStep = document.createElement("bass-step");
    bassStep.appendChild(document.createTextNode(parameters.bassStep));
    bass.appendChild(bassStep);

    if (parameters.bassAlter !== undefined) {
      const bassAlter = document.createElement("bass-alter");
      bassAlter.appendChild(
        document.createTextNode(canonicalNumber(parameters.bassAlter)),
      );
      bass.appendChild(bassAlter);
    }

    harmony.appendChild(bass);
  }

  return new XMLSerializer().serializeToString(harmony);
}

function addChordSymbol(
  score: Score,
  parameters: AddChordSymbolParameters,
): TextApplyResult {
  const resolved = resolveTextEvent(score, parameters.eventId);
  if (resolved === undefined) {
    return failure("target-not-found", "대상 음표를 찾을 수 없습니다.");
  }

  if (invalidNoteTarget(resolved.item)) {
    return failure(
      "invalid-target",
      "코드 기호는 일반 독립 유효음에만 추가할 수 있습니다.",
    );
  }

  if (!isValidStep(parameters.rootStep)) {
    return failure("invalid-parameters", "올바르지 않은 코드 근음입니다.");
  }

  if (
    parameters.rootAlter !== undefined &&
    !isValidAlter(parameters.rootAlter)
  ) {
    return failure("invalid-parameters", "올바르지 않은 근음 변화값입니다.");
  }

  if (!isValidChordKind(parameters.kind)) {
    return failure("invalid-parameters", "올바르지 않은 코드 종류입니다.");
  }

  if (
    parameters.kindText !== undefined &&
    !isNonEmptyString(parameters.kindText)
  ) {
    return failure("invalid-parameters", "코드 표시 텍스트가 비어 있습니다.");
  }

  if (
    parameters.bassStep !== undefined &&
    !isValidStep(parameters.bassStep)
  ) {
    return failure("invalid-parameters", "올바르지 않은 베이스 음입니다.");
  }

  if (
    parameters.bassAlter !== undefined &&
    !isValidAlter(parameters.bassAlter)
  ) {
    return failure(
      "invalid-parameters",
      "올바르지 않은 베이스 변화값입니다.",
    );
  }

  if (
    parameters.bassAlter !== undefined &&
    parameters.bassStep === undefined
  ) {
    return failure(
      "invalid-parameters",
      "베이스 변화값에는 베이스 음이 필요합니다.",
    );
  }

  const measure =
    score.parts[resolved.partIndex].measures[resolved.measureIndex];
  const precedingItem =
    resolved.itemIndex > 0
      ? measure.items[resolved.itemIndex - 1]
      : undefined;

  if (
    precedingItem?.kind === "raw" &&
    rawHasRootName(precedingItem, "harmony")
  ) {
    return failure(
      "chord-already-exists",
      "이 음표에는 코드 기호가 이미 있습니다.",
    );
  }

  const harmony: Raw = {
    kind: "raw",
    xml: createHarmonyXml({
      rootStep: parameters.rootStep,
      rootAlter: parameters.rootAlter,
      kind: parameters.kind,
      kindText: parameters.kindText,
      bassStep: parameters.bassStep,
      bassAlter: parameters.bassAlter,
    }),
  };

  const nextScore = structuredClone(score);
  nextScore.parts[resolved.partIndex].measures[
    resolved.measureIndex
  ].items.splice(resolved.itemIndex, 0, harmony);

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "RemoveChordSymbol",
      parameters: { eventId: parameters.eventId },
    },
  };
}

function parseOptionalAlter(
  parent: XmlElementLike | undefined,
  name: string,
): number | undefined {
  const element = parent === undefined
    ? undefined
    : firstDirectChild(parent, name);
  if (element === undefined) {
    return undefined;
  }

  const value = Number(element.textContent);
  return Number.isFinite(value) ? value : undefined;
}

function removeChordSymbol(
  score: Score,
  parameters: RemoveChordSymbolParameters,
): TextApplyResult {
  const resolved = resolveTextEvent(score, parameters.eventId);
  if (resolved === undefined) {
    return failure("target-not-found", "대상 음표를 찾을 수 없습니다.");
  }

  const measure =
    score.parts[resolved.partIndex].measures[resolved.measureIndex];

  if (resolved.itemIndex === 0) {
    return failure("chord-not-found", "제거할 코드 기호를 찾을 수 없습니다.");
  }

  const precedingItem = measure.items[resolved.itemIndex - 1];
  if (
    precedingItem.kind !== "raw" ||
    !rawHasRootName(precedingItem, "harmony")
  ) {
    return failure("chord-not-found", "제거할 코드 기호를 찾을 수 없습니다.");
  }

  const harmony = rawRoot(precedingItem);
  if (harmony === undefined) {
    return failure("chord-not-found", "제거할 코드 기호를 찾을 수 없습니다.");
  }

  const root = firstDirectChild(harmony, "root");
  const rootStep =
    firstDirectChild(root ?? harmony, "root-step")?.textContent ?? "";
  const rootAlter = parseOptionalAlter(root, "root-alter");
  const kindElement = firstDirectChild(harmony, "kind");
  const kindValue = kindElement?.textContent ?? "";
  const bass = firstDirectChild(harmony, "bass");
  const bassStep = firstDirectChild(bass ?? harmony, "bass-step")?.textContent;
  const bassAlter = parseOptionalAlter(bass, "bass-alter");

  if (!isValidStep(rootStep) || !isValidChordKind(kindValue)) {
    return failure(
      "chord-not-found",
      "코드 기호의 내용을 읽을 수 없습니다.",
    );
  }

  const kindTextAttribute = kindElement?.getAttribute("text");
  const kindText =
    kindTextAttribute !== null &&
    kindTextAttribute !== undefined &&
    kindTextAttribute.length > 0
      ? kindTextAttribute
      : undefined;

  const nextScore = structuredClone(score);
  nextScore.parts[resolved.partIndex].measures[
    resolved.measureIndex
  ].items.splice(resolved.itemIndex - 1, 1);

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "AddChordSymbol",
      parameters: {
        eventId: parameters.eventId,
        rootStep,
        rootAlter,
        kind: kindValue,
        kindText,
        bassStep:
          bassStep !== null && bassStep !== undefined && bassStep.length > 0
            ? bassStep
            : undefined,
        bassAlter,
      },
    },
  };
}

function directionChild(
  raw: Raw,
  childName: "rehearsal" | "words",
): XmlElementLike | undefined {
  const root = rawRoot(raw);
  if (root === undefined || elementName(root) !== "direction") {
    return undefined;
  }

  const directionType = firstDirectChild(root, "direction-type");
  if (directionType === undefined) {
    return undefined;
  }

  return firstDirectChild(directionType, childName);
}

function createDirectionXml(
  childName: "rehearsal" | "words",
  text: string,
  placement?: "above" | "below",
): string {
  const document = new DOMParser().parseFromString(
    "<direction/>",
    "application/xml",
  );
  const direction = document.documentElement;

  if (placement !== undefined) {
    direction.setAttribute("placement", placement);
  }

  const directionType = document.createElement("direction-type");
  const child = document.createElement(childName);
  child.appendChild(document.createTextNode(text));
  directionType.appendChild(child);
  direction.appendChild(directionType);

  return new XMLSerializer().serializeToString(direction);
}

function addRehearsalMark(
  score: Score,
  parameters: AddRehearsalMarkParameters,
): TextApplyResult {
  const resolved = findMeasure(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if (resolved === undefined) {
    return failure("target-not-found", "대상 마디를 찾을 수 없습니다.");
  }

  if (
    !isNonEmptyString(parameters.text) ||
    Array.from(parameters.text).length > 10
  ) {
    return failure(
      "invalid-parameters",
      "리허설 마크는 1자 이상 10자 이하여야 합니다.",
    );
  }

  const duplicate = resolved.measure.items.some(
    (item) =>
      item.kind === "raw" &&
      directionChild(item, "rehearsal") !== undefined,
  );
  if (duplicate) {
    return failure(
      "rehearsal-already-exists",
      "이 마디에는 리허설 마크가 이미 있습니다.",
    );
  }

  const raw: Raw = {
    kind: "raw",
    xml: createDirectionXml("rehearsal", parameters.text),
  };

  const nextScore = structuredClone(score);
  const nextMeasure =
    nextScore.parts[resolved.partIndex].measures[resolved.measureIndex];
  nextMeasure.items.splice(measureStartInsertionIndex(nextMeasure), 0, raw);

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "RemoveRehearsalMark",
      parameters: {
        partId: parameters.partId,
        measureNumber: parameters.measureNumber,
      },
    },
  };
}

function removeRehearsalMark(
  score: Score,
  parameters: RemoveRehearsalMarkParameters,
): TextApplyResult {
  const resolved = findMeasure(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if (resolved === undefined) {
    return failure("target-not-found", "대상 마디를 찾을 수 없습니다.");
  }

  const itemIndex = resolved.measure.items.findIndex(
    (item) =>
      item.kind === "raw" &&
      directionChild(item, "rehearsal") !== undefined,
  );
  if (itemIndex < 0) {
    return failure(
      "rehearsal-not-found",
      "제거할 리허설 마크를 찾을 수 없습니다.",
    );
  }

  const item = resolved.measure.items[itemIndex];
  if (item.kind !== "raw") {
    return failure(
      "rehearsal-not-found",
      "제거할 리허설 마크를 찾을 수 없습니다.",
    );
  }

  const text = directionChild(item, "rehearsal")?.textContent ?? "";

  const nextScore = structuredClone(score);
  nextScore.parts[resolved.partIndex].measures[
    resolved.measureIndex
  ].items.splice(itemIndex, 1);

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "AddRehearsalMark",
      parameters: {
        partId: parameters.partId,
        measureNumber: parameters.measureNumber,
        text,
      },
    },
  };
}

function addText(
  score: Score,
  parameters: AddTextParameters,
): TextApplyResult {
  const resolved = findMeasure(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if (resolved === undefined) {
    return failure("target-not-found", "대상 마디를 찾을 수 없습니다.");
  }

  if (!isNonEmptyString(parameters.text)) {
    return failure("invalid-parameters", "텍스트가 비어 있습니다.");
  }

  const placement = parameters.placement ?? "above";
  if (placement !== "above" && placement !== "below") {
    return failure("invalid-parameters", "올바르지 않은 텍스트 위치입니다.");
  }

  const raw: Raw = {
    kind: "raw",
    xml: createDirectionXml("words", parameters.text, placement),
  };

  const nextScore = structuredClone(score);
  const nextMeasure =
    nextScore.parts[resolved.partIndex].measures[resolved.measureIndex];
  nextMeasure.items.splice(measureStartInsertionIndex(nextMeasure), 0, raw);

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "RemoveText",
      parameters: {
        partId: parameters.partId,
        measureNumber: parameters.measureNumber,
        text: parameters.text,
      },
    },
  };
}

function removeText(
  score: Score,
  parameters: RemoveTextParameters,
): TextApplyResult {
  const resolved = findMeasure(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if (resolved === undefined) {
    return failure("target-not-found", "대상 마디를 찾을 수 없습니다.");
  }

  if (!isNonEmptyString(parameters.text)) {
    return failure("invalid-parameters", "텍스트가 비어 있습니다.");
  }

  const itemIndex = resolved.measure.items.findIndex((item) => {
    if (item.kind !== "raw") {
      return false;
    }
    return directionChild(item, "words")?.textContent === parameters.text;
  });

  if (itemIndex < 0) {
    return failure("text-not-found", "제거할 텍스트를 찾을 수 없습니다.");
  }

  const item = resolved.measure.items[itemIndex];
  if (item.kind !== "raw") {
    return failure("text-not-found", "제거할 텍스트를 찾을 수 없습니다.");
  }

  const root = rawRoot(item);
  const placementAttribute = root?.getAttribute("placement");
  const placement: "above" | "below" =
    placementAttribute === "below" ? "below" : "above";
  const text = directionChild(item, "words")?.textContent ?? parameters.text;

  const nextScore = structuredClone(score);
  nextScore.parts[resolved.partIndex].measures[
    resolved.measureIndex
  ].items.splice(itemIndex, 1);

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "AddText",
      parameters: {
        partId: parameters.partId,
        measureNumber: parameters.measureNumber,
        text,
        placement,
      },
    },
  };
}

export function applyTextCommand(
  score: Score,
  command: TextCommand,
): TextApplyResult {
  switch (command.type) {
    case "AddLyric":
      return addLyric(score, command.parameters);
    case "RemoveLyric":
      return removeLyric(score, command.parameters);
    case "AddChordSymbol":
      return addChordSymbol(score, command.parameters);
    case "RemoveChordSymbol":
      return removeChordSymbol(score, command.parameters);
    case "AddRehearsalMark":
      return addRehearsalMark(score, command.parameters);
    case "RemoveRehearsalMark":
      return removeRehearsalMark(score, command.parameters);
    case "AddText":
      return addText(score, command.parameters);
    case "RemoveText":
      return removeText(score, command.parameters);
  }
}
