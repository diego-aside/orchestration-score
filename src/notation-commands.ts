import type { CatalogClef } from "./instrument-catalog.ts";
import type { Measure, Raw, Score } from "./musicxml.ts";

export type NotationCommandType =
  | "SetClef"
  | "SetKeySignature"
  | "SetTimeSignature"
  | "SetBarline"
  | "RemoveBarline";

/*
 * removeAttributes is set only by generated inverses: when the forward
 * command created the measure's attributes item, the inverse removes that
 * item again after applying, so undo restores the document exactly instead
 * of leaving a redundant attributes block that renders mid-score.
 */
export interface SetClefParameters {
  partId: string;
  measureNumber: string;
  staff: number;
  sign: "G" | "F" | "C";
  line: number;
  removeAttributes?: boolean;
}

export interface SetKeySignatureParameters {
  partId: string;
  measureNumber: string;
  fifths: number;
  removeAttributes?: boolean;
}

export interface SetTimeSignatureParameters {
  partId: string;
  measureNumber: string;
  beats: number;
  beatType: number;
  removeAttributes?: boolean;
}

export type BarStyle =
  | "regular"
  | "light-light"
  | "light-heavy"
  | "heavy-light"
  | "heavy-heavy"
  | "dashed"
  | "dotted"
  | "short"
  | "tick"
  | "none";

export interface SetBarlineParameters {
  partId: string;
  measureNumber: string;
  location: "left" | "right";
  barStyle: BarStyle;
}

export interface RemoveBarlineParameters {
  partId: string;
  measureNumber: string;
  location: "left" | "right";
}

export type NotationCommand =
  | { type: "SetClef"; parameters: SetClefParameters }
  | { type: "SetKeySignature"; parameters: SetKeySignatureParameters }
  | { type: "SetTimeSignature"; parameters: SetTimeSignatureParameters }
  | { type: "SetBarline"; parameters: SetBarlineParameters }
  | { type: "RemoveBarline"; parameters: RemoveBarlineParameters };

export type NotationApplyResult =
  | { ok: true; score: Score; inverse: NotationCommand }
  | { ok: false; error: { code: string; message: string } };

export interface EffectiveAttributes {
  divisions: number;
  fifths: number;
  beats: number;
  beatType: number;
  staves: number;
  clefs: CatalogClef[];
}

interface ParsedAttributes {
  divisions?: number;
  fifths?: number;
  beats?: number;
  beatType?: number;
  staves?: number;
  clefs?: CatalogClef[];
}

const ATTRIBUTE_ORDER = [
  "divisions",
  "key",
  "time",
  "transpose",
  "staves",
  "clef",
] as const;

const BAR_STYLES: readonly BarStyle[] = [
  "regular",
  "light-light",
  "light-heavy",
  "heavy-light",
  "heavy-heavy",
  "dashed",
  "dotted",
  "short",
  "tick",
  "none",
];

function failure(code: string, message: string): NotationApplyResult {
  return { ok: false, error: { code, message } };
}

function isIntegerMeasureNumber(value: string): boolean {
  if (value.trim() === "") {
    return false;
  }
  return Number.isInteger(Number(value));
}

function findTarget(
  score: Score,
  partId: string,
  measureNumber: string,
):
  | { partIndex: number; measureIndex: number }
  | { error: NotationApplyResult } {
  if (!isIntegerMeasureNumber(measureNumber)) {
    return {
      error: failure(
        "non-integer-measure-number",
        "마디 번호는 정수여야 합니다.",
      ),
    };
  }

  const partIndex = score.parts.findIndex((part) => part.id === partId);
  if (partIndex < 0) {
    return {
      error: failure(
        "target-not-found",
        "지정한 파트 또는 마디를 찾을 수 없습니다.",
      ),
    };
  }

  const measureIndex = score.parts[partIndex].measures.findIndex(
    (measure) => measure.number === measureNumber,
  );
  if (measureIndex < 0) {
    return {
      error: failure(
        "target-not-found",
        "지정한 파트 또는 마디를 찾을 수 없습니다.",
      ),
    };
  }

  return { partIndex, measureIndex };
}

function isAttributesRaw(item: unknown): item is Raw {
  return (
    typeof item === "object" &&
    item !== null &&
    "kind" in item &&
    item.kind === "raw" &&
    "xml" in item &&
    typeof item.xml === "string" &&
    item.xml.startsWith("<attributes>")
  );
}

function integerElement(xml: string, name: string): number | undefined {
  const match = xml.match(
    new RegExp(`<${name}(?:\\s[^>]*)?>\\s*(-?\\d+)\\s*</${name}>`),
  );
  if (!match) {
    return undefined;
  }

  const value = Number(match[1]);
  return Number.isInteger(value) ? value : undefined;
}

function parseAttributes(xml: string): ParsedAttributes {
  const parsed: ParsedAttributes = {
    divisions: integerElement(xml, "divisions"),
    staves: integerElement(xml, "staves"),
  };

  const key = xml.match(/<key(?:\s[^>]*)?>[\s\S]*?<\/key>/);
  if (key) {
    parsed.fifths = integerElement(key[0], "fifths");
  }

  const time = xml.match(/<time(?:\s[^>]*)?>[\s\S]*?<\/time>/);
  if (time) {
    parsed.beats = integerElement(time[0], "beats");
    parsed.beatType = integerElement(time[0], "beat-type");
  }

  const clefs: CatalogClef[] = [];
  const clefPattern = /<clef([^>]*)?>([\s\S]*?)<\/clef>/g;
  let clefMatch: RegExpExecArray | null;
  while ((clefMatch = clefPattern.exec(xml)) !== null) {
    const signMatch = clefMatch[2].match(
      /<sign(?:\s[^>]*)?>\s*([GFC])\s*<\/sign>/,
    );
    const line = integerElement(clefMatch[2], "line");
    if (signMatch && line !== undefined) {
      const numberMatch = (clefMatch[1] ?? "").match(/number="(\d+)"/);
      clefs.push({
        sign: signMatch[1] as CatalogClef["sign"],
        line,
        ...(numberMatch
          ? { number: Number.parseInt(numberMatch[1], 10) }
          : {}),
      });
    }
  }

  if (clefs.length > 0) {
    parsed.clefs = clefs;
  }

  return parsed;
}

function applyParsedAttributes(
  current: EffectiveAttributes,
  parsed: ParsedAttributes,
): EffectiveAttributes {
  return {
    divisions: parsed.divisions ?? current.divisions,
    fifths: parsed.fifths ?? current.fifths,
    beats: parsed.beats ?? current.beats,
    beatType: parsed.beatType ?? current.beatType,
    staves: parsed.staves ?? current.staves,
    clefs: parsed.clefs
      ? parsed.clefs.map((clef) => ({ ...clef }))
      : current.clefs.map((clef) => ({ ...clef })),
  };
}

export function effectiveAttributes(
  score: Score,
  partId: string,
  measureNumber: string,
): EffectiveAttributes | undefined {
  const part = score.parts.find((candidate) => candidate.id === partId);
  if (!part) {
    return undefined;
  }

  const targetIndex = part.measures.findIndex(
    (measure) => measure.number === measureNumber,
  );
  if (targetIndex < 0) {
    return undefined;
  }

  let current: EffectiveAttributes = {
    divisions: 1,
    fifths: 0,
    beats: 4,
    beatType: 4,
    staves: 1,
    clefs: [{ sign: "G", line: 2 }],
  };

  for (let index = 0; index <= targetIndex; index += 1) {
    for (const item of part.measures[index].items) {
      if (isAttributesRaw(item)) {
        current = applyParsedAttributes(current, parseAttributes(item.xml));
      }
    }
  }

  return current;
}

function clefXml(clef: CatalogClef): string {
  const number =
    clef.number !== undefined ? ` number="${clef.number}"` : "";
  return `<clef${number}><sign>${clef.sign}</sign><line>${clef.line}</line></clef>`;
}

function buildAttributesXml(attributes: EffectiveAttributes): string {
  const staves =
    attributes.staves > 1 ? `<staves>${attributes.staves}</staves>` : "";
  const clefs = Array.from(
    { length: attributes.staves },
    (_, index) =>
      attributes.clefs[index] ??
      attributes.clefs[attributes.clefs.length - 1] ?? {
        sign: "G" as const,
        line: 2,
      },
  )
    .map(clefXml)
    .join("");

  return (
    "<attributes>" +
    `<divisions>${attributes.divisions}</divisions>` +
    `<key><fifths>${attributes.fifths}</fifths></key>` +
    `<time><beats>${attributes.beats}</beats>` +
    `<beat-type>${attributes.beatType}</beat-type></time>` +
    staves +
    clefs +
    "</attributes>"
  );
}

function ensureAttributesItem(
  measure: Measure,
  inherited: EffectiveAttributes,
): number {
  const existingIndex = measure.items.findIndex(isAttributesRaw);
  if (existingIndex >= 0) {
    return existingIndex;
  }

  measure.items.unshift({
    kind: "raw",
    xml: buildAttributesXml(inherited),
  });
  return 0;
}

function replaceElement(
  xml: string,
  elementName: string,
  replacement: string,
): string | undefined {
  const pattern = new RegExp(
    `<${elementName}(?:\\s[^>]*)?>[\\s\\S]*?</${elementName}>`,
  );
  if (!pattern.test(xml)) {
    return undefined;
  }
  return xml.replace(pattern, replacement);
}

function insertOrderedElement(
  xml: string,
  elementName: (typeof ATTRIBUTE_ORDER)[number],
  elementXml: string,
): string {
  const targetOrder = ATTRIBUTE_ORDER.indexOf(elementName);
  let insertionIndex = "<attributes>".length;

  for (let index = 0; index < targetOrder; index += 1) {
    const earlierName = ATTRIBUTE_ORDER[index];
    const pattern = new RegExp(
      `<${earlierName}(?:\\s[^>]*)?>[\\s\\S]*?</${earlierName}>`,
      "g",
    );
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(xml)) !== null) {
      insertionIndex = Math.max(insertionIndex, match.index + match[0].length);
    }
  }

  return (
    xml.slice(0, insertionIndex) +
    elementXml +
    xml.slice(insertionIndex)
  );
}

function setClef(
  score: Score,
  parameters: SetClefParameters,
): NotationApplyResult {
  const target = findTarget(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if ("error" in target) {
    return target.error;
  }

  const attributes = effectiveAttributes(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if (!attributes) {
    return failure(
      "target-not-found",
      "지정한 파트 또는 마디를 찾을 수 없습니다.",
    );
  }

  if (
    !Number.isInteger(parameters.staff) ||
    parameters.staff < 1 ||
    parameters.staff > attributes.staves
  ) {
    return failure("invalid-staff", "유효하지 않은 보표 번호입니다.");
  }

  if (
    !["G", "F", "C"].includes(parameters.sign) ||
    !Number.isInteger(parameters.line) ||
    parameters.line < 1 ||
    parameters.line > 5
  ) {
    return failure("invalid-clef", "유효하지 않은 음자리표입니다.");
  }

  const previous =
    attributes.clefs[parameters.staff - 1] ??
    attributes.clefs[0] ??
    ({ sign: "G", line: 2 } satisfies CatalogClef);

  const nextScore = structuredClone(score);
  const measure =
    nextScore.parts[target.partIndex].measures[target.measureIndex];
  const hadAttributes = measure.items.some(isAttributesRaw);
  const attributeIndex = ensureAttributesItem(measure, attributes);
  const raw = measure.items[attributeIndex] as Raw;
  const explicit = parseAttributes(raw.xml).clefs ?? [];
  const clefs: CatalogClef[] = [];

  for (let index = 0; index < attributes.staves; index += 1) {
    clefs.push({
      ...(explicit[index] ??
        attributes.clefs[index] ??
        attributes.clefs[0] ?? { sign: "G" as const, line: 2 }),
    });
  }

  const changedNumber = clefs[parameters.staff - 1]?.number;
  clefs[parameters.staff - 1] = {
    sign: parameters.sign,
    line: parameters.line,
    ...(changedNumber !== undefined ? { number: changedNumber } : {}),
  };

  const withoutClefs = raw.xml.replace(
    /<clef(?:\s[^>]*)?>[\s\S]*?<\/clef>/g,
    "",
  );
  raw.xml = withoutClefs.replace(
    /<\/attributes>$/,
    `${clefs.map(clefXml).join("")}</attributes>`,
  );

  if (parameters.removeAttributes === true) {
    measure.items.splice(attributeIndex, 1);
  }

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "SetClef",
      parameters: {
        ...parameters,
        sign: previous.sign,
        line: previous.line,
        removeAttributes: !hadAttributes,
      },
    },
  };
}

function setKeySignature(
  score: Score,
  parameters: SetKeySignatureParameters,
): NotationApplyResult {
  const target = findTarget(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if ("error" in target) {
    return target.error;
  }

  if (
    !Number.isInteger(parameters.fifths) ||
    parameters.fifths < -7 ||
    parameters.fifths > 7
  ) {
    return failure("invalid-fifths", "조표의 5도 값은 -7부터 7까지여야 합니다.");
  }

  const attributes = effectiveAttributes(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if (!attributes) {
    return failure(
      "target-not-found",
      "지정한 파트 또는 마디를 찾을 수 없습니다.",
    );
  }

  const nextScore = structuredClone(score);
  const measure =
    nextScore.parts[target.partIndex].measures[target.measureIndex];
  const hadAttributes = measure.items.some(isAttributesRaw);
  const attributeIndex = ensureAttributesItem(measure, attributes);
  const raw = measure.items[attributeIndex] as Raw;
  const keyXml = `<key><fifths>${parameters.fifths}</fifths></key>`;
  const replaced = replaceElement(raw.xml, "key", keyXml);
  raw.xml =
    replaced ?? insertOrderedElement(raw.xml, "key", keyXml);

  if (parameters.removeAttributes === true) {
    measure.items.splice(attributeIndex, 1);
  }

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "SetKeySignature",
      parameters: {
        ...parameters,
        fifths: attributes.fifths,
        removeAttributes: !hadAttributes,
      },
    },
  };
}

function hasExplicitTime(measure: Measure): boolean {
  return measure.items.some(
    (item) =>
      isAttributesRaw(item) &&
      /<time(?:\s[^>]*)?>[\s\S]*?<\/time>/.test(item.xml),
  );
}

function setTimeSignature(
  score: Score,
  parameters: SetTimeSignatureParameters,
): NotationApplyResult {
  const target = findTarget(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if ("error" in target) {
    return target.error;
  }

  if (
    !Number.isInteger(parameters.beats) ||
    parameters.beats < 1 ||
    parameters.beats > 12 ||
    ![2, 4, 8, 16].includes(parameters.beatType)
  ) {
    return failure(
      "invalid-time-signature",
      "유효하지 않은 박자표입니다.",
    );
  }

  const attributes = effectiveAttributes(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if (!attributes) {
    return failure(
      "target-not-found",
      "지정한 파트 또는 마디를 찾을 수 없습니다.",
    );
  }

  const part = score.parts[target.partIndex];
  let affectedEnd = part.measures.length;
  for (
    let index = target.measureIndex + 1;
    index < part.measures.length;
    index += 1
  ) {
    if (hasExplicitTime(part.measures[index])) {
      affectedEnd = index;
      break;
    }
  }

  const affected = part.measures.slice(target.measureIndex, affectedEnd);

  if (
    affected.some((measure) =>
      measure.items.some(
        (item) => item.kind === "note" && item.rest === false,
      ),
    )
  ) {
    return failure(
      "time-change-blocked-by-notes",
      "음표가 있는 구간에서는 박자표를 변경할 수 없습니다.",
    );
  }

  if (
    affected.some((measure) =>
      measure.items.some((item) => item.kind === "backup"),
    )
  ) {
    return failure(
      "multi-staff-time-change-unsupported",
      "여러 보표가 있는 구간의 박자표 변경은 지원되지 않습니다.",
    );
  }

  const duration =
    attributes.divisions *
    parameters.beats *
    (4 / parameters.beatType);
  const nextScore = structuredClone(score);
  const nextPart = nextScore.parts[target.partIndex];

  for (
    let index = target.measureIndex;
    index < affectedEnd;
    index += 1
  ) {
    for (const item of nextPart.measures[index].items) {
      if (item.kind === "note" && item.rest) {
        item.duration = duration;
        // Keep the rest's type as it was: inventing a type where the
        // original had none (the parser yields "" for a missing <type>)
        // would make undo leave the document changed.
        if (item.type !== undefined && item.type !== "") {
          item.type = "whole";
        }
      }
    }
  }

  const measure = nextPart.measures[target.measureIndex];
  const hadAttributes = measure.items.some(isAttributesRaw);
  const attributeIndex = ensureAttributesItem(measure, attributes);
  const raw = measure.items[attributeIndex] as Raw;
  const timeXml =
    `<time><beats>${parameters.beats}</beats>` +
    `<beat-type>${parameters.beatType}</beat-type></time>`;
  const replaced = replaceElement(raw.xml, "time", timeXml);
  raw.xml =
    replaced ?? insertOrderedElement(raw.xml, "time", timeXml);

  if (parameters.removeAttributes === true) {
    measure.items.splice(attributeIndex, 1);
  }

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "SetTimeSignature",
      parameters: {
        ...parameters,
        beats: attributes.beats,
        beatType: attributes.beatType,
        removeAttributes: !hadAttributes,
      },
    },
  };
}

function isBarlineRaw(
  item: unknown,
  location?: "left" | "right",
): item is Raw {
  if (
    typeof item !== "object" ||
    item === null ||
    !("kind" in item) ||
    item.kind !== "raw" ||
    !("xml" in item) ||
    typeof item.xml !== "string"
  ) {
    return false;
  }

  const match = item.xml.match(
    /^<barline\s+location=["'](left|right)["'][^>]*>/,
  );
  return Boolean(match && (location === undefined || match[1] === location));
}

function barStyleFromXml(xml: string): BarStyle | undefined {
  const match = xml.match(
    /<bar-style(?:\s[^>]*)?>\s*([^<]+?)\s*<\/bar-style>/,
  );
  if (!match || !BAR_STYLES.includes(match[1] as BarStyle)) {
    return undefined;
  }
  return match[1] as BarStyle;
}

function makeBarlineXml(
  location: "left" | "right",
  barStyle: BarStyle,
): string {
  return (
    `<barline location="${location}">` +
    `<bar-style>${barStyle}</bar-style></barline>`
  );
}

function setBarline(
  score: Score,
  parameters: SetBarlineParameters,
): NotationApplyResult {
  const target = findTarget(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if ("error" in target) {
    return target.error;
  }

  if (
    !["left", "right"].includes(parameters.location) ||
    !BAR_STYLES.includes(parameters.barStyle)
  ) {
    return failure("invalid-barline", "유효하지 않은 마디선입니다.");
  }

  const nextScore = structuredClone(score);
  const measure =
    nextScore.parts[target.partIndex].measures[target.measureIndex];
  const existingIndex = measure.items.findIndex((item) =>
    isBarlineRaw(item, parameters.location),
  );
  const xml = makeBarlineXml(parameters.location, parameters.barStyle);

  if (existingIndex >= 0) {
    const existing = measure.items[existingIndex] as Raw;
    const previousStyle = barStyleFromXml(existing.xml) ?? "regular";
    existing.xml = existing.xml.replace(
      /<bar-style(?:\s[^>]*)?>[\s\S]*?<\/bar-style>/,
      `<bar-style>${parameters.barStyle}</bar-style>`,
    );

    return {
      ok: true,
      score: nextScore,
      inverse: {
        type: "SetBarline",
        parameters: {
          ...parameters,
          barStyle: previousStyle,
        },
      },
    };
  }

  const barline: Raw = { kind: "raw", xml };
  if (parameters.location === "right") {
    measure.items.push(barline);
  } else {
    let insertionIndex = 0;
    while (
      insertionIndex < measure.items.length &&
      measure.items[insertionIndex].kind === "raw"
    ) {
      insertionIndex += 1;
    }
    measure.items.splice(insertionIndex, 0, barline);
  }

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "RemoveBarline",
      parameters: {
        partId: parameters.partId,
        measureNumber: parameters.measureNumber,
        location: parameters.location,
      },
    },
  };
}

function removeBarline(
  score: Score,
  parameters: RemoveBarlineParameters,
): NotationApplyResult {
  const target = findTarget(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if ("error" in target) {
    return target.error;
  }

  if (!["left", "right"].includes(parameters.location)) {
    return failure("invalid-barline", "유효하지 않은 마디선 위치입니다.");
  }

  const measure =
    score.parts[target.partIndex].measures[target.measureIndex];
  const existingIndex = measure.items.findIndex((item) =>
    isBarlineRaw(item, parameters.location),
  );
  if (existingIndex < 0) {
    return failure(
      "barline-not-found",
      "삭제할 마디선을 찾을 수 없습니다.",
    );
  }

  const existing = measure.items[existingIndex] as Raw;
  const removedStyle = barStyleFromXml(existing.xml) ?? "regular";
  const nextScore = structuredClone(score);
  nextScore.parts[target.partIndex].measures[target.measureIndex].items.splice(
    existingIndex,
    1,
  );

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "SetBarline",
      parameters: {
        partId: parameters.partId,
        measureNumber: parameters.measureNumber,
        location: parameters.location,
        barStyle: removedStyle,
      },
    },
  };
}

export function applyNotationCommand(
  score: Score,
  command: NotationCommand,
): NotationApplyResult {
  switch (command.type) {
    case "SetClef":
      return setClef(score, command.parameters);
    case "SetKeySignature":
      return setKeySignature(score, command.parameters);
    case "SetTimeSignature":
      return setTimeSignature(score, command.parameters);
    case "SetBarline":
      return setBarline(score, command.parameters);
    case "RemoveBarline":
      return removeBarline(score, command.parameters);
  }
}
