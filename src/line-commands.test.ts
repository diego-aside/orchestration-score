import test from "node:test";
import assert from "node:assert/strict";
import {
  DOMImplementation,
  DOMParser,
  XMLSerializer,
} from "@xmldom/xmldom";
import {
  applyLineCommand,
  listLineEventIds,
  resolveLineEvent,
} from "./line-commands.ts";
import {
  buildNewScoreXml,
  setupFromPreset,
} from "./score-setup.ts";
import {
  serializeMusicXML,
  type Score,
} from "./musicxml.ts";
import { DocumentSession } from "./document.ts";
import { validateScore } from "./validate.ts";

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
  DOMImplementation,
});

const lineFixture = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <movement-title>Line Commands Test</movement-title>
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
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
        <duration>24</duration>
        <voice>1</voice>
        <type>quarter</type>
        <staff>1</staff>
      </note>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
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
        <pitch><step>D</step><octave>5</octave></pitch>
        <duration>24</duration>
        <voice>1</voice>
        <type>quarter</type>
        <staff>1</staff>
      </note>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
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

function parseScore(xml: string): Score {
  return DocumentSession.fromXML(xml).score;
}

function fixtureScore(): Score {
  return parseScore(lineFixture);
}

function satbScore(): Score {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  return parseScore(buildNewScoreXml(setup));
}

function pitchedEventIds(score: Score): string[] {
  return listLineEventIds(score).filter((id) => {
    const event = resolveLineEvent(score, id);
    return event !== undefined && !event.item.rest;
  });
}

function rawCount(score: Score, partId: string, measureNumber: string): number {
  const part = score.parts.find((candidate) => candidate.id === partId);
  const measure = part?.measures.find(
    (candidate) => candidate.number === measureNumber,
  );
  return (
    measure?.items.filter((item) => item.kind === "raw").length ?? 0
  );
}

test("AddSlur adds, round-trips, validates, and its inverse removes the slur", () => {
  const score = fixtureScore();
  const ids = pitchedEventIds(score);
  const original = structuredClone(score);

  const added = applyLineCommand(score, {
    type: "AddSlur",
    parameters: {
      startEventId: ids[0],
      endEventId: ids[1],
    },
  });

  assert.equal(added.ok, true);
  if (!added.ok) {
    return;
  }

  assert.deepEqual(score, original);
  assert.deepEqual(resolveLineEvent(added.score, ids[0])?.item.slurs, [
    { type: "start" },
  ]);
  assert.deepEqual(resolveLineEvent(added.score, ids[1])?.item.slurs, [
    { type: "stop" },
  ]);

  const serialized = serializeMusicXML(added.score);
  const reparsed = parseScore(serialized);
  assert.deepEqual(
    resolveLineEvent(reparsed, ids[0])?.item.slurs?.map((slur) => slur.type),
    ["start"],
  );
  assert.deepEqual(
    resolveLineEvent(reparsed, ids[1])?.item.slurs?.map((slur) => slur.type),
    ["stop"],
  );
  assert.equal(validateScore(reparsed).length, 0);

  const removed = applyLineCommand(added.score, added.inverse);
  assert.equal(removed.ok, true);
  if (!removed.ok) {
    return;
  }

  assert.equal(resolveLineEvent(removed.score, ids[0])?.item.slurs, undefined);
  assert.equal(resolveLineEvent(removed.score, ids[1])?.item.slurs, undefined);
});

test("AddSlur refuses a duplicate slur", () => {
  const score = fixtureScore();
  const ids = pitchedEventIds(score);
  const first = applyLineCommand(score, {
    type: "AddSlur",
    parameters: {
      startEventId: ids[0],
      endEventId: ids[1],
    },
  });
  assert.equal(first.ok, true);
  if (!first.ok) {
    return;
  }

  const second = applyLineCommand(first.score, {
    type: "AddSlur",
    parameters: {
      startEventId: ids[0],
      endEventId: ids[1],
    },
  });
  assert.equal(second.ok, false);
  if (!second.ok) {
    assert.equal(second.error.code, "slur-already-exists");
  }
});

test("RemoveSlur refuses notes without a slur", () => {
  const score = fixtureScore();
  const ids = pitchedEventIds(score);

  const result = applyLineCommand(score, {
    type: "RemoveSlur",
    parameters: {
      startEventId: ids[0],
      endEventId: ids[1],
    },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, "slur-not-found");
  }
});

test("AddHairpin adds, round-trips, validates, and its inverse removes directions", () => {
  const score = fixtureScore();
  const ids = pitchedEventIds(score);

  const added = applyLineCommand(score, {
    type: "AddHairpin",
    parameters: {
      startEventId: ids[2],
      endEventId: ids[3],
      kind: "crescendo",
    },
  });

  assert.equal(added.ok, true);
  if (!added.ok) {
    return;
  }

  const serialized = serializeMusicXML(added.score);
  assert.match(serialized, /<wedge type="crescendo"\/>/);
  assert.match(serialized, /<wedge type="stop"\/>/);

  const reparsed = parseScore(serialized);
  const directions = reparsed.parts[0].measures[1].items.filter(
    (item) =>
      item.kind === "raw" &&
      item.xml.startsWith("<direction"),
  );
  assert.equal(directions.length, 2);
  assert.equal(validateScore(reparsed).length, 0);

  const removed = applyLineCommand(added.score, added.inverse);
  assert.equal(removed.ok, true);
  if (!removed.ok) {
    return;
  }

  const removedXml = serializeMusicXML(removed.score);
  assert.doesNotMatch(removedXml, /<wedge\b/);
});

test("AddHairpin refuses an end note before the start note", () => {
  const score = fixtureScore();
  const ids = pitchedEventIds(score);

  const result = applyLineCommand(score, {
    type: "AddHairpin",
    parameters: {
      startEventId: ids[3],
      endEventId: ids[2],
      kind: "crescendo",
    },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, "hairpin-target-not-found");
  }
});

test("AddEnding adds, validates, and its inverse removes the ending and empty barline", () => {
  const score = satbScore();
  const sopranoId = score.parts[0].id;
  const beforeRawCount = rawCount(score, sopranoId, "2");

  const added = applyLineCommand(score, {
    type: "AddEnding",
    parameters: {
      partId: sopranoId,
      measureNumber: "2",
      number: "1",
      type: "start",
    },
  });

  assert.equal(added.ok, true);
  if (!added.ok) {
    return;
  }

  const serialized = serializeMusicXML(added.score);
  assert.match(serialized, /<ending number="1" type="start"\/>/);
  assert.equal(validateScore(added.score).length, 0);

  const removed = applyLineCommand(added.score, added.inverse);
  assert.equal(removed.ok, true);
  if (!removed.ok) {
    return;
  }

  assert.doesNotMatch(serializeMusicXML(removed.score), /<ending\b/);
  assert.equal(
    rawCount(removed.score, sopranoId, "2"),
    beforeRawCount,
  );
  const measure = removed.score.parts[0].measures.find(
    (candidate) => candidate.number === "2",
  );
  assert.equal(
    measure?.items.some(
      (item) =>
        item.kind === "raw" &&
        item.xml.startsWith('<barline location="right">'),
    ),
    false,
  );
});

test("AddEnding refuses a duplicate ending", () => {
  const score = satbScore();
  const sopranoId = score.parts[0].id;
  const first = applyLineCommand(score, {
    type: "AddEnding",
    parameters: {
      partId: sopranoId,
      measureNumber: "2",
      number: "1",
      type: "start",
    },
  });
  assert.equal(first.ok, true);
  if (!first.ok) {
    return;
  }

  const second = applyLineCommand(first.score, {
    type: "AddEnding",
    parameters: {
      partId: sopranoId,
      measureNumber: "2",
      number: "2",
      type: "stop",
    },
  });
  assert.equal(second.ok, false);
  if (!second.ok) {
    assert.equal(second.error.code, "ending-already-exists");
  }
});

test("RemoveEnding refuses a measure without an ending", () => {
  const score = satbScore();

  const result = applyLineCommand(score, {
    type: "RemoveEnding",
    parameters: {
      partId: score.parts[0].id,
      measureNumber: "2",
    },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, "ending-not-found");
  }
});

test("AddRepeat adds forward and backward repeats and each inverse removes it", () => {
  const score = satbScore();
  const sopranoId = score.parts[0].id;

  const forward = applyLineCommand(score, {
    type: "AddRepeat",
    parameters: {
      partId: sopranoId,
      measureNumber: "1",
      location: "left",
      direction: "forward",
    },
  });
  assert.equal(forward.ok, true);
  if (!forward.ok) {
    return;
  }

  const backward = applyLineCommand(forward.score, {
    type: "AddRepeat",
    parameters: {
      partId: sopranoId,
      measureNumber: "2",
      location: "right",
      direction: "backward",
      times: 2,
    },
  });
  assert.equal(backward.ok, true);
  if (!backward.ok) {
    return;
  }

  const serialized = serializeMusicXML(backward.score);
  assert.match(serialized, /<repeat direction="forward"\/>/);
  assert.match(
    serialized,
    /<repeat direction="backward" times="2"\/>/,
  );
  assert.equal(validateScore(backward.score).length, 0);

  const withoutBackward = applyLineCommand(
    backward.score,
    backward.inverse,
  );
  assert.equal(withoutBackward.ok, true);
  if (!withoutBackward.ok) {
    return;
  }

  assert.doesNotMatch(
    serializeMusicXML(withoutBackward.score),
    /<repeat direction="backward"/,
  );

  const withoutForward = applyLineCommand(
    withoutBackward.score,
    forward.inverse,
  );
  assert.equal(withoutForward.ok, true);
  if (!withoutForward.ok) {
    return;
  }

  assert.doesNotMatch(
    serializeMusicXML(withoutForward.score),
    /<repeat\b/,
  );
});

test("slur, hairpin, ending, and repeat survive a combined round trip", () => {
  let score = fixtureScore();
  const ids = pitchedEventIds(score);

  const slur = applyLineCommand(score, {
    type: "AddSlur",
    parameters: {
      startEventId: ids[0],
      endEventId: ids[1],
    },
  });
  assert.equal(slur.ok, true);
  if (!slur.ok) {
    return;
  }
  score = slur.score;

  const hairpin = applyLineCommand(score, {
    type: "AddHairpin",
    parameters: {
      startEventId: ids[2],
      endEventId: ids[3],
      kind: "crescendo",
    },
  });
  assert.equal(hairpin.ok, true);
  if (!hairpin.ok) {
    return;
  }
  score = hairpin.score;

  const ending = applyLineCommand(score, {
    type: "AddEnding",
    parameters: {
      partId: "P1",
      measureNumber: "2",
      number: "1",
      type: "start",
    },
  });
  assert.equal(ending.ok, true);
  if (!ending.ok) {
    return;
  }
  score = ending.score;

  const repeat = applyLineCommand(score, {
    type: "AddRepeat",
    parameters: {
      partId: "P1",
      measureNumber: "2",
      location: "right",
      direction: "backward",
      times: 2,
    },
  });
  assert.equal(repeat.ok, true);
  if (!repeat.ok) {
    return;
  }

  const serialized = serializeMusicXML(repeat.score);
  const reparsed = parseScore(serialized);

  assert.match(serialized, /<slur type="start"\/>/);
  assert.match(serialized, /<slur type="stop"\/>/);
  assert.match(serialized, /<wedge type="crescendo"\/>/);
  assert.match(serialized, /<wedge type="stop"\/>/);
  assert.match(serialized, /<ending number="1" type="start"\/>/);
  assert.match(
    serialized,
    /<repeat direction="backward" times="2"\/>/,
  );
  assert.equal(validateScore(reparsed).length, 0);
});
