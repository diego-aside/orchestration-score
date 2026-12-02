import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import test from "node:test";
import {
  DOMParser,
  XMLSerializer,
} from "@xmldom/xmldom";

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
});

import { DocumentSession } from "./document.ts";
import {
  actionForKey,
  caretFromSelection,
  deleteEventEnvelope,
  durationDivisions,
  enterPitch,
  enterPitchAt,
  enterRest,
  isInputKey,
  moveCaret,
  pitchAtPosition,
  setDuration,
  type InputState,
  type NoteType,
} from "./input.ts";
import type { Selection } from "./selection.ts";

const GOLDEN_XML = readFileSync(
  fileURLToPath(
    new URL(
      "../public/satb-bars31-57.musicxml",
      import.meta.url,
    ),
  ),
  "utf8",
);

const DIVISIONS = 24;

function newSession(): DocumentSession {
  return DocumentSession.fromXML(GOLDEN_XML);
}

function pitchedLocations(session: DocumentSession) {
  return Array.from(session.index.itemsById.values()).filter(
    (location) =>
      location.item.kind === "note" &&
      !location.item.rest &&
      !location.item.grace,
  );
}

function restLocations(session: DocumentSession) {
  return Array.from(session.index.itemsById.values()).filter(
    (location) =>
      location.item.kind === "note" &&
      location.item.rest &&
      !location.item.grace,
  );
}

function plainPitchedLocation(session: DocumentSession) {
  const location = pitchedLocations(session).find(
    (candidate) => !candidate.item.chord,
  );
  assert.ok(location);
  return location;
}

function chordHeadLocation(session: DocumentSession) {
  const locations = pitchedLocations(session);
  const location = locations.find((candidate) => {
    if (candidate.item.chord) return false;

    return locations.some(
      (other) =>
        other !== candidate &&
        other.item.chord &&
        other.idParts.partId === candidate.idParts.partId &&
        other.idParts.measureNumber ===
          candidate.idParts.measureNumber &&
        other.idParts.staff === candidate.idParts.staff &&
        other.idParts.voice === candidate.idParts.voice &&
        other.idParts.onset === candidate.idParts.onset,
    );
  });
  assert.ok(location);
  return location;
}

function stateAt(
  location: ReturnType<typeof plainPitchedLocation>,
  type: NoteType = "quarter",
): InputState {
  return {
    caret: {
      partId: location.idParts.partId,
      measureNumber: location.idParts.measureNumber,
      staff: location.idParts.staff,
      voice: location.idParts.voice,
      onset: location.idParts.onset,
      duration: location.item.duration ?? DIVISIONS,
      dots: location.item.dots ?? 0,
    },
    currentType: type,
    currentDots: 0,
    pendingAlter: null,
    lastPitch: null,
    caretAtEnd: false,
    clef: "treble",
  };
}

function typeForDuration(duration: number): NoteType {
  const types: NoteType[] = [
    "whole",
    "half",
    "quarter",
    "eighth",
    "16th",
    "32nd",
  ];

  const match = types.find(
    (type) => durationDivisions(type, 0, DIVISIONS) === duration,
  );
  assert.ok(match);
  return match;
}

function selectionForLocation(
  location: ReturnType<typeof plainPitchedLocation>,
): Selection {
  if (location.item.rest) {
    return { type: "rest", target: location.id };
  }
  if (location.item.chord) {
    return { type: "chord", target: location.id };
  }
  return { type: "note", target: location.id };
}

test("durationDivisions supports all six undotted types", () => {
  assert.deepEqual(
    [
      "whole",
      "half",
      "quarter",
      "eighth",
      "16th",
      "32nd",
    ].map((type) =>
      durationDivisions(type as NoteType, 0, DIVISIONS),
    ),
    [96, 48, 24, 12, 6, 3],
  );
});

test("durationDivisions supports one dot", () => {
  assert.equal(
    durationDivisions("quarter", 1, DIVISIONS),
    36,
  );
});

test("durationDivisions supports two dots", () => {
  assert.equal(
    durationDivisions("quarter", 2, DIVISIONS),
    42,
  );
});

test("durationDivisions rejects a dotted 32nd at divisions 24", () => {
  assert.throws(
    () => durationDivisions("32nd", 1, DIVISIONS),
    /not integral/,
  );
});

test("pitchAtPosition maps the treble top line to F5", () => {
  assert.deepEqual(
    pitchAtPosition(
      {
        topLineY: 100,
        lineGap: 10,
        clef: "treble",
        fifths: 0,
      },
      100,
    ),
    { step: "F", octave: 5, alter: 0 },
  );
});

test("pitchAtPosition maps one treble diatonic step below to E5", () => {
  assert.deepEqual(
    pitchAtPosition(
      {
        topLineY: 100,
        lineGap: 10,
        clef: "treble",
        fifths: 0,
      },
      105,
    ),
    { step: "E", octave: 5, alter: 0 },
  );
});

test("pitchAtPosition maps the bass top line to A3", () => {
  assert.deepEqual(
    pitchAtPosition(
      {
        topLineY: 200,
        lineGap: 12,
        clef: "bass",
        fifths: 0,
      },
      200,
    ),
    { step: "A", octave: 3, alter: 0 },
  );
});

test("pitchAtPosition applies an F-major Bb key signature", () => {
  assert.deepEqual(
    pitchAtPosition(
      {
        topLineY: 100,
        lineGap: 10,
        clef: "treble",
        fifths: -1,
      },
      120,
    ),
    { step: "B", octave: 4, alter: -1 },
  );
});

test("caretFromSelection creates a caret from a note", () => {
  const session = newSession();
  const location = plainPitchedLocation(session);
  const caret = caretFromSelection(
    selectionForLocation(location),
    session.index,
    DIVISIONS,
  );

  assert.ok(caret);
  assert.equal(caret.partId, location.idParts.partId);
  assert.equal(
    caret.measureNumber,
    location.idParts.measureNumber,
  );
  assert.equal(caret.onset, location.idParts.onset);
});

test("caretFromSelection creates a caret from a rest", () => {
  const session = newSession();
  const location = restLocations(session)[0];
  assert.ok(location);

  const caret = caretFromSelection(
    { type: "rest", target: location.id },
    session.index,
    DIVISIONS,
  );

  assert.ok(caret);
  assert.equal(caret.onset, location.idParts.onset);
  assert.equal(caret.duration, location.item.duration);
});

test("caretFromSelection creates a caret from a measure", () => {
  const session = newSession();
  const location = plainPitchedLocation(session);
  const caret = caretFromSelection(
    {
      type: "measure",
      partId: location.idParts.partId,
      measureNumber: location.idParts.measureNumber,
    },
    session.index,
    DIVISIONS,
  );

  assert.ok(caret);
  assert.equal(caret.partId, location.idParts.partId);
  assert.equal(
    caret.measureNumber,
    location.idParts.measureNumber,
  );
});

test("caretFromSelection creates a caret from a range", () => {
  const session = newSession();
  const location = plainPitchedLocation(session);
  const caret = caretFromSelection(
    {
      type: "range",
      partId: location.idParts.partId,
      startMeasureNumber: location.idParts.measureNumber,
      endMeasureNumber: location.idParts.measureNumber,
      staff: location.idParts.staff,
      voice: location.idParts.voice,
    },
    session.index,
    DIVISIONS,
  );

  assert.ok(caret);
  assert.equal(caret.staff, location.idParts.staff);
  assert.equal(caret.voice, location.idParts.voice);
});

test("moveCaret supports ArrowRight and ArrowLeft", () => {
  const session = newSession();
  // Group by lane first: a global onset sort interleaves other lanes, so
  // same-lane neighbours are not adjacent in that order.
  const lanes = new Map<string, Array<{ onset: number }>>();
  for (const location of session.index.itemsById.values()) {
    if (
      location.item.kind !== "note" ||
      location.item.chord ||
      location.item.grace
    ) {
      continue;
    }
    const key = [
      location.idParts.partId,
      location.idParts.measureNumber,
      location.idParts.staff,
      location.idParts.voice,
    ].join("|");
    if (!lanes.has(key)) lanes.set(key, []);
    lanes.get(key)!.push({ onset: location.idParts.onset });
  }
  let pair: { first: number; second: number; lane: string } | null = null;
  for (const [lane, entries] of lanes) {
    const onsets = [...new Set(entries.map((e) => e.onset))].sort(
      (a, b) => a - b,
    );
    if (onsets.length >= 2) {
      pair = { first: onsets[0], second: onsets[1], lane };
      break;
    }
  }
  assert.ok(pair);

  const [partId, measureNumber, staff, voice] = pair.lane.split("|");
  const state = {
    caret: {
      partId,
      measureNumber,
      staff: Number(staff),
      voice: Number(voice),
      onset: pair.first,
      duration: DIVISIONS,
      dots: 0,
    },
    currentType: "quarter" as const,
    currentDots: 0,
    pendingAlter: null,
    lastPitch: null,
    caretAtEnd: false,
    clef: "treble" as const,
  };
  const right = moveCaret(
    state,
    session.index,
    "ArrowRight",
  );
  assert.ok(right.caret.onset > state.caret.onset);

  const left = moveCaret(
    right,
    session.index,
    "ArrowLeft",
  );
  assert.equal(left.caret.onset, state.caret.onset);
});

test("moveCaret supports Home and End", () => {
  const session = newSession();
  const location = plainPitchedLocation(session);
  const state = stateAt(location);
  const home = moveCaret(state, session.index, "Home");
  const end = moveCaret(state, session.index, "End");

  assert.ok(home.caret.onset <= state.caret.onset);
  assert.ok(end.caret.onset >= home.caret.onset);
});

test("moveCaret Escape clears pendingAlter", () => {
  const session = newSession();
  const location = plainPitchedLocation(session);
  const state = {
    ...stateAt(location),
    pendingAlter: -1,
  };

  const escaped = moveCaret(
    state,
    session.index,
    "Escape",
  );

  assert.equal(escaped.pendingAlter, null);
  assert.deepEqual(escaped.caret, state.caret);
});

test("enterPitch over a same-duration rest advances the caret", () => {
  const session = newSession();
  const location = restLocations(session).find(
    (candidate) =>
      candidate.item.duration !== undefined &&
      [96, 48, 24, 12, 6, 3].includes(
        candidate.item.duration,
      ),
  );
  assert.ok(location);

  const type = typeForDuration(location.item.duration!);
  const state = stateAt(location, type);
  const result = enterPitch(
    session,
    state,
    "C",
    DIVISIONS,
  );

  assert.equal(result.ok, true);
  // Advancing past a whole-measure rest lands on the next measure at
  // onset 0, so the onset number alone does not change; the measure does.
  assert.ok(
    result.state.caret.measureNumber !== state.caret.measureNumber ||
      result.state.caret.onset !== state.caret.onset,
  );
  const replacement = session.findItem(location.id);
  assert.ok(replacement);
  assert.equal(replacement.item.rest, false);
  assert.equal(replacement.item.step, "C");
});

test("enterPitchAt enters the exact octave from the caller", () => {
  const session = newSession();
  const location = restLocations(session).find(
    (candidate) =>
      candidate.item.duration !== undefined &&
      [96, 48, 24, 12, 6, 3].includes(
        candidate.item.duration,
      ),
  );
  assert.ok(location);

  const type = typeForDuration(location.item.duration!);
  const result = enterPitchAt(
    session,
    stateAt(location, type),
    { step: "C", octave: 5, alter: 0 },
    DIVISIONS,
  );

  assert.equal(result.ok, true);
  const replacement = session.findItem(location.id);
  assert.ok(replacement);
  assert.equal(replacement.item.rest, false);
  assert.equal(replacement.item.step, "C");
  assert.equal(replacement.item.octave, 5);
  assert.equal(replacement.item.alter ?? 0, 0);
});

test("enterPitchAt uses the caller accidental, not the pending one", () => {
  const session = newSession();
  const location = restLocations(session).find(
    (candidate) =>
      candidate.item.duration !== undefined &&
      [96, 48, 24, 12, 6, 3].includes(
        candidate.item.duration,
      ),
  );
  assert.ok(location);

  const type = typeForDuration(location.item.duration!);
  const state = stateAt(location, type);
  state.pendingAlter = -1;
  const result = enterPitchAt(
    session,
    state,
    { step: "C", octave: 4, alter: 1 },
    DIVISIONS,
  );

  assert.equal(result.ok, true);
  const replacement = session.findItem(location.id);
  assert.ok(replacement);
  assert.equal(replacement.item.alter, 1);
  assert.equal(result.state.pendingAlter, null);
  assert.deepEqual(result.state.lastPitch, {
    step: "C",
    octave: 4,
    alter: 1,
  });
});

test("enterPitchAt rejects an unknown step", () => {
  const session = newSession();
  const location = restLocations(session)[0];
  assert.ok(location);

  const result = enterPitchAt(
    session,
    stateAt(location, "quarter"),
    { step: "H", octave: 4, alter: 0 },
    DIVISIONS,
  );

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "INVALID_PITCH");
});

test("enterPitchAt on a beam-begin note succeeds and strips the partner beam", () => {
  const session = DocumentSession.fromXML(
    readFileSync(
      fileURLToPath(
        new URL("../public/present-b1-2.musicxml", import.meta.url),
      ),
      "utf8",
    ),
  );
  const location = session.findItem("P1:1:s1:v1:o6:0");
  assert.ok(location);
  assert.equal(location.item.beam, "begin");

  const state: InputState = {
    caret: {
      partId: "P1",
      measureNumber: "1",
      staff: 1,
      voice: 1,
      onset: 6,
      duration: 1,
      dots: 0,
    },
    currentType: "eighth",
    currentDots: 0,
    pendingAlter: null,
    lastPitch: null,
    caretAtEnd: false,
    clef: "treble",
  };
  const result = enterPitchAt(
    session,
    state,
    { step: "D", octave: 5, alter: 0 },
    2,
  );

  assert.equal(result.ok, true);
  const replacement = session.findItem("P1:1:s1:v1:o6:0");
  assert.ok(replacement);
  assert.equal(replacement.item.step, "D");
  assert.equal(replacement.item.beam, undefined);
  const partner = session.findItem("P1:1:s1:v1:o7:0");
  assert.ok(partner);
  assert.equal(partner.item.beam, undefined);
  assert.deepEqual(session.validate(), []);

  const undone = session.undo();
  assert.equal(undone.ok, true);
  assert.equal(
    session.findItem("P1:1:s1:v1:o6:0")?.item.beam,
    "begin",
  );
  assert.equal(
    session.findItem("P1:1:s1:v1:o7:0")?.item.beam,
    "end",
  );
});

test("enterPitch replaces a same-duration plain note", () => {
  const session = newSession();
  const location = pitchedLocations(session).find(
    (candidate) =>
      !candidate.item.chord &&
      candidate.item.duration !== undefined &&
      [96, 48, 24, 12, 6, 3].includes(
        candidate.item.duration,
      ),
  );
  assert.ok(location);

  const type = typeForDuration(location.item.duration!);
  const result = enterPitch(
    session,
    stateAt(location, type),
    "G",
    DIVISIONS,
  );

  assert.equal(result.ok, true);
  const replacement = Array.from(
    session.index.itemsById.values(),
  ).find(
    (candidate) =>
      candidate.idParts.partId === location.idParts.partId &&
      candidate.idParts.measureNumber ===
        location.idParts.measureNumber &&
      candidate.idParts.staff === location.idParts.staff &&
      candidate.idParts.voice === location.idParts.voice &&
      candidate.idParts.onset === location.idParts.onset,
  );
  assert.ok(replacement);
  assert.equal(replacement.item.step, "G");
});

test("enterPitch replaces a same-duration chord", () => {
  const session = newSession();
  const head = chordHeadLocation(session);
  assert.ok(head.item.duration);
  const type = typeForDuration(head.item.duration);
  const originalXml = session.serialize();

  const result = enterPitch(
    session,
    stateAt(head, type),
    "D",
    DIVISIONS,
  );

  assert.equal(result.ok, true);
  // The replacement is one transaction (one undo step), but the session
  // revision counts commands, so a head + member + insert transaction
  // advances it by 3. The single-operation property is verified by undo.
  const slot = Array.from(
    session.index.itemsById.values(),
  ).filter(
    (candidate) =>
      candidate.idParts.partId === head.idParts.partId &&
      candidate.idParts.measureNumber ===
        head.idParts.measureNumber &&
      candidate.idParts.staff === head.idParts.staff &&
      candidate.idParts.voice === head.idParts.voice &&
      candidate.idParts.onset === head.idParts.onset &&
      candidate.item.kind === "note" &&
      !candidate.item.rest,
  );

  assert.equal(slot.length, 1);
  assert.equal(slot[0].item.step, "D");

  session.undo();
  assert.equal(session.serialize(), originalXml);
});

test("different-duration replacement is rejected without movement", () => {
  const session = newSession();
  const location = plainPitchedLocation(session);
  const originalXml = session.serialize();
  const originalState = stateAt(location, "whole");

  if (location.item.duration === 96) {
    originalState.currentType = "quarter";
  }

  const result = enterPitch(
    session,
    originalState,
    "A",
    DIVISIONS,
  );

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, "DURATION_MISMATCH");
  }
  assert.deepEqual(result.state, originalState);
  assert.equal(session.serialize(), originalXml);
});

test("enterRest over a same-duration note creates a rest", () => {
  const session = newSession();
  const location = pitchedLocations(session).find(
    (candidate) =>
      !candidate.item.chord &&
      candidate.item.duration !== undefined &&
      [96, 48, 24, 12, 6, 3].includes(
        candidate.item.duration,
      ),
  );
  assert.ok(location);

  const type = typeForDuration(location.item.duration!);
  const result = enterRest(
    session,
    stateAt(location, type),
    DIVISIONS,
  );

  assert.equal(result.ok, true);
  const slot = Array.from(
    session.index.itemsById.values(),
  ).find(
    (candidate) =>
      candidate.idParts.partId === location.idParts.partId &&
      candidate.idParts.measureNumber ===
        location.idParts.measureNumber &&
      candidate.idParts.staff === location.idParts.staff &&
      candidate.idParts.voice === location.idParts.voice &&
      candidate.idParts.onset === location.idParts.onset,
  );
  assert.ok(slot);
  assert.equal(slot.item.rest, true);
});

test("enterRest over a same-duration rest advances without a command", () => {
  const session = newSession();
  const location = restLocations(session).find(
    (candidate) =>
      candidate.item.duration !== undefined &&
      [96, 48, 24, 12, 6, 3].includes(
        candidate.item.duration,
      ),
  );
  assert.ok(location);

  const type = typeForDuration(location.item.duration!);
  const state = stateAt(location, type);
  const revision = session.revision;
  const result = enterRest(session, state, DIVISIONS);

  assert.equal(result.ok, true);
  assert.equal(session.revision, revision);
  // Advancing past a whole-measure rest lands on the next measure at
  // onset 0, so the onset number alone does not change; the measure does.
  assert.ok(
    result.state.caret.measureNumber !== state.caret.measureNumber ||
      result.state.caret.onset !== state.caret.onset,
  );
});

test("a second pitch entry stays near the first entered pitch", () => {
  const session = newSession();
  const rest = restLocations(session).find(
    (candidate) => candidate.item.duration === DIVISIONS,
  );
  assert.ok(rest);

  const firstState = stateAt(rest, "quarter");
  const first = enterPitch(
    session,
    firstState,
    "B",
    DIVISIONS,
  );
  assert.equal(first.ok, true);
  assert.deepEqual(first.state.lastPitch, {
    step: "B",
    octave: 4,
    alter: 0,
  });

  const nextSlot = Array.from(
    session.index.itemsById.values(),
  ).find(
    (candidate) =>
      candidate.idParts.partId === first.state.caret.partId &&
      candidate.idParts.measureNumber ===
        first.state.caret.measureNumber &&
      candidate.idParts.staff === first.state.caret.staff &&
      candidate.idParts.voice === first.state.caret.voice &&
      candidate.idParts.onset === first.state.caret.onset &&
      candidate.item.kind === "note" &&
      !candidate.item.chord &&
      !candidate.item.grace,
  );
  assert.ok(nextSlot);
  const nextSlotDuration = nextSlot.item.duration;
  assert.ok(nextSlotDuration !== undefined);

  const second = enterPitch(
    session,
    {
      ...first.state,
      // The slot after the first entry holds an eighth note in this
      // sample, so the second entry must use the eighth duration to be
      // accepted; the octave rule is what this test verifies.
      currentType: typeForDuration(nextSlotDuration),
      currentDots: 0,
    },
    "C",
    DIVISIONS,
  );
  assert.equal(second.ok, true);
  assert.deepEqual(second.state.lastPitch, {
    step: "C",
    octave: 5,
    alter: 0,
  });
});

test("setDuration validates integral durations when divisions are passed", () => {
  const session = newSession();
  const state = stateAt(plainPitchedLocation(session));

  const next = setDuration(
    state,
    "eighth",
    1,
    DIVISIONS,
  );

  assert.equal(next.currentType, "eighth");
  assert.equal(next.currentDots, 1);
  assert.equal(next.caret.duration, 18);
  assert.equal(next.caret.dots, 1);
});

test("isInputKey recognizes the complete input key set", () => {
  for (const key of [
    "a",
    "G",
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    ".",
    ":",
    "#",
    "-",
    "n",
    "N",
    " ",
  ]) {
    assert.equal(isInputKey(key), true, key);
  }

  assert.equal(isInputKey("ArrowRight"), false);
  assert.equal(isInputKey("Escape"), false);
});

test("actionForKey routes flat and pitch B without conflict", () => {
  const session = newSession();
  const state = stateAt(plainPitchedLocation(session));

  assert.deepEqual(actionForKey("-", state), {
    kind: "alter",
    alter: -1,
  });
  assert.deepEqual(actionForKey("b", state), {
    kind: "pitch",
    step: "B",
  });
});

test("deleteEventEnvelope builds a labelled DeleteEvent envelope", () => {
  const session = newSession();
  const location = pitchedLocations(session)[0];
  const selection = { type: "note", target: location.id } as Selection;
  const caret = caretFromSelection(selection, session.index, DIVISIONS);
  assert.ok(caret);
  const state: InputState = {
    caret,
    currentType: "quarter",
    currentDots: 0,
    pendingAlter: null,
    lastPitch: null,
  };

  const envelope = deleteEventEnvelope(
    session.revision,
    state,
    location,
    true,
  );
  assert.equal(envelope.command.type, "DeleteEvent");
  assert.equal(envelope.command.target.type, "event");
  assert.equal(envelope.command.parameters.fillWithRest, true);
  assert.equal(envelope.command.metadata.label, "Delete event");
  assert.equal(
    envelope.command.preconditions.expectedPartId,
    location.idParts.partId,
  );
  assert.equal(
    envelope.command.preconditions.expectedOnset,
    location.idParts.onset,
  );
});

test("deleteEventEnvelope applies: the note becomes a rest", () => {
  const session = newSession();
  const before = pitchedLocations(session).length;
  const location = pitchedLocations(session)[0];
  const selection = { type: "note", target: location.id } as Selection;
  const caret = caretFromSelection(selection, session.index, DIVISIONS);
  assert.ok(caret);
  const state: InputState = {
    caret,
    currentType: "quarter",
    currentDots: 0,
    pendingAlter: null,
    lastPitch: null,
  };

  const envelope = deleteEventEnvelope(
    session.revision,
    state,
    location,
    true,
  );
  const result = session.applyCommand(envelope);
  assert.equal(result.ok, true);
  assert.equal(pitchedLocations(session).length, before - 1);
});

test("deleteEventEnvelope gives distinct ids per sequence", () => {
  const session = newSession();
  const location = pitchedLocations(session)[0];
  const selection = { type: "note", target: location.id } as Selection;
  const caret = caretFromSelection(selection, session.index, DIVISIONS);
  assert.ok(caret);
  const state: InputState = {
    caret,
    currentType: "quarter",
    currentDots: 0,
    pendingAlter: null,
    lastPitch: null,
  };

  const first = deleteEventEnvelope(session.revision, state, location, true, 0);
  const second = deleteEventEnvelope(
    session.revision,
    state,
    location,
    false,
    1,
  );
  assert.notEqual(first.id, second.id);
  assert.equal(second.command.parameters.fillWithRest, false);
});
