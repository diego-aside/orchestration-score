import test from "node:test";
import assert from "node:assert/strict";
import {
  DOMParser as XmldomDOMParser,
  XMLSerializer as XmldomXMLSerializer,
} from "@xmldom/xmldom";
import { DocumentSession } from "./document.ts";
import {
  parseMusicXML,
  serializeMusicXML,
  type Score,
} from "./musicxml.ts";
import {
  measureDurationDivisions,
  setupFromPreset,
} from "./score-setup.ts";
import {
  applyTextCommand,
  listTextEventIds,
  resolveTextEvent,
  type TextApplyResult,
} from "./text-commands.ts";
import { validateScore } from "./validate.ts";

Object.assign(globalThis, {
  DOMParser: XmldomDOMParser,
  XMLSerializer: XmldomXMLSerializer,
});

const FIXTURE = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work>
    <work-title>Text Commands Test</work-title>
  </work>
  <movement-title>Text Commands Test</movement-title>
  <identification>
    <creator type="composer">Test Composer</creator>
  </identification>
  <part-list>
    <score-part id="Soprano">
      <part-name>Soprano</part-name>
    </score-part>
  </part-list>
  <part id="Soprano">
    <measure number="1">
      <attributes>
        <divisions>24</divisions>
        <key>
          <fifths>0</fifths>
        </key>
        <time>
          <beats>4</beats>
          <beat-type>4</beat-type>
        </time>
        <clef>
          <sign>G</sign>
          <line>2</line>
        </clef>
      </attributes>
      <note>
        <pitch>
          <step>C</step>
          <octave>5</octave>
        </pitch>
        <duration>24</duration>
        <voice>1</voice>
        <type>quarter</type>
        <staff>1</staff>
      </note>
      <note>
        <pitch>
          <step>C</step>
          <octave>5</octave>
        </pitch>
        <duration>24</duration>
        <voice>1</voice>
        <type>quarter</type>
        <staff>1</staff>
      </note>
      <forward>
        <duration>48</duration>
      </forward>
    </measure>
    <measure number="2">
      <note>
        <pitch>
          <step>D</step>
          <octave>5</octave>
        </pitch>
        <duration>24</duration>
        <voice>1</voice>
        <type>quarter</type>
        <staff>1</staff>
      </note>
      <note>
        <pitch>
          <step>C</step>
          <octave>5</octave>
        </pitch>
        <duration>24</duration>
        <voice>1</voice>
        <type>quarter</type>
        <staff>1</staff>
      </note>
      <note>
        <rest />
        <duration>48</duration>
        <voice>1</voice>
        <type>half</type>
        <staff>1</staff>
      </note>
    </measure>
  </part>
</score-partwise>`;

function fixtureScore(): Score {
  return DocumentSession.fromXML(FIXTURE).score;
}

function expectSuccess(result: TextApplyResult): Extract<
  TextApplyResult,
  { ok: true }
> {
  assert.equal(
    result.ok,
    true,
    result.ok ? undefined : `${result.error.code}: ${result.error.message}`,
  );
  return result;
}

function expectFailure(
  result: TextApplyResult,
  code: string,
): Extract<TextApplyResult, { ok: false }> {
  assert.equal(result.ok, false);
  if (result.ok) {
    assert.fail(`명령이 ${code} 오류로 실패해야 합니다.`);
  }
  assert.equal(result.error.code, code);
  return result;
}

function findEventId(
  score: Score,
  measureNumber: string,
  itemIndex: number,
): string {
  const eventId = listTextEventIds(score).find((candidate) => {
    const resolved = resolveTextEvent(score, candidate);
    return (
      resolved?.measureIndex === Number(measureNumber) - 1 &&
      resolved.itemIndex === itemIndex
    );
  });

  assert.ok(eventId, `마디 ${measureNumber}, 항목 ${itemIndex}의 이벤트가 필요합니다.`);
  return eventId;
}

test("SATB 설정은 24 divisions의 4/4 마디 길이를 제공한다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  assert.equal(measureDurationDivisions(setup), 96);
});

test("AddLyric은 첫 C5에 가사를 추가하고 역명령으로 제거한다", () => {
  const score = fixtureScore();
  const eventId = findEventId(score, "1", 1);

  const added = expectSuccess(
    applyTextCommand(score, {
      type: "AddLyric",
      parameters: {
        eventId,
        text: "la",
      },
    }),
  );

  assert.notStrictEqual(added.score, score);
  assert.doesNotMatch(serializeMusicXML(score), /<text>la<\/text>/);

  const serialized = serializeMusicXML(added.score);
  assert.match(serialized, /<text>la<\/text>/);

  const reparsed = parseMusicXML(serialized);
  assert.match(serializeMusicXML(reparsed), /<text>la<\/text>/);
  assert.equal(validateScore(reparsed).length, 0);

  assert.equal(added.inverse.type, "RemoveLyric");
  const removed = expectSuccess(
    applyTextCommand(added.score, added.inverse),
  );
  assert.doesNotMatch(serializeMusicXML(removed.score), /<text>la<\/text>/);
});

test("원본 XML이 없는 음표에도 가사를 추가할 수 있다 (입력으로 만든 음표)", () => {
  const score = fixtureScore();
  const eventId = findEventId(score, "1", 1);

  // 자판 입력으로 만든 음표는 원본 XML이 없다. 가사 추가가 거부되지 않고
  // 모델에서 XML을 합성해 가사를 붙여야 한다.
  const stripped = structuredClone(score);
  const resolved = resolveTextEvent(stripped, eventId);
  assert.ok(resolved);
  delete resolved.item.rawXml;

  const added = expectSuccess(
    applyTextCommand(stripped, {
      type: "AddLyric",
      parameters: {
        eventId,
        text: "시",
      },
    }),
  );

  const serialized = serializeMusicXML(added.score);
  assert.match(serialized, /<text>시<\/text>/);

  const reparsed = parseMusicXML(serialized);
  assert.match(serializeMusicXML(reparsed), /<text>시<\/text>/);
  assert.equal(validateScore(reparsed).length, 0);

  const removed = expectSuccess(
    applyTextCommand(added.score, added.inverse),
  );
  assert.doesNotMatch(serializeMusicXML(removed.score), /<text>시<\/text>/);
});

test("같은 번호의 가사를 두 번 추가하면 거부한다", () => {
  const score = fixtureScore();
  const eventId = findEventId(score, "1", 1);

  const first = expectSuccess(
    applyTextCommand(score, {
      type: "AddLyric",
      parameters: {
        eventId,
        text: "la",
        number: 2,
      },
    }),
  );

  expectFailure(
    applyTextCommand(first.score, {
      type: "AddLyric",
      parameters: {
        eventId,
        text: "di",
        number: 2,
      },
    }),
    "lyric-already-exists",
  );
});

test("가사가 없는 음표에서 RemoveLyric을 실행하면 거부한다", () => {
  const score = fixtureScore();
  const eventId = findEventId(score, "1", 1);

  expectFailure(
    applyTextCommand(score, {
      type: "RemoveLyric",
      parameters: {
        eventId,
      },
    }),
    "lyric-not-found",
  );
});

test("AddChordSymbol은 D5 앞에 C major-seventh 화음을 추가하고 역명령으로 제거한다", () => {
  const score = fixtureScore();
  const eventId = findEventId(score, "2", 0);

  const added = expectSuccess(
    applyTextCommand(score, {
      type: "AddChordSymbol",
      parameters: {
        eventId,
        rootStep: "C",
        kind: "major-seventh",
        kindText: "maj7",
      },
    }),
  );

  const serialized = serializeMusicXML(added.score);
  assert.match(serialized, /<harmony>/);
  assert.match(serialized, /<root-step>C<\/root-step>/);
  assert.match(
    serialized,
    /<kind text="maj7">major-seventh<\/kind>/,
  );
  assert.equal(validateScore(added.score).length, 0);

  assert.equal(added.inverse.type, "RemoveChordSymbol");
  const removed = expectSuccess(
    applyTextCommand(added.score, added.inverse),
  );
  assert.doesNotMatch(serializeMusicXML(removed.score), /<harmony>/);
});

test("AddRehearsalMark은 소프라노 1마디에 A를 추가하고 역명령으로 제거한다", () => {
  const score = fixtureScore();

  const added = expectSuccess(
    applyTextCommand(score, {
      type: "AddRehearsalMark",
      parameters: {
        partId: "Soprano",
        measureNumber: "1",
        text: "A",
      },
    }),
  );

  const serialized = serializeMusicXML(added.score);
  assert.match(serialized, /<rehearsal>A<\/rehearsal>/);
  assert.equal(validateScore(added.score).length, 0);

  assert.equal(added.inverse.type, "RemoveRehearsalMark");
  const removed = expectSuccess(
    applyTextCommand(added.score, added.inverse),
  );
  assert.doesNotMatch(
    serializeMusicXML(removed.score),
    /<rehearsal>A<\/rehearsal>/,
  );
});

test("AddText는 소프라노 1마디에 Espressivo를 추가하고 역명령으로 제거한다", () => {
  const score = fixtureScore();

  const added = expectSuccess(
    applyTextCommand(score, {
      type: "AddText",
      parameters: {
        partId: "Soprano",
        measureNumber: "1",
        text: "Espressivo",
      },
    }),
  );

  const serialized = serializeMusicXML(added.score);
  assert.match(serialized, /<words>Espressivo<\/words>/);
  assert.equal(validateScore(added.score).length, 0);

  assert.equal(added.inverse.type, "RemoveText");
  const removed = expectSuccess(
    applyTextCommand(added.score, added.inverse),
  );
  assert.doesNotMatch(
    serializeMusicXML(removed.score),
    /<words>Espressivo<\/words>/,
  );
});

test("가사, 코드 기호, 리허설 마크와 텍스트를 함께 직렬화하고 재파싱한다", () => {
  let score = fixtureScore();
  const firstC = findEventId(score, "1", 1);
  const d5 = findEventId(score, "2", 0);

  score = expectSuccess(
    applyTextCommand(score, {
      type: "AddLyric",
      parameters: {
        eventId: firstC,
        text: "la",
        syllabic: "single",
        number: 1,
      },
    }),
  ).score;

  score = expectSuccess(
    applyTextCommand(score, {
      type: "AddChordSymbol",
      parameters: {
        eventId: d5,
        rootStep: "C",
        kind: "major-seventh",
        kindText: "maj7",
      },
    }),
  ).score;

  score = expectSuccess(
    applyTextCommand(score, {
      type: "AddRehearsalMark",
      parameters: {
        partId: "Soprano",
        measureNumber: "1",
        text: "A",
      },
    }),
  ).score;

  score = expectSuccess(
    applyTextCommand(score, {
      type: "AddText",
      parameters: {
        partId: "Soprano",
        measureNumber: "1",
        text: "Espressivo",
        placement: "above",
      },
    }),
  ).score;

  const serialized = serializeMusicXML(score);
  assert.match(serialized, /<text>la<\/text>/);
  assert.match(serialized, /<harmony>/);
  assert.match(serialized, /<rehearsal>A<\/rehearsal>/);
  assert.match(serialized, /<words>Espressivo<\/words>/);

  const reparsed = DocumentSession.fromXML(serialized).score;
  assert.equal(validateScore(reparsed).length, 0);
});
