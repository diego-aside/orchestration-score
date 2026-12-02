import type { Note, Score } from "./musicxml.ts";

export type NoteCommandType =
  | "AddTie"
  | "RemoveTie"
  | "AddGraceNote"
  | "RemoveGraceNote"
  | "SwapVoices"
  | "TransposePart";

export interface AddTieParameters {
  eventId: string;
}

export interface RemoveTieParameters {
  eventId: string;
}

export interface AddGraceNoteParameters {
  eventId: string;
  step: string;
  alter?: number;
  octave: number;
  type: string;
}

export interface RemoveGraceNoteParameters {
  eventId: string;
}

export interface SwapVoicesParameters {
  partId: string;
  measureNumber: string;
  voiceA: number;
  voiceB: number;
}

export interface TransposePartParameters {
  partId: string;
  semitones: number;
  fifths?: number;
}

export type NoteCommand =
  | { type: "AddTie"; parameters: AddTieParameters }
  | { type: "RemoveTie"; parameters: RemoveTieParameters }
  | { type: "AddGraceNote"; parameters: AddGraceNoteParameters }
  | { type: "RemoveGraceNote"; parameters: RemoveGraceNoteParameters }
  | { type: "SwapVoices"; parameters: SwapVoicesParameters }
  | { type: "TransposePart"; parameters: TransposePartParameters };

export type NoteApplyResult =
  | { ok: true; score: Score; inverse: NoteCommand }
  | { ok: false; error: { code: string; message: string } };

interface EnumeratedNote {
  eventId: string;
  partIndex: number;
  measureIndex: number;
  itemIndex: number;
  item: Note;
}

interface PitchSpelling {
  step: string;
  alter: number;
}

const STEP_SEMITONES: Readonly<Record<string, number>> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const SHARP_SPELLING: readonly PitchSpelling[] = [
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

function failure(code: string, message: string): NoteApplyResult {
  return { ok: false, error: { code, message } };
}

function canonicalNumber(value: number): string {
  return Object.is(value, -0) ? "0" : String(value);
}

function forwardDuration(xml: string): number {
  const forwardMatch = /<(?:[\w.-]+:)?forward\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?forward\s*>/i.exec(
    xml,
  );
  if (forwardMatch === null) {
    return 0;
  }

  const durationMatch =
    /<(?:[\w.-]+:)?duration\b[^>]*>\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*<\/(?:[\w.-]+:)?duration\s*>/i.exec(
      forwardMatch[1],
    );
  if (durationMatch === null) {
    return 0;
  }

  const duration = Number(durationMatch[1]);
  return Number.isFinite(duration) ? duration : 0;
}

function enumerateNotes(score: Score): EnumeratedNote[] {
  const result: EnumeratedNote[] = [];

  for (let partIndex = 0; partIndex < score.parts.length; partIndex += 1) {
    const part = score.parts[partIndex];

    for (
      let measureIndex = 0;
      measureIndex < part.measures.length;
      measureIndex += 1
    ) {
      const measure = part.measures[measureIndex];
      const ordinals = new Map<string, number>();
      let cursor = 0;
      let chordAnchor: number | undefined;

      for (let itemIndex = 0; itemIndex < measure.items.length; itemIndex += 1) {
        const item = measure.items[itemIndex];

        if (item.kind === "backup") {
          cursor -= item.duration;
          chordAnchor = undefined;
          continue;
        }

        if (item.kind === "raw") {
          cursor += forwardDuration(item.xml);
          chordAnchor = undefined;
          continue;
        }

        const onset =
          item.chord && chordAnchor !== undefined ? chordAnchor : cursor;
        const ordinalKey = `${item.staff}\u0000${item.voice}\u0000${canonicalNumber(onset)}`;
        const ordinal = ordinals.get(ordinalKey) ?? 0;
        ordinals.set(ordinalKey, ordinal + 1);

        result.push({
          eventId:
            `${encodeURIComponent(part.id)}:` +
            `${encodeURIComponent(measure.number)}:` +
            `s${item.staff}:v${item.voice}:o${canonicalNumber(onset)}:${ordinal}`,
          partIndex,
          measureIndex,
          itemIndex,
          item,
        });

        if (!item.chord) {
          chordAnchor = onset;
          cursor += item.duration ?? 0;
        }
      }
    }
  }

  return result;
}

export function listNoteEventIds(score: Score): string[] {
  return enumerateNotes(score).map((entry) => entry.eventId);
}

export function resolveNoteEvent(
  score: Score,
  eventId: string,
):
  | {
      partIndex: number;
      measureIndex: number;
      itemIndex: number;
      item: Note;
    }
  | undefined {
  const found = enumerateNotes(score).find((entry) => entry.eventId === eventId);
  if (found === undefined) {
    return undefined;
  }

  return {
    partIndex: found.partIndex,
    measureIndex: found.measureIndex,
    itemIndex: found.itemIndex,
    item: found.item,
  };
}

function isPitched(note: Note): boolean {
  return (
    !note.rest &&
    note.step !== undefined &&
    note.octave !== undefined &&
    Object.prototype.hasOwnProperty.call(STEP_SEMITONES, note.step)
  );
}

function samePitch(left: Note, right: Note): boolean {
  return (
    left.step === right.step &&
    (left.alter ?? 0) === (right.alter ?? 0) &&
    left.octave === right.octave
  );
}

function hasTie(note: Note, type: "start" | "stop"): boolean {
  return note.ties?.some((tie) => tie.type === type) ?? false;
}

function addTie(note: Note, type: "start" | "stop"): void {
  note.ties = [...(note.ties ?? []), { type }];
}

function removeTies(note: Note, type: "start" | "stop"): void {
  const remaining = (note.ties ?? []).filter((tie) => tie.type !== type);
  if (remaining.length === 0) {
    delete note.ties;
  } else {
    note.ties = remaining;
  }
}

function findNextTieCandidate(
  score: Score,
  partIndex: number,
  measureIndex: number,
  itemIndex: number,
  target: Note,
): Note | undefined {
  const part = score.parts[partIndex];

  for (
    let currentMeasureIndex = measureIndex;
    currentMeasureIndex < part.measures.length;
    currentMeasureIndex += 1
  ) {
    const items = part.measures[currentMeasureIndex].items;
    const startIndex =
      currentMeasureIndex === measureIndex ? itemIndex + 1 : 0;

    for (
      let currentItemIndex = startIndex;
      currentItemIndex < items.length;
      currentItemIndex += 1
    ) {
      const item = items[currentItemIndex];
      if (
        item.kind !== "note" ||
        item.staff !== target.staff ||
        item.voice !== target.voice ||
        item.grace ||
        item.chord
      ) {
        continue;
      }

      if (item.rest) {
        return item;
      }

      if (isPitched(item)) {
        return item;
      }
    }
  }

  return undefined;
}

function findEventIdAtPosition(
  score: Score,
  partIndex: number,
  measureIndex: number,
  itemIndex: number,
): string | undefined {
  return enumerateNotes(score).find(
    (entry) =>
      entry.partIndex === partIndex &&
      entry.measureIndex === measureIndex &&
      entry.itemIndex === itemIndex,
  )?.eventId;
}

function applyAddTie(
  score: Score,
  parameters: AddTieParameters,
): NoteApplyResult {
  const targetLocation = resolveNoteEvent(score, parameters.eventId);
  if (targetLocation === undefined) {
    return failure("target-not-found", "대상 음표를 찾을 수 없습니다.");
  }

  const target = targetLocation.item;
  if (!isPitched(target) || target.grace || target.chord) {
    return failure("invalid-target", "이 음표에는 이음을 추가할 수 없습니다.");
  }

  if (hasTie(target, "start")) {
    return failure("tie-already-exists", "이음이 이미 존재합니다.");
  }

  const next = findNextTieCandidate(
    score,
    targetLocation.partIndex,
    targetLocation.measureIndex,
    targetLocation.itemIndex,
    target,
  );

  if (
    next === undefined ||
    next.rest ||
    !isPitched(next) ||
    !samePitch(target, next)
  ) {
    return failure(
      "tie-target-not-found",
      "이음을 연결할 같은 높이의 다음 음표를 찾을 수 없습니다.",
    );
  }

  if (hasTie(next, "stop")) {
    return failure("tie-already-exists", "이음이 이미 존재합니다.");
  }

  const nextScore = structuredClone(score);
  const clonedTarget =
    nextScore.parts[targetLocation.partIndex].measures[
      targetLocation.measureIndex
    ].items[targetLocation.itemIndex];
  if (clonedTarget.kind !== "note") {
    return failure("target-not-found", "대상 음표를 찾을 수 없습니다.");
  }

  const clonedNext = findNextTieCandidate(
    nextScore,
    targetLocation.partIndex,
    targetLocation.measureIndex,
    targetLocation.itemIndex,
    clonedTarget,
  );
  if (clonedNext === undefined || clonedNext.rest) {
    return failure(
      "tie-target-not-found",
      "이음을 연결할 같은 높이의 다음 음표를 찾을 수 없습니다.",
    );
  }

  addTie(clonedTarget, "start");
  addTie(clonedNext, "stop");

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "RemoveTie",
      parameters: { eventId: parameters.eventId },
    },
  };
}

function applyRemoveTie(
  score: Score,
  parameters: RemoveTieParameters,
): NoteApplyResult {
  const targetLocation = resolveNoteEvent(score, parameters.eventId);
  if (targetLocation === undefined) {
    return failure("target-not-found", "대상 음표를 찾을 수 없습니다.");
  }

  if (
    !isPitched(targetLocation.item) ||
    targetLocation.item.grace ||
    !hasTie(targetLocation.item, "start")
  ) {
    return failure("tie-not-found", "제거할 이음을 찾을 수 없습니다.");
  }

  const nextScore = structuredClone(score);
  const clonedTarget =
    nextScore.parts[targetLocation.partIndex].measures[
      targetLocation.measureIndex
    ].items[targetLocation.itemIndex];
  if (clonedTarget.kind !== "note") {
    return failure("target-not-found", "대상 음표를 찾을 수 없습니다.");
  }

  removeTies(clonedTarget, "start");

  const next = findNextTieCandidate(
    nextScore,
    targetLocation.partIndex,
    targetLocation.measureIndex,
    targetLocation.itemIndex,
    clonedTarget,
  );
  if (
    next !== undefined &&
    !next.rest &&
    isPitched(next) &&
    samePitch(clonedTarget, next) &&
    hasTie(next, "stop")
  ) {
    removeTies(next, "stop");
  }

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "AddTie",
      parameters: { eventId: parameters.eventId },
    },
  };
}

function validGracePitch(parameters: AddGraceNoteParameters): boolean {
  return (
    Object.prototype.hasOwnProperty.call(STEP_SEMITONES, parameters.step) &&
    Number.isInteger(parameters.octave) &&
    parameters.octave >= 0 &&
    parameters.octave <= 9 &&
    (parameters.alter === undefined ||
      (Number.isInteger(parameters.alter) &&
        parameters.alter >= -2 &&
        parameters.alter <= 2))
  );
}

function applyAddGraceNote(
  score: Score,
  parameters: AddGraceNoteParameters,
): NoteApplyResult {
  const targetLocation = resolveNoteEvent(score, parameters.eventId);
  if (targetLocation === undefined) {
    return failure("target-not-found", "대상 음표를 찾을 수 없습니다.");
  }

  const target = targetLocation.item;
  if (!isPitched(target) || target.grace || target.chord) {
    return failure(
      "invalid-target",
      "이 음표 앞에는 꾸밈음을 추가할 수 없습니다.",
    );
  }

  if (!validGracePitch(parameters)) {
    return failure("invalid-pitch", "꾸밈음의 음높이가 올바르지 않습니다.");
  }

  if (typeof parameters.type !== "string" || parameters.type.trim() === "") {
    return failure(
      "invalid-parameters",
      "꾸밈음의 음표 종류를 입력해야 합니다.",
    );
  }

  const nextScore = structuredClone(score);
  const measure =
    nextScore.parts[targetLocation.partIndex].measures[
      targetLocation.measureIndex
    ];

  const grace: Note = {
    kind: "note",
    rest: false,
    step: parameters.step,
    octave: parameters.octave,
    type: parameters.type,
    voice: target.voice,
    staff: target.staff,
    chord: false,
    grace: true,
  };
  if (parameters.alter !== undefined) {
    grace.alter = parameters.alter;
  }

  measure.items.splice(targetLocation.itemIndex, 0, grace);
  const graceEventId = findEventIdAtPosition(
    nextScore,
    targetLocation.partIndex,
    targetLocation.measureIndex,
    targetLocation.itemIndex,
  );
  if (graceEventId === undefined) {
    return failure("target-not-found", "추가한 꾸밈음을 찾을 수 없습니다.");
  }

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "RemoveGraceNote",
      parameters: { eventId: graceEventId },
    },
  };
}

function findFollowingGraceTargetEventId(
  score: Score,
  partIndex: number,
  measureIndex: number,
  itemIndex: number,
  staff: number,
  voice: number,
): string | undefined {
  const part = score.parts[partIndex];

  for (
    let currentMeasureIndex = measureIndex;
    currentMeasureIndex < part.measures.length;
    currentMeasureIndex += 1
  ) {
    const items = part.measures[currentMeasureIndex].items;
    const startIndex = currentMeasureIndex === measureIndex ? itemIndex : 0;

    for (
      let currentItemIndex = startIndex;
      currentItemIndex < items.length;
      currentItemIndex += 1
    ) {
      const item = items[currentItemIndex];
      if (
        item.kind === "note" &&
        item.staff === staff &&
        item.voice === voice &&
        !item.grace &&
        !item.chord &&
        isPitched(item)
      ) {
        return findEventIdAtPosition(
          score,
          partIndex,
          currentMeasureIndex,
          currentItemIndex,
        );
      }
    }
  }

  return undefined;
}

function applyRemoveGraceNote(
  score: Score,
  parameters: RemoveGraceNoteParameters,
): NoteApplyResult {
  const targetLocation = resolveNoteEvent(score, parameters.eventId);
  if (targetLocation === undefined) {
    return failure("target-not-found", "대상 음표를 찾을 수 없습니다.");
  }

  const target = targetLocation.item;
  if (!target.grace) {
    return failure("invalid-target", "대상 음표는 꾸밈음이 아닙니다.");
  }

  if (
    !isPitched(target) ||
    target.step === undefined ||
    target.octave === undefined
  ) {
    return failure("invalid-target", "꾸밈음의 음높이가 올바르지 않습니다.");
  }

  const nextScore = structuredClone(score);
  const measure =
    nextScore.parts[targetLocation.partIndex].measures[
      targetLocation.measureIndex
    ];
  measure.items.splice(targetLocation.itemIndex, 1);

  const followingEventId = findFollowingGraceTargetEventId(
    nextScore,
    targetLocation.partIndex,
    targetLocation.measureIndex,
    targetLocation.itemIndex,
    target.staff,
    target.voice,
  );
  if (followingEventId === undefined) {
    return failure(
      "grace-target-not-found",
      "꾸밈음 뒤의 대상 음표를 찾을 수 없습니다.",
    );
  }

  const inverseParameters: AddGraceNoteParameters = {
    eventId: followingEventId,
    step: target.step,
    octave: target.octave,
    type: target.type,
  };
  if (target.alter !== undefined) {
    inverseParameters.alter = target.alter;
  }

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "AddGraceNote",
      parameters: inverseParameters,
    },
  };
}

function applySwapVoices(
  score: Score,
  parameters: SwapVoicesParameters,
): NoteApplyResult {
  if (
    !Number.isInteger(parameters.voiceA) ||
    !Number.isInteger(parameters.voiceB) ||
    parameters.voiceA <= 0 ||
    parameters.voiceB <= 0 ||
    parameters.voiceA === parameters.voiceB
  ) {
    return failure(
      "invalid-voice",
      "서로 다른 양의 정수 성부 번호가 필요합니다.",
    );
  }

  const partIndex = score.parts.findIndex(
    (part) => part.id === parameters.partId,
  );
  if (partIndex < 0) {
    return failure("target-not-found", "대상 파트를 찾을 수 없습니다.");
  }

  const measureIndex = score.parts[partIndex].measures.findIndex(
    (measure) => measure.number === parameters.measureNumber,
  );
  if (measureIndex < 0) {
    return failure("target-not-found", "대상 마디를 찾을 수 없습니다.");
  }

  const nextScore = structuredClone(score);
  const measure = nextScore.parts[partIndex].measures[measureIndex];

  for (const item of measure.items) {
    if (item.kind !== "note") {
      continue;
    }

    if (item.voice === parameters.voiceA) {
      item.voice = parameters.voiceB;
    } else if (item.voice === parameters.voiceB) {
      item.voice = parameters.voiceA;
    }
  }

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "SwapVoices",
      parameters: { ...parameters },
    },
  };
}

function transposePitch(note: Note, semitones: number): void {
  if (
    !isPitched(note) ||
    note.step === undefined ||
    note.octave === undefined
  ) {
    return;
  }

  const midi =
    (note.octave + 1) * 12 +
    STEP_SEMITONES[note.step] +
    (note.alter ?? 0) +
    semitones;
  const newOctave = Math.floor(midi / 12) - 1;
  const pitchClass = ((midi % 12) + 12) % 12;
  const spelling = SHARP_SPELLING[pitchClass];

  note.step = spelling.step;
  note.octave = newOctave;
  if (spelling.alter === 0) {
    delete note.alter;
  } else {
    note.alter = spelling.alter;
  }
}

function replaceFirstMeasureFifths(
  score: Score,
  partIndex: number,
  fifths: number,
): number | undefined {
  const firstMeasure = score.parts[partIndex].measures[0];
  if (firstMeasure === undefined) {
    return undefined;
  }

  for (const item of firstMeasure.items) {
    if (
      item.kind !== "raw" ||
      !/<(?:[\w.-]+:)?attributes\b/i.test(item.xml)
    ) {
      continue;
    }

    const keyPattern =
      /(<(?:[\w.-]+:)?key\b[^>]*>[\s\S]*?<(?:[\w.-]+:)?fifths\b[^>]*>\s*)([+-]?\d+)(\s*<\/(?:[\w.-]+:)?fifths\s*>[\s\S]*?<\/(?:[\w.-]+:)?key\s*>)/i;
    const match = keyPattern.exec(item.xml);
    if (match === null) {
      continue;
    }

    const previousFifths = Number(match[2]);
    if (!Number.isInteger(previousFifths)) {
      return undefined;
    }

    item.xml =
      item.xml.slice(0, match.index) +
      match[1] +
      String(fifths) +
      match[3] +
      item.xml.slice(match.index + match[0].length);
    return previousFifths;
  }

  return undefined;
}

function applyTransposePart(
  score: Score,
  parameters: TransposePartParameters,
): NoteApplyResult {
  const partIndex = score.parts.findIndex(
    (part) => part.id === parameters.partId,
  );
  if (partIndex < 0) {
    return failure("target-not-found", "대상 파트를 찾을 수 없습니다.");
  }

  if (
    !Number.isInteger(parameters.semitones) ||
    parameters.semitones === 0
  ) {
    return failure(
      "invalid-parameters",
      "이동할 반음 수는 0이 아닌 정수여야 합니다.",
    );
  }

  if (
    parameters.fifths !== undefined &&
    (!Number.isInteger(parameters.fifths) ||
      parameters.fifths < -7 ||
      parameters.fifths > 7)
  ) {
    return failure(
      "invalid-fifths",
      "조표의 오도권 값은 -7부터 7 사이의 정수여야 합니다.",
    );
  }

  const nextScore = structuredClone(score);
  let previousFifths: number | undefined;

  if (parameters.fifths !== undefined) {
    previousFifths = replaceFirstMeasureFifths(
      nextScore,
      partIndex,
      parameters.fifths,
    );
    if (previousFifths === undefined) {
      return failure(
        "key-not-found",
        "첫 마디에서 변경할 조표를 찾을 수 없습니다.",
      );
    }
  }

  for (const measure of nextScore.parts[partIndex].measures) {
    for (const item of measure.items) {
      if (item.kind === "note" && !item.rest) {
        transposePitch(item, parameters.semitones);
      }
    }
  }

  const inverseParameters: TransposePartParameters = {
    partId: parameters.partId,
    semitones: -parameters.semitones,
  };
  if (parameters.fifths !== undefined) {
    inverseParameters.fifths = previousFifths;
  }

  return {
    ok: true,
    score: nextScore,
    inverse: {
      type: "TransposePart",
      parameters: inverseParameters,
    },
  };
}

export function applyNoteCommand(
  score: Score,
  command: NoteCommand,
): NoteApplyResult {
  switch (command.type) {
    case "AddTie":
      return applyAddTie(score, command.parameters);
    case "RemoveTie":
      return applyRemoveTie(score, command.parameters);
    case "AddGraceNote":
      return applyAddGraceNote(score, command.parameters);
    case "RemoveGraceNote":
      return applyRemoveGraceNote(score, command.parameters);
    case "SwapVoices":
      return applySwapVoices(score, command.parameters);
    case "TransposePart":
      return applyTransposePart(score, command.parameters);
  }
}
