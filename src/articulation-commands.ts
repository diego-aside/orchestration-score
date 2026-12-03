import type { Note, Score } from "./musicxml.ts";
import { noteToRawXml } from "./musicxml.ts";

export type ArticulationCommandType =
  | "AddArticulation"
  | "RemoveArticulation"
  | "SetTremolo"
  | "RemoveTremolo"
  | "SetNotehead"
  | "RemoveNotehead";

export type ArticulationKind =
  | "staccato"
  | "tenuto"
  | "accent"
  | "strong-accent"
  | "staccatissimo"
  | "marcato"
  | "breath-mark"
  | "caesura";

export type NoteheadValue =
  | "slash"
  | "x"
  | "diamond"
  | "circle-x"
  | "triangle"
  | "inverted-triangle"
  | "square"
  | "cross";

export interface AddArticulationParameters {
  eventId: string;
  kind: ArticulationKind;
}

export interface RemoveArticulationParameters {
  eventId: string;
  kind: ArticulationKind;
}

export interface SetTremoloParameters {
  eventId: string;
  marks: 1 | 2 | 3;
}

export interface RemoveTremoloParameters {
  eventId: string;
}

export interface SetNoteheadParameters {
  eventId: string;
  notehead: NoteheadValue;
}

export interface RemoveNoteheadParameters {
  eventId: string;
}

export type ArticulationCommand =
  | { type: "AddArticulation"; parameters: AddArticulationParameters }
  | { type: "RemoveArticulation"; parameters: RemoveArticulationParameters }
  | { type: "SetTremolo"; parameters: SetTremoloParameters }
  | { type: "RemoveTremolo"; parameters: RemoveTremoloParameters }
  | { type: "SetNotehead"; parameters: SetNoteheadParameters }
  | { type: "RemoveNotehead"; parameters: RemoveNoteheadParameters };

export type ArticulationApplyResult =
  | { ok: true; score: Score; inverse: ArticulationCommand }
  | { ok: false; error: { code: string; message: string } };

interface ResolvedArticulationEvent {
  partIndex: number;
  measureIndex: number;
  itemIndex: number;
  item: Note;
}

interface EnumeratedNoteEvent extends ResolvedArticulationEvent {
  eventId: string;
}

const ARTICULATION_KINDS: readonly ArticulationKind[] = [
  "staccato",
  "tenuto",
  "accent",
  "strong-accent",
  "staccatissimo",
  "marcato",
  "breath-mark",
  "caesura",
];

const NOTEHEAD_VALUES: readonly NoteheadValue[] = [
  "slash",
  "x",
  "diamond",
  "circle-x",
  "triangle",
  "inverted-triangle",
  "square",
  "cross",
];

const NOTE_CHILD_ORDER = [
  "pitch",
  "unpitched",
  "rest",
  "duration",
  "tie",
  "voice",
  "type",
  "dot",
  "accidental",
  "time-modification",
  "stem",
  "notehead",
  "staff",
  "beam",
  "notations",
  "lyric",
] as const;

const NOTATIONS_CHILD_ORDER = [
  "tied",
  "slur",
  "tuplet",
  "glissando",
  "slide",
  "ornaments",
  "technical",
  "articulations",
  "dynamics",
  "fermata",
  "arpeggiate",
  "non-arpeggiate",
  "accidental-mark",
  "other-notation",
  "tremolo",
] as const;

function failure(code: string, message: string): ArticulationApplyResult {
  return { ok: false, error: { code, message } };
}

function canonicalNumber(value: number): string {
  return Object.is(value, -0) ? "0" : String(value);
}

function rawForwardDuration(xml: string): number {
  const forwardMatch = /<(?:[\w.-]+:)?forward(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w.-]+:)?forward\s*>/i.exec(
    xml,
  );
  if (forwardMatch === null) {
    return 0;
  }

  const durationMatch =
    /<(?:[\w.-]+:)?duration(?:\s[^>]*)?>\s*([^<]+?)\s*<\/(?:[\w.-]+:)?duration\s*>/i.exec(
      forwardMatch[1],
    );
  if (durationMatch === null) {
    return 0;
  }

  const duration = Number(durationMatch[1]);
  return Number.isFinite(duration) ? duration : 0;
}

function enumerateNoteEvents(score: Score): EnumeratedNoteEvent[] {
  const events: EnumeratedNoteEvent[] = [];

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
          cursor += rawForwardDuration(item.xml);
          chordAnchor = undefined;
          return;
        }

        const onset = item.chord
          ? (chordAnchor ?? cursor)
          : cursor;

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

export function listArticulationEventIds(score: Score): string[] {
  return enumerateNoteEvents(score).map((event) => event.eventId);
}

export function resolveArticulationEvent(
  score: Score,
  eventId: string,
): ResolvedArticulationEvent | undefined {
  const event = enumerateNoteEvents(score).find(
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

function elementName(element: Element): string {
  return element.localName || element.tagName.replace(/^.*:/, "");
}

function directElementChildren(parent: Element): Element[] {
  const result: Element[] = [];

  for (let index = 0; index < parent.childNodes.length; index += 1) {
    const child = parent.childNodes.item(index);
    if (child !== null && child.nodeType === 1) {
      result.push(child as Element);
    }
  }

  return result;
}

function directChild(parent: Element, name: string): Element | undefined {
  return directElementChildren(parent).find(
    (element) => elementName(element) === name,
  );
}

function createSiblingElement(parent: Element, name: string): Element {
  const document = parent.ownerDocument;
  const namespace = parent.namespaceURI;

  if (namespace !== null) {
    return document.createElementNS(namespace, name);
  }

  return document.createElement(name);
}

function insertByOrder(
  parent: Element,
  child: Element,
  desiredName: string,
  order: readonly string[],
): void {
  const desiredRank = order.indexOf(desiredName);
  const nextElement = directElementChildren(parent).find((candidate) => {
    const candidateRank = order.indexOf(elementName(candidate));
    return candidateRank !== -1 && candidateRank > desiredRank;
  });

  if (nextElement === undefined) {
    parent.appendChild(child);
  } else {
    parent.insertBefore(child, nextElement);
  }
}

function removeIfElementEmpty(element: Element): void {
  if (directElementChildren(element).length === 0) {
    element.parentNode?.removeChild(element);
  }
}

function parseNoteXml(rawXml: string): {
  document: Document;
  noteElement: Element;
} | undefined {
  const parser = new DOMParser();
  const document = parser.parseFromString(rawXml, "application/xml");
  const root = document.documentElement;

  if (root === null || elementName(root) !== "note") {
    return undefined;
  }

  return { document, noteElement: root };
}

function serializeNoteXml(document: Document): string {
  return new XMLSerializer().serializeToString(document.documentElement);
}

function ensureNotations(noteElement: Element): Element {
  const existing = directChild(noteElement, "notations");
  if (existing !== undefined) {
    return existing;
  }

  const notations = createSiblingElement(noteElement, "notations");
  insertByOrder(noteElement, notations, "notations", NOTE_CHILD_ORDER);
  return notations;
}

function ensureArticulations(notations: Element): Element {
  const existing = directChild(notations, "articulations");
  if (existing !== undefined) {
    return existing;
  }

  const articulations = createSiblingElement(notations, "articulations");
  insertByOrder(
    notations,
    articulations,
    "articulations",
    NOTATIONS_CHILD_ORDER,
  );
  return articulations;
}

function validateTarget(
  score: Score,
  eventId: string,
):
  | {
      ok: true;
      target: ResolvedArticulationEvent;
      sourceXml: string;
    }
  | { ok: false; result: ArticulationApplyResult } {
  const target = resolveArticulationEvent(score, eventId);

  if (target === undefined) {
    return {
      ok: false,
      result: failure(
        "target-not-found",
        "대상 음표 이벤트를 찾을 수 없습니다.",
      ),
    };
  }

  if (target.item.rest || target.item.grace || target.item.chord) {
    return {
      ok: false,
      result: failure(
        "invalid-target",
        "쉼표, 꾸밈음 또는 화음 구성음에는 이 명령을 적용할 수 없습니다.",
      ),
    };
  }

  return {
    ok: true,
    target,
    // Notes created by editing commands carry no source XML; synthesize it
    // from the model so articulations work on input-created notes too.
    sourceXml: target.item.rawXml ?? noteToRawXml(target.item),
  };
}

function clonedNote(
  score: Score,
  target: ResolvedArticulationEvent,
): { score: Score; note: Note } {
  const clonedScore = structuredClone(score);
  const item =
    clonedScore.parts[target.partIndex].measures[target.measureIndex].items[
      target.itemIndex
    ];

  return { score: clonedScore, note: item as Note };
}

function isArticulationKind(value: unknown): value is ArticulationKind {
  return (
    typeof value === "string" &&
    ARTICULATION_KINDS.includes(value as ArticulationKind)
  );
}

function isNoteheadValue(value: unknown): value is NoteheadValue {
  return (
    typeof value === "string" &&
    NOTEHEAD_VALUES.includes(value as NoteheadValue)
  );
}

function isTremoloMarks(value: unknown): value is 1 | 2 | 3 {
  return value === 1 || value === 2 || value === 3;
}

function addArticulation(
  score: Score,
  parameters: AddArticulationParameters,
): ArticulationApplyResult {
  const validated = validateTarget(score, parameters.eventId);
  if (!validated.ok) {
    return validated.result;
  }

  if (!isArticulationKind(parameters.kind)) {
    return failure(
      "invalid-articulation",
      "지원하지 않는 아티큘레이션 종류입니다.",
    );
  }

  const parsed = parseNoteXml(validated.sourceXml);
  if (parsed === undefined) {
    return failure(
      "unsupported-note",
      "음표의 원본 MusicXML을 해석할 수 없습니다.",
    );
  }

  const notations = directChild(parsed.noteElement, "notations");
  const articulations =
    notations === undefined
      ? undefined
      : directChild(notations, "articulations");

  if (
    articulations !== undefined &&
    directChild(articulations, parameters.kind) !== undefined
  ) {
    return failure(
      "articulation-already-exists",
      "해당 아티큘레이션이 이미 설정되어 있습니다.",
    );
  }

  const targetArticulations = ensureArticulations(
    notations ?? ensureNotations(parsed.noteElement),
  );
  targetArticulations.appendChild(
    createSiblingElement(targetArticulations, parameters.kind),
  );

  const cloned = clonedNote(score, validated.target);
  cloned.note.rawXml = serializeNoteXml(parsed.document);

  return {
    ok: true,
    score: cloned.score,
    inverse: {
      type: "RemoveArticulation",
      parameters: {
        eventId: parameters.eventId,
        kind: parameters.kind,
      },
    },
  };
}

function removeArticulation(
  score: Score,
  parameters: RemoveArticulationParameters,
): ArticulationApplyResult {
  const validated = validateTarget(score, parameters.eventId);
  if (!validated.ok) {
    return validated.result;
  }

  if (!isArticulationKind(parameters.kind)) {
    return failure(
      "invalid-articulation",
      "지원하지 않는 아티큘레이션 종류입니다.",
    );
  }

  const parsed = parseNoteXml(validated.sourceXml);
  if (parsed === undefined) {
    return failure(
      "unsupported-note",
      "음표의 원본 MusicXML을 해석할 수 없습니다.",
    );
  }

  const notations = directChild(parsed.noteElement, "notations");
  const articulations =
    notations === undefined
      ? undefined
      : directChild(notations, "articulations");
  const articulation =
    articulations === undefined
      ? undefined
      : directChild(articulations, parameters.kind);

  if (
    notations === undefined ||
    articulations === undefined ||
    articulation === undefined
  ) {
    return failure(
      "articulation-not-found",
      "삭제할 아티큘레이션이 없습니다.",
    );
  }

  articulations.removeChild(articulation);
  removeIfElementEmpty(articulations);
  removeIfElementEmpty(notations);

  const cloned = clonedNote(score, validated.target);
  cloned.note.rawXml = serializeNoteXml(parsed.document);

  return {
    ok: true,
    score: cloned.score,
    inverse: {
      type: "AddArticulation",
      parameters: {
        eventId: parameters.eventId,
        kind: parameters.kind,
      },
    },
  };
}

function setTremolo(
  score: Score,
  parameters: SetTremoloParameters,
): ArticulationApplyResult {
  const validated = validateTarget(score, parameters.eventId);
  if (!validated.ok) {
    return validated.result;
  }

  if (!isTremoloMarks(parameters.marks)) {
    return failure(
      "invalid-tremolo",
      "트레몰로 획 수는 1, 2 또는 3이어야 합니다.",
    );
  }

  const parsed = parseNoteXml(validated.sourceXml);
  if (parsed === undefined) {
    return failure(
      "unsupported-note",
      "음표의 원본 MusicXML을 해석할 수 없습니다.",
    );
  }

  const existingNotations = directChild(parsed.noteElement, "notations");
  const existingTremolo =
    existingNotations === undefined
      ? undefined
      : directChild(existingNotations, "tremolo");
  const previousMarks =
    existingTremolo === undefined
      ? undefined
      : Number(existingTremolo.getAttribute("marks"));

  if (
    existingTremolo !== undefined &&
    previousMarks === parameters.marks
  ) {
    return failure(
      "tremolo-already-set",
      "같은 트레몰로가 이미 설정되어 있습니다.",
    );
  }

  if (existingTremolo !== undefined) {
    existingNotations?.removeChild(existingTremolo);
  }

  const notations =
    existingNotations ?? ensureNotations(parsed.noteElement);
  const tremolo = createSiblingElement(notations, "tremolo");
  tremolo.setAttribute("type", "single");
  tremolo.setAttribute("marks", String(parameters.marks));
  notations.appendChild(tremolo);

  const cloned = clonedNote(score, validated.target);
  cloned.note.rawXml = serializeNoteXml(parsed.document);

  const inverse: ArticulationCommand =
    previousMarks === 1 || previousMarks === 2 || previousMarks === 3
      ? {
          type: "SetTremolo",
          parameters: {
            eventId: parameters.eventId,
            marks: previousMarks,
          },
        }
      : {
          type: "RemoveTremolo",
          parameters: { eventId: parameters.eventId },
        };

  return { ok: true, score: cloned.score, inverse };
}

function removeTremolo(
  score: Score,
  parameters: RemoveTremoloParameters,
): ArticulationApplyResult {
  const validated = validateTarget(score, parameters.eventId);
  if (!validated.ok) {
    return validated.result;
  }

  const parsed = parseNoteXml(validated.sourceXml);
  if (parsed === undefined) {
    return failure(
      "unsupported-note",
      "음표의 원본 MusicXML을 해석할 수 없습니다.",
    );
  }

  const notations = directChild(parsed.noteElement, "notations");
  const tremolo =
    notations === undefined ? undefined : directChild(notations, "tremolo");

  if (notations === undefined || tremolo === undefined) {
    return failure("tremolo-not-found", "삭제할 트레몰로가 없습니다.");
  }

  const marks = Number(tremolo.getAttribute("marks"));
  if (!isTremoloMarks(marks)) {
    return failure(
      "invalid-tremolo",
      "기존 트레몰로의 획 수가 올바르지 않습니다.",
    );
  }

  notations.removeChild(tremolo);
  removeIfElementEmpty(notations);

  const cloned = clonedNote(score, validated.target);
  cloned.note.rawXml = serializeNoteXml(parsed.document);

  return {
    ok: true,
    score: cloned.score,
    inverse: {
      type: "SetTremolo",
      parameters: {
        eventId: parameters.eventId,
        marks,
      },
    },
  };
}

function setNotehead(
  score: Score,
  parameters: SetNoteheadParameters,
): ArticulationApplyResult {
  const validated = validateTarget(score, parameters.eventId);
  if (!validated.ok) {
    return validated.result;
  }

  if (!isNoteheadValue(parameters.notehead)) {
    return failure(
      "invalid-notehead",
      "지원하지 않는 음표 머리 모양입니다.",
    );
  }

  const parsed = parseNoteXml(validated.sourceXml);
  if (parsed === undefined) {
    return failure(
      "unsupported-note",
      "음표의 원본 MusicXML을 해석할 수 없습니다.",
    );
  }

  const existing = directChild(parsed.noteElement, "notehead");
  const previousValue = existing?.textContent?.trim();

  if (existing !== undefined && previousValue === parameters.notehead) {
    return failure(
      "notehead-already-set",
      "같은 음표 머리가 이미 설정되어 있습니다.",
    );
  }

  if (existing !== undefined) {
    parsed.noteElement.removeChild(existing);
  }

  const notehead = createSiblingElement(parsed.noteElement, "notehead");
  notehead.appendChild(parsed.document.createTextNode(parameters.notehead));
  insertByOrder(
    parsed.noteElement,
    notehead,
    "notehead",
    NOTE_CHILD_ORDER,
  );

  const cloned = clonedNote(score, validated.target);
  cloned.note.rawXml = serializeNoteXml(parsed.document);

  const inverse: ArticulationCommand = isNoteheadValue(previousValue)
    ? {
        type: "SetNotehead",
        parameters: {
          eventId: parameters.eventId,
          notehead: previousValue,
        },
      }
    : {
        type: "RemoveNotehead",
        parameters: { eventId: parameters.eventId },
      };

  return { ok: true, score: cloned.score, inverse };
}

function removeNotehead(
  score: Score,
  parameters: RemoveNoteheadParameters,
): ArticulationApplyResult {
  const validated = validateTarget(score, parameters.eventId);
  if (!validated.ok) {
    return validated.result;
  }

  const parsed = parseNoteXml(validated.sourceXml);
  if (parsed === undefined) {
    return failure(
      "unsupported-note",
      "음표의 원본 MusicXML을 해석할 수 없습니다.",
    );
  }

  const notehead = directChild(parsed.noteElement, "notehead");
  if (notehead === undefined) {
    return failure("notehead-not-found", "삭제할 음표 머리가 없습니다.");
  }

  const previousValue = notehead.textContent?.trim();
  if (!isNoteheadValue(previousValue)) {
    return failure(
      "invalid-notehead",
      "기존 음표 머리 값이 지원되지 않습니다.",
    );
  }

  parsed.noteElement.removeChild(notehead);

  const cloned = clonedNote(score, validated.target);
  cloned.note.rawXml = serializeNoteXml(parsed.document);

  return {
    ok: true,
    score: cloned.score,
    inverse: {
      type: "SetNotehead",
      parameters: {
        eventId: parameters.eventId,
        notehead: previousValue,
      },
    },
  };
}

export function applyArticulationCommand(
  score: Score,
  command: ArticulationCommand,
): ArticulationApplyResult {
  switch (command.type) {
    case "AddArticulation":
      return addArticulation(score, command.parameters);
    case "RemoveArticulation":
      return removeArticulation(score, command.parameters);
    case "SetTremolo":
      return setTremolo(score, command.parameters);
    case "RemoveTremolo":
      return removeTremolo(score, command.parameters);
    case "SetNotehead":
      return setNotehead(score, command.parameters);
    case "RemoveNotehead":
      return removeNotehead(score, command.parameters);
  }
}
