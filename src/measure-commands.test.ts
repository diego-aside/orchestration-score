import assert from "node:assert/strict";
import test from "node:test";
import {
  DOMImplementation,
  DOMParser,
  XMLSerializer,
} from "@xmldom/xmldom";

import { DocumentSession } from "./document.ts";
import {
  applyMeasureCommand,
  measureOnsets,
  measureVoiceTotals,
} from "./measure-commands.ts";
import type { Note, Score } from "./musicxml.ts";
import { serializeMusicXML } from "./musicxml.ts";
import {
  buildNewScoreXml,
  setupFromPreset,
} from "./score-setup.ts";
import { validateScore } from "./validate.ts";

Object.assign(globalThis, {
  DOMImplementation,
  DOMParser,
  XMLSerializer,
});

function satbScore(): Score {
  const setup = setupFromPreset("satb");
  assert.ok(setup);

  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  return session.score;
}

function sopranoPart(score: Score): Score["parts"][number] {
  const part =
    score.parts.find((candidate) => /soprano/i.test(candidate.name)) ??
    score.parts[0];
  assert.ok(part);
  return part;
}

function splitFirstSopranoMeasure(score: Score) {
  const part = sopranoPart(score);
  return applyMeasureCommand(score, {
    type: "SplitMeasure",
    parameters: {
      partId: part.id,
      measureNumber: part.measures[0].number,
      atOnset: 48,
    },
  });
}

function durationNote(duration: number): Note {
  return {
    kind: "note",
    rest: true,
    duration,
    type: duration === 48 ? "half" : "quarter",
    voice: 1,
    staff: 1,
    chord: false,
    grace: false,
  };
}

test("measureOnsets는 SATB 소프라노 첫 마디의 온쉼표 시작점을 0으로 계산한다", () => {
  const score = satbScore();
  const measure = sopranoPart(score).measures[0];
  const restIndex = measure.items.findIndex(
    (item) => item.kind === "note" && item.rest,
  );

  assert.notEqual(restIndex, -1);
  assert.equal(measureOnsets(measure).get(restIndex), 0);
});

test("SplitMeasure는 첫 마디를 두 개의 implicit 마디로 나누고 역명령으로 복원한다", () => {
  const score = satbScore();
  const part = sopranoPart(score);
  const originalMeasureCount = part.measures.length;
  const result = splitFirstSopranoMeasure(score);

  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }

  const splitPart = sopranoPart(result.score);
  assert.equal(splitPart.measures.length, originalMeasureCount + 1);
  assert.equal(splitPart.measures[0].implicit, true);
  assert.equal(splitPart.measures[1].implicit, true);
  assert.deepEqual(
    [...measureVoiceTotals(splitPart.measures[0]).values()],
    [48],
  );
  assert.deepEqual(
    [...measureVoiceTotals(splitPart.measures[1]).values()],
    [48],
  );
  assert.deepEqual(result.inverse, {
    type: "MergeMeasures",
    parameters: {
      partId: part.id,
      measureNumber: part.measures[0].number,
    },
  });

  const restored = applyMeasureCommand(result.score, result.inverse);
  assert.equal(restored.ok, true);
  if (!restored.ok) {
    return;
  }

  const restoredPart = sopranoPart(restored.score);
  assert.equal(restoredPart.measures.length, originalMeasureCount);
  assert.equal(restoredPart.measures[0].implicit, undefined);
  assert.equal(sopranoPart(score).measures.length, originalMeasureCount);
});

test("SplitMeasure는 마디 시작과 끝의 분할 지점을 거부한다", () => {
  const score = satbScore();
  const part = sopranoPart(score);
  const measureNumber = part.measures[0].number;

  const atStart = applyMeasureCommand(score, {
    type: "SplitMeasure",
    parameters: {
      partId: part.id,
      measureNumber,
      atOnset: 0,
    },
  });
  assert.equal(atStart.ok, false);
  if (!atStart.ok) {
    assert.equal(atStart.error.code, "invalid-split-point");
  }

  const atEnd = applyMeasureCommand(score, {
    type: "SplitMeasure",
    parameters: {
      partId: part.id,
      measureNumber,
      atOnset: 96,
    },
  });
  assert.equal(atEnd.ok, false);
  if (!atEnd.ok) {
    assert.equal(atEnd.error.code, "invalid-split-point");
  }
});

test("SplitMeasure는 분할점을 가로지르는 음표를 거부하고 경계 분할은 허용한다", () => {
  const score = satbScore();
  const part = sopranoPart(score);
  const measure = part.measures[0];

  const attributes = measure.items.filter((item) => item.kind === "raw");
  measure.items = [
    ...attributes,
    {
      ...durationNote(48),
      rest: false,
      step: "C",
      octave: 4,
    },
    durationNote(24),
  ];

  const crossing = applyMeasureCommand(score, {
    type: "SplitMeasure",
    parameters: {
      partId: part.id,
      measureNumber: measure.number,
      atOnset: 24,
    },
  });
  assert.equal(crossing.ok, false);
  if (!crossing.ok) {
    assert.equal(crossing.error.code, "note-crosses-split");
  }

  const boundary = applyMeasureCommand(score, {
    type: "SplitMeasure",
    parameters: {
      partId: part.id,
      measureNumber: measure.number,
      atOnset: 48,
    },
  });
  assert.equal(boundary.ok, true);
});

test("MergeMeasures는 두 개의 온전한 4/4 마디 병합을 거부한다", () => {
  const score = satbScore();
  const part = sopranoPart(score);

  const result = applyMeasureCommand(score, {
    type: "MergeMeasures",
    parameters: {
      partId: part.id,
      measureNumber: part.measures[0].number,
    },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, "merge-would-overflow");
  }
});

test("SetPickup은 두 번째 마디를 픽업으로 설정하지 못한다", () => {
  const score = satbScore();
  const part = sopranoPart(score);

  const result = applyMeasureCommand(score, {
    type: "SetPickup",
    parameters: {
      partId: part.id,
      measureNumber: part.measures[1].number,
      pickup: true,
    },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, "not-first-measure");
  }
});

test("SetPickup은 짧은 첫 마디에 설정할 수 있지만 해제할 수는 없다", () => {
  const score = satbScore();
  const split = splitFirstSopranoMeasure(score);
  assert.equal(split.ok, true);
  if (!split.ok) {
    return;
  }

  const part = sopranoPart(split.score);
  const setPickup = applyMeasureCommand(split.score, {
    type: "SetPickup",
    parameters: {
      partId: part.id,
      measureNumber: part.measures[0].number,
      pickup: true,
    },
  });

  assert.equal(setPickup.ok, true);
  if (!setPickup.ok) {
    return;
  }
  assert.equal(sopranoPart(setPickup.score).measures[0].implicit, true);

  const clearPickup = applyMeasureCommand(setPickup.score, {
    type: "SetPickup",
    parameters: {
      partId: part.id,
      measureNumber: part.measures[0].number,
      pickup: false,
    },
  });

  assert.equal(clearPickup.ok, false);
  if (!clearPickup.ok) {
    assert.equal(clearPickup.error.code, "measure-not-full");
  }
});

test("분할 결과는 MusicXML 직렬화와 재파싱 후에도 유효하고 implicit를 유지한다", () => {
  const score = satbScore();
  const split = splitFirstSopranoMeasure(score);
  assert.equal(split.ok, true);
  if (!split.ok) {
    return;
  }

  const xml = serializeMusicXML(split.score);
  const reparsed = DocumentSession.fromXML(xml).score;
  const violations = validateScore(reparsed);
  const part = sopranoPart(reparsed);

  assert.equal(violations.length, 0);
  assert.equal(part.measures[0].implicit, true);
  assert.equal(part.measures[1].implicit, true);
});
