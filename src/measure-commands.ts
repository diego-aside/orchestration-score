import type { Measure, Part, Raw, Score } from "./musicxml.ts";

export type MeasureCommandType =
  | "SplitMeasure"
  | "MergeMeasures"
  | "SetPickup";

export interface SplitMeasureParameters {
  partId: string;
  measureNumber: string;
  atOnset: number;
}

export interface MergeMeasuresParameters {
  partId: string;
  measureNumber: string;
}

export interface SetPickupParameters {
  partId: string;
  measureNumber: string;
  pickup: boolean;
}

export type MeasureCommand =
  | { type: "SplitMeasure"; parameters: SplitMeasureParameters }
  | { type: "MergeMeasures"; parameters: MergeMeasuresParameters }
  | { type: "SetPickup"; parameters: SetPickupParameters };

export type MeasureApplyResult =
  | { ok: true; score: Score; inverse: MeasureCommand }
  | { ok: false; error: { code: string; message: string } };

interface ParsedAttributes {
  divisions: number;
  beats: number;
  beatType: number;
}

function failure(code: string, message: string): MeasureApplyResult {
  return { ok: false, error: { code, message } };
}

function voiceKey(staff: number, voice: number): string {
  return `${staff}/${voice}`;
}

function isIntegerMeasureNumber(value: string): boolean {
  return /^(?:0|[1-9]\d*)$/.test(value);
}

function isAttributesRaw(item: Measure["items"][number]): item is Raw {
  return item.kind === "raw" && /<attributes(?:\s|>)/i.test(item.xml);
}

function currentPosition(cursors: Map<string, number>): number {
  let position = 0;
  for (const cursor of cursors.values()) {
    position = Math.max(position, cursor);
  }
  return position;
}

export function measureOnsets(measure: Measure): Map<number, number> {
  const result = new Map<number, number>();
  const cursors = new Map<string, number>();
  const previousNonChordOnsets = new Map<string, number>();

  for (let index = 0; index < measure.items.length; index += 1) {
    const item = measure.items[index];

    if (item.kind === "raw") {
      result.set(index, currentPosition(cursors));
      continue;
    }

    if (item.kind === "backup") {
      const onset = currentPosition(cursors);
      result.set(index, onset);

      for (const [key, cursor] of cursors) {
        cursors.set(key, Math.max(0, cursor - item.duration));
      }
      continue;
    }

    const key = voiceKey(item.staff, item.voice);
    const cursor = cursors.get(key) ?? 0;

    if (item.chord) {
      result.set(index, previousNonChordOnsets.get(key) ?? cursor);
      continue;
    }

    result.set(index, cursor);

    if (!item.grace) {
      previousNonChordOnsets.set(key, cursor);
      cursors.set(key, cursor + (item.duration ?? 0));
    }
  }

  return result;
}

export function measureVoiceTotals(measure: Measure): Map<string, number> {
  const totals = new Map<string, number>();

  for (const item of measure.items) {
    if (
      item.kind !== "note" ||
      item.chord ||
      item.grace
    ) {
      continue;
    }

    const key = voiceKey(item.staff, item.voice);
    totals.set(key, (totals.get(key) ?? 0) + (item.duration ?? 0));
  }

  return totals;
}

function maximumVoiceTotal(measure: Measure): number {
  let maximum = 0;
  for (const total of measureVoiceTotals(measure).values()) {
    maximum = Math.max(maximum, total);
  }
  return maximum;
}

function findPartAndMeasure(
  score: Score,
  partId: string,
  measureNumber: string,
): { part: Part; measureIndex: number } | undefined {
  const part = score.parts.find((candidate) => candidate.id === partId);
  if (!part) {
    return undefined;
  }

  const measureIndex = part.measures.findIndex(
    (measure) => measure.number === measureNumber,
  );
  if (measureIndex < 0) {
    return undefined;
  }

  return { part, measureIndex };
}

function tagText(xml: string, tagName: string): string | undefined {
  const expression = new RegExp(
    `<(?:[A-Za-z_][\\w.-]*:)?${tagName}\\b[^>]*>\\s*([^<]+?)\\s*</(?:[A-Za-z_][\\w.-]*:)?${tagName}\\s*>`,
    "i",
  );
  return expression.exec(xml)?.[1]?.trim();
}

function parsePositiveInteger(value: string | undefined): number | undefined {
  if (value === undefined || !/^[1-9]\d*$/.test(value)) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

function partAttributes(part: Part): ParsedAttributes | undefined {
  const firstMeasure = part.measures[0];
  if (!firstMeasure) {
    return undefined;
  }

  const attributesXml = firstMeasure.items
    .filter(isAttributesRaw)
    .map((item) => item.xml)
    .join("\n");

  if (attributesXml.length === 0) {
    return undefined;
  }

  const divisions = parsePositiveInteger(tagText(attributesXml, "divisions"));
  const beats = parsePositiveInteger(tagText(attributesXml, "beats"));
  const beatType = parsePositiveInteger(tagText(attributesXml, "beat-type"));

  if (
    divisions === undefined ||
    beats === undefined ||
    beatType === undefined
  ) {
    return undefined;
  }

  return { divisions, beats, beatType };
}

function fullMeasureDuration(part: Part): number | undefined {
  const attributes = partAttributes(part);
  if (!attributes) {
    return undefined;
  }

  const duration =
    attributes.beats * attributes.divisions * (4 / attributes.beatType);

  if (!Number.isSafeInteger(duration) || duration <= 0) {
    return undefined;
  }

  return duration;
}

function validateRenumberingTargets(
  measures: Measure[],
  startIndex: number,
): MeasureApplyResult | undefined {
  for (let index = startIndex; index < measures.length; index += 1) {
    if (!isIntegerMeasureNumber(measures[index].number)) {
      return failure(
        "non-integer-measure-number",
        "마디 번호가 정수 형식이 아니어서 마디 번호를 변경할 수 없습니다.",
      );
    }
  }

  return undefined;
}

function applySplitMeasure(
  score: Score,
  parameters: SplitMeasureParameters,
): MeasureApplyResult {
  if (!isIntegerMeasureNumber(parameters.measureNumber)) {
    return failure(
      "non-integer-measure-number",
      "대상 마디 번호는 정수 형식이어야 합니다.",
    );
  }

  const found = findPartAndMeasure(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if (!found) {
    return failure(
      "target-not-found",
      "분할할 파트 또는 마디를 찾을 수 없습니다.",
    );
  }

  const { part, measureIndex } = found;
  const measure = part.measures[measureIndex];
  const duration = maximumVoiceTotal(measure);

  if (duration === 0) {
    return failure(
      "empty-measure",
      "비어 있는 마디는 분할할 수 없습니다.",
    );
  }

  if (
    !Number.isInteger(parameters.atOnset) ||
    parameters.atOnset <= 0 ||
    parameters.atOnset >= duration
  ) {
    return failure(
      "invalid-split-point",
      "분할 지점은 마디 내부의 정수 위치여야 합니다.",
    );
  }

  if (measure.items.some((item) => item.kind === "backup")) {
    return failure(
      "multi-staff-split-unsupported",
      "여러 보표를 사용하는 마디는 아직 분할할 수 없습니다.",
    );
  }

  const onsets = measureOnsets(measure);

  for (let index = 0; index < measure.items.length; index += 1) {
    const item = measure.items[index];
    if (item.kind !== "note" || item.grace || item.rest) {
      continue;
    }

    const onset = onsets.get(index) ?? 0;
    const noteEnd = onset + (item.duration ?? 0);
    if (onset < parameters.atOnset && noteEnd > parameters.atOnset) {
      return failure(
        "note-crosses-split",
        "분할 지점을 가로지르는 음표가 있어 마디를 분할할 수 없습니다.",
      );
    }
  }

  const renumberingError = validateRenumberingTargets(
    part.measures,
    measureIndex + 1,
  );
  if (renumberingError) {
    return renumberingError;
  }

  const firstItems: Measure["items"] = [];
  const secondItems: Measure["items"] = [];
  let firstMovedItemIndex = Number.POSITIVE_INFINITY;

  for (let index = 0; index < measure.items.length; index += 1) {
    const item = measure.items[index];

    if (item.kind === "raw") {
      continue;
    }

    const onset = onsets.get(index) ?? 0;

    if (
      item.kind === "note" &&
      item.rest &&
      !item.grace &&
      !item.chord &&
      onset < parameters.atOnset &&
      onset + (item.duration ?? 0) > parameters.atOnset
    ) {
      const firstDuration = parameters.atOnset - onset;
      const secondDuration = (item.duration ?? 0) - firstDuration;

      firstItems.push({ ...item, duration: firstDuration });
      secondItems.push({ ...item, duration: secondDuration });
      firstMovedItemIndex = Math.min(firstMovedItemIndex, index);
      continue;
    }

    if (onset < parameters.atOnset) {
      firstItems.push(item);
    } else {
      secondItems.push(item);
      firstMovedItemIndex = Math.min(firstMovedItemIndex, index);
    }
  }

  for (let index = 0; index < measure.items.length; index += 1) {
    const item = measure.items[index];
    if (item.kind !== "raw") {
      continue;
    }

    if (index < firstMovedItemIndex) {
      const insertionIndex = firstItems.findIndex((candidate) => {
        const originalIndex = measure.items.indexOf(candidate);
        return originalIndex > index;
      });

      if (insertionIndex < 0) {
        firstItems.push(item);
      } else {
        firstItems.splice(insertionIndex, 0, item);
      }
    } else if (!isAttributesRaw(item)) {
      secondItems.push(item);
    }
  }

  const nextScore = structuredClone(score);
  const nextPart = nextScore.parts.find(
    (candidate) => candidate.id === parameters.partId,
  );
  if (!nextPart) {
    return failure(
      "target-not-found",
      "분할할 파트를 찾을 수 없습니다.",
    );
  }

  const firstNumber = Number(parameters.measureNumber);
  const firstMeasure: Measure = {
    number: parameters.measureNumber,
    items: structuredClone(firstItems),
    implicit: true,
  };
  const secondMeasure: Measure = {
    number: String(firstNumber + 1),
    items: structuredClone(secondItems).filter(
      (item) => !isAttributesRaw(item),
    ),
    implicit: true,
  };

  for (let index = measureIndex + 1; index < nextPart.measures.length; index += 1) {
    nextPart.measures[index].number = String(
      Number(nextPart.measures[index].number) + 1,
    );
  }

  nextPart.measures.splice(
    measureIndex,
    1,
    firstMeasure,
    secondMeasure,
  );

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "MergeMeasures",
      parameters: {
        partId: parameters.partId,
        measureNumber: parameters.measureNumber,
      },
    },
  };
}

function applyMergeMeasures(
  score: Score,
  parameters: MergeMeasuresParameters,
): MeasureApplyResult {
  if (!isIntegerMeasureNumber(parameters.measureNumber)) {
    return failure(
      "non-integer-measure-number",
      "대상 마디 번호는 정수 형식이어야 합니다.",
    );
  }

  const found = findPartAndMeasure(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if (!found) {
    return failure(
      "target-not-found",
      "병합할 파트 또는 마디를 찾을 수 없습니다.",
    );
  }

  const { part, measureIndex } = found;
  const firstMeasure = part.measures[measureIndex];
  const secondMeasure = part.measures[measureIndex + 1];

  if (!secondMeasure) {
    return failure(
      "target-not-found",
      "병합할 다음 마디를 찾을 수 없습니다.",
    );
  }

  const expectedDuration = fullMeasureDuration(part);
  if (expectedDuration === undefined) {
    return failure(
      "missing-attributes",
      "박자표와 divisions 정보를 읽을 수 없습니다.",
    );
  }

  const firstTotals = measureVoiceTotals(firstMeasure);
  const secondTotals = measureVoiceTotals(secondMeasure);
  const keys = new Set([...firstTotals.keys(), ...secondTotals.keys()]);

  for (const key of keys) {
    const combined =
      (firstTotals.get(key) ?? 0) + (secondTotals.get(key) ?? 0);
    if (combined !== expectedDuration) {
      return failure(
        "merge-would-overflow",
        "두 마디의 음가 합계가 한 마디 길이와 일치하지 않습니다.",
      );
    }
  }

  const renumberingError = validateRenumberingTargets(
    part.measures,
    measureIndex + 2,
  );
  if (renumberingError) {
    return renumberingError;
  }

  const splitOnset = maximumVoiceTotal(firstMeasure);
  const nextScore = structuredClone(score);
  const nextPart = nextScore.parts.find(
    (candidate) => candidate.id === parameters.partId,
  );
  if (!nextPart) {
    return failure(
      "target-not-found",
      "병합할 파트를 찾을 수 없습니다.",
    );
  }

  const clonedFirst = nextPart.measures[measureIndex];
  const clonedSecond = nextPart.measures[measureIndex + 1];
  const mergedMeasure: Measure = {
    number: clonedFirst.number,
    items: [
      ...clonedFirst.items,
      ...clonedSecond.items.filter((item) => !isAttributesRaw(item)),
    ],
  };

  nextPart.measures.splice(measureIndex, 2, mergedMeasure);

  for (let index = measureIndex + 1; index < nextPart.measures.length; index += 1) {
    nextPart.measures[index].number = String(
      Number(nextPart.measures[index].number) - 1,
    );
  }

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "SplitMeasure",
      parameters: {
        partId: parameters.partId,
        measureNumber: parameters.measureNumber,
        atOnset: splitOnset,
      },
    },
  };
}

function applySetPickup(
  score: Score,
  parameters: SetPickupParameters,
): MeasureApplyResult {
  if (!isIntegerMeasureNumber(parameters.measureNumber)) {
    return failure(
      "non-integer-measure-number",
      "대상 마디 번호는 정수 형식이어야 합니다.",
    );
  }

  const found = findPartAndMeasure(
    score,
    parameters.partId,
    parameters.measureNumber,
  );
  if (!found) {
    return failure(
      "target-not-found",
      "픽업으로 설정할 파트 또는 마디를 찾을 수 없습니다.",
    );
  }

  const { part, measureIndex } = found;
  if (measureIndex !== 0) {
    return failure(
      "not-first-measure",
      "픽업은 파트의 첫 번째 마디에만 설정할 수 있습니다.",
    );
  }

  const expectedDuration = fullMeasureDuration(part);
  if (expectedDuration === undefined) {
    return failure(
      "missing-attributes",
      "박자표와 divisions 정보를 읽을 수 없습니다.",
    );
  }

  const totals = measureVoiceTotals(part.measures[measureIndex]);

  if (parameters.pickup) {
    if (
      totals.size === 0 ||
      [...totals.values()].some(
        (total) => total <= 0 || total >= expectedDuration,
      )
    ) {
      return failure(
        "measure-not-pickup",
        "픽업 마디의 각 성부는 비어 있지 않고 온전한 마디보다 짧아야 합니다.",
      );
    }
  } else if (
    totals.size === 0 ||
    [...totals.values()].some((total) => total !== expectedDuration)
  ) {
    return failure(
      "measure-not-full",
      "온전한 길이의 마디만 픽업 설정을 해제할 수 있습니다.",
    );
  }

  const nextScore = structuredClone(score);
  const nextPart = nextScore.parts.find(
    (candidate) => candidate.id === parameters.partId,
  );
  if (!nextPart) {
    return failure(
      "target-not-found",
      "픽업으로 설정할 파트를 찾을 수 없습니다.",
    );
  }

  const nextMeasure = nextPart.measures[measureIndex];
  if (parameters.pickup) {
    nextMeasure.implicit = true;
  } else {
    delete nextMeasure.implicit;
  }

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "SetPickup",
      parameters: {
        partId: parameters.partId,
        measureNumber: parameters.measureNumber,
        pickup: !parameters.pickup,
      },
    },
  };
}

export function applyMeasureCommand(
  score: Score,
  command: MeasureCommand,
): MeasureApplyResult {
  switch (command.type) {
    case "SplitMeasure":
      return applySplitMeasure(score, command.parameters);
    case "MergeMeasures":
      return applyMergeMeasures(score, command.parameters);
    case "SetPickup":
      return applySetPickup(score, command.parameters);
  }
}
