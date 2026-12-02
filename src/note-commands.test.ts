import test from "node:test";
import assert from "node:assert/strict";
import {
  DOMImplementation,
  DOMParser,
  XMLSerializer,
} from "@xmldom/xmldom";

Object.assign(globalThis, {
  DOMImplementation,
  DOMParser,
  XMLSerializer,
});

import {
  applyNoteCommand,
  listNoteEventIds,
  resolveNoteEvent,
} from "./note-commands.ts";
import { DocumentSession } from "./document.ts";
import {
  serializeMusicXML,
  type Note,
  type Score,
} from "./musicxml.ts";
import {
  buildNewScoreXml,
  setupFromPreset,
} from "./score-setup.ts";
import { validateScore } from "./validate.ts";

const INLINE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work>
    <work-title>Note Commands Test</work-title>
  </work>
  <movement-title>Note Commands Test</movement-title>
  <identification>
    <creator type="composer">Test</creator>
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

function parse(xml: string): Score {
  return DocumentSession.fromXML(xml).score;
}

function inlineScore(): Score {
  return parse(INLINE_XML);
}

function noteItems(score: Score): Note[] {
  return score.parts.flatMap((part) =>
    part.measures.flatMap((measure) =>
      measure.items.filter((item): item is Note => item.kind === "note"),
    ),
  );
}

function pitchedNotes(score: Score, partId?: string): Note[] {
  return score.parts
    .filter((part) => partId === undefined || part.id === partId)
    .flatMap((part) =>
      part.measures.flatMap((measure) =>
        measure.items.filter(
          (item): item is Note =>
            item.kind === "note" &&
            !item.rest &&
            item.step !== undefined &&
            item.octave !== undefined,
        ),
      ),
    );
}

function eventIdFor(
  score: Score,
  predicate: (note: Note, index: number) => boolean,
): string {
  let noteIndex = 0;
  for (const eventId of listNoteEventIds(score)) {
    const resolved = resolveNoteEvent(score, eventId);
    assert.ok(resolved);
    if (predicate(resolved.item, noteIndex)) {
      return eventId;
    }
    noteIndex += 1;
  }

  assert.fail("조건에 맞는 음표 이벤트를 찾지 못했습니다.");
}

function expectSuccess(
  result: ReturnType<typeof applyNoteCommand>,
): Extract<ReturnType<typeof applyNoteCommand>, { ok: true }> {
  if (!result.ok) {
    assert.fail(`${result.error.code}: ${result.error.message}`);
  }
  return result;
}

function expectFailure(
  result: ReturnType<typeof applyNoteCommand>,
  code: string,
): void {
  assert.equal(result.ok, false);
  if (result.ok) {
    assert.fail("명령이 실패해야 합니다.");
  }
  assert.equal(result.error.code, code);
}

function firstKeyFifths(score: Score, partId: string): number {
  const part = score.parts.find((candidate) => candidate.id === partId);
  assert.ok(part);
  const firstMeasure = part.measures[0];
  assert.ok(firstMeasure);

  for (const item of firstMeasure.items) {
    if (item.kind !== "raw") {
      continue;
    }

    const match =
      /<(?:[\w.-]+:)?key\b[^>]*>[\s\S]*?<(?:[\w.-]+:)?fifths\b[^>]*>\s*([+-]?\d+)\s*<\/(?:[\w.-]+:)?fifths\s*>[\s\S]*?<\/(?:[\w.-]+:)?key\s*>/i.exec(
        item.xml,
      );
    if (match !== null) {
      return Number(match[1]);
    }
  }

  assert.fail("조표를 찾지 못했습니다.");
}

function transposeExpectation(note: Note, semitones: number): {
  step: string;
  alter?: number;
  octave: number;
} {
  assert.ok(note.step);
  assert.notEqual(note.octave, undefined);

  const stepSemitones: Record<string, number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
  };
  const spelling = [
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
  ] as const;

  const midi =
    (note.octave! + 1) * 12 +
    stepSemitones[note.step] +
    (note.alter ?? 0) +
    semitones;
  const pitchClass = ((midi % 12) + 12) % 12;
  const result = spelling[pitchClass];

  return {
    step: result.step,
    ...(result.alter === 0 ? {} : { alter: result.alter }),
    octave: Math.floor(midi / 12) - 1,
  };
}

// Sharp-preferred spelling is lossy for flats (Bb -> +2 -> C -> -2 -> A#),
// so a transpose round-trip restores pitch classes, not spellings.
// Compare MIDI values instead of exact serialization.
function pitchedMidiValues(score: Score, partId: string): number[] {
  const stepSemitones: Record<string, number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
  };
  return pitchedNotes(score, partId).map((note) => {
    assert.ok(note.step);
    assert.notEqual(note.octave, undefined);
    return (note.octave! + 1) * 12 + stepSemitones[note.step] + (note.alter ?? 0);
  });
}

test("AddTie는 같은 높이의 다음 음표를 연결하고 역명령으로 제거한다", () => {
  const original = inlineScore();
  const firstC = eventIdFor(
    original,
    (note) => !note.rest && note.step === "C" && note.octave === 5,
  );

  const added = expectSuccess(
    applyNoteCommand(original, {
      type: "AddTie",
      parameters: { eventId: firstC },
    }),
  );

  const notes = noteItems(added.score);
  assert.deepEqual(notes[0].ties, [{ type: "start" }]);
  assert.deepEqual(notes[1].ties, [{ type: "stop" }]);
  assert.equal(validateScore(added.score).length, 0);

  const serialized = serializeMusicXML(added.score);
  const reparsed = parse(serialized);
  const reparsedNotes = noteItems(reparsed);
  assert.deepEqual(reparsedNotes[0].ties?.map((tie) => tie.type), ["start"]);
  assert.deepEqual(reparsedNotes[1].ties?.map((tie) => tie.type), ["stop"]);

  const removed = expectSuccess(
    applyNoteCommand(added.score, added.inverse),
  );
  assert.equal(noteItems(removed.score)[0].ties, undefined);
  assert.equal(noteItems(removed.score)[1].ties, undefined);
});

test("AddTie는 다음 음표의 높이가 다르면 거부한다", () => {
  const score = inlineScore();
  const d5 = eventIdFor(
    score,
    (note) => !note.rest && note.step === "D" && note.octave === 5,
  );

  expectFailure(
    applyNoteCommand(score, {
      type: "AddTie",
      parameters: { eventId: d5 },
    }),
    "tie-target-not-found",
  );
});

test("AddTie를 같은 음표에 두 번 적용하면 거부한다", () => {
  const score = inlineScore();
  const firstC = eventIdFor(
    score,
    (note) => !note.rest && note.step === "C" && note.octave === 5,
  );
  const first = expectSuccess(
    applyNoteCommand(score, {
      type: "AddTie",
      parameters: { eventId: firstC },
    }),
  );

  expectFailure(
    applyNoteCommand(first.score, {
      type: "AddTie",
      parameters: { eventId: firstC },
    }),
    "tie-already-exists",
  );
});

test("RemoveTie는 이음이 없는 음표를 거부한다", () => {
  const score = inlineScore();
  const firstC = eventIdFor(
    score,
    (note) => !note.rest && note.step === "C" && note.octave === 5,
  );

  expectFailure(
    applyNoteCommand(score, {
      type: "RemoveTie",
      parameters: { eventId: firstC },
    }),
    "tie-not-found",
  );
});

test("AddGraceNote는 D5 바로 앞에 duration 없는 꾸밈음을 삽입하고 역명령으로 복원한다", () => {
  const original = inlineScore();
  const originalSerialization = serializeMusicXML(original);
  const d5 = eventIdFor(
    original,
    (note) => !note.rest && note.step === "D" && note.octave === 5,
  );
  const dLocation = resolveNoteEvent(original, d5);
  assert.ok(dLocation);

  const added = expectSuccess(
    applyNoteCommand(original, {
      type: "AddGraceNote",
      parameters: {
        eventId: d5,
        step: "D",
        octave: 5,
        type: "eighth",
      },
    }),
  );

  const measure =
    added.score.parts[dLocation.partIndex].measures[dLocation.measureIndex];
  const grace = measure.items[dLocation.itemIndex];
  const following = measure.items[dLocation.itemIndex + 1];

  assert.equal(grace.kind, "note");
  assert.equal(following.kind, "note");
  if (grace.kind !== "note" || following.kind !== "note") {
    assert.fail("삽입 위치의 항목이 음표여야 합니다.");
  }

  assert.equal(grace.grace, true);
  assert.equal(grace.duration, undefined);
  assert.equal(grace.step, "D");
  assert.equal(grace.octave, 5);
  assert.equal(grace.type, "eighth");
  assert.equal(following.step, "D");
  assert.equal(following.grace, false);
  assert.equal(validateScore(added.score).length, 0);

  const removed = expectSuccess(
    applyNoteCommand(added.score, added.inverse),
  );
  assert.equal(serializeMusicXML(removed.score), originalSerialization);
});

test("AddGraceNote는 잘못된 step을 거부한다", () => {
  const score = inlineScore();
  const d5 = eventIdFor(
    score,
    (note) => !note.rest && note.step === "D" && note.octave === 5,
  );

  expectFailure(
    applyNoteCommand(score, {
      type: "AddGraceNote",
      parameters: {
        eventId: d5,
        step: "X",
        octave: 5,
        type: "eighth",
      },
    }),
    "invalid-pitch",
  );
});

test("RemoveGraceNote는 일반 음표를 거부한다", () => {
  const score = inlineScore();
  const firstC = eventIdFor(
    score,
    (note) => !note.rest && note.step === "C" && note.octave === 5,
  );

  expectFailure(
    applyNoteCommand(score, {
      type: "RemoveGraceNote",
      parameters: { eventId: firstC },
    }),
    "invalid-target",
  );
});

test("SwapVoices는 SATB 소프라노 첫 마디의 쉼표 성부를 교환하고 되돌린다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const score = parse(buildNewScoreXml(setup));
  const soprano = score.parts[0];
  assert.ok(soprano);

  const swapped = expectSuccess(
    applyNoteCommand(score, {
      type: "SwapVoices",
      parameters: {
        partId: soprano.id,
        measureNumber: "1",
        voiceA: 1,
        voiceB: 2,
      },
    }),
  );

  const swappedNotes = swapped.score.parts[0].measures[0].items.filter(
    (item): item is Note => item.kind === "note",
  );
  assert.ok(swappedNotes.length > 0);
  assert.ok(swappedNotes.every((note) => note.rest && note.voice === 2));

  const restored = expectSuccess(
    applyNoteCommand(swapped.score, swapped.inverse),
  );
  const restoredNotes = restored.score.parts[0].measures[0].items.filter(
    (item): item is Note => item.kind === "note",
  );
  assert.ok(restoredNotes.every((note) => note.voice === 1));
});

test("SwapVoices는 같은 성부 번호를 거부한다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const score = parse(buildNewScoreXml(setup));

  expectFailure(
    applyNoteCommand(score, {
      type: "SwapVoices",
      parameters: {
        partId: score.parts[0].id,
        measureNumber: "1",
        voiceA: 1,
        voiceB: 1,
      },
    }),
    "invalid-voice",
  );
});

test("TransposePart는 모든 유음표를 두 반음 올리고 역명령으로 복원한다", async () => {
  const xml = await import("node:fs/promises").then((fs) =>
    fs.readFile(new URL("../public/present-b1-2.musicxml", import.meta.url), "utf8"),
  );
  const original = parse(xml);
  const part = original.parts[0];
  assert.ok(part);

  const originalFirst = pitchedNotes(original, part.id)[0];
  assert.ok(originalFirst);
  const expected = transposeExpectation(originalFirst, 2);

  const transposed = expectSuccess(
    applyNoteCommand(original, {
      type: "TransposePart",
      parameters: { partId: part.id, semitones: 2 },
    }),
  );

  const transposedFirst = pitchedNotes(transposed.score, part.id)[0];
  assert.ok(transposedFirst);
  assert.equal(transposedFirst.step, expected.step);
  assert.equal(transposedFirst.alter, expected.alter);
  assert.equal(transposedFirst.octave, expected.octave);
  assert.equal(validateScore(transposed.score).length, 0);

  const restored = expectSuccess(
    applyNoteCommand(transposed.score, transposed.inverse),
  );
  assert.deepEqual(
    pitchedMidiValues(restored.score, part.id),
    pitchedMidiValues(original, part.id),
  );
});

test("TransposePart는 조표와 음표를 변경하고 역명령으로 원래 조표와 음높이를 복원한다", async () => {
  const xml = await import("node:fs/promises").then((fs) =>
    fs.readFile(new URL("../public/present-b1-2.musicxml", import.meta.url), "utf8"),
  );
  const original = parse(xml);
  const part = original.parts[0];
  assert.ok(part);
  assert.equal(firstKeyFifths(original, part.id), -1);

  const originalFirst = pitchedNotes(original, part.id)[0];
  assert.ok(originalFirst);
  const expected = transposeExpectation(originalFirst, 2);

  const transposed = expectSuccess(
    applyNoteCommand(original, {
      type: "TransposePart",
      parameters: {
        partId: part.id,
        semitones: 2,
        fifths: 1,
      },
    }),
  );

  assert.equal(firstKeyFifths(transposed.score, part.id), 1);
  const transposedFirst = pitchedNotes(transposed.score, part.id)[0];
  assert.ok(transposedFirst);
  assert.equal(transposedFirst.step, expected.step);
  assert.equal(transposedFirst.alter, expected.alter);
  assert.equal(transposedFirst.octave, expected.octave);

  assert.equal(transposed.inverse.type, "TransposePart");
  if (transposed.inverse.type !== "TransposePart") {
    assert.fail("역명령은 TransposePart여야 합니다.");
  }
  assert.equal(transposed.inverse.parameters.fifths, -1);

  const restored = expectSuccess(
    applyNoteCommand(transposed.score, transposed.inverse),
  );
  assert.equal(firstKeyFifths(restored.score, part.id), -1);
  assert.deepEqual(
    pitchedMidiValues(restored.score, part.id),
    pitchedMidiValues(original, part.id),
  );
});

test("TransposePart는 semitones 0을 거부한다", () => {
  const score = inlineScore();

  expectFailure(
    applyNoteCommand(score, {
      type: "TransposePart",
      parameters: {
        partId: score.parts[0].id,
        semitones: 0,
      },
    }),
    "invalid-parameters",
  );
});

test("tie, grace, transpose를 적용한 직렬화 왕복 결과는 유효하다", () => {
  const original = inlineScore();
  const firstC = eventIdFor(
    original,
    (note) => !note.rest && note.step === "C" && note.octave === 5,
  );

  const tied = expectSuccess(
    applyNoteCommand(original, {
      type: "AddTie",
      parameters: { eventId: firstC },
    }),
  );

  const d5 = eventIdFor(
    tied.score,
    (note) => !note.rest && note.step === "D" && note.octave === 5,
  );
  const graced = expectSuccess(
    applyNoteCommand(tied.score, {
      type: "AddGraceNote",
      parameters: {
        eventId: d5,
        step: "D",
        octave: 5,
        type: "eighth",
      },
    }),
  );

  const transposed = expectSuccess(
    applyNoteCommand(graced.score, {
      type: "TransposePart",
      parameters: {
        partId: graced.score.parts[0].id,
        semitones: 2,
      },
    }),
  );

  const reparsed = parse(serializeMusicXML(transposed.score));
  assert.equal(validateScore(reparsed).length, 0);

  const notes = noteItems(reparsed);
  assert.ok(notes.some((note) => note.grace));
  assert.ok(notes.some((note) => note.ties?.some((tie) => tie.type === "start")));
  assert.ok(notes.some((note) => note.ties?.some((tie) => tie.type === "stop")));
});
