import assert from "node:assert/strict";
import test from "node:test";
import {
  DOMParser as XmldomDOMParser,
  XMLSerializer as XmldomXMLSerializer,
} from "@xmldom/xmldom";

import {
  applyArticulationCommand,
  listArticulationEventIds,
  resolveArticulationEvent,
} from "./articulation-commands.ts";
import { DocumentSession } from "./document.ts";
import {
  parseMusicXML,
  serializeMusicXML,
  type Note,
  type Score,
} from "./musicxml.ts";
import {
  GM_PERCUSSION_MAP,
  noteheadForPercussion,
  percussionEntryForMidi,
} from "./percussion-map.ts";
import {
  measureDurationDivisions,
  setupFromPreset,
} from "./score-setup.ts";
import { validateScore } from "./validate.ts";

Object.assign(globalThis, {
  DOMParser: XmldomDOMParser,
  XMLSerializer: XmldomXMLSerializer,
});

const FIXTURE = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <movement-title>Articulation Test</movement-title>
  <identification>
    <creator type="composer">Test Composer</creator>
  </identification>
  <part-list>
    <score-part id="P1">
      <part-name>Test Part</part-name>
    </score-part>
  </part-list>
  <part id="P1">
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
      <note>
        <rest/>
        <duration>48</duration>
        <voice>1</voice>
        <type>half</type>
        <staff>1</staff>
      </note>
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
        <rest/>
        <duration>48</duration>
        <voice>1</voice>
        <type>half</type>
        <staff>1</staff>
      </note>
    </measure>
  </part>
</score-partwise>`;

function freshScore(): Score {
  DocumentSession.fromXML(FIXTURE);
  return parseMusicXML(FIXTURE);
}

function pitchedEvents(score: Score): Array<{
  eventId: string;
  note: Note;
  measureIndex: number;
}> {
  return listArticulationEventIds(score).flatMap((eventId) => {
    const resolved = resolveArticulationEvent(score, eventId);
    if (resolved === undefined || resolved.item.rest) {
      return [];
    }

    return [
      {
        eventId,
        note: resolved.item,
        measureIndex: resolved.measureIndex,
      },
    ];
  });
}

function eventIdFor(
  score: Score,
  measureIndex: number,
  step: string,
  occurrence = 0,
): string {
  const matches = pitchedEvents(score).filter(
    (event) =>
      event.measureIndex === measureIndex && event.note.step === step,
  );
  const match = matches[occurrence];

  assert.ok(match, `대상 음표를 찾을 수 없습니다: ${measureIndex}/${step}`);
  return match.eventId;
}

test("첫 C5에 staccato를 추가하고 역명령으로 제거한다", () => {
  const score = freshScore();
  const eventId = eventIdFor(score, 0, "C", 0);

  const added = applyArticulationCommand(score, {
    type: "AddArticulation",
    parameters: { eventId, kind: "staccato" },
  });

  assert.equal(added.ok, true);
  if (!added.ok) {
    return;
  }

  assert.doesNotMatch(serializeMusicXML(score), /<staccato\/>/);
  const serialized = serializeMusicXML(added.score);
  assert.match(serialized, /<staccato\/>/);

  const reparsed = parseMusicXML(serialized);
  assert.match(serializeMusicXML(reparsed), /<staccato\/>/);
  assert.equal(validateScore(reparsed).length, 0);

  assert.equal(added.inverse.type, "RemoveArticulation");
  const removed = applyArticulationCommand(added.score, added.inverse);
  assert.equal(removed.ok, true);
  if (removed.ok) {
    assert.doesNotMatch(serializeMusicXML(removed.score), /<staccato\/>/);
  }
});

test("원본 XML이 없는 음표에도 staccato를 추가할 수 있다 (입력으로 만든 음표)", () => {
  const score = freshScore();
  const eventId = eventIdFor(score, 0, "C", 0);

  const stripped = structuredClone(score);
  const target = pitchedEvents(stripped).find(
    (event) => event.eventId === eventId,
  );
  assert.ok(target);
  delete target.note.rawXml;

  const added = applyArticulationCommand(stripped, {
    type: "AddArticulation",
    parameters: { eventId, kind: "staccato" },
  });

  assert.equal(added.ok, true);
  if (!added.ok) {
    return;
  }

  const serialized = serializeMusicXML(added.score);
  assert.match(serialized, /<staccato\/>/);

  const reparsed = parseMusicXML(serialized);
  assert.match(serializeMusicXML(reparsed), /<staccato\/>/);
  assert.equal(validateScore(reparsed).length, 0);
});

test("같은 staccato를 두 번 추가하면 거부한다", () => {
  const score = freshScore();
  const eventId = eventIdFor(score, 0, "C", 0);

  const first = applyArticulationCommand(score, {
    type: "AddArticulation",
    parameters: { eventId, kind: "staccato" },
  });
  assert.equal(first.ok, true);
  if (!first.ok) {
    return;
  }

  const second = applyArticulationCommand(first.score, {
    type: "AddArticulation",
    parameters: { eventId, kind: "staccato" },
  });

  assert.equal(second.ok, false);
  if (!second.ok) {
    assert.equal(second.error.code, "articulation-already-exists");
  }
});

test("없는 articulation을 제거하면 거부한다", () => {
  const score = freshScore();
  const eventId = eventIdFor(score, 0, "C", 0);

  const result = applyArticulationCommand(score, {
    type: "RemoveArticulation",
    parameters: { eventId, kind: "tenuto" },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, "articulation-not-found");
  }
});

test("D5에 2획 tremolo를 설정하고 역명령으로 제거한다", () => {
  const score = freshScore();
  const eventId = eventIdFor(score, 1, "D");

  const set = applyArticulationCommand(score, {
    type: "SetTremolo",
    parameters: { eventId, marks: 2 },
  });

  assert.equal(set.ok, true);
  if (!set.ok) {
    return;
  }

  const serialized = serializeMusicXML(set.score);
  assert.match(serialized, /<tremolo type="single" marks="2"\/>/);
  assert.equal(validateScore(set.score).length, 0);
  assert.equal(set.inverse.type, "RemoveTremolo");

  const removed = applyArticulationCommand(set.score, set.inverse);
  assert.equal(removed.ok, true);
  if (removed.ok) {
    assert.doesNotMatch(serializeMusicXML(removed.score), /<tremolo\b/);
  }
});

test("두 번째 C5에 x notehead를 설정하고 역명령으로 제거한다", () => {
  const score = freshScore();
  const eventId = eventIdFor(score, 0, "C", 1);

  const set = applyArticulationCommand(score, {
    type: "SetNotehead",
    parameters: { eventId, notehead: "x" },
  });

  assert.equal(set.ok, true);
  if (!set.ok) {
    return;
  }

  const serialized = serializeMusicXML(set.score);
  assert.match(serialized, /<notehead>x<\/notehead>/);
  assert.equal(validateScore(set.score).length, 0);
  assert.equal(set.inverse.type, "RemoveNotehead");

  const removed = applyArticulationCommand(set.score, set.inverse);
  assert.equal(removed.ok, true);
  if (removed.ok) {
    assert.doesNotMatch(serializeMusicXML(removed.score), /<notehead\b/);
  }
});

test("없는 notehead를 제거하면 거부한다", () => {
  const score = freshScore();
  const eventId = eventIdFor(score, 0, "C", 0);

  const result = applyArticulationCommand(score, {
    type: "RemoveNotehead",
    parameters: { eventId },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, "notehead-not-found");
  }
});

test("staccato, tremolo, notehead 직렬화 왕복 후에도 score가 유효하다", () => {
  const initial = freshScore();
  const firstC = eventIdFor(initial, 0, "C", 0);
  const secondC = eventIdFor(initial, 0, "C", 1);
  const d5 = eventIdFor(initial, 1, "D");

  const articulation = applyArticulationCommand(initial, {
    type: "AddArticulation",
    parameters: { eventId: firstC, kind: "staccato" },
  });
  assert.equal(articulation.ok, true);
  if (!articulation.ok) {
    return;
  }

  const tremolo = applyArticulationCommand(articulation.score, {
    type: "SetTremolo",
    parameters: { eventId: d5, marks: 2 },
  });
  assert.equal(tremolo.ok, true);
  if (!tremolo.ok) {
    return;
  }

  const notehead = applyArticulationCommand(tremolo.score, {
    type: "SetNotehead",
    parameters: { eventId: secondC, notehead: "x" },
  });
  assert.equal(notehead.ok, true);
  if (!notehead.ok) {
    return;
  }

  const serialized = serializeMusicXML(notehead.score);
  assert.match(serialized, /<staccato\/>/);
  assert.match(serialized, /<tremolo type="single" marks="2"\/>/);
  assert.match(serialized, /<notehead>x<\/notehead>/);

  const reparsed = parseMusicXML(serialized);
  assert.equal(validateScore(reparsed).length, 0);

  const serializedAgain = serializeMusicXML(reparsed);
  assert.match(serializedAgain, /<staccato\/>/);
  assert.match(
    serializedAgain,
    /<tremolo type="single" marks="2"\/>/,
  );
  assert.match(serializedAgain, /<notehead>x<\/notehead>/);
});

test("GM percussion map이 지정된 악기와 notehead를 반환한다", () => {
  const snare = percussionEntryForMidi(38);
  assert.ok(snare);
  assert.equal(snare.name, "Acoustic Snare");
  assert.equal(snare.notehead, "normal");

  const hiHat = percussionEntryForMidi(42);
  assert.ok(hiHat);
  assert.equal(hiHat.name, "Closed Hi-Hat");
  assert.equal(hiHat.notehead, "x");

  assert.equal(noteheadForPercussion(38), "normal");
  assert.equal(noteheadForPercussion(42), "x");
  assert.equal(percussionEntryForMidi(99), undefined);
  assert.ok(GM_PERCUSSION_MAP.length >= 12);

  const satb = setupFromPreset("satb");
  assert.ok(satb);
  assert.equal(measureDurationDivisions(satb), 96);
});
