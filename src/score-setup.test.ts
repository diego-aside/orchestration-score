import assert from "node:assert/strict";
import test from "node:test";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";

(globalThis as unknown as { DOMParser: typeof DOMParser }).DOMParser =
  DOMParser;
(globalThis as unknown as { XMLSerializer: typeof XMLSerializer }).XMLSerializer =
  XMLSerializer;

const { DocumentSession } = await import("./document.ts");
const { validateScore } = await import("./validate.ts");

import {
  buildNewScoreXml,
  defaultScoreSetup,
  measureDurationDivisions,
  setupFromPreset,
  validateScoreSetup,
  type ScoreSetup,
} from "./score-setup.ts";

function withChanges(changes: Partial<ScoreSetup>): ScoreSetup {
  return {
    ...defaultScoreSetup(),
    ...changes,
  };
}

function countMatches(value: string, pattern: RegExp): number {
  return value.match(pattern)?.length ?? 0;
}

test("기본 악보 설정은 유효하다", () => {
  assert.deepEqual(validateScoreSetup(defaultScoreSetup()), []);
});

test("빈 제목을 거부한다", () => {
  assert.notEqual(validateScoreSetup(withChanges({ title: "   " })).length, 0);
});

test("파트 수와 알 수 없는 악기를 검사한다", () => {
  assert.notEqual(validateScoreSetup(withChanges({ parts: [] })).length, 0);
  assert.notEqual(
    validateScoreSetup(
      withChanges({ parts: [{ instrumentId: "nope" }] }),
    ).length,
    0,
  );
});

test("마디 수 범위를 검사한다", () => {
  assert.notEqual(validateScoreSetup(withChanges({ measures: 0 })).length, 0);
  assert.notEqual(validateScoreSetup(withChanges({ measures: 201 })).length, 0);
});

test("박자 수 범위를 검사한다", () => {
  assert.notEqual(validateScoreSetup(withChanges({ beats: 0 })).length, 0);
  assert.notEqual(validateScoreSetup(withChanges({ beats: 13 })).length, 0);
});

test("지원하지 않는 박자표 분모를 거부한다", () => {
  assert.notEqual(validateScoreSetup(withChanges({ beatType: 3 })).length, 0);
});

test("조표 범위를 검사한다", () => {
  assert.notEqual(validateScoreSetup(withChanges({ fifths: 8 })).length, 0);
});

test("템포 범위를 검사한다", () => {
  assert.notEqual(validateScoreSetup(withChanges({ tempoBpm: 29 })).length, 0);
  assert.notEqual(validateScoreSetup(withChanges({ tempoBpm: 241 })).length, 0);
});

test("한 마디의 divisions 길이를 계산한다", () => {
  assert.equal(measureDurationDivisions(defaultScoreSetup()), 96);
  assert.equal(
    measureDurationDivisions(withChanges({ beats: 3, beatType: 4 })),
    72,
  );
});

test("유효하지 않은 설정으로 XML을 만들면 예외를 던진다", () => {
  assert.throws(
    () => buildNewScoreXml(withChanges({ title: "" })),
    /악보 제목/,
  );
});

test("SATB 프리셋 XML에 파트, 박자표, 조표와 온마디 쉼표가 들어간다", () => {
  const setup = setupFromPreset("satb");
  assert.notEqual(setup, null);

  const xml = buildNewScoreXml(setup!);

  assert.equal(countMatches(xml, /<score-part id="P\d+">/g), 4);
  assert.equal(countMatches(xml, /<part id="P\d+">/g), 4);
  assert.match(xml, /<fifths>0<\/fifths>/);
  assert.match(xml, /<beats>4<\/beats>/);
  assert.match(xml, /<rest measure="yes"\/>/);
});

test("피아노 XML은 두 보표와 backup을 포함한다", () => {
  const xml = buildNewScoreXml(defaultScoreSetup());

  assert.match(xml, /<staves>2<\/staves>/);
  assert.match(xml, /<backup>/);
  assert.match(xml, /<staff>1<\/staff>/);
  assert.match(xml, /<staff>2<\/staff>/);
});

test("Bb 클라리넷 XML은 온음계와 반음계 전조를 포함한다", () => {
  const xml = buildNewScoreXml(
    withChanges({
      parts: [{ instrumentId: "clarinet-bb", partNameKo: "Bb 클라리넷" }],
    }),
  );

  assert.match(
    xml,
    /<transpose>\s*<diatonic>-1<\/diatonic>\s*<chromatic>-2<\/chromatic>\s*<\/transpose>/,
  );
});

test("템포 75는 첫 파트 첫 마디에 한 번만 기록된다", () => {
  const setup = setupFromPreset("satb");
  assert.notEqual(setup, null);

  const xml = buildNewScoreXml({ ...setup!, tempoBpm: 75 });

  assert.equal(
    countMatches(xml, /<per-minute>75<\/per-minute>/g),
    1,
  );
  assert.equal(countMatches(xml, /<sound tempo="75"\/>/g), 1);
});

test("setupFromPreset은 프리셋을 설정으로 변환한다", () => {
  const satb = setupFromPreset("satb");

  assert.notEqual(satb, null);
  assert.equal(satb!.title, "제목 없는 악보");
  assert.equal(satb!.parts.length, 4);
  assert.equal(setupFromPreset("nope"), null);
});

test("4/4 SATB 악보는 직렬화 왕복 후에도 유효하다", () => {
  const setup = setupFromPreset("satb");
  assert.notEqual(setup, null);

  const firstSession = DocumentSession.fromXML(buildNewScoreXml(setup!));
  assert.equal(firstSession.score.parts.length, 4);
  assert.equal(firstSession.score.parts[0].measures.length, 4);

  const serialized = firstSession.serialize();
  const secondSession = DocumentSession.fromXML(serialized);

  assert.equal(secondSession.score.parts.length, 4);
  assert.equal(secondSession.score.parts[0].measures.length, 4);
  assert.equal(validateScore(secondSession.score).length, 0);
});

test("3/4 피아노 악보는 직렬화 왕복 후에도 유효하다", () => {
  const setup = withChanges({
    beats: 3,
    beatType: 4,
    measures: 3,
  });

  const firstSession = DocumentSession.fromXML(buildNewScoreXml(setup));
  assert.equal(firstSession.score.parts.length, 1);
  assert.equal(firstSession.score.parts[0].measures.length, 3);

  const serialized = firstSession.serialize();
  const secondSession = DocumentSession.fromXML(serialized);

  assert.equal(secondSession.score.parts.length, 1);
  assert.equal(secondSession.score.parts[0].measures.length, 3);
  assert.equal(validateScore(secondSession.score).length, 0);
});
