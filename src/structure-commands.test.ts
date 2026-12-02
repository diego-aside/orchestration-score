import assert from "node:assert/strict";
import test from "node:test";
import {
  DOMParser,
  XMLSerializer,
} from "@xmldom/xmldom";
import {
  applyStructureCommand,
  nextPartId,
  type AddPartParameters,
  type StructureApplyResult,
} from "./structure-commands.ts";
import {
  buildNewScoreXml,
  setupFromPreset,
  type ScoreSetup,
} from "./score-setup.ts";
import {
  serializeMusicXML,
  type Part,
  type Score,
} from "./musicxml.ts";
import { validateScore } from "./validate.ts";

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
});

const { DocumentSession } = await import("./document.ts");

function preset(presetId: string): ScoreSetup {
  const setup = setupFromPreset(presetId);
  assert.notEqual(setup, null, `프리셋을 찾을 수 없습니다: ${presetId}`);
  assert.ok(setup);
  return setup;
}

function parseThroughDocumentSession(xml: string): Score {
  return DocumentSession.fromXML(xml).score;
}

function satbScore(): Score {
  return parseThroughDocumentSession(
    buildNewScoreXml(preset("satb")),
  );
}

function successful(result: StructureApplyResult): Extract<
  StructureApplyResult,
  { ok: true }
> {
  if (!result.ok) {
    assert.fail(`${result.error.code}: ${result.error.message}`);
  }
  return result;
}

function failed(result: StructureApplyResult): Extract<
  StructureApplyResult,
  { ok: false }
> {
  if (result.ok) {
    assert.fail("명령이 실패해야 하지만 성공했습니다.");
  }
  return result;
}

function rawAttributes(part: Part): string {
  const measureOne =
    part.measures.find((measure) => measure.number === "1") ??
    part.measures[0];
  assert.ok(measureOne);

  const attributes = measureOne.items.find(
    (item) =>
      item.kind === "raw" &&
      item.xml.includes("<attributes"),
  );
  assert.ok(attributes);
  assert.equal(attributes.kind, "raw");
  return attributes.xml;
}

function addParameters(
  instrumentId: string,
  overrides: Partial<AddPartParameters> = {},
): AddPartParameters {
  return {
    instrumentId,
    measures: 4,
    restDuration: 96,
    divisions: 24,
    fifths: 0,
    beats: 4,
    beatType: 4,
    ...overrides,
  };
}

test("AddPart로 플루트 파트를 추가하고 inverse로 제거한다", () => {
  const base = satbScore();
  const added = successful(
    applyStructureCommand(base, {
      type: "AddPart",
      parameters: addParameters("flute"),
    }),
  );

  assert.equal(base.parts.length, 4);
  assert.equal(added.score.parts.length, 5);

  const flute = added.score.parts[4];
  assert.equal(flute.id, "P5");
  assert.equal(flute.name, "플루트");
  assert.equal(flute.measures.length, 4);

  const attributes = rawAttributes(flute);
  assert.ok(attributes.includes("<fifths>0</fifths>"));
  assert.ok(
    attributes.includes(
      "<clef><sign>G</sign><line>2</line></clef>",
    ),
  );
  assert.equal(attributes.includes("<transpose>"), false);

  const restored = successful(
    applyStructureCommand(added.score, added.inverse),
  );
  assert.equal(restored.score.parts.length, 4);
  assert.deepEqual(restored.score, base);
});

test("AddPart로 B-flat 클라리넷의 이조 정보를 만든다", () => {
  const added = successful(
    applyStructureCommand(satbScore(), {
      type: "AddPart",
      parameters: addParameters("clarinet-bb"),
    }),
  );

  const attributes = rawAttributes(added.score.parts[4]);
  assert.ok(
    attributes.includes(
      "<diatonic>-1</diatonic><chromatic>-2</chromatic>",
    ),
  );
});

test("AddPart로 피아노의 두 보표와 backup 및 쉼표를 만든다", () => {
  const added = successful(
    applyStructureCommand(satbScore(), {
      type: "AddPart",
      parameters: addParameters("piano"),
    }),
  );

  const piano = added.score.parts[4];
  assert.ok(
    rawAttributes(piano).includes("<staves>2</staves>"),
  );

  for (const measure of piano.measures) {
    const rests = measure.items.filter(
      (item) => item.kind === "note" && item.rest,
    );
    const backups = measure.items.filter(
      (item) => item.kind === "backup",
    );

    assert.equal(rests.length, 2);
    assert.equal(backups.length, 1);
  }
});

test("AddPart는 알 수 없는 악기와 0마디를 거부한다", () => {
  const base = satbScore();

  const unknownInstrument = applyStructureCommand(base, {
    type: "AddPart",
    parameters: addParameters("unknown-instrument"),
  });
  assert.equal(unknownInstrument.ok, false);

  const zeroMeasures = applyStructureCommand(base, {
    type: "AddPart",
    parameters: addParameters("flute", { measures: 0 }),
  });
  assert.equal(zeroMeasures.ok, false);
});

test("RemovePart로 베이스를 삭제한 뒤 inverse로 정확히 복원한다", () => {
  const base = satbScore();
  const bass = base.parts.find((part) => part.name === "베이스");
  assert.ok(bass);

  const removed = successful(
    applyStructureCommand(base, {
      type: "RemovePart",
      parameters: { partId: bass.id },
    }),
  );

  assert.equal(removed.score.parts.length, 3);
  assert.equal(
    removed.score.parts.some((part) => part.name === "베이스"),
    false,
  );

  const restored = successful(
    applyStructureCommand(removed.score, removed.inverse),
  );
  assert.equal(restored.score.parts.length, 4);
  assert.equal(restored.score.parts[3].name, "베이스");
  assert.deepEqual(restored.score, base);
});

test("RemovePart는 피아노 독주 악보의 마지막 파트 삭제를 거부한다", () => {
  const pianoScore = parseThroughDocumentSession(
    buildNewScoreXml(preset("piano-solo")),
  );
  assert.equal(pianoScore.parts.length, 1);

  const result = failed(
    applyStructureCommand(pianoScore, {
      type: "RemovePart",
      parameters: { partId: pianoScore.parts[0].id },
    }),
  );

  assert.equal(result.error.code, "cannot-remove-last-part");
});

test("ReorderPart로 베이스를 처음으로 옮기고 inverse로 복원한다", () => {
  const base = satbScore();
  const originalOrder = base.parts.map((part) => part.id);
  const bass = base.parts.find((part) => part.name === "베이스");
  assert.ok(bass);

  const reordered = successful(
    applyStructureCommand(base, {
      type: "ReorderPart",
      parameters: {
        partId: bass.id,
        toIndex: 0,
      },
    }),
  );

  assert.equal(reordered.score.parts[0].id, bass.id);
  assert.equal(reordered.score.parts[0].name, "베이스");

  const restored = successful(
    applyStructureCommand(reordered.score, reordered.inverse),
  );
  assert.deepEqual(
    restored.score.parts.map((part) => part.id),
    originalOrder,
  );
  assert.deepEqual(restored.score, base);
});

test("ChangeInstrument로 소프라노를 알토로 변경하고 inverse로 복원한다", () => {
  const base = satbScore();
  const soprano = base.parts.find(
    (part) => part.name === "소프라노",
  );
  assert.ok(soprano);

  const changed = successful(
    applyStructureCommand(base, {
      type: "ChangeInstrument",
      parameters: {
        partId: soprano.id,
        instrumentId: "alto",
      },
    }),
  );

  const changedPart = changed.score.parts.find(
    (part) => part.id === soprano.id,
  );
  assert.ok(changedPart);
  assert.equal(changedPart.name, "알토");

  const restored = successful(
    applyStructureCommand(changed.score, changed.inverse),
  );
  const restoredPart = restored.score.parts.find(
    (part) => part.id === soprano.id,
  );
  assert.ok(restoredPart);
  assert.equal(restoredPart.name, "소프라노");
});

test("ChangeInstrument는 단일 보표 소프라노를 피아노로 변경하지 않는다", () => {
  const base = satbScore();
  const soprano = base.parts.find(
    (part) => part.name === "소프라노",
  );
  assert.ok(soprano);

  const result = failed(
    applyStructureCommand(base, {
      type: "ChangeInstrument",
      parameters: {
        partId: soprano.id,
        instrumentId: "piano",
      },
    }),
  );

  assert.equal(result.error.code, "staves-mismatch");
});

test("SATB와 플루트 추가 악보가 직렬화 및 재파싱 후 유효하다", () => {
  const base = satbScore();
  assert.deepEqual(validateScore(base), []);

  const baseRoundTrip = parseThroughDocumentSession(
    serializeMusicXML(base),
  );
  assert.deepEqual(validateScore(baseRoundTrip), []);

  const added = successful(
    applyStructureCommand(base, {
      type: "AddPart",
      parameters: addParameters("flute"),
    }),
  );

  const addedRoundTrip = parseThroughDocumentSession(
    serializeMusicXML(added.score),
  );
  assert.deepEqual(validateScore(addedRoundTrip), []);
});

test("nextPartId는 SATB에 P5, 빈 악보에 P1을 반환한다", () => {
  assert.equal(nextPartId(satbScore()), "P5");

  const emptyScore: Score = {
    title: "",
    movementTitle: "",
    composer: "",
    parts: [],
  };
  assert.equal(nextPartId(emptyScore), "P1");
});
