import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  DOMParser,
  XMLSerializer,
} from "@xmldom/xmldom";

import {
  parseMusicXML,
  pitchName,
  pitchedNotes,
  serializeMusicXML,
  voiceTotals,
  type Note,
  type Score,
} from "./musicxml.ts";
import {
  applyTransaction,
  listEventIds,
  type EditorCommandEnvelope,
  type PublicCommand,
  type SetPitchCommand,
  type Transaction,
} from "./commands.ts";
import { DocumentSession } from "./document.ts";
import { effectiveAttributes } from "./notation-commands.ts";
import { buildNewScoreXml, setupFromPreset } from "./score-setup.ts";
import {
  selectNote,
  type Selection,
} from "./selection.ts";
import { validateScore } from "./validate.ts";

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
});

const goldenSampleURL = new URL(
  "../public/satb-bars31-57.musicxml",
  import.meta.url,
);

const goldenXML = readFileSync(goldenSampleURL, "utf8");

const presentB12URL = new URL(
  "../public/present-b1-2.musicxml",
  import.meta.url,
);

const presentB12XML = readFileSync(presentB12URL, "utf8");

// The golden sample has two known voice-duration defects (i7): at bar 47
// P2 beat 1, tenor D4 (half) and bass A3 (dotted half) cannot be chorded
// because their durations differ, so voice 2 totals 72 instead of 96.
// At bar 51 P1 beat 1, soprano G5 (eighth) and alto G4 (quarter) cannot
// be chorded for the same reason, so voice 2 totals 24 instead of 96.
// The validator must report exactly these two and nothing else.
const knownGoldenViolations = [
  {
    code: "voice-duration-mismatch",
    message:
      "Duration total 24 does not equal expected measure duration 96 for staff 1, voice 2.",
    target: {
      type: "voice",
      partId: "P1",
      measureNumber: "51",
      staff: 1,
      voice: 2,
    },
  },
  {
    code: "voice-duration-mismatch",
    message:
      "Duration total 72 does not equal expected measure duration 96 for staff 1, voice 2.",
    target: {
      type: "voice",
      partId: "P2",
      measureNumber: "47",
      staff: 1,
      voice: 2,
    },
  },
];

function createSession(): DocumentSession {
  const session = DocumentSession.fromXML(goldenXML);

  assert.deepEqual(validateScore(session.score), knownGoldenViolations);

  return session;
}

function publicEnvelope(
  id: string,
  baseRevision: number,
  command: PublicCommand,
  selection?: Selection,
): EditorCommandEnvelope<PublicCommand> {
  const envelope: EditorCommandEnvelope<PublicCommand> = {
    id,
    baseRevision,
    command,
  };

  if (selection !== undefined) {
    envelope.selection = selection;
  }

  return envelope;
}

function setPitchCommand(
  eventId: string,
  note: Note,
  step: string,
  octave: number,
): SetPitchCommand {
  return {
    type: "SetPitch",
    target: {
      type: "event",
      eventId,
    },
    parameters: {
      step,
      octave,
      alter: note.alter,
    },
    preconditions: {
      eventExists: true,
      expectedPitch: {
        step: note.step as string,
        octave: note.octave as number,
        alter: note.alter,
      },
    },
    metadata: {
      source: "user",
      label: "Set pitch",
    },
  };
}

function changedPitch(note: Note): {
  step: string;
  octave: number;
} {
  const steps = ["C", "D", "E", "F", "G", "A", "B"];
  const index = steps.indexOf(note.step as string);

  return {
    step: steps[(index + 1) % steps.length],
    octave:
      index === steps.length - 1
        ? (note.octave as number) + 1
        : note.octave as number,
  };
}

function findPlainPitchedEvent(
  session: DocumentSession,
  excludedIds: ReadonlySet<string> = new Set(),
) {
  const location = session
    .listItemIds()
    .map((id) => session.findItem(id))
    .find(
      (candidate) =>
        candidate !== undefined &&
        !excludedIds.has(candidate.id) &&
        !candidate.item.rest &&
        !candidate.item.chord &&
        !candidate.item.grace &&
        candidate.item.step !== undefined &&
        candidate.item.octave !== undefined &&
        (candidate.item.ties?.length ?? 0) === 0 &&
        (candidate.item.slurs?.length ?? 0) === 0 &&
        (candidate.item.beams?.length ?? 0) === 0 &&
        candidate.item.slur === undefined &&
        candidate.item.beam === undefined,
    );

  assert.ok(location);

  return location;
}

function findRestEvent(session: DocumentSession) {
  const location = session
    .listItemIds()
    .map((id) => session.findItem(id))
    .find(
      (candidate) =>
        candidate !== undefined &&
        candidate.item.rest &&
        !candidate.item.chord &&
        !candidate.item.grace &&
        candidate.item.duration !== undefined,
    );

  assert.ok(location);

  return location;
}

function voiceDurationTotal(
  score: Score,
  partId: string,
  measureNumber: string,
  staff: number,
  voice: number,
): number {
  const part = score.parts.find(
    (candidate) => candidate.id === partId,
  );
  const measure = part?.measures.find(
    (candidate) => candidate.number === measureNumber,
  );

  assert.ok(part);
  assert.ok(measure);

  return measure.items.reduce((total, item) => {
    if (
      item.kind !== "note" ||
      item.staff !== staff ||
      item.voice !== voice ||
      item.chord ||
      item.grace
    ) {
      return total;
    }

    return total + (item.duration ?? 0);
  }, 0);
}

function countElements(xml: string, tagName: string): number {
  const document = new DOMParser().parseFromString(
    xml,
    "application/xml",
  );

  assert.equal(
    document.getElementsByTagName("parsererror").length,
    0,
  );

  return document.getElementsByTagName(tagName).length;
}

test("SetPitch 후 undo하면 원래 음높이로 돌아간다", () => {
  const session = createSession();
  const location = findPlainPitchedEvent(session);
  const originalPitch = {
    step: location.item.step,
    alter: location.item.alter,
    octave: location.item.octave,
  };
  const nextPitch = changedPitch(location.item);
  const envelope = publicEnvelope(
    "set-pitch-then-undo",
    session.revision,
    setPitchCommand(
      location.id,
      location.item,
      nextPitch.step,
      nextPitch.octave,
    ),
    selectNote(location.id, location.item),
  );

  const applied = session.applyCommand(envelope);

  if (!applied.ok) {
    assert.fail(applied.error.message);
  }

  const changed = session.findItem(location.id);

  assert.ok(changed);
  assert.deepEqual(
    {
      step: changed.item.step,
      alter: changed.item.alter,
      octave: changed.item.octave,
    },
    {
      step: nextPitch.step,
      alter: location.item.alter,
      octave: nextPitch.octave,
    },
  );

  const undone = session.undo();

  if (!undone.ok) {
    assert.fail(undone.error.message);
  }

  const restored = session.findItem(location.id);

  assert.ok(restored);
  assert.deepEqual(
    {
      step: restored.item.step,
      alter: restored.item.alter,
      octave: restored.item.octave,
    },
    originalPitch,
  );
});

test("쉼표 자리의 InsertNote가 성공하고 voice duration 합이 유지된다", () => {
  const session = createSession();
  const rest = findRestEvent(session);
  const beforeTotal = voiceDurationTotal(
    session.score,
    rest.idParts.partId,
    rest.idParts.measureNumber,
    rest.item.staff,
    rest.item.voice,
  );
  const insertedNote: Note = {
    kind: "note",
    rest: false,
    step: "C",
    octave: 4,
    duration: rest.item.duration,
    type: rest.item.type,
    voice: rest.item.voice,
    staff: rest.item.staff,
    chord: false,
    grace: false,
    dots: rest.item.dots,
  };
  const envelope = publicEnvelope(
    "insert-note-over-rest",
    session.revision,
    {
      type: "InsertNote",
      target: {
        type: "event",
        eventId: rest.id,
      },
      parameters: {
        note: insertedNote,
      },
      preconditions: {
        eventExists: true,
        eventKind: "rest",
        expectedPartId: rest.idParts.partId,
        expectedMeasureNumber: rest.idParts.measureNumber,
        expectedStaff: rest.item.staff,
        expectedVoice: rest.item.voice,
        expectedOnset: rest.onset,
        expectedDuration: rest.item.duration,
      },
      metadata: {
        source: "user",
        label: "Insert note over rest",
      },
    },
  );

  const result = session.applyCommand(envelope);

  if (!result.ok) {
    assert.fail(result.error.message);
  }

  const inserted = session.findItem(rest.id);
  const afterTotal = voiceDurationTotal(
    session.score,
    rest.idParts.partId,
    rest.idParts.measureNumber,
    rest.item.staff,
    rest.item.voice,
  );

  assert.ok(inserted);
  assert.equal(inserted.item.rest, false);
  assert.equal(inserted.item.step, "C");
  assert.equal(inserted.item.octave, 4);
  assert.equal(inserted.item.duration, rest.item.duration);
  assert.equal(afterTotal, beforeTotal);
});

test("DeleteEvent 후 undo하면 원래 이벤트가 원래 위치에 복원된다", () => {
  const session = createSession();
  const location = findPlainPitchedEvent(session);
  const originalItem = structuredClone(location.item);
  const originalItemIndex = location.itemIndex;
  const envelope = publicEnvelope(
    "delete-event-then-undo",
    session.revision,
    {
      type: "DeleteEvent",
      target: {
        type: "event",
        eventId: location.id,
      },
      parameters: {
        fillWithRest: true,
      },
      preconditions: {
        eventExists: true,
        eventKind: "note",
        expectedPartId: location.idParts.partId,
        expectedMeasureNumber: location.idParts.measureNumber,
        expectedStaff: location.item.staff,
        expectedVoice: location.item.voice,
        expectedOnset: location.onset,
        expectedDuration: location.item.duration,
      },
      metadata: {
        source: "user",
        label: "Delete event",
      },
    },
    selectNote(location.id, location.item),
  );

  const deleted = session.applyCommand(envelope);

  if (!deleted.ok) {
    assert.fail(deleted.error.message);
  }

  const replacement = session.findItem(location.id);

  assert.ok(replacement);
  assert.equal(replacement.item.rest, true);
  assert.equal(replacement.itemIndex, originalItemIndex);

  const undone = session.undo();

  if (!undone.ok) {
    assert.fail(undone.error.message);
  }

  const restored = session.findItem(location.id);

  assert.ok(restored);
  assert.equal(restored.itemIndex, originalItemIndex);
  assert.deepEqual(restored.item, originalItem);
});

test("3개 명령 트랜잭션의 세 번째 실패 시 전체가 롤백된다", () => {
  const session = createSession();
  const first = findPlainPitchedEvent(session);
  const second = findPlainPitchedEvent(
    session,
    new Set([first.id]),
  );
  const firstPitch = changedPitch(first.item);
  const secondPitch = changedPitch(second.item);
  const beforeScore = structuredClone(session.score);
  const beforeXML = session.serialize();
  const beforeRevision = session.revision;
  const transaction: Transaction = {
    id: "atomic-three-command-transaction",
    baseRevision: beforeRevision,
    commands: [
      publicEnvelope(
        "transaction-command-1",
        beforeRevision,
        setPitchCommand(
          first.id,
          first.item,
          firstPitch.step,
          firstPitch.octave,
        ),
      ),
      publicEnvelope(
        "transaction-command-2",
        beforeRevision,
        setPitchCommand(
          second.id,
          second.item,
          secondPitch.step,
          secondPitch.octave,
        ),
      ),
      publicEnvelope(
        "transaction-command-3",
        beforeRevision,
        {
          type: "SetPitch",
          target: {
            type: "event",
            eventId: "missing:event:id",
          },
          parameters: {
            step: "C",
            octave: 4,
          },
          preconditions: {
            eventExists: true,
          },
          metadata: {
            source: "user",
            label: "Fail transaction",
          },
        },
      ),
    ],
    metadata: {
      source: "user",
      label: "Atomic transaction",
    },
  };

  const result = session.applyTransaction(transaction);

  assert.equal(result.ok, false);

  if (result.ok) {
    assert.fail("트랜잭션이 실패해야 한다.");
  }

  assert.equal(result.error.code, "transaction-failed");
  assert.equal(result.error.commandIndex, 2);
  assert.equal(session.revision, beforeRevision);
  assert.deepEqual(session.score, beforeScore);
  assert.equal(session.serialize(), beforeXML);
  assert.equal(session.canUndo, false);
});

test("duration 합을 넘기는 InsertNote는 거부되고 Score가 변경되지 않는다", () => {
  const session = createSession();
  const location = findPlainPitchedEvent(session);
  const beforeScore = structuredClone(session.score);
  const beforeXML = session.serialize();
  const beforeRevision = session.revision;
  const overflowingNote: Note = {
    kind: "note",
    rest: false,
    step: "C",
    octave: 4,
    duration: location.item.duration ?? 24,
    type: location.item.type || "quarter",
    voice: location.item.voice,
    staff: location.item.staff,
    chord: false,
    grace: false,
  };
  const envelope = publicEnvelope(
    "overflowing-insert-note",
    beforeRevision,
    {
      type: "InsertNote",
      target: {
        type: "measure",
        partId: location.idParts.partId,
        measureNumber: location.idParts.measureNumber,
        staff: location.item.staff,
        voice: location.item.voice,
        onset: location.onset,
      },
      parameters: {
        note: overflowingNote,
      },
      preconditions: {
        expectedRevision: beforeRevision,
      },
      metadata: {
        source: "user",
        label: "Overflowing insertion",
      },
    },
  );

  const result = session.applyCommand(envelope);

  assert.equal(result.ok, false);

  if (result.ok) {
    assert.fail("duration 합을 바꾸는 삽입이 거부되어야 한다.");
  }

  assert.equal(result.error.code, "transaction-failed");
  assert.match(
    result.error.message,
    /duration-overflow|voice duration total/i,
  );
  assert.equal(session.revision, beforeRevision);
  assert.deepEqual(session.score, beforeScore);
  assert.equal(session.serialize(), beforeXML);
  assert.equal(session.canUndo, false);
});

test("golden sample MusicXML 왕복 후 음 개수, 음높이, voice 합이 동일하다", () => {
  const original = parseMusicXML(goldenXML);
  const serialized = serializeMusicXML(original);
  const reparsed = parseMusicXML(serialized);
  const originalNotes = pitchedNotes(original);
  const reparsedNotes = pitchedNotes(reparsed);

  assert.equal(originalNotes.length, 310);
  assert.equal(reparsedNotes.length, 310);
  assert.deepEqual(
    reparsedNotes.map(pitchName),
    originalNotes.map(pitchName),
  );
  assert.deepEqual(
    voiceTotals(reparsed),
    voiceTotals(original),
  );
});

test("golden sample MusicXML 왕복 후 lyric 27개가 보존된다", () => {
  const originalLyricCount = countElements(goldenXML, "lyric");
  const parsed = parseMusicXML(goldenXML);
  const serialized = serializeMusicXML(parsed);
  const serializedLyricCount = countElements(
    serialized,
    "lyric",
  );

  assert.equal(originalLyricCount, 27);
  assert.equal(serializedLyricCount, 27);
  assert.equal(serializedLyricCount, originalLyricCount);
});

function midiNumber(note: Note): number {
  const base: Record<string, number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
  };

  return (
    ((note.octave as number) + 1) * 12 +
    (base[note.step as string] ?? 0) +
    (note.alter ?? 0)
  );
}

function measureNumbers(session: DocumentSession, partId: string): string[] {
  const part = session.score.parts.find(
    (candidate) => candidate.id === partId,
  );

  assert.ok(part);

  return part.measures.map((measure) => measure.number);
}

function pitchedNotesInRange(
  session: DocumentSession,
  partId: string,
  startMeasure: string,
  endMeasure: string,
  staff: number,
  voice: number,
): Note[] {
  const start = Number(startMeasure);
  const end = Number(endMeasure);

  return session
    .listItemIds()
    .map((id) => session.findItem(id))
    .filter(
      (candidate): candidate is NonNullable<typeof candidate> =>
        candidate !== undefined &&
        candidate.idParts.partId === partId &&
        Number(candidate.idParts.measureNumber) >= start &&
        Number(candidate.idParts.measureNumber) <= end &&
        candidate.item.staff === staff &&
        candidate.idParts.voice === voice &&
        !candidate.item.rest &&
        candidate.item.step !== undefined &&
        candidate.item.octave !== undefined,
    )
    .map((candidate) => candidate.item);
}

test("InsertMeasure 후 undo하면 마디가 사라진다", () => {
  const session = createSession();

  assert.deepEqual(measureNumbers(session, "P1").length, 27);

  const envelope = publicEnvelope(
    "insert-measure-41",
    session.revision,
    {
      type: "InsertMeasure",
      target: {
        type: "measure",
        partId: "P1",
        measureNumber: "40",
      },
      parameters: {
        measureNumber: "41",
        restDuration: 96,
      },
      preconditions: {},
      metadata: {
        source: "user",
        label: "Insert measure after 40",
      },
    },
  );

  const applied = session.applyCommand(envelope);

  if (!applied.ok) {
    assert.fail(applied.error.message);
  }

  const numbers = measureNumbers(session, "P1");

  assert.equal(numbers.length, 28);
  assert.equal(numbers[numbers.indexOf("40") + 1], "41");
  assert.equal(numbers[numbers.indexOf("41") + 1], "42");
  assert.equal(numbers[numbers.length - 1], "58");

  const inserted = session.score.parts
    .find((part) => part.id === "P1")
    ?.measures.find((measure) => measure.number === "41");

  assert.ok(inserted);
  assert.equal(inserted.items.length, 1);

  const rest = inserted.items[0];

  assert.ok(rest.kind === "note" && rest.rest);
  assert.equal(rest.duration, 96);
  assert.equal(rest.voice, 1);

  const undone = session.undo();

  if (!undone.ok) {
    assert.fail(undone.error.message);
  }

  assert.equal(measureNumbers(session, "P1").length, 27);
  assert.deepEqual(
    measureNumbers(session, "P1"),
    Array.from({ length: 27 }, (_, i) => String(31 + i)),
  );
});

test("DeleteMeasure 후 undo하면 마디가 원래 내용으로 복원된다", () => {
  const session = createSession();
  const before = session.score.parts
    .find((part) => part.id === "P1")
    ?.measures.find((measure) => measure.number === "40");
  const beforeNext = session.score.parts
    .find((part) => part.id === "P1")
    ?.measures.find((measure) => measure.number === "41");

  assert.ok(before);
  assert.ok(beforeNext);

  const beforeItemCount = before.items.length;
  const beforePitches = before.items
    .filter(
      (item): item is Note =>
        item.kind === "note" && !item.rest && item.step !== undefined,
    )
    .map(pitchName);
  const beforeNextPitches = beforeNext.items
    .filter(
      (item): item is Note =>
        item.kind === "note" && !item.rest && item.step !== undefined,
    )
    .map(pitchName);

  const envelope = publicEnvelope(
    "delete-measure-40",
    session.revision,
    {
      type: "DeleteMeasure",
      target: {
        type: "measure",
        partId: "P1",
        measureNumber: "40",
      },
      parameters: {},
      preconditions: {},
      metadata: {
        source: "user",
        label: "Delete measure 40",
      },
    },
  );

  const applied = session.applyCommand(envelope);

  if (!applied.ok) {
    assert.fail(applied.error.message);
  }

  const numbers = measureNumbers(session, "P1");

  assert.equal(numbers.length, 26);
  assert.equal(numbers[numbers.length - 1], "56");
  assert.equal(numbers[numbers.indexOf("39") + 1], "40");

  // After renumbering, the measure now numbered 40 holds the old 41.
  const shifted = session.score.parts
    .find((part) => part.id === "P1")
    ?.measures.find((measure) => measure.number === "40");

  assert.ok(shifted);
  assert.deepEqual(
    shifted.items
      .filter(
        (item): item is Note =>
          item.kind === "note" && !item.rest && item.step !== undefined,
      )
      .map(pitchName),
    beforeNextPitches,
  );

  const undone = session.undo();

  if (!undone.ok) {
    assert.fail(undone.error.message);
  }

  const restoredNumbers = measureNumbers(session, "P1");

  assert.equal(restoredNumbers.length, 27);
  assert.deepEqual(
    restoredNumbers,
    Array.from({ length: 27 }, (_, i) => String(31 + i)),
  );

  const restored = session.score.parts
    .find((part) => part.id === "P1")
    ?.measures.find((measure) => measure.number === "40");

  assert.ok(restored);
  assert.equal(restored.items.length, beforeItemCount);
  assert.deepEqual(
    restored.items
      .filter(
        (item): item is Note =>
          item.kind === "note" && !item.rest && item.step !== undefined,
      )
      .map(pitchName),
    beforePitches,
  );
});

test("MoveToVoice는 voice 합을 깨뜨리면 거부되고 Score가 변경되지 않는다", () => {
  const session = createSession();
  const location = findPlainPitchedEvent(session);
  const otherVoice = location.item.voice === 1 ? 2 : 1;
  const beforeXml = session.serialize();

  const envelope = publicEnvelope(
    "move-to-voice-rejected",
    session.revision,
    {
      type: "MoveToVoice",
      target: {
        type: "event",
        eventId: location.id,
      },
      parameters: {
        voice: otherVoice,
      },
      preconditions: {
        eventExists: true,
      },
      metadata: {
        source: "user",
        label: "Move note to another voice",
      },
    },
  );

  const applied = session.applyCommand(envelope);

  assert.equal(applied.ok, false);
  assert.equal(session.serialize(), beforeXml);
});

test("TransposeRange 후 undo하면 원래 음높이로 돌아간다", () => {
  const session = createSession();
  const before = pitchedNotesInRange(session, "P1", "31", "32", 1, 1);
  const beforeMidi = before.map(midiNumber);

  assert.ok(before.length > 0);

  const envelope = publicEnvelope(
    "transpose-range-plus-2",
    session.revision,
    {
      type: "TransposeRange",
      target: {
        type: "range",
        partId: "P1",
        startMeasureNumber: "31",
        endMeasureNumber: "32",
        staff: 1,
        voice: 1,
      },
      parameters: {
        semitones: 2,
      },
      preconditions: {},
      metadata: {
        source: "user",
        label: "Transpose P1 bars 31-32 voice 1 up 2 semitones",
      },
    },
  );

  const applied = session.applyCommand(envelope);

  if (!applied.ok) {
    assert.fail(applied.error.message);
  }

  const after = pitchedNotesInRange(session, "P1", "31", "32", 1, 1);
  const afterMidi = after.map(midiNumber);

  assert.equal(after.length, before.length);
  assert.deepEqual(
    afterMidi,
    beforeMidi.map((midi) => midi + 2),
  );

  const undone = session.undo();

  if (!undone.ok) {
    assert.fail(undone.error.message);
  }

  const restored = pitchedNotesInRange(session, "P1", "31", "32", 1, 1);

  assert.deepEqual(
    restored.map(midiNumber),
    beforeMidi,
  );
});

// D41 (i22 resolved): grace-note ordinals count every item at an onset in
// document order, the same rule enumerateEvents uses (D4). The old
// indexMeasure special-case (grace ordinal = itemIndex) made stable ids
// disagree with command ids, so reconcileCommandEventIds dropped notes from
// the index (present-b1-2: 30 notes -> 28 indexed, duplicate ids in
// itemIds) and the next command threw 'Duplicate id ... in document id
// sidecar' — which is why the demo edit button did nothing on the default
// score. These tests pin the fixed behaviour on the score that carries
// grace notes.
test("D41: present-b1-2 indexes all 30 notes with unique ids", () => {
  const session = DocumentSession.fromXML(presentB12XML);
  assert.equal(session.index.itemsById.size, 30);
  assert.equal(session.index.itemIds.length, 30);
  assert.equal(new Set(session.index.itemIds).size, 30);
  assert.deepEqual(
    [...session.index.itemsById.keys()].sort(),
    [...listEventIds(session.score)].sort(),
  );
});

test("D41: grace notes take the first ordinals at their onset (D4 order)", () => {
  const session = DocumentSession.fromXML(presentB12XML);
  const at = (itemIndex: number) =>
    [...session.index.itemsById.values()].find(
      (location) =>
        location.partIndex === 0 &&
        location.measureIndex === 0 &&
        location.itemIndex === itemIndex,
    );
  assert.equal(at(3)?.id, "P1:1:s1:v1:o0:0");
  assert.equal(at(4)?.id, "P1:1:s1:v1:o0:1");
  assert.equal(at(5)?.id, "P1:1:s1:v1:o0:2");
  assert.equal(at(6)?.id, "P1:1:s1:v1:o0:3");
  assert.equal(at(7)?.id, "P1:1:s1:v1:o0:4");
});

test("D41: the demo edit (measure 2 Bb4 -> A4) succeeds, twice in a row", () => {
  const session = DocumentSession.fromXML(presentB12XML);
  const findBb4 = () =>
    [...session.index.itemsById.values()].find(
      (location) =>
        location.idParts.measureNumber === "2" &&
        !location.item.rest &&
        location.item.step === "B" &&
        location.item.alter === -1 &&
        location.item.octave === 4,
    );
  const target = findBb4();
  assert.ok(target, "measure 2 must contain a Bb4");

  const setPitch = (step: string): void => {
    const current = findBb4() ?? [...session.index.itemsById.values()].find(
      (location) => location.id === target!.id,
    );
    assert.ok(current, "target must still resolve");
    const result = session.applyCommand({
      id: `test-demo-${step}-${session.revision}`,
      baseRevision: session.revision,
      command: {
        type: "SetPitch",
        target: { type: "event", eventId: current!.id },
        parameters: { step, octave: 4 },
        preconditions: { eventExists: true },
        metadata: { source: "user", label: "D41 demo edit" },
      },
    } as EditorCommandEnvelope<SetPitchCommand>);
    assert.equal(result.ok, true);
  };

  setPitch("A");
  assert.equal(
    (session.index.itemsById.get(target!.id)?.item as Note).step,
    "A",
  );
  // A second command proves the id sidecar stays valid after the first.
  setPitch("B");
  assert.equal(
    (session.index.itemsById.get(target!.id)?.item as Note).step,
    "B",
  );
  assert.equal(session.index.itemsById.size, 30);
});

function deleteEnvelopeFor(
  session: DocumentSession,
  id: string,
): EditorCommandEnvelope<PublicCommand> {
  const location = session.findItem(id);
  assert.ok(location);
  assert.equal(location.item.kind, "note");

  return publicEnvelope(
    `delete-${id}`,
    session.revision,
    {
      type: "DeleteEvent",
      target: { type: "event", eventId: id },
      parameters: { fillWithRest: true },
      preconditions: { eventExists: true },
      metadata: { source: "user", label: "Delete event" },
    },
  );
}

function beamValue(session: DocumentSession, id: string): string | undefined {
  const location = session.findItem(id);
  assert.ok(location);
  assert.equal(location.item.kind, "note");
  return location.item.beam;
}

test("DeleteEvent on a beam-begin note strips the partner beam end, and undo restores the group", () => {
  const session = DocumentSession.fromXML(presentB12XML);
  assert.deepEqual(validateScore(session.score), []);

  const deleted = session.applyCommand(
    deleteEnvelopeFor(session, "P1:1:s1:v1:o6:0"),
  );
  if (!deleted.ok) {
    assert.fail(deleted.error.message);
  }

  assert.equal(beamValue(session, "P1:1:s1:v1:o6:0"), undefined);
  assert.equal(beamValue(session, "P1:1:s1:v1:o7:0"), undefined);
  assert.deepEqual(validateScore(session.score), []);

  const undone = session.undo();
  if (!undone.ok) {
    assert.fail(undone.error.message);
  }
  assert.equal(beamValue(session, "P1:1:s1:v1:o6:0"), "begin");
  assert.equal(beamValue(session, "P1:1:s1:v1:o7:0"), "end");
  assert.deepEqual(validateScore(session.score), []);

  const redone = session.redo();
  if (!redone.ok) {
    assert.fail(redone.error.message);
  }
  assert.equal(beamValue(session, "P1:1:s1:v1:o6:0"), undefined);
  assert.equal(beamValue(session, "P1:1:s1:v1:o7:0"), undefined);
  assert.deepEqual(validateScore(session.score), []);
});

test("DeleteEvent on a beam-end note strips the partner beam begin, and undo restores the group", () => {
  const session = DocumentSession.fromXML(presentB12XML);
  assert.deepEqual(validateScore(session.score), []);

  const deleted = session.applyCommand(
    deleteEnvelopeFor(session, "P1:1:s1:v1:o7:0"),
  );
  if (!deleted.ok) {
    assert.fail(deleted.error.message);
  }

  assert.equal(beamValue(session, "P1:1:s1:v1:o6:0"), undefined);
  assert.deepEqual(validateScore(session.score), []);

  const undone = session.undo();
  if (!undone.ok) {
    assert.fail(undone.error.message);
  }
  assert.equal(beamValue(session, "P1:1:s1:v1:o6:0"), "begin");
  assert.equal(beamValue(session, "P1:1:s1:v1:o7:0"), "end");
});

const BEAM_GROUP_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff><beam number="1">begin</beam></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff><beam number="1">continue</beam></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff><beam number="1">continue</beam></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>eighth</type><staff>1</staff><beam number="1">end</beam></note>
      <note><rest/><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>
    </measure>
  </part>
</score-partwise>
`;

test("DeleteEvent on a beam-begin note re-anchors a longer group on the next note", () => {
  const session = DocumentSession.fromXML(BEAM_GROUP_XML);
  assert.deepEqual(validateScore(session.score), []);

  const deleted = session.applyCommand(
    deleteEnvelopeFor(session, "P1:1:s1:v1:o0:0"),
  );
  if (!deleted.ok) {
    assert.fail(deleted.error.message);
  }

  // The first "continue" becomes the new begin; the end stays.
  assert.equal(beamValue(session, "P1:1:s1:v1:o2:0"), "begin");
  assert.equal(beamValue(session, "P1:1:s1:v1:o4:0"), "continue");
  assert.equal(beamValue(session, "P1:1:s1:v1:o6:0"), "end");
  assert.deepEqual(validateScore(session.score), []);

  const undone = session.undo();
  if (!undone.ok) {
    assert.fail(undone.error.message);
  }
  assert.equal(beamValue(session, "P1:1:s1:v1:o0:0"), "begin");
  assert.equal(beamValue(session, "P1:1:s1:v1:o2:0"), "continue");
  assert.equal(beamValue(session, "P1:1:s1:v1:o4:0"), "continue");
  assert.equal(beamValue(session, "P1:1:s1:v1:o6:0"), "end");
  assert.deepEqual(validateScore(session.score), []);
});

test("DeleteEvent on a beam-continue note needs no repair", () => {
  const session = DocumentSession.fromXML(BEAM_GROUP_XML);
  assert.deepEqual(validateScore(session.score), []);

  const deleted = session.applyCommand(
    deleteEnvelopeFor(session, "P1:1:s1:v1:o2:0"),
  );
  if (!deleted.ok) {
    assert.fail(deleted.error.message);
  }

  assert.equal(beamValue(session, "P1:1:s1:v1:o0:0"), "begin");
  assert.equal(beamValue(session, "P1:1:s1:v1:o4:0"), "continue");
  assert.equal(beamValue(session, "P1:1:s1:v1:o6:0"), "end");
  assert.deepEqual(validateScore(session.score), []);

  const undone = session.undo();
  if (!undone.ok) {
    assert.fail(undone.error.message);
  }
  assert.equal(beamValue(session, "P1:1:s1:v1:o2:0"), "continue");
});

test("AddPart 후 undo/redo가 파트를 되돌린다", () => {
  const session = createSession();
  assert.equal(session.score.parts.length, 3);

  const envelope = publicEnvelope("add-part-flute", session.revision, {
    type: "AddPart",
    target: { type: "score" },
    parameters: {
      instrumentId: "flute",
      measures: 27,
      restDuration: 96,
      divisions: 24,
      fifths: -1,
      beats: 4,
      beatType: 4,
    },
    preconditions: {},
    metadata: { source: "user", label: "Add flute part" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.equal(session.score.parts.length, 4);
  assert.equal(session.score.parts[3].name, "플루트");
  assert.equal(session.score.parts[3].id, "P4");

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(session.score.parts.length, 3);

  const redone = session.redo();
  if (!redone.ok) assert.fail(redone.error.message);
  assert.equal(session.score.parts.length, 4);
  assert.equal(session.score.parts[3].name, "플루트");
});

test("SplitMeasure 후 undo하면 마디가 합쳐진다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];
  const attributes = part.measures[0].items[0];
  assert.equal(attributes.kind, "raw");
  // Two half rests: the first ends exactly at the split point, so nothing crosses it.
  part.measures[0].items = [
    attributes,
    { kind: "note", rest: true, duration: 48, type: "half", voice: 1, staff: 1, chord: false, grace: false },
    { kind: "note", rest: true, duration: 48, type: "half", voice: 1, staff: 1, chord: false, grace: false },
  ];
  assert.equal(part.measures.length, 4);

  const envelope = publicEnvelope("split-measure-1", session.revision, {
    type: "SplitMeasure",
    target: { type: "measure", partId: part.id, measureNumber: "1" },
    parameters: { partId: part.id, measureNumber: "1", atOnset: 48 },
    preconditions: {},
    metadata: { source: "user", label: "Split measure 1" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.equal(session.score.parts[0].measures.length, 5);
  assert.equal(session.score.parts[0].measures[0].implicit, true);
  assert.equal(session.score.parts[0].measures[1].implicit, true);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(session.score.parts[0].measures.length, 4);
  assert.equal(session.score.parts[0].measures[0].implicit, undefined);
});

test("ChangeInstrument 후 undo하면 악기명이 돌아온다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  assert.equal(session.score.parts[0].name, "소프라노");

  const envelope = publicEnvelope("change-to-alto", session.revision, {
    type: "ChangeInstrument",
    target: { type: "part", partId: "P1" },
    parameters: { partId: "P1", instrumentId: "alto" },
    preconditions: {},
    metadata: { source: "user", label: "Change soprano to alto" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.equal(session.score.parts[0].name, "알토");

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(session.score.parts[0].name, "소프라노");
});

test("SetClef 후 undo하면 음자리표가 돌아온다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];
  // The bass part already uses an F clef, so check this part's measure 2
  // through the effective attributes, not the whole score text.
  assert.equal(effectiveAttributes(session.score, part.id, "2")?.clefs[0].sign, "G");

  const envelope = publicEnvelope("set-clef-f4", session.revision, {
    type: "SetClef",
    target: { type: "measure", partId: part.id, measureNumber: "2" },
    parameters: { partId: part.id, measureNumber: "2", staff: 1, sign: "F", line: 4 },
    preconditions: {},
    metadata: { source: "user", label: "Set clef F4" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.equal(effectiveAttributes(session.score, part.id, "2")?.clefs[0].sign, "F");

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(effectiveAttributes(session.score, part.id, "2")?.clefs[0].sign, "G");
  assert.equal(validateScore(session.score).length, 0);
});

test("SetKeySignature 후 undo하면 조표가 돌아온다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];

  const envelope = publicEnvelope("set-key-minus-1", session.revision, {
    type: "SetKeySignature",
    target: { type: "measure", partId: part.id, measureNumber: "3" },
    parameters: { partId: part.id, measureNumber: "3", fifths: -1 },
    preconditions: {},
    metadata: { source: "user", label: "Set key -1" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<fifths>-1</fifths>"), true);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<fifths>-1</fifths>"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("SetTimeSignature 후 undo하면 박자표와 쉼표 길이가 돌아온다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];

  const envelope = publicEnvelope("set-time-3-4", session.revision, {
    type: "SetTimeSignature",
    target: { type: "measure", partId: part.id, measureNumber: "2" },
    parameters: { partId: part.id, measureNumber: "2", beats: 3, beatType: 4 },
    preconditions: {},
    metadata: { source: "user", label: "Set time 3/4" },
  });

  // The session replaces the score object on apply, so re-read the part
  // fresh each time instead of using the pre-apply reference.
  const restDuration = (): number => {
    const current = session.score.parts[0].measures[1];
    const rest = current.items.find((item) => item.kind === "note");
    return rest && rest.kind === "note" ? (rest.duration ?? -1) : -1;
  };

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.equal(restDuration(), 72);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(restDuration(), 96);
  assert.equal(validateScore(session.score).length, 0);
});

test("SetBarline 후 undo하면 마디선이 사라진다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];

  const envelope = publicEnvelope("set-barline-final", session.revision, {
    type: "SetBarline",
    target: { type: "measure", partId: part.id, measureNumber: "2" },
    parameters: { partId: part.id, measureNumber: "2", location: "right", barStyle: "light-heavy" },
    preconditions: {},
    metadata: { source: "user", label: "Set final barline" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.equal(
    serializeMusicXML(session.score).includes('<barline location="right"><bar-style>light-heavy</bar-style></barline>'),
    true,
  );

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(
    serializeMusicXML(session.score).includes('<barline location="right">'),
    false,
  );
  assert.equal(validateScore(session.score).length, 0);
});

const TIE_FIXTURE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>Note Commands Test</work-title></work>
  <movement-title>Note Commands Test</movement-title>
  <identification><creator type="composer">Test</creator></identification>
  <part-list><score-part id="P1"><part-name>Test Part</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>24</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>24</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>24</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><rest/><duration>48</duration><voice>1</voice><type>half</type><staff>1</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>24</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>24</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><rest/><duration>48</duration><voice>1</voice><type>half</type><staff>1</staff></note>
    </measure>
  </part>
</score-partwise>`;

function fixtureEventIds(session: DocumentSession): string[] {
  return listEventIds(session.score);
}

function fixtureNoteAt(session: DocumentSession, eventId: string): Note {
  const location = session.findItem(eventId);
  assert.ok(location, `이벤트를 찾을 수 없습니다: ${eventId}`);
  const item = location.item;
  assert.equal(item.kind, "note");
  return item as Note;
}

test("AddTie 후 undo하면 이음표가 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const [firstC5, secondC5] = fixtureEventIds(session);
  assert.ok(firstC5 && secondC5);

  const envelope = publicEnvelope("add-tie-c5", session.revision, {
    type: "AddTie",
    target: { type: "event", eventId: firstC5 },
    parameters: { eventId: firstC5 },
    preconditions: {},
    metadata: { source: "user", label: "Add tie" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.deepEqual(fixtureNoteAt(session, firstC5).ties, [{ type: "start" }]);
  assert.deepEqual(fixtureNoteAt(session, secondC5).ties, [{ type: "stop" }]);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(fixtureNoteAt(session, firstC5).ties, undefined);
  assert.equal(fixtureNoteAt(session, secondC5).ties, undefined);
  assert.equal(validateScore(session.score).length, 0);
});

test("RemoveTie 후 이음표가 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const [firstC5] = fixtureEventIds(session);
  assert.ok(firstC5);

  const add = session.applyCommand(
    publicEnvelope("add-tie-c5", session.revision, {
      type: "AddTie",
      target: { type: "event", eventId: firstC5 },
      parameters: { eventId: firstC5 },
      preconditions: {},
      metadata: { source: "user", label: "Add tie" },
    }),
  );
  if (!add.ok) assert.fail(add.error.message);

  const remove = session.applyCommand(
    publicEnvelope("remove-tie-c5", session.revision, {
      type: "RemoveTie",
      target: { type: "event", eventId: firstC5 },
      parameters: { eventId: firstC5 },
      preconditions: {},
      metadata: { source: "user", label: "Remove tie" },
    }),
  );
  if (!remove.ok) assert.fail(remove.error.message);
  assert.equal(fixtureNoteAt(session, firstC5).ties, undefined);
  assert.equal(validateScore(session.score).length, 0);
});

test("AddGraceNote 후 undo하면 꾸밈음이 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const original = serializeMusicXML(session.score);
  // Event order: C5, C5, rest, D5, C5, rest — the D5 is index 3.
  const d5 = fixtureEventIds(session)[3];
  assert.ok(d5);

  const envelope = publicEnvelope("add-grace-d5", session.revision, {
    type: "AddGraceNote",
    target: { type: "event", eventId: d5 },
    parameters: { eventId: d5, step: "D", octave: 5, type: "eighth" },
    preconditions: {},
    metadata: { source: "user", label: "Add grace note" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  const measure2 = session.score.parts[0].measures[1];
  const grace = measure2.items.find(
    (item) => item.kind === "note" && item.grace,
  );
  assert.ok(grace && grace.kind === "note");
  assert.equal(grace.step, "D");
  assert.equal(grace.duration, undefined);
  assert.equal(validateScore(session.score).length, 0);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(serializeMusicXML(session.score), original);
});

test("RemoveGraceNote 후 꾸밈음이 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const d5 = fixtureEventIds(session)[3];
  assert.ok(d5);

  const add = session.applyCommand(
    publicEnvelope("add-grace-d5", session.revision, {
      type: "AddGraceNote",
      target: { type: "event", eventId: d5 },
      parameters: { eventId: d5, step: "D", octave: 5, type: "eighth" },
      preconditions: {},
      metadata: { source: "user", label: "Add grace note" },
    }),
  );
  if (!add.ok) assert.fail(add.error.message);

  const graceEventId = fixtureEventIds(session).find((eventId) => {
    const location = session.findItem(eventId);
    return location?.item.kind === "note" && location.item.grace;
  });
  assert.ok(graceEventId);

  const remove = session.applyCommand(
    publicEnvelope("remove-grace-d5", session.revision, {
      type: "RemoveGraceNote",
      target: { type: "event", eventId: graceEventId },
      parameters: { eventId: graceEventId },
      preconditions: {},
      metadata: { source: "user", label: "Remove grace note" },
    }),
  );
  if (!remove.ok) assert.fail(remove.error.message);
  const measure2 = session.score.parts[0].measures[1];
  assert.equal(
    measure2.items.some((item) => item.kind === "note" && item.grace),
    false,
  );
  assert.equal(validateScore(session.score).length, 0);
});

test("SwapVoices 후 undo하면 보이스가 돌아온다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];

  const envelope = publicEnvelope("swap-voices-1-2", session.revision, {
    type: "SwapVoices",
    target: { type: "measure", partId: part.id, measureNumber: "1" },
    parameters: { partId: part.id, measureNumber: "1", voiceA: 1, voiceB: 2 },
    preconditions: {},
    metadata: { source: "user", label: "Swap voices" },
  });

  // The session replaces the score object on apply, so re-read the part
  // fresh each time instead of using the pre-apply reference.
  const restVoice = (): number => {
    const current = session.score.parts[0].measures[0];
    const rest = current.items.find((item) => item.kind === "note");
    return rest && rest.kind === "note" ? rest.voice : -1;
  };

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.equal(restVoice(), 2);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(restVoice(), 1);
  assert.equal(validateScore(session.score).length, 0);
});

test("TransposePart 후 undo하면 음높이가 돌아온다", () => {
  const session = DocumentSession.fromXML(presentB12XML);
  const part = session.score.parts[0];
  // Sharp-spelling transposition loses flat spellings (Bb +2 -> C, then
  // -2 -> A#), so compare MIDI values, not raw spellings, after undo.
  const stepSemitones: Record<string, number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
  };
  const midiValues = (): number[] =>
    pitchedNotes(session.score).map(
      (note) =>
        (note.octave! + 1) * 12 +
        (stepSemitones[note.step!] ?? 0) +
        (note.alter ?? 0),
    );
  const before = midiValues();
  assert.ok(before.length > 0);

  const envelope = publicEnvelope("transpose-part-plus-2", session.revision, {
    type: "TransposePart",
    target: { type: "part", partId: part.id },
    parameters: { partId: part.id, semitones: 2 },
    preconditions: {},
    metadata: { source: "user", label: "Transpose part" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.deepEqual(
    midiValues(),
    before.map((value) => value + 2),
  );
  assert.equal(validateScore(session.score).length, 0);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.deepEqual(midiValues(), before);
  assert.equal(validateScore(session.score).length, 0);
});

test("AddSlur 후 undo하면 슬러가 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const [firstC5, secondC5] = fixtureEventIds(session);
  assert.ok(firstC5 && secondC5);

  const envelope = publicEnvelope("add-slur-c5", session.revision, {
    type: "AddSlur",
    target: { type: "event", eventId: firstC5 },
    parameters: { startEventId: firstC5, endEventId: secondC5 },
    preconditions: {},
    metadata: { source: "user", label: "Add slur" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.deepEqual(
    fixtureNoteAt(session, firstC5).slurs?.map((slur) => slur.type),
    ["start"],
  );
  assert.deepEqual(
    fixtureNoteAt(session, secondC5).slurs?.map((slur) => slur.type),
    ["stop"],
  );

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(fixtureNoteAt(session, firstC5).slurs, undefined);
  assert.equal(fixtureNoteAt(session, secondC5).slurs, undefined);
  assert.equal(validateScore(session.score).length, 0);
});

test("RemoveSlur 후 슬러가 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const [firstC5, secondC5] = fixtureEventIds(session);
  assert.ok(firstC5 && secondC5);

  const add = session.applyCommand(
    publicEnvelope("add-slur-c5", session.revision, {
      type: "AddSlur",
      target: { type: "event", eventId: firstC5 },
      parameters: { startEventId: firstC5, endEventId: secondC5 },
      preconditions: {},
      metadata: { source: "user", label: "Add slur" },
    }),
  );
  if (!add.ok) assert.fail(add.error.message);

  const remove = session.applyCommand(
    publicEnvelope("remove-slur-c5", session.revision, {
      type: "RemoveSlur",
      target: { type: "event", eventId: firstC5 },
      parameters: { startEventId: firstC5, endEventId: secondC5 },
      preconditions: {},
      metadata: { source: "user", label: "Remove slur" },
    }),
  );
  if (!remove.ok) assert.fail(remove.error.message);
  assert.equal(fixtureNoteAt(session, firstC5).slurs, undefined);
  assert.equal(fixtureNoteAt(session, secondC5).slurs, undefined);
  assert.equal(validateScore(session.score).length, 0);
});

test("AddHairpin 후 undo하면 헤어핀이 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const ids = fixtureEventIds(session);
  const d5 = ids[3];
  const c5 = ids[4];
  assert.ok(d5 && c5);

  const envelope = publicEnvelope("add-hairpin-d5-c5", session.revision, {
    type: "AddHairpin",
    target: { type: "event", eventId: d5 },
    parameters: { startEventId: d5, endEventId: c5, kind: "crescendo" },
    preconditions: {},
    metadata: { source: "user", label: "Add hairpin" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  const xml = serializeMusicXML(session.score);
  assert.ok(xml.includes('<wedge type="crescendo"/>'));
  assert.ok(xml.includes('<wedge type="stop"/>'));
  assert.equal(validateScore(session.score).length, 0);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<wedge"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("RemoveHairpin 후 헤어핀이 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const ids = fixtureEventIds(session);
  const d5 = ids[3];
  const c5 = ids[4];
  assert.ok(d5 && c5);

  const add = session.applyCommand(
    publicEnvelope("add-hairpin-d5-c5", session.revision, {
      type: "AddHairpin",
      target: { type: "event", eventId: d5 },
      parameters: { startEventId: d5, endEventId: c5, kind: "diminuendo" },
      preconditions: {},
      metadata: { source: "user", label: "Add hairpin" },
    }),
  );
  if (!add.ok) assert.fail(add.error.message);
  assert.ok(serializeMusicXML(session.score).includes('<wedge type="diminuendo"/>'));

  const remove = session.applyCommand(
    publicEnvelope("remove-hairpin-d5-c5", session.revision, {
      type: "RemoveHairpin",
      target: { type: "event", eventId: d5 },
      parameters: { startEventId: d5, endEventId: c5 },
      preconditions: {},
      metadata: { source: "user", label: "Remove hairpin" },
    }),
  );
  if (!remove.ok) assert.fail(remove.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<wedge"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("AddEnding 후 undo하면 엔딩이 사라진다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];

  const envelope = publicEnvelope("add-ending-1", session.revision, {
    type: "AddEnding",
    target: { type: "measure", partId: part.id, measureNumber: "2" },
    parameters: {
      partId: part.id,
      measureNumber: "2",
      number: "1",
      type: "start",
    },
    preconditions: {},
    metadata: { source: "user", label: "Add ending" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.ok(
    serializeMusicXML(session.score).includes(
      '<ending number="1" type="start"/>',
    ),
  );
  assert.equal(validateScore(session.score).length, 0);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(
    serializeMusicXML(session.score).includes("<ending"),
    false,
  );
  assert.equal(validateScore(session.score).length, 0);
});

test("RemoveEnding 후 엔딩이 사라진다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];

  const add = session.applyCommand(
    publicEnvelope("add-ending-1", session.revision, {
      type: "AddEnding",
      target: { type: "measure", partId: part.id, measureNumber: "2" },
      parameters: {
        partId: part.id,
        measureNumber: "2",
        number: "1",
        type: "start",
      },
      preconditions: {},
      metadata: { source: "user", label: "Add ending" },
    }),
  );
  if (!add.ok) assert.fail(add.error.message);

  const remove = session.applyCommand(
    publicEnvelope("remove-ending-1", session.revision, {
      type: "RemoveEnding",
      target: { type: "measure", partId: part.id, measureNumber: "2" },
      parameters: { partId: part.id, measureNumber: "2" },
      preconditions: {},
      metadata: { source: "user", label: "Remove ending" },
    }),
  );
  if (!remove.ok) assert.fail(remove.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<ending"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("AddRepeat 후 undo하면 반복 마디선이 사라진다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];

  const forward = session.applyCommand(
    publicEnvelope("add-repeat-forward", session.revision, {
      type: "AddRepeat",
      target: { type: "measure", partId: part.id, measureNumber: "1" },
      parameters: {
        partId: part.id,
        measureNumber: "1",
        location: "left",
        direction: "forward",
      },
      preconditions: {},
      metadata: { source: "user", label: "Add repeat" },
    }),
  );
  if (!forward.ok) assert.fail(forward.error.message);

  const backward = session.applyCommand(
    publicEnvelope("add-repeat-backward", session.revision, {
      type: "AddRepeat",
      target: { type: "measure", partId: part.id, measureNumber: "2" },
      parameters: {
        partId: part.id,
        measureNumber: "2",
        location: "right",
        direction: "backward",
        times: 2,
      },
      preconditions: {},
      metadata: { source: "user", label: "Add repeat" },
    }),
  );
  if (!backward.ok) assert.fail(backward.error.message);
  const xml = serializeMusicXML(session.score);
  assert.ok(xml.includes('<repeat direction="forward"/>'));
  assert.ok(xml.includes('<repeat direction="backward" times="2"/>'));
  assert.equal(validateScore(session.score).length, 0);

  const undoneBackward = session.undo();
  if (!undoneBackward.ok) assert.fail(undoneBackward.error.message);
  const undoneForward = session.undo();
  if (!undoneForward.ok) assert.fail(undoneForward.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<repeat"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("RemoveRepeat 후 반복 마디선이 사라진다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];

  const add = session.applyCommand(
    publicEnvelope("add-repeat-forward", session.revision, {
      type: "AddRepeat",
      target: { type: "measure", partId: part.id, measureNumber: "1" },
      parameters: {
        partId: part.id,
        measureNumber: "1",
        location: "left",
        direction: "forward",
      },
      preconditions: {},
      metadata: { source: "user", label: "Add repeat" },
    }),
  );
  if (!add.ok) assert.fail(add.error.message);

  const remove = session.applyCommand(
    publicEnvelope("remove-repeat-forward", session.revision, {
      type: "RemoveRepeat",
      target: { type: "measure", partId: part.id, measureNumber: "1" },
      parameters: {
        partId: part.id,
        measureNumber: "1",
        location: "left",
      },
      preconditions: {},
      metadata: { source: "user", label: "Remove repeat" },
    }),
  );
  if (!remove.ok) assert.fail(remove.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<repeat"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("AddArticulation 후 undo하면 아티큘레이션이 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const [firstC5] = fixtureEventIds(session);
  assert.ok(firstC5);

  const envelope = publicEnvelope("add-staccato-c5", session.revision, {
    type: "AddArticulation",
    target: { type: "event", eventId: firstC5 },
    parameters: { eventId: firstC5, kind: "staccato" },
    preconditions: {},
    metadata: { source: "user", label: "Add articulation" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.ok(serializeMusicXML(session.score).includes("<staccato/>"));
  assert.equal(validateScore(session.score).length, 0);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<staccato"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("RemoveArticulation 후 아티큘레이션이 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const [firstC5] = fixtureEventIds(session);
  assert.ok(firstC5);

  const add = session.applyCommand(
    publicEnvelope("add-accent-c5", session.revision, {
      type: "AddArticulation",
      target: { type: "event", eventId: firstC5 },
      parameters: { eventId: firstC5, kind: "accent" },
      preconditions: {},
      metadata: { source: "user", label: "Add articulation" },
    }),
  );
  if (!add.ok) assert.fail(add.error.message);
  assert.ok(serializeMusicXML(session.score).includes("<accent/>"));

  const remove = session.applyCommand(
    publicEnvelope("remove-accent-c5", session.revision, {
      type: "RemoveArticulation",
      target: { type: "event", eventId: firstC5 },
      parameters: { eventId: firstC5, kind: "accent" },
      preconditions: {},
      metadata: { source: "user", label: "Remove articulation" },
    }),
  );
  if (!remove.ok) assert.fail(remove.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<accent"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("SetTremolo 후 undo하면 트레몰로가 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const ids = fixtureEventIds(session);
  const d5 = ids[3];
  assert.ok(d5);

  const envelope = publicEnvelope("set-tremolo-d5", session.revision, {
    type: "SetTremolo",
    target: { type: "event", eventId: d5 },
    parameters: { eventId: d5, marks: 2 },
    preconditions: {},
    metadata: { source: "user", label: "Set tremolo" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.ok(
    serializeMusicXML(session.score).includes(
      '<tremolo type="single" marks="2"/>',
    ),
  );
  assert.equal(validateScore(session.score).length, 0);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<tremolo"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("RemoveTremolo 후 트레몰로가 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const ids = fixtureEventIds(session);
  const d5 = ids[3];
  assert.ok(d5);

  const add = session.applyCommand(
    publicEnvelope("set-tremolo-d5", session.revision, {
      type: "SetTremolo",
      target: { type: "event", eventId: d5 },
      parameters: { eventId: d5, marks: 1 },
      preconditions: {},
      metadata: { source: "user", label: "Set tremolo" },
    }),
  );
  if (!add.ok) assert.fail(add.error.message);

  const remove = session.applyCommand(
    publicEnvelope("remove-tremolo-d5", session.revision, {
      type: "RemoveTremolo",
      target: { type: "event", eventId: d5 },
      parameters: { eventId: d5 },
      preconditions: {},
      metadata: { source: "user", label: "Remove tremolo" },
    }),
  );
  if (!remove.ok) assert.fail(remove.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<tremolo"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("SetNotehead 후 undo하면 음표머리가 돌아온다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const [firstC5, secondC5] = fixtureEventIds(session);
  assert.ok(firstC5 && secondC5);

  const envelope = publicEnvelope("set-notehead-x-c5", session.revision, {
    type: "SetNotehead",
    target: { type: "event", eventId: secondC5 },
    parameters: { eventId: secondC5, notehead: "x" },
    preconditions: {},
    metadata: { source: "user", label: "Set notehead" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.ok(serializeMusicXML(session.score).includes("<notehead>x</notehead>"));
  assert.equal(validateScore(session.score).length, 0);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<notehead"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("RemoveNotehead 후 음표머리가 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const [firstC5, secondC5] = fixtureEventIds(session);
  assert.ok(firstC5 && secondC5);

  const add = session.applyCommand(
    publicEnvelope("set-notehead-x-c5", session.revision, {
      type: "SetNotehead",
      target: { type: "event", eventId: secondC5 },
      parameters: { eventId: secondC5, notehead: "diamond" },
      preconditions: {},
      metadata: { source: "user", label: "Set notehead" },
    }),
  );
  if (!add.ok) assert.fail(add.error.message);
  assert.ok(
    serializeMusicXML(session.score).includes("<notehead>diamond</notehead>"),
  );

  const remove = session.applyCommand(
    publicEnvelope("remove-notehead-c5", session.revision, {
      type: "RemoveNotehead",
      target: { type: "event", eventId: secondC5 },
      parameters: { eventId: secondC5 },
      preconditions: {},
      metadata: { source: "user", label: "Remove notehead" },
    }),
  );
  if (!remove.ok) assert.fail(remove.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<notehead"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("AddLyric 후 undo하면 가사가 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const [firstC5] = fixtureEventIds(session);
  assert.ok(firstC5);

  const envelope = publicEnvelope("add-lyric-c5", session.revision, {
    type: "AddLyric",
    target: { type: "event", eventId: firstC5 },
    parameters: { eventId: firstC5, text: "la", syllabic: "single", number: 1 },
    preconditions: {},
    metadata: { source: "user", label: "Add lyric" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.ok(serializeMusicXML(session.score).includes("<text>la</text>"));
  assert.equal(validateScore(session.score).length, 0);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<lyric"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("RemoveLyric 후 가사가 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const [firstC5] = fixtureEventIds(session);
  assert.ok(firstC5);

  const add = session.applyCommand(
    publicEnvelope("add-lyric-c5", session.revision, {
      type: "AddLyric",
      target: { type: "event", eventId: firstC5 },
      parameters: { eventId: firstC5, text: "la", syllabic: "begin", number: 1 },
      preconditions: {},
      metadata: { source: "user", label: "Add lyric" },
    }),
  );
  if (!add.ok) assert.fail(add.error.message);
  assert.ok(serializeMusicXML(session.score).includes("<lyric"));

  const remove = session.applyCommand(
    publicEnvelope("remove-lyric-c5", session.revision, {
      type: "RemoveLyric",
      target: { type: "event", eventId: firstC5 },
      parameters: { eventId: firstC5, number: 1 },
      preconditions: {},
      metadata: { source: "user", label: "Remove lyric" },
    }),
  );
  if (!remove.ok) assert.fail(remove.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<lyric"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("AddChordSymbol 후 undo하면 코드 기호가 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const ids = fixtureEventIds(session);
  const d5 = ids[3];
  assert.ok(d5);

  const envelope = publicEnvelope("add-chord-d5", session.revision, {
    type: "AddChordSymbol",
    target: { type: "event", eventId: d5 },
    parameters: {
      eventId: d5,
      rootStep: "C",
      kind: "major-seventh",
      kindText: "maj7",
    },
    preconditions: {},
    metadata: { source: "user", label: "Add chord symbol" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.ok(serializeMusicXML(session.score).includes("<harmony>"));
  assert.ok(
    serializeMusicXML(session.score).includes(
      '<kind text="maj7">major-seventh</kind>',
    ),
  );
  assert.equal(validateScore(session.score).length, 0);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<harmony"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("RemoveChordSymbol 후 코드 기호가 사라진다", () => {
  const session = DocumentSession.fromXML(TIE_FIXTURE_XML);
  const ids = fixtureEventIds(session);
  const d5 = ids[3];
  assert.ok(d5);

  const add = session.applyCommand(
    publicEnvelope("add-chord-d5", session.revision, {
      type: "AddChordSymbol",
      target: { type: "event", eventId: d5 },
      parameters: { eventId: d5, rootStep: "G", kind: "dominant" },
      preconditions: {},
      metadata: { source: "user", label: "Add chord symbol" },
    }),
  );
  if (!add.ok) assert.fail(add.error.message);
  assert.ok(serializeMusicXML(session.score).includes("<harmony>"));

  const remove = session.applyCommand(
    publicEnvelope("remove-chord-d5", session.revision, {
      type: "RemoveChordSymbol",
      target: { type: "event", eventId: d5 },
      parameters: { eventId: d5 },
      preconditions: {},
      metadata: { source: "user", label: "Remove chord symbol" },
    }),
  );
  if (!remove.ok) assert.fail(remove.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<harmony"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("AddRehearsalMark 후 undo하면 리허설 마크가 사라진다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];

  const envelope = publicEnvelope("add-rehearsal-m1", session.revision, {
    type: "AddRehearsalMark",
    target: { type: "measure", partId: part.id, measureNumber: "1" },
    parameters: { partId: part.id, measureNumber: "1", text: "A" },
    preconditions: {},
    metadata: { source: "user", label: "Add rehearsal mark" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.ok(
    serializeMusicXML(session.score).includes("<rehearsal>A</rehearsal>"),
  );
  assert.equal(validateScore(session.score).length, 0);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<rehearsal"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("RemoveRehearsalMark 후 리허설 마크가 사라진다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];

  const add = session.applyCommand(
    publicEnvelope("add-rehearsal-m1", session.revision, {
      type: "AddRehearsalMark",
      target: { type: "measure", partId: part.id, measureNumber: "1" },
      parameters: { partId: part.id, measureNumber: "1", text: "B" },
      preconditions: {},
      metadata: { source: "user", label: "Add rehearsal mark" },
    }),
  );
  if (!add.ok) assert.fail(add.error.message);

  const remove = session.applyCommand(
    publicEnvelope("remove-rehearsal-m1", session.revision, {
      type: "RemoveRehearsalMark",
      target: { type: "measure", partId: part.id, measureNumber: "1" },
      parameters: { partId: part.id, measureNumber: "1" },
      preconditions: {},
      metadata: { source: "user", label: "Remove rehearsal mark" },
    }),
  );
  if (!remove.ok) assert.fail(remove.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<rehearsal"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("AddText 후 undo하면 텍스트가 사라진다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];

  const envelope = publicEnvelope("add-text-m1", session.revision, {
    type: "AddText",
    target: { type: "measure", partId: part.id, measureNumber: "1" },
    parameters: {
      partId: part.id,
      measureNumber: "1",
      text: "Espressivo",
      placement: "above",
    },
    preconditions: {},
    metadata: { source: "user", label: "Add text" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.ok(
    serializeMusicXML(session.score).includes("<words>Espressivo</words>"),
  );
  assert.equal(validateScore(session.score).length, 0);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<words"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("RemoveText 후 텍스트가 사라진다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];

  const add = session.applyCommand(
    publicEnvelope("add-text-m1", session.revision, {
      type: "AddText",
      target: { type: "measure", partId: part.id, measureNumber: "1" },
      parameters: {
        partId: part.id,
        measureNumber: "1",
        text: "dolce",
        placement: "below",
      },
      preconditions: {},
      metadata: { source: "user", label: "Add text" },
    }),
  );
  if (!add.ok) assert.fail(add.error.message);
  assert.ok(serializeMusicXML(session.score).includes("<words>dolce</words>"));

  const remove = session.applyCommand(
    publicEnvelope("remove-text-m1", session.revision, {
      type: "RemoveText",
      target: { type: "measure", partId: part.id, measureNumber: "1" },
      parameters: { partId: part.id, measureNumber: "1", text: "dolce" },
      preconditions: {},
      metadata: { source: "user", label: "Remove text" },
    }),
  );
  if (!remove.ok) assert.fail(remove.error.message);
  assert.equal(serializeMusicXML(session.score).includes("<words"), false);
  assert.equal(validateScore(session.score).length, 0);
});

test("SetScoreTitle 후 undo하면 제목이 돌아온다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const oldTitle = session.score.title;

  const envelope = publicEnvelope("set-title", session.revision, {
    type: "SetScoreTitle",
    target: { type: "score" },
    parameters: { title: "새 제목" },
    preconditions: {},
    metadata: { source: "user", label: "Set score title" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.equal(session.score.title, "새 제목");
  assert.ok(serializeMusicXML(session.score).includes("<work-title>새 제목</work-title>"));
  assert.equal(validateScore(session.score).length, 0);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(session.score.title, oldTitle);
  assert.equal(validateScore(session.score).length, 0);
});

test("SetComposer 후 undo하면 작곡가가 돌아온다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const oldComposer = session.score.composer;

  const envelope = publicEnvelope("set-composer", session.revision, {
    type: "SetComposer",
    target: { type: "score" },
    parameters: { composer: "홍길동" },
    preconditions: {},
    metadata: { source: "user", label: "Set composer" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.equal(session.score.composer, "홍길동");
  assert.ok(
    serializeMusicXML(session.score).includes(
      '<creator type="composer">홍길동</creator>',
    ),
  );
  assert.equal(validateScore(session.score).length, 0);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(session.score.composer, oldComposer);
  assert.equal(validateScore(session.score).length, 0);
});

test("SetMovementTitle 후 undo하면 부제목이 돌아온다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const oldMovementTitle = session.score.movementTitle;

  const envelope = publicEnvelope("set-movement-title", session.revision, {
    type: "SetMovementTitle",
    target: { type: "score" },
    parameters: { movementTitle: "새 부제목" },
    preconditions: {},
    metadata: { source: "user", label: "Set movement title" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.equal(session.score.movementTitle, "새 부제목");
  assert.ok(
    serializeMusicXML(session.score).includes(
      "<movement-title>새 부제목</movement-title>",
    ),
  );
  assert.equal(validateScore(session.score).length, 0);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.equal(session.score.movementTitle, oldMovementTitle);
  assert.equal(validateScore(session.score).length, 0);
});

test("SetMeasureNumber는 연속 마디 번호 규칙에 걸려 편집기에서 거부된다", () => {
  // 마디 하나만 바꾸면 이웃 마디와 연속성이 깨져 트랜잭션 검증이 거부한다.
  // 대화상자의 "마디 번호 변경"은 그래서 처음부터 다시 매기는 방식으로
  // 선택한 마디가 원하는 번호가 되게 한다 (아래 테스트 참조).
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];

  const applied = session.applyCommand(
    publicEnvelope("set-measure-number", session.revision, {
      type: "SetMeasureNumber",
      target: { type: "measure", partId: part.id, measureNumber: "2" },
      parameters: { partId: part.id, measureNumber: "2", newNumber: "5" },
      preconditions: {},
      metadata: { source: "user", label: "Set measure number" },
    }),
  );
  assert.equal(applied.ok, false);
  assert.deepEqual(
    session.score.parts[0].measures.map((measure) => measure.number),
    ["1", "2", "3", "4"],
  );
});

test("RenumberMeasures로 선택한 마디 번호를 맞출 수 있다", () => {
  // 2번째 마디를 5로 만들려면 처음부터 4로 다시 매긴다 (4, 5, 6, 7).
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];

  const envelope = publicEnvelope("renumber-to-5", session.revision, {
    type: "RenumberMeasures",
    target: { type: "part", partId: part.id },
    parameters: { partId: part.id, start: 4 },
    preconditions: {},
    metadata: { source: "user", label: "Renumber measures" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.deepEqual(
    session.score.parts[0].measures.map((measure) => measure.number),
    ["4", "5", "6", "7"],
  );
  assert.equal(validateScore(session.score).length, 0);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.deepEqual(
    session.score.parts[0].measures.map((measure) => measure.number),
    ["1", "2", "3", "4"],
  );
  assert.equal(validateScore(session.score).length, 0);
});

test("RenumberMeasures 후 undo하면 마디 번호가 돌아온다", () => {
  const setup = setupFromPreset("satb");
  assert.ok(setup);
  const session = DocumentSession.fromXML(buildNewScoreXml(setup));
  const part = session.score.parts[0];

  const envelope = publicEnvelope("renumber-measures", session.revision, {
    type: "RenumberMeasures",
    target: { type: "part", partId: part.id },
    parameters: { partId: part.id, start: 10 },
    preconditions: {},
    metadata: { source: "user", label: "Renumber measures" },
  });

  const applied = session.applyCommand(envelope);
  if (!applied.ok) assert.fail(applied.error.message);
  assert.deepEqual(
    session.score.parts[0].measures.map((measure) => measure.number),
    ["10", "11", "12", "13"],
  );
  assert.equal(validateScore(session.score).length, 0);

  const undone = session.undo();
  if (!undone.ok) assert.fail(undone.error.message);
  assert.deepEqual(
    session.score.parts[0].measures.map((measure) => measure.number),
    ["1", "2", "3", "4"],
  );
  assert.equal(validateScore(session.score).length, 0);
});
