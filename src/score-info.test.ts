import assert from "node:assert/strict";
import test from "node:test";
import {
  DOMImplementation,
  DOMParser,
  XMLSerializer,
} from "@xmldom/xmldom";
import { DocumentSession } from "./document.ts";
import {
  parseMusicXML,
  serializeMusicXML,
  type Score,
} from "./musicxml.ts";
import {
  applyScoreInfoCommand,
  defaultNumberingSettings,
  validateNumberingSettings,
  type ScoreInfoCommand,
} from "./score-info.ts";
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

function makeSatbScore(): Score {
  const setup = setupFromPreset("satb");
  assert.ok(setup);

  const xml = buildNewScoreXml(setup);
  DocumentSession.fromXML(xml);

  return parseMusicXML(xml);
}

function applySuccessfully(score: Score, command: ScoreInfoCommand) {
  const result = applyScoreInfoCommand(score, command);
  if (!result.ok) {
    throw new Error(result.error.message);
  }

  return result;
}

test("SetScoreTitle은 제목을 변경하고 역명령으로 이전 제목을 복원한다", () => {
  const score = makeSatbScore();
  const previousTitle = score.title;

  const changed = applySuccessfully(score, {
    type: "SetScoreTitle",
    parameters: {
      title: "새 제목",
    },
  });

  assert.equal(score.title, previousTitle);
  assert.equal(changed.score.title, "새 제목");
  assert.match(
    serializeMusicXML(changed.score),
    /<work-title>새 제목<\/work-title>/,
  );
  assert.deepEqual(validateScore(changed.score), []);
  assert.deepEqual(changed.inverse, {
    type: "SetScoreTitle",
    parameters: {
      title: previousTitle,
    },
  });

  const restored = applySuccessfully(changed.score, changed.inverse);
  assert.equal(restored.score.title, previousTitle);
});

test("SetComposer는 작곡가를 변경하고 역명령으로 이전 작곡가를 복원한다", () => {
  const score = makeSatbScore();
  const previousComposer = score.composer;

  const changed = applySuccessfully(score, {
    type: "SetComposer",
    parameters: {
      composer: "홍길동",
    },
  });

  assert.equal(score.composer, previousComposer);
  assert.equal(changed.score.composer, "홍길동");
  assert.match(
    serializeMusicXML(changed.score),
    /<creator type="composer">홍길동<\/creator>/,
  );
  assert.deepEqual(changed.inverse, {
    type: "SetComposer",
    parameters: {
      composer: previousComposer,
    },
  });

  const restored = applySuccessfully(changed.score, changed.inverse);
  assert.equal(restored.score.composer, previousComposer);
});

test("SetMovementTitle은 201자 제목을 거부한다", () => {
  const score = makeSatbScore();
  const result = applyScoreInfoCommand(score, {
    type: "SetMovementTitle",
    parameters: {
      movementTitle: "가".repeat(201),
    },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, "invalid-parameters");
  }
});

test("SetMeasureNumber는 마디 번호를 변경하고 역명령으로 복원한다", () => {
  const score = makeSatbScore();
  const soprano = score.parts[0];
  assert.ok(soprano);

  const changed = applySuccessfully(score, {
    type: "SetMeasureNumber",
    parameters: {
      partId: soprano.id,
      measureNumber: "2",
      newNumber: "5",
    },
  });

  assert.equal(score.parts[0]?.measures[1]?.number, "2");
  assert.equal(changed.score.parts[0]?.measures[1]?.number, "5");
  assert.match(serializeMusicXML(changed.score), /<measure number="5"/);
  // 마디 하나만 5로 바꾸면 이웃 마디(1, 3, 4)와 연속성이 깨지므로
  // 검증기는 nonconsecutive-measure-number 2건을 낸다 (e1부터 확립된
  // 연속 마디 번호 규칙). 명령 자체는 번호를 정확히 바꾸고 역명령도 맞다.
  assert.deepEqual(
    validateScore(changed.score).map((v) => ({
      code: v.code,
      message: v.message,
    })),
    [
      {
        code: "nonconsecutive-measure-number",
        message: "Measure 5 must immediately follow measure 1.",
      },
      {
        code: "nonconsecutive-measure-number",
        message: "Measure 3 must immediately follow measure 5.",
      },
    ],
  );
  assert.deepEqual(changed.inverse, {
    type: "SetMeasureNumber",
    parameters: {
      partId: soprano.id,
      measureNumber: "5",
      newNumber: "2",
    },
  });

  const restored = applySuccessfully(changed.score, changed.inverse);
  assert.equal(restored.score.parts[0]?.measures[1]?.number, "2");
  assert.deepEqual(validateScore(restored.score), []);
});

test("SetMeasureNumber는 이미 설정된 번호를 거부한다", () => {
  const score = makeSatbScore();
  const soprano = score.parts[0];
  assert.ok(soprano);

  const result = applyScoreInfoCommand(score, {
    type: "SetMeasureNumber",
    parameters: {
      partId: soprano.id,
      measureNumber: "2",
      newNumber: "2",
    },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, "measure-number-already-set");
  }
});

test("RenumberMeasures는 모든 마디를 순차 변경하고 역명령으로 복원한다", () => {
  const score = makeSatbScore();
  const soprano = score.parts[0];
  assert.ok(soprano);

  const changed = applySuccessfully(score, {
    type: "RenumberMeasures",
    parameters: {
      partId: soprano.id,
      start: 10,
    },
  });

  assert.deepEqual(
    score.parts[0]?.measures.map((measure) => measure.number),
    ["1", "2", "3", "4"],
  );
  assert.deepEqual(
    changed.score.parts[0]?.measures.map((measure) => measure.number),
    ["10", "11", "12", "13"],
  );
  assert.deepEqual(validateScore(changed.score), []);
  assert.deepEqual(changed.inverse, {
    type: "RenumberMeasures",
    parameters: {
      partId: soprano.id,
      start: 1,
    },
  });

  const restored = applySuccessfully(changed.score, changed.inverse);
  assert.deepEqual(
    restored.score.parts[0]?.measures.map((measure) => measure.number),
    ["1", "2", "3", "4"],
  );
});

test("RenumberMeasures는 음수 시작 번호를 거부한다", () => {
  const score = makeSatbScore();
  const soprano = score.parts[0];
  assert.ok(soprano);

  const result = applyScoreInfoCommand(score, {
    type: "RenumberMeasures",
    parameters: {
      partId: soprano.id,
      start: -1,
    },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, "invalid-parameters");
  }
});

test("defaultNumberingSettings는 기본 번호 표시 설정을 반환한다", () => {
  assert.deepEqual(defaultNumberingSettings(), {
    showMeasureNumbers: true,
    measureNumberInterval: 5,
    firstMeasureNumber: 1,
    showPageNumbers: true,
  });
});

test("validateNumberingSettings는 기본값을 허용하고 범위를 벗어난 첫 마디 번호를 거부한다", () => {
  const defaults = defaultNumberingSettings();
  const accepted = validateNumberingSettings(defaults);

  assert.equal(accepted.ok, true);
  if (accepted.ok) {
    assert.deepEqual(accepted.settings, defaults);
  }

  const refused = validateNumberingSettings({
    ...defaults,
    firstMeasureNumber: 1001,
  });

  assert.equal(refused.ok, false);
  if (!refused.ok) {
    assert.equal(refused.error.code, "invalid-parameters");
  }
});
