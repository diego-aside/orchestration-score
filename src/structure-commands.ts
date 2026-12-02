import {
  findInstrument,
  INSTRUMENT_CATALOG,
  transposeDiatonic,
  type CatalogClef,
  type InstrumentEntry,
} from "./instrument-catalog.ts";
import type { Item, Measure, Part, Raw, Score } from "./musicxml.ts";

export type StructureCommandType =
  | "AddPart"
  | "RemovePart"
  | "ReorderPart"
  | "ChangeInstrument";

export type PartPosition =
  | { index: number }
  | { afterPartId: string };

export interface AddPartParameters {
  instrumentId: string;
  partName?: string;
  position?: PartPosition;
  measures: number;
  restDuration: number;
  divisions: number;
  fifths: number;
  beats: number;
  beatType: number;
  partId?: string;
  snapshot?: Part;
}

export interface RemovePartParameters {
  partId: string;
}

export interface ReorderPartParameters {
  partId: string;
  toIndex: number;
}

export interface ChangeInstrumentParameters {
  partId: string;
  instrumentId: string;
  partName?: string;
  clef?: CatalogClef;
}

export type StructureCommand =
  | { type: "AddPart"; parameters: AddPartParameters }
  | { type: "RemovePart"; parameters: RemovePartParameters }
  | { type: "ReorderPart"; parameters: ReorderPartParameters }
  | { type: "ChangeInstrument"; parameters: ChangeInstrumentParameters };

export type StructureApplyResult =
  | { ok: true; score: Score; inverse: StructureCommand }
  | { ok: false; error: { code: string; message: string } };

interface ParsedAttributes {
  divisions: number;
  fifths: number;
  beats: number;
  beatType: number;
  staves: number;
  clef?: CatalogClef;
}

function failure(code: string, message: string): StructureApplyResult {
  return {
    ok: false,
    error: { code, message },
  };
}

function success(
  score: Score,
  inverse: StructureCommand,
): StructureApplyResult {
  return {
    ok: true,
    score,
    inverse,
  };
}

function cloneScore(score: Score): Score {
  return structuredClone(score);
}

function clonePart(part: Part): Part {
  return structuredClone(part);
}

function isRaw(item: Item): item is Raw {
  return item.kind === "raw";
}

function elementText(xml: string, tagName: string): string | undefined {
  const expression = new RegExp(
    `<${tagName}(?:\\s[^>]*)?>\\s*([^<]*?)\\s*</${tagName}>`,
    "i",
  );
  const match = expression.exec(xml);
  return match?.[1]?.trim();
}

function integerElement(xml: string, tagName: string): number | undefined {
  const text = elementText(xml, tagName);
  if (text === undefined || !/^-?\d+$/.test(text)) {
    return undefined;
  }

  const value = Number(text);
  return Number.isSafeInteger(value) ? value : undefined;
}

function isAttributesXml(xml: string): boolean {
  return /<attributes(?:\s[^>]*)?>/i.test(xml);
}

function findMeasureOneAttributes(part: Part): Raw | undefined {
  const measureOne =
    part.measures.find((measure) => measure.number === "1") ??
    part.measures[0];

  return measureOne?.items.find(
    (item): item is Raw => isRaw(item) && isAttributesXml(item.xml),
  );
}

function parseClef(xml: string): CatalogClef | undefined {
  const clefMatch =
    /<clef(?:\s[^>]*)?>([\s\S]*?)<\/clef>/i.exec(xml);
  if (clefMatch === null) {
    return undefined;
  }

  const sign = elementText(clefMatch[1], "sign");
  const line = integerElement(clefMatch[1], "line");

  if (
    (sign !== "G" && sign !== "F" && sign !== "C") ||
    line === undefined
  ) {
    return undefined;
  }

  return { sign, line };
}

function parseAttributes(xml: string): ParsedAttributes {
  return {
    divisions: integerElement(xml, "divisions") ?? 24,
    fifths: integerElement(xml, "fifths") ?? 0,
    beats: integerElement(xml, "beats") ?? 4,
    beatType: integerElement(xml, "beat-type") ?? 4,
    staves: integerElement(xml, "staves") ?? 1,
    clef: parseClef(xml),
  };
}

function recoverInstrumentId(partName: string): string {
  const matched = INSTRUMENT_CATALOG.find(
    (entry) =>
      entry.nameKo === partName ||
      entry.nameEn === partName ||
      entry.id === partName,
  );

  return matched?.id ?? "flute";
}

function firstRestDuration(part: Part): number {
  for (const measure of part.measures) {
    for (const item of measure.items) {
      if (
        item.kind === "note" &&
        item.rest &&
        typeof item.duration === "number" &&
        Number.isFinite(item.duration) &&
        item.duration > 0
      ) {
        return item.duration;
      }
    }
  }

  return 96;
}

function resolveInsertIndex(
  score: Score,
  position: PartPosition | undefined,
): number | StructureApplyResult {
  if (position === undefined) {
    return score.parts.length;
  }

  if ("index" in position) {
    if (
      !Number.isInteger(position.index) ||
      position.index < 0 ||
      position.index > score.parts.length
    ) {
      return failure(
        "position-out-of-range",
        "파트를 추가할 위치가 올바르지 않습니다.",
      );
    }

    return position.index;
  }

  const afterIndex = score.parts.findIndex(
    (part) => part.id === position.afterPartId,
  );
  if (afterIndex < 0) {
    return failure(
      "position-target-not-found",
      "지정한 기준 파트를 찾을 수 없습니다.",
    );
  }

  return afterIndex + 1;
}

function clefXml(clef: CatalogClef): string {
  return `<clef><sign>${clef.sign}</sign><line>${clef.line}</line></clef>`;
}

export function nextPartId(score: Score): string {
  let maximum = 0;
  let foundNumericPartId = false;

  for (const part of score.parts) {
    const match = /^P(\d+)$/.exec(part.id);
    if (match === null) {
      continue;
    }

    const value = Number(match[1]);
    if (Number.isSafeInteger(value)) {
      foundNumericPartId = true;
      maximum = Math.max(maximum, value);
    }
  }

  return foundNumericPartId ? `P${maximum + 1}` : "P1";
}

export function buildPartAttributesXml(
  entry: InstrumentEntry,
  divisions: number,
  fifths: number,
  beats: number,
  beatType: number,
  clef?: CatalogClef,
): string {
  const diatonic = transposeDiatonic(entry);
  const transpose =
    diatonic !== 0 || entry.transposeSemitones !== 0
      ? `<transpose><diatonic>${diatonic}</diatonic><chromatic>${entry.transposeSemitones}</chromatic></transpose>`
      : "";

  const firstClef = clef ?? entry.clefs[0];
  const secondClef = entry.clefs[1] ?? entry.clefs[0];
  const staves = entry.staves === 2 ? "<staves>2</staves>" : "";
  const clefs =
    entry.staves === 2
      ? `${clefXml(firstClef)}${clefXml(secondClef)}`
      : clefXml(firstClef);

  return `<attributes><divisions>${divisions}</divisions><key><fifths>${fifths}</fifths></key><time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time>${transpose}${staves}${clefs}</attributes>`;
}

function createRest(staff: number, duration: number): Item {
  return {
    kind: "note",
    rest: true,
    duration,
    type: "whole",
    voice: 1,
    staff,
    chord: false,
    grace: false,
  };
}

function createMeasures(
  count: number,
  restDuration: number,
  entry: InstrumentEntry,
  attributesXml: string,
): Measure[] {
  const measures: Measure[] = [];

  for (let index = 0; index < count; index += 1) {
    const items: Item[] = [];

    if (index === 0) {
      items.push({
        kind: "raw",
        xml: attributesXml,
      });
    }

    items.push(createRest(1, restDuration));

    if (entry.staves === 2) {
      items.push({
        kind: "backup",
        duration: restDuration,
      });
      items.push(createRest(2, restDuration));
    }

    measures.push({
      number: String(index + 1),
      items,
    });
  }

  return measures;
}

function validateAddPartParameters(
  parameters: AddPartParameters,
): StructureApplyResult | null {
  if (
    !Number.isInteger(parameters.measures) ||
    parameters.measures < 1 ||
    parameters.measures > 200
  ) {
    return failure(
      "invalid-measures",
      "마디 수는 1에서 200 사이의 정수여야 합니다.",
    );
  }

  if (
    !Number.isFinite(parameters.restDuration) ||
    parameters.restDuration <= 0
  ) {
    return failure(
      "invalid-rest-duration",
      "쉼표 길이는 양의 유한한 수여야 합니다.",
    );
  }

  if (
    !Number.isInteger(parameters.divisions) ||
    parameters.divisions < 1 ||
    parameters.divisions > 1000
  ) {
    return failure(
      "invalid-divisions",
      "divisions는 1에서 1000 사이의 정수여야 합니다.",
    );
  }

  if (
    !Number.isInteger(parameters.fifths) ||
    parameters.fifths < -7 ||
    parameters.fifths > 7
  ) {
    return failure(
      "invalid-fifths",
      "조표의 fifths 값은 -7에서 7 사이의 정수여야 합니다.",
    );
  }

  if (
    !Number.isInteger(parameters.beats) ||
    parameters.beats < 1 ||
    parameters.beats > 12
  ) {
    return failure(
      "invalid-beats",
      "박자 수는 1에서 12 사이의 정수여야 합니다.",
    );
  }

  if (
    parameters.beatType !== 2 &&
    parameters.beatType !== 4 &&
    parameters.beatType !== 8 &&
    parameters.beatType !== 16
  ) {
    return failure(
      "invalid-beat-type",
      "박자 단위는 2, 4, 8, 16 중 하나여야 합니다.",
    );
  }

  return null;
}

function applyAddPart(
  score: Score,
  parameters: AddPartParameters,
): StructureApplyResult {
  const partId =
    parameters.partId ??
    parameters.snapshot?.id ??
    nextPartId(score);

  if (score.parts.some((part) => part.id === partId)) {
    return failure(
      "part-id-exists",
      `파트 ID "${partId}"가 이미 존재합니다.`,
    );
  }

  const resolvedIndex = resolveInsertIndex(score, parameters.position);
  if (typeof resolvedIndex !== "number") {
    return resolvedIndex;
  }

  let newPart: Part;

  if (parameters.snapshot !== undefined) {
    newPart = clonePart(parameters.snapshot);
    newPart.id = partId;
  } else {
    const entry = findInstrument(parameters.instrumentId);
    if (entry === null) {
      return failure(
        "instrument-not-found",
        "지정한 악기를 찾을 수 없습니다.",
      );
    }

    const validationError = validateAddPartParameters(parameters);
    if (validationError !== null) {
      return validationError;
    }

    const attributesXml = buildPartAttributesXml(
      entry,
      parameters.divisions,
      parameters.fifths,
      parameters.beats,
      parameters.beatType,
    );

    newPart = {
      id: partId,
      name: parameters.partName ?? entry.nameKo,
      measures: createMeasures(
        parameters.measures,
        parameters.restDuration,
        entry,
        attributesXml,
      ),
    };
  }

  const nextScore = cloneScore(score);
  nextScore.parts.splice(resolvedIndex, 0, newPart);

  return success(nextScore, {
    type: "RemovePart",
    parameters: { partId },
  });
}

function applyRemovePart(
  score: Score,
  parameters: RemovePartParameters,
): StructureApplyResult {
  const index = score.parts.findIndex(
    (part) => part.id === parameters.partId,
  );
  if (index < 0) {
    return failure(
      "target-not-found",
      "삭제할 파트를 찾을 수 없습니다.",
    );
  }

  if (score.parts.length === 1) {
    return failure(
      "cannot-remove-last-part",
      "악보의 마지막 파트는 삭제할 수 없습니다.",
    );
  }

  const removedPart = clonePart(score.parts[index]);
  const attributes = findMeasureOneAttributes(removedPart);
  const parsed = attributes === undefined
    ? {
        divisions: 24,
        fifths: 0,
        beats: 4,
        beatType: 4,
        staves: 1,
      }
    : parseAttributes(attributes.xml);

  const nextScore = cloneScore(score);
  nextScore.parts.splice(index, 1);

  return success(nextScore, {
    type: "AddPart",
    parameters: {
      instrumentId: recoverInstrumentId(removedPart.name),
      partName: removedPart.name,
      position: { index },
      measures: removedPart.measures.length,
      restDuration: firstRestDuration(removedPart),
      divisions: parsed.divisions,
      fifths: parsed.fifths,
      beats: parsed.beats,
      beatType: parsed.beatType,
      partId: removedPart.id,
      snapshot: removedPart,
    },
  });
}

function applyReorderPart(
  score: Score,
  parameters: ReorderPartParameters,
): StructureApplyResult {
  const originalIndex = score.parts.findIndex(
    (part) => part.id === parameters.partId,
  );
  if (originalIndex < 0) {
    return failure(
      "target-not-found",
      "이동할 파트를 찾을 수 없습니다.",
    );
  }

  if (
    !Number.isInteger(parameters.toIndex) ||
    parameters.toIndex < 0 ||
    parameters.toIndex >= score.parts.length
  ) {
    return failure(
      "position-out-of-range",
      "파트를 이동할 위치가 올바르지 않습니다.",
    );
  }

  const nextScore = cloneScore(score);

  if (originalIndex !== parameters.toIndex) {
    const [part] = nextScore.parts.splice(originalIndex, 1);
    nextScore.parts.splice(parameters.toIndex, 0, part);
  }

  return success(nextScore, {
    type: "ReorderPart",
    parameters: {
      partId: parameters.partId,
      toIndex: originalIndex,
    },
  });
}

function applyChangeInstrument(
  score: Score,
  parameters: ChangeInstrumentParameters,
): StructureApplyResult {
  const partIndex = score.parts.findIndex(
    (part) => part.id === parameters.partId,
  );
  if (partIndex < 0) {
    return failure(
      "target-not-found",
      "악기를 변경할 파트를 찾을 수 없습니다.",
    );
  }

  const entry = findInstrument(parameters.instrumentId);
  if (entry === null) {
    return failure(
      "instrument-not-found",
      "지정한 악기를 찾을 수 없습니다.",
    );
  }

  const currentPart = score.parts[partIndex];
  const attributesItem = findMeasureOneAttributes(currentPart);
  if (attributesItem === undefined) {
    return failure(
      "missing-attributes",
      "첫 번째 마디에 attributes 정보가 없어 악기를 변경할 수 없습니다.",
    );
  }

  const parsed = parseAttributes(attributesItem.xml);
  if (parsed.staves !== entry.staves) {
    return failure(
      "staves-mismatch",
      "보표 수가 다른 악기로는 변경할 수 없습니다. 기존 파트를 삭제한 뒤 새 파트를 추가해 주세요.",
    );
  }

  const previousName = currentPart.name;
  const previousInstrumentId = recoverInstrumentId(previousName);
  const previousClef = parsed.clef;

  const nextScore = cloneScore(score);
  const nextPart = nextScore.parts[partIndex];
  nextPart.name = parameters.partName ?? entry.nameKo;

  const nextAttributesItem = findMeasureOneAttributes(nextPart);
  if (nextAttributesItem === undefined) {
    return failure(
      "missing-attributes",
      "첫 번째 마디에 attributes 정보가 없어 악기를 변경할 수 없습니다.",
    );
  }

  nextAttributesItem.xml = buildPartAttributesXml(
    entry,
    parsed.divisions,
    parsed.fifths,
    parsed.beats,
    parsed.beatType,
    parameters.clef ?? entry.clefs[0],
  );

  const inverseParameters: ChangeInstrumentParameters = {
    partId: parameters.partId,
    instrumentId: previousInstrumentId,
    partName: previousName,
  };

  if (previousClef !== undefined) {
    inverseParameters.clef = previousClef;
  }

  return success(nextScore, {
    type: "ChangeInstrument",
    parameters: inverseParameters,
  });
}

export function applyStructureCommand(
  score: Score,
  command: StructureCommand,
): StructureApplyResult {
  switch (command.type) {
    case "AddPart":
      return applyAddPart(score, command.parameters);
    case "RemovePart":
      return applyRemovePart(score, command.parameters);
    case "ReorderPart":
      return applyReorderPart(score, command.parameters);
    case "ChangeInstrument":
      return applyChangeInstrument(score, command.parameters);
  }
}
