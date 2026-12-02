import type { Measure, Note, Raw, Score } from "./musicxml.ts";

export type LineCommandType =
  | "AddSlur"
  | "RemoveSlur"
  | "AddHairpin"
  | "RemoveHairpin"
  | "AddEnding"
  | "RemoveEnding"
  | "AddRepeat"
  | "RemoveRepeat";

export interface AddSlurParameters {
  startEventId: string;
  endEventId: string;
}

export interface RemoveSlurParameters {
  startEventId: string;
  endEventId: string;
}

export interface AddHairpinParameters {
  startEventId: string;
  endEventId: string;
  kind: "crescendo" | "diminuendo";
}

export interface RemoveHairpinParameters {
  startEventId: string;
  endEventId: string;
}

export interface AddEndingParameters {
  partId: string;
  measureNumber: string;
  number: string;
  type: "start" | "stop" | "discontinue";
}

export interface RemoveEndingParameters {
  partId: string;
  measureNumber: string;
}

export interface AddRepeatParameters {
  partId: string;
  measureNumber: string;
  location: "left" | "right";
  direction: "forward" | "backward";
  times?: number;
}

export interface RemoveRepeatParameters {
  partId: string;
  measureNumber: string;
  location: "left" | "right";
}

export type LineCommand =
  | { type: "AddSlur"; parameters: AddSlurParameters }
  | { type: "RemoveSlur"; parameters: RemoveSlurParameters }
  | { type: "AddHairpin"; parameters: AddHairpinParameters }
  | { type: "RemoveHairpin"; parameters: RemoveHairpinParameters }
  | { type: "AddEnding"; parameters: AddEndingParameters }
  | { type: "RemoveEnding"; parameters: RemoveEndingParameters }
  | { type: "AddRepeat"; parameters: AddRepeatParameters }
  | { type: "RemoveRepeat"; parameters: RemoveRepeatParameters };

export type LineApplyResult =
  | { ok: true; score: Score; inverse: LineCommand }
  | { ok: false; error: { code: string; message: string } };

export interface ResolvedLineEvent {
  partIndex: number;
  measureIndex: number;
  itemIndex: number;
  item: Note;
}

interface EnumeratedLineEvent extends ResolvedLineEvent {
  id: string;
}

interface LocatedMeasure {
  partIndex: number;
  measureIndex: number;
  measure: Measure;
}

const BARLINE_PATTERN =
  /^<barline\s+location=["'](left|right)["'][^>]*>/;

const ENDING_PATTERN =
  /<ending\b[^>]*(?:\/>|>[\s\S]*?<\/ending\s*>)/;

const REPEAT_PATTERN =
  /<repeat\b[^>]*(?:\/>|>[\s\S]*?<\/repeat\s*>)/;

const BAR_STYLE_PATTERN =
  /<bar-style\b[^>]*(?:\/>|>[\s\S]*?<\/bar-style\s*>)/;

const DIRECTION_WEDGE_PATTERN =
  /^<direction\b[\s\S]*?<wedge\b[^>]*\btype=["'](crescendo|diminuendo|stop)["'][^>]*\/?>[\s\S]*<\/direction\s*>\s*$/;

function failure(code: string, message: string): LineApplyResult {
  return { ok: false, error: { code, message } };
}

function canonicalNumber(value: number): string {
  return Object.is(value, -0) ? "0" : String(value);
}

function attributeValue(xml: string, name: string): string | undefined {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(
    `\\b${escapedName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
  ).exec(xml);
  return match?.[1] ?? match?.[2];
}

function escapeXmlAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function forwardDuration(xml: string): number {
  const forward = /<forward\b[^>]*>([\s\S]*?)<\/forward\s*>/.exec(xml);
  if (!forward) {
    return 0;
  }

  const duration = /<duration\b[^>]*>\s*([^<]+?)\s*<\/duration\s*>/.exec(
    forward[1],
  );
  if (!duration) {
    return 0;
  }

  const value = Number(duration[1]);
  return Number.isFinite(value) ? value : 0;
}

function enumerateLineEvents(score: Score): EnumeratedLineEvent[] {
  const events: EnumeratedLineEvent[] = [];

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
          cursor += forwardDuration(item.xml);
          chordAnchor = undefined;
          return;
        }

        const onset =
          item.chord && chordAnchor !== undefined ? chordAnchor : cursor;
        const ordinalKey = `${canonicalNumber(item.staff)}\u0000${canonicalNumber(item.voice)}\u0000${canonicalNumber(onset)}`;
        const ordinal = ordinals.get(ordinalKey) ?? 0;
        ordinals.set(ordinalKey, ordinal + 1);

        const id =
          `${encodeURIComponent(part.id)}:` +
          `${encodeURIComponent(measure.number)}:` +
          `s${canonicalNumber(item.staff)}:` +
          `v${canonicalNumber(item.voice)}:` +
          `o${canonicalNumber(onset)}:` +
          `${ordinal}`;

        events.push({
          id,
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

export function listLineEventIds(score: Score): string[] {
  return enumerateLineEvents(score).map((event) => event.id);
}

export function resolveLineEvent(
  score: Score,
  eventId: string,
): ResolvedLineEvent | undefined {
  const event = enumerateLineEvents(score).find(
    (candidate) => candidate.id === eventId,
  );
  if (!event) {
    return undefined;
  }

  return {
    partIndex: event.partIndex,
    measureIndex: event.measureIndex,
    itemIndex: event.itemIndex,
    item: event.item,
  };
}

function isValidPitchedTarget(note: Note): boolean {
  return (
    !note.rest &&
    !note.grace &&
    !note.chord &&
    note.step !== undefined &&
    note.octave !== undefined
  );
}

function comesAfter(
  start: ResolvedLineEvent,
  end: ResolvedLineEvent,
): boolean {
  return (
    end.measureIndex > start.measureIndex ||
    (end.measureIndex === start.measureIndex &&
      end.itemIndex > start.itemIndex)
  );
}

function locateMeasure(
  score: Score,
  partId: string,
  measureNumber: string,
): LocatedMeasure | undefined {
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

function barlineLocation(raw: Raw): "left" | "right" | undefined {
  const match = BARLINE_PATTERN.exec(raw.xml);
  return match?.[1] as "left" | "right" | undefined;
}

function findBarlineIndex(
  measure: Measure,
  location: "left" | "right",
): number {
  return measure.items.findIndex(
    (item) =>
      item.kind === "raw" &&
      barlineLocation(item) === location,
  );
}

function barlineHasChildren(xml: string): boolean {
  return (
    BAR_STYLE_PATTERN.test(xml) ||
    ENDING_PATTERN.test(xml) ||
    REPEAT_PATTERN.test(xml)
  );
}

function insertBarlineChild(
  xml: string,
  child: string,
  kind: "ending" | "repeat",
): string {
  if (kind === "repeat") {
    return xml.replace(/<\/barline\s*>\s*$/, `${child}</barline>`);
  }

  const opening = BARLINE_PATTERN.exec(xml);
  if (!opening) {
    return xml;
  }

  const barStyle = BAR_STYLE_PATTERN.exec(xml);
  const insertAt = barStyle
    ? (barStyle.index ?? 0) + barStyle[0].length
    : opening[0].length;

  return `${xml.slice(0, insertAt)}${child}${xml.slice(insertAt)}`;
}

function insertNewBarline(
  measure: Measure,
  location: "left" | "right",
  xml: string,
): void {
  const raw: Raw = { kind: "raw", xml };

  if (location === "right") {
    measure.items.push(raw);
    return;
  }

  let insertionIndex = 0;
  while (
    insertionIndex < measure.items.length &&
    measure.items[insertionIndex].kind === "raw"
  ) {
    insertionIndex += 1;
  }
  measure.items.splice(insertionIndex, 0, raw);
}

function wedgeKind(raw: Raw | undefined):
  | "crescendo"
  | "diminuendo"
  | "stop"
  | undefined {
  if (!raw) {
    return undefined;
  }

  const match = DIRECTION_WEDGE_PATTERN.exec(raw.xml);
  return match?.[1] as
    | "crescendo"
    | "diminuendo"
    | "stop"
    | undefined;
}

function rawImmediatelyBefore(
  score: Score,
  event: ResolvedLineEvent,
): Raw | undefined {
  if (event.itemIndex <= 0) {
    return undefined;
  }

  const item =
    score.parts[event.partIndex].measures[event.measureIndex].items[
      event.itemIndex - 1
    ];
  return item?.kind === "raw" ? item : undefined;
}

function applyAddSlur(
  score: Score,
  parameters: AddSlurParameters,
): LineApplyResult {
  const start = resolveLineEvent(score, parameters.startEventId);
  const end = resolveLineEvent(score, parameters.endEventId);

  if (!start || !end) {
    return failure("target-not-found", "슬러를 적용할 음표를 찾을 수 없습니다.");
  }
  if (!isValidPitchedTarget(start.item) || !isValidPitchedTarget(end.item)) {
    return failure("invalid-target", "슬러는 일반 단일 음표에만 적용할 수 있습니다.");
  }
  if (
    start.partIndex !== end.partIndex ||
    start.item.staff !== end.item.staff ||
    start.item.voice !== end.item.voice
  ) {
    return failure(
      "slur-target-not-found",
      "슬러의 두 음표는 같은 파트, 보표, 성부에 있어야 합니다.",
    );
  }
  if (!comesAfter(start, end)) {
    return failure(
      "slur-target-not-found",
      "슬러의 끝 음표는 시작 음표보다 뒤에 있어야 합니다.",
    );
  }
  if (
    start.item.slurs?.some((slur) => slur.type === "start") ||
    end.item.slurs?.some((slur) => slur.type === "stop")
  ) {
    return failure("slur-already-exists", "해당 위치에 슬러가 이미 있습니다.");
  }

  const next = structuredClone(score);
  const nextStart = resolveLineEvent(next, parameters.startEventId);
  const nextEnd = resolveLineEvent(next, parameters.endEventId);
  if (!nextStart || !nextEnd) {
    return failure("target-not-found", "슬러를 적용할 음표를 찾을 수 없습니다.");
  }

  nextStart.item.slurs = [
    ...(nextStart.item.slurs ?? []),
    { type: "start" },
  ];
  nextEnd.item.slurs = [
    ...(nextEnd.item.slurs ?? []),
    { type: "stop" },
  ];

  return {
    ok: true,
    score: next,
    inverse: {
      type: "RemoveSlur",
      parameters: { ...parameters },
    },
  };
}

function applyRemoveSlur(
  score: Score,
  parameters: RemoveSlurParameters,
): LineApplyResult {
  const start = resolveLineEvent(score, parameters.startEventId);
  const end = resolveLineEvent(score, parameters.endEventId);

  if (!start || !end) {
    return failure("target-not-found", "슬러를 제거할 음표를 찾을 수 없습니다.");
  }
  if (!isValidPitchedTarget(start.item) || !isValidPitchedTarget(end.item)) {
    return failure("invalid-target", "슬러는 일반 단일 음표에만 적용할 수 있습니다.");
  }
  if (
    !start.item.slurs?.some((slur) => slur.type === "start") ||
    !end.item.slurs?.some((slur) => slur.type === "stop")
  ) {
    return failure("slur-not-found", "제거할 슬러를 찾을 수 없습니다.");
  }

  const next = structuredClone(score);
  const nextStart = resolveLineEvent(next, parameters.startEventId);
  const nextEnd = resolveLineEvent(next, parameters.endEventId);
  if (!nextStart || !nextEnd) {
    return failure("target-not-found", "슬러를 제거할 음표를 찾을 수 없습니다.");
  }

  const startIndex = nextStart.item.slurs?.findIndex(
    (slur) => slur.type === "start",
  ) ?? -1;
  const endIndex = nextEnd.item.slurs?.findIndex(
    (slur) => slur.type === "stop",
  ) ?? -1;

  nextStart.item.slurs?.splice(startIndex, 1);
  nextEnd.item.slurs?.splice(endIndex, 1);

  if (nextStart.item.slurs?.length === 0) {
    delete nextStart.item.slurs;
  }
  if (nextEnd.item.slurs?.length === 0) {
    delete nextEnd.item.slurs;
  }

  return {
    ok: true,
    score: next,
    inverse: {
      type: "AddSlur",
      parameters: { ...parameters },
    },
  };
}

function applyAddHairpin(
  score: Score,
  parameters: AddHairpinParameters,
): LineApplyResult {
  if (
    parameters.kind !== "crescendo" &&
    parameters.kind !== "diminuendo"
  ) {
    return failure("invalid-parameters", "올바르지 않은 헤어핀 종류입니다.");
  }

  const start = resolveLineEvent(score, parameters.startEventId);
  const end = resolveLineEvent(score, parameters.endEventId);

  if (!start || !end) {
    return failure("target-not-found", "헤어핀을 적용할 음표를 찾을 수 없습니다.");
  }
  if (!isValidPitchedTarget(start.item) || !isValidPitchedTarget(end.item)) {
    return failure("invalid-target", "헤어핀은 일반 단일 음표에만 적용할 수 있습니다.");
  }
  if (start.partIndex !== end.partIndex || !comesAfter(start, end)) {
    return failure(
      "hairpin-target-not-found",
      "헤어핀의 끝 음표는 같은 파트의 시작 음표보다 뒤에 있어야 합니다.",
    );
  }

  const existingStart = wedgeKind(rawImmediatelyBefore(score, start));
  const existingEnd = wedgeKind(rawImmediatelyBefore(score, end));
  if (
    existingStart === "crescendo" ||
    existingStart === "diminuendo" ||
    existingEnd === "stop"
  ) {
    return failure(
      "hairpin-already-exists",
      "해당 위치에 헤어핀이 이미 있습니다.",
    );
  }

  const next = structuredClone(score);
  const startDirection: Raw = {
    kind: "raw",
    xml:
      `<direction placement="below"><direction-type>` +
      `<wedge type="${parameters.kind}"/>` +
      `</direction-type></direction>`,
  };
  const stopDirection: Raw = {
    kind: "raw",
    xml:
      `<direction placement="below"><direction-type>` +
      `<wedge type="stop"/>` +
      `</direction-type></direction>`,
  };

  const endMeasure =
    next.parts[end.partIndex].measures[end.measureIndex];
  endMeasure.items.splice(end.itemIndex, 0, stopDirection);

  const startMeasure =
    next.parts[start.partIndex].measures[start.measureIndex];
  startMeasure.items.splice(start.itemIndex, 0, startDirection);

  return {
    ok: true,
    score: next,
    inverse: {
      type: "RemoveHairpin",
      parameters: {
        startEventId: parameters.startEventId,
        endEventId: parameters.endEventId,
      },
    },
  };
}

function applyRemoveHairpin(
  score: Score,
  parameters: RemoveHairpinParameters,
): LineApplyResult {
  const start = resolveLineEvent(score, parameters.startEventId);
  const end = resolveLineEvent(score, parameters.endEventId);

  if (!start || !end) {
    return failure("target-not-found", "헤어핀을 제거할 음표를 찾을 수 없습니다.");
  }

  const startKind = wedgeKind(rawImmediatelyBefore(score, start));
  const endKind = wedgeKind(rawImmediatelyBefore(score, end));
  if (
    (startKind !== "crescendo" && startKind !== "diminuendo") ||
    endKind !== "stop"
  ) {
    return failure("hairpin-not-found", "제거할 헤어핀을 찾을 수 없습니다.");
  }

  const next = structuredClone(score);
  const removals = [
    {
      partIndex: start.partIndex,
      measureIndex: start.measureIndex,
      itemIndex: start.itemIndex - 1,
    },
    {
      partIndex: end.partIndex,
      measureIndex: end.measureIndex,
      itemIndex: end.itemIndex - 1,
    },
  ].sort((a, b) => {
    if (a.partIndex !== b.partIndex) {
      return b.partIndex - a.partIndex;
    }
    if (a.measureIndex !== b.measureIndex) {
      return b.measureIndex - a.measureIndex;
    }
    return b.itemIndex - a.itemIndex;
  });

  for (const removal of removals) {
    next.parts[removal.partIndex].measures[
      removal.measureIndex
    ].items.splice(removal.itemIndex, 1);
  }

  return {
    ok: true,
    score: next,
    inverse: {
      type: "AddHairpin",
      parameters: {
        startEventId: parameters.startEventId,
        endEventId: parameters.endEventId,
        kind: startKind,
      },
    },
  };
}

function applyAddEnding(
  score: Score,
  parameters: AddEndingParameters,
): LineApplyResult {
  const located = locateMeasure(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if (!located) {
    return failure("target-not-found", "종지선을 적용할 마디를 찾을 수 없습니다.");
  }
  if (
    parameters.number.length === 0 ||
    !["start", "stop", "discontinue"].includes(parameters.type)
  ) {
    return failure("invalid-parameters", "올바르지 않은 반복 종지 정보입니다.");
  }

  const barlineIndex = findBarlineIndex(located.measure, "right");
  if (
    barlineIndex >= 0 &&
    located.measure.items[barlineIndex].kind === "raw" &&
    ENDING_PATTERN.test(located.measure.items[barlineIndex].xml)
  ) {
    return failure(
      "ending-already-exists",
      "오른쪽 마디선에 반복 종지가 이미 있습니다.",
    );
  }

  const next = structuredClone(score);
  const nextLocated = locateMeasure(
    next,
    parameters.partId,
    parameters.measureNumber,
  );
  if (!nextLocated) {
    return failure("target-not-found", "종지선을 적용할 마디를 찾을 수 없습니다.");
  }

  const ending =
    `<ending number="${escapeXmlAttribute(parameters.number)}"` +
    ` type="${parameters.type}"/>`;
  const nextBarlineIndex = findBarlineIndex(nextLocated.measure, "right");

  if (nextBarlineIndex < 0) {
    insertNewBarline(
      nextLocated.measure,
      "right",
      `<barline location="right">${ending}</barline>`,
    );
  } else {
    const barline = nextLocated.measure.items[nextBarlineIndex];
    if (barline.kind === "raw") {
      barline.xml = insertBarlineChild(barline.xml, ending, "ending");
    }
  }

  return {
    ok: true,
    score: next,
    inverse: {
      type: "RemoveEnding",
      parameters: {
        partId: parameters.partId,
        measureNumber: parameters.measureNumber,
      },
    },
  };
}

function applyRemoveEnding(
  score: Score,
  parameters: RemoveEndingParameters,
): LineApplyResult {
  const located = locateMeasure(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if (!located) {
    return failure("target-not-found", "종지선을 제거할 마디를 찾을 수 없습니다.");
  }

  const barlineIndex = findBarlineIndex(located.measure, "right");
  if (barlineIndex < 0) {
    return failure("ending-not-found", "제거할 반복 종지를 찾을 수 없습니다.");
  }

  const barline = located.measure.items[barlineIndex];
  if (barline.kind !== "raw") {
    return failure("ending-not-found", "제거할 반복 종지를 찾을 수 없습니다.");
  }

  const endingMatch = ENDING_PATTERN.exec(barline.xml);
  if (!endingMatch) {
    return failure("ending-not-found", "제거할 반복 종지를 찾을 수 없습니다.");
  }

  const number = attributeValue(endingMatch[0], "number") ?? "";
  const type = attributeValue(endingMatch[0], "type");
  if (
    type !== "start" &&
    type !== "stop" &&
    type !== "discontinue"
  ) {
    return failure("ending-not-found", "제거할 반복 종지를 찾을 수 없습니다.");
  }

  const next = structuredClone(score);
  const nextLocated = locateMeasure(
    next,
    parameters.partId,
    parameters.measureNumber,
  );
  if (!nextLocated) {
    return failure("target-not-found", "종지선을 제거할 마디를 찾을 수 없습니다.");
  }

  const nextIndex = findBarlineIndex(nextLocated.measure, "right");
  const nextBarline = nextLocated.measure.items[nextIndex];
  if (nextBarline.kind === "raw") {
    nextBarline.xml = nextBarline.xml.replace(ENDING_PATTERN, "");
    if (!barlineHasChildren(nextBarline.xml)) {
      nextLocated.measure.items.splice(nextIndex, 1);
    }
  }

  return {
    ok: true,
    score: next,
    inverse: {
      type: "AddEnding",
      parameters: {
        partId: parameters.partId,
        measureNumber: parameters.measureNumber,
        number,
        type,
      },
    },
  };
}

function applyAddRepeat(
  score: Score,
  parameters: AddRepeatParameters,
): LineApplyResult {
  const located = locateMeasure(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if (!located) {
    return failure("target-not-found", "반복 기호를 적용할 마디를 찾을 수 없습니다.");
  }
  if (parameters.location !== "left" && parameters.location !== "right") {
    return failure("invalid-barline", "올바르지 않은 마디선 위치입니다.");
  }
  if (
    (parameters.direction !== "forward" &&
      parameters.direction !== "backward") ||
    (parameters.times !== undefined &&
      (!Number.isInteger(parameters.times) ||
        parameters.times <= 0 ||
        parameters.direction !== "backward"))
  ) {
    return failure("invalid-parameters", "올바르지 않은 반복 기호 정보입니다.");
  }

  const barlineIndex = findBarlineIndex(
    located.measure,
    parameters.location,
  );
  if (
    barlineIndex >= 0 &&
    located.measure.items[barlineIndex].kind === "raw" &&
    REPEAT_PATTERN.test(located.measure.items[barlineIndex].xml)
  ) {
    return failure(
      "repeat-already-exists",
      "해당 마디선에 반복 기호가 이미 있습니다.",
    );
  }

  const next = structuredClone(score);
  const nextLocated = locateMeasure(
    next,
    parameters.partId,
    parameters.measureNumber,
  );
  if (!nextLocated) {
    return failure("target-not-found", "반복 기호를 적용할 마디를 찾을 수 없습니다.");
  }

  const times =
    parameters.times === undefined ? "" : ` times="${parameters.times}"`;
  const repeat =
    `<repeat direction="${parameters.direction}"${times}/>`;
  const nextBarlineIndex = findBarlineIndex(
    nextLocated.measure,
    parameters.location,
  );

  if (nextBarlineIndex < 0) {
    insertNewBarline(
      nextLocated.measure,
      parameters.location,
      `<barline location="${parameters.location}">${repeat}</barline>`,
    );
  } else {
    const nextBarline = nextLocated.measure.items[nextBarlineIndex];
    if (nextBarline.kind === "raw") {
      nextBarline.xml = insertBarlineChild(
        nextBarline.xml,
        repeat,
        "repeat",
      );
    }
  }

  return {
    ok: true,
    score: next,
    inverse: {
      type: "RemoveRepeat",
      parameters: {
        partId: parameters.partId,
        measureNumber: parameters.measureNumber,
        location: parameters.location,
      },
    },
  };
}

function applyRemoveRepeat(
  score: Score,
  parameters: RemoveRepeatParameters,
): LineApplyResult {
  const located = locateMeasure(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if (!located) {
    return failure("target-not-found", "반복 기호를 제거할 마디를 찾을 수 없습니다.");
  }
  if (parameters.location !== "left" && parameters.location !== "right") {
    return failure("invalid-barline", "올바르지 않은 마디선 위치입니다.");
  }

  const barlineIndex = findBarlineIndex(
    located.measure,
    parameters.location,
  );
  if (barlineIndex < 0) {
    return failure("repeat-not-found", "제거할 반복 기호를 찾을 수 없습니다.");
  }

  const barline = located.measure.items[barlineIndex];
  if (barline.kind !== "raw") {
    return failure("repeat-not-found", "제거할 반복 기호를 찾을 수 없습니다.");
  }

  const repeatMatch = REPEAT_PATTERN.exec(barline.xml);
  if (!repeatMatch) {
    return failure("repeat-not-found", "제거할 반복 기호를 찾을 수 없습니다.");
  }

  const direction = attributeValue(repeatMatch[0], "direction");
  if (direction !== "forward" && direction !== "backward") {
    return failure("repeat-not-found", "제거할 반복 기호를 찾을 수 없습니다.");
  }

  const timesText = attributeValue(repeatMatch[0], "times");
  const times =
    timesText === undefined ? undefined : Number(timesText);

  const next = structuredClone(score);
  const nextLocated = locateMeasure(
    next,
    parameters.partId,
    parameters.measureNumber,
  );
  if (!nextLocated) {
    return failure("target-not-found", "반복 기호를 제거할 마디를 찾을 수 없습니다.");
  }

  const nextIndex = findBarlineIndex(
    nextLocated.measure,
    parameters.location,
  );
  const nextBarline = nextLocated.measure.items[nextIndex];
  if (nextBarline.kind === "raw") {
    nextBarline.xml = nextBarline.xml.replace(REPEAT_PATTERN, "");
    if (!barlineHasChildren(nextBarline.xml)) {
      nextLocated.measure.items.splice(nextIndex, 1);
    }
  }

  const inverseParameters: AddRepeatParameters = {
    partId: parameters.partId,
    measureNumber: parameters.measureNumber,
    location: parameters.location,
    direction,
  };
  if (times !== undefined) {
    inverseParameters.times = times;
  }

  return {
    ok: true,
    score: next,
    inverse: {
      type: "AddRepeat",
      parameters: inverseParameters,
    },
  };
}

export function applyLineCommand(
  score: Score,
  command: LineCommand,
): LineApplyResult {
  switch (command.type) {
    case "AddSlur":
      return applyAddSlur(score, command.parameters);
    case "RemoveSlur":
      return applyRemoveSlur(score, command.parameters);
    case "AddHairpin":
      return applyAddHairpin(score, command.parameters);
    case "RemoveHairpin":
      return applyRemoveHairpin(score, command.parameters);
    case "AddEnding":
      return applyAddEnding(score, command.parameters);
    case "RemoveEnding":
      return applyRemoveEnding(score, command.parameters);
    case "AddRepeat":
      return applyAddRepeat(score, command.parameters);
    case "RemoveRepeat":
      return applyRemoveRepeat(score, command.parameters);
  }
}
