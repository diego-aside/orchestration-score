import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  DOMParser,
  XMLSerializer,
} from "@xmldom/xmldom";

import {
  DocumentSession,
  type DocumentIndex,
  type DocumentItemLocation,
} from "./document.ts";
import type { InputState } from "./input.ts";
import type { Selection } from "./selection.ts";
import {
  applyKeypadAction,
  buildInspectorModel,
  buildStatusSegments,
  createInitialShellState,
  keypadActiveButtonIds,
  ribbonButtonEnabled,
  ribbonTabs,
  type RibbonAction,
  type RibbonButton,
  type RibbonEnablementContext,
  type ShellState,
  type StatusSegment,
} from "./shell.ts";

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
});

const GOLDEN_XML = readFileSync(
  fileURLToPath(
    new URL(
      "../public/satb-bars31-57.musicxml",
      import.meta.url,
    ),
  ),
  "utf8",
);

const ALLOWED_RIBBON_ACTIONS = new Set<RibbonAction>([
  "undo",
  "redo",
  "inputDuration:whole",
  "inputDuration:half",
  "inputDuration:quarter",
  "inputDuration:eighth",
  "inputDuration:16th",
  "inputDuration:32nd",
  "inputDot",
  "inputDoubleDot",
  "inputSharp",
  "inputFlat",
  "inputNatural",
  "inputRest",
  "selectMeasure",
  "zoomIn",
  "zoomOut",
  "printPdf",
  "switchScore",
]);

const FORBIDDEN_RIBBON_ACTION =
  /playback|play|open|save|export|copy|paste|transpose|tuplet|time.?signature|key.?signature/i;

function createGoldenSession(): DocumentSession {
  return DocumentSession.fromXML(GOLDEN_XML);
}

function allRibbonButtons(): RibbonButton[] {
  return ribbonTabs().flatMap((tab) =>
    tab.groups.flatMap((group) => group.buttons)
  );
}

function ribbonButton(id: string): RibbonButton {
  const button = allRibbonButtons().find(
    (candidate) => candidate.id === id,
  );

  assert.ok(button, `expected ribbon button ${id}`);
  return button;
}

function enablement(
  overrides: Partial<RibbonEnablementContext> = {},
): RibbonEnablementContext {
  return {
    hasSelection: false,
    hasCaret: false,
    canUndo: false,
    canRedo: false,
    ...overrides,
  };
}

function pitchedLocations(
  index: DocumentIndex,
): DocumentItemLocation[] {
  return Array.from(index.itemsById.values()).filter(
    (location) =>
      location.item.kind === "note" &&
      !location.item.rest,
  );
}

function restLocations(
  index: DocumentIndex,
): DocumentItemLocation[] {
  return Array.from(index.itemsById.values()).filter(
    (location) =>
      location.item.kind === "note" &&
      location.item.rest,
  );
}

function lyricText(
  location: DocumentItemLocation,
): string | undefined {
  if (
    location.item.kind !== "note" ||
    location.item.rawXml === undefined
  ) {
    return undefined;
  }

  const noteDocument = new DOMParser().parseFromString(
    location.item.rawXml,
    "application/xml",
  );
  const lyricElements =
    noteDocument.getElementsByTagName("lyric");

  for (let index = 0; index < lyricElements.length; index += 1) {
    const lyric = lyricElements.item(index);
    const text = lyric?.getElementsByTagName("text").item(0);
    if (text?.textContent !== null && text?.textContent !== undefined) {
      return text.textContent;
    }
  }

  return undefined;
}

function eventSelection(
  type: "note" | "rest",
  location: DocumentItemLocation,
): Selection {
  return {
    type,
    target: location.id,
    partId: location.idParts.partId,
    measureNumber: location.idParts.measureNumber,
    staff: location.idParts.staff,
    voice: location.idParts.voice,
    onset: location.idParts.onset,
  } as Selection;
}

function expectedPitch(
  location: DocumentItemLocation,
): string {
  assert.equal(location.item.kind, "note");

  const step = location.item.step;
  const octave = location.item.octave;
  assert.ok(step);
  assert.notEqual(octave, undefined);

  let accidental = "";
  if (location.item.alter === 1) {
    accidental = "♯";
  } else if (location.item.alter === -1) {
    accidental = "♭";
  } else if (
    location.item.alter !== undefined &&
    location.item.alter !== 0
  ) {
    accidental =
      location.item.alter > 0
        ? `+${location.item.alter}`
        : String(location.item.alter);
  }

  return `${step.toUpperCase()}${accidental}${octave}`;
}

function expectedAccidental(
  location: DocumentItemLocation,
): string {
  assert.equal(location.item.kind, "note");

  const alter = location.item.alter;
  if (alter === 1) return "♯";
  if (alter === -1) return "♭";
  if (alter === 0 || alter === undefined) return "♮";
  return alter > 0 ? `+${alter}` : String(alter);
}

function statusById(
  segments: readonly StatusSegment[],
  id: string,
): StatusSegment {
  const segment = segments.find(
    (candidate) => candidate.id === id,
  );

  assert.ok(segment, `expected status segment ${id}`);
  return segment;
}

function inputStateFor(
  location: DocumentItemLocation,
): InputState {
  return {
    caret: {
      partId: location.idParts.partId,
      measureNumber: location.idParts.measureNumber,
      staff: location.idParts.staff,
      voice: location.idParts.voice,
      onset: location.idParts.onset,
      duration: 24,
      dots: 1,
    },
    currentType: "quarter",
    currentDots: 1,
    pendingAlter: 1,
    lastPitch: null,
  };
}

test("ribbonTabs exposes exactly home, noteInput, and score", () => {
  assert.deepEqual(
    ribbonTabs().map((tab) => tab.id),
    ["home", "noteInput", "score"],
  );
});

test("every ribbon button uses a verified RibbonAction", () => {
  const buttons = allRibbonButtons();

  assert.ok(buttons.length > 0);
  for (const button of buttons) {
    assert.equal(
      ALLOWED_RIBBON_ACTIONS.has(button.action),
      true,
      `unexpected action ${button.action}`,
    );
  }
});

test("ribbon omits unsupported editor actions", () => {
  for (const button of allRibbonButtons()) {
    const searchable = [
      button.id,
      button.label,
      button.action,
    ].join(" ");

    assert.equal(
      FORBIDDEN_RIBBON_ACTION.test(searchable),
      false,
      `unsupported ribbon action found in ${searchable}`,
    );
  }
});

test("selection-gated ribbon button follows hasSelection", () => {
  const button = ribbonButton("select-measure");

  assert.equal(
    ribbonButtonEnabled(button, enablement()),
    false,
  );
  assert.equal(
    ribbonButtonEnabled(
      button,
      enablement({ hasSelection: true }),
    ),
    true,
  );
});

test("undo and redo ribbon buttons follow their history flags", () => {
  const undo = ribbonButton("undo");
  const redo = ribbonButton("redo");

  assert.equal(
    ribbonButtonEnabled(undo, enablement()),
    false,
  );
  assert.equal(
    ribbonButtonEnabled(
      undo,
      enablement({ canUndo: true }),
    ),
    true,
  );
  assert.equal(
    ribbonButtonEnabled(redo, enablement()),
    false,
  );
  assert.equal(
    ribbonButtonEnabled(
      redo,
      enablement({ canRedo: true }),
    ),
    true,
  );
});

test("always-enabled ribbon button ignores all context flags", () => {
  const button = ribbonButton("switch-score");
  const contexts: RibbonEnablementContext[] = [
    enablement(),
    enablement({ hasSelection: true }),
    enablement({ hasCaret: true, canUndo: true }),
    enablement({
      hasSelection: true,
      hasCaret: true,
      canUndo: true,
      canRedo: true,
    }),
  ];

  for (const context of contexts) {
    assert.equal(
      ribbonButtonEnabled(button, context),
      true,
    );
  }
});

test("duration keypad action changes type and clears dots", () => {
  const initial = createInitialShellState();
  const dotted: ShellState = {
    ...initial,
    keypad: {
      currentType: "quarter",
      currentDots: 2,
      pendingAlter: -1,
      voice: 1,
      voiceAll: false,
    },
  };

  const next = applyKeypadAction(
    dotted,
    "keypad-eighth",
  );

  assert.equal(next.keypad.currentType, "eighth");
  assert.equal(next.keypad.currentDots, 0);
  assert.equal(next.keypad.pendingAlter, -1);
});

test("dot keypad action sets one dot", () => {
  const initial = createInitialShellState();
  const next = applyKeypadAction(initial, "keypad-dot");

  assert.equal(next.keypad.currentType, "quarter");
  assert.equal(next.keypad.currentDots, 1);
});

test("double-dot keypad action sets two dots from zero", () => {
  const initial = createInitialShellState();
  const next = applyKeypadAction(
    initial,
    "keypad-double-dot",
  );

  assert.equal(next.keypad.currentDots, 2);
});

test("double-dot keypad action sets two dots from one", () => {
  const initial = createInitialShellState();
  const singleDotted: ShellState = {
    ...initial,
    keypad: {
      ...initial.keypad,
      currentDots: 1,
    },
  };

  const next = applyKeypadAction(
    singleDotted,
    "keypad-double-dot",
  );

  assert.equal(next.keypad.currentDots, 2);
});

test("accidental keypad actions set sharp, flat, and natural", () => {
  const initial = createInitialShellState();

  const sharp = applyKeypadAction(
    initial,
    "keypad-sharp",
  );
  const flat = applyKeypadAction(
    sharp,
    "keypad-flat",
  );
  const natural = applyKeypadAction(
    flat,
    "keypad-natural",
  );

  assert.equal(sharp.keypad.pendingAlter, 1);
  assert.equal(flat.keypad.pendingAlter, -1);
  assert.equal(natural.keypad.pendingAlter, 0);
});

test("rest keypad action leaves shell state unchanged", () => {
  const initial: ShellState = {
    ...createInitialShellState(),
    keypad: {
      currentType: "16th",
      currentDots: 2,
      pendingAlter: 1,
      voice: 1,
      voiceAll: false,
    },
  };

  const next = applyKeypadAction(
    initial,
    "keypad-rest",
  );

  assert.strictEqual(next, initial);
  assert.deepEqual(next, initial);
});

test("keypadActiveButtonIds reflects duration and pending alter", () => {
  const state: ShellState = {
    ...createInitialShellState(),
    keypad: {
      currentType: "32nd",
      currentDots: 2,
      pendingAlter: -1,
      voice: 1,
      voiceAll: false,
    },
  };

  assert.deepEqual(
    keypadActiveButtonIds(state),
    [
      "keypad-32nd",
      "keypad-double-dot",
      "keypad-flat",
      "keypad-voice-1",
    ],
  );
});

test("keypadActiveButtonIds omits accidentals when none is pending", () => {
  const state = createInitialShellState();
  const active = keypadActiveButtonIds(state);

  assert.ok(active.includes("keypad-quarter"));
  assert.equal(active.includes("keypad-sharp"), false);
  assert.equal(active.includes("keypad-flat"), false);
  assert.equal(active.includes("keypad-natural"), false);
});

test("note inspector shows absolute pitch, accidental, and guarded duration", () => {
  const session = createGoldenSession();
  const location = pitchedLocations(session.index)[0];
  assert.ok(location);

  const model = buildInspectorModel(
    eventSelection("note", location),
    session.index,
  );
  assert.ok(model);

  const pitch = model.rows.find((row) => row.key === "pitch");
  const alter = model.rows.find((row) => row.key === "alter");
  const duration = model.rows.find(
    (row) => row.key === "duration",
  );

  assert.ok(pitch);
  assert.equal(pitch.value, expectedPitch(location));
  assert.equal(pitch.editable, true);
  assert.equal(pitch.command, "SetPitch");

  assert.ok(alter);
  assert.equal(alter.value, expectedAccidental(location));
  assert.equal(alter.editable, true);
  assert.equal(alter.command, "SetAccidental");

  assert.ok(duration);
  assert.equal(duration.editable, false);
  assert.equal(duration.command, "SetDuration");
  assert.match(
    duration.hint ?? "",
    /compensation|i29/i,
  );
});

test("note inspector reads actual lyric text from rawXml", () => {
  const session = createGoldenSession();
  const location = pitchedLocations(session.index).find(
    (candidate) => lyricText(candidate) !== undefined,
  );
  assert.ok(location, "expected a pitched lyric note");

  const expectedLyric = lyricText(location);
  assert.notEqual(expectedLyric, undefined);

  const model = buildInspectorModel(
    eventSelection("note", location),
    session.index,
  );
  assert.ok(model);

  const lyric = model.rows.find((row) => row.key === "lyric");
  assert.ok(lyric);
  assert.equal(lyric.value, expectedLyric);
  assert.equal(lyric.editable, false);
});

test("rest inspector is titled Rest with a non-editable rest pitch row", () => {
  const session = createGoldenSession();
  const location = restLocations(session.index)[0];
  assert.ok(location);

  const model = buildInspectorModel(
    eventSelection("rest", location),
    session.index,
  );
  assert.ok(model);

  assert.equal(model.title, "Rest");
  const pitch = model.rows.find((row) => row.key === "pitch");
  assert.ok(pitch);
  assert.equal(pitch.value, "rest");
  assert.equal(pitch.editable, false);
});

test("measure inspector includes part and measure rows", () => {
  const session = createGoldenSession();
  const location = Array.from(
    session.index.itemsById.values(),
  )[0];
  assert.ok(location);

  const selection: Selection = {
    type: "measure",
    partId: location.idParts.partId,
    measureNumber: location.idParts.measureNumber,
  };

  const model = buildInspectorModel(
    selection,
    session.index,
  );
  assert.ok(model);

  assert.equal(model.title, "Measure");
  assert.equal(
    model.rows.find((row) => row.key === "part")?.value,
    location.idParts.partId,
  );
  assert.equal(
    model.rows.find((row) => row.key === "measures")?.value,
    location.idParts.measureNumber,
  );
});

test("range inspector includes its measure span and nonzero item count", () => {
  const session = createGoldenSession();
  const locations = Array.from(
    session.index.itemsById.values(),
  );
  const anchor = locations[0];
  assert.ok(anchor);

  const sameLane = locations.filter(
    (location) =>
      location.idParts.partId === anchor.idParts.partId &&
      location.idParts.staff === anchor.idParts.staff &&
      location.idParts.voice === anchor.idParts.voice,
  );
  assert.ok(sameLane.length > 0);

  const measureNumbers = Array.from(
    new Set(
      sameLane.map(
        (location) => location.idParts.measureNumber,
      ),
    ),
  ).sort((left, right) =>
    left.localeCompare(right, undefined, {
      numeric: true,
    })
  );
  const startMeasureNumber = measureNumbers[0];
  const endMeasureNumber =
    measureNumbers[Math.min(1, measureNumbers.length - 1)];
  assert.ok(startMeasureNumber);
  assert.ok(endMeasureNumber);

  const selection: Selection = {
    type: "range",
    partId: anchor.idParts.partId,
    startMeasureNumber,
    endMeasureNumber,
    staff: anchor.idParts.staff,
    voice: anchor.idParts.voice,
  };

  const model = buildInspectorModel(
    selection,
    session.index,
  );
  assert.ok(model);

  const expectedRange =
    startMeasureNumber === endMeasureNumber
      ? startMeasureNumber
      : `${startMeasureNumber}–${endMeasureNumber}`;
  const measures = model.rows.find(
    (row) => row.key === "measures",
  );
  const itemCount = model.rows.find(
    (row) => row.key === "item-count",
  );

  assert.equal(measures?.value, expectedRange);
  assert.ok(itemCount);
  assert.ok(Number(itemCount.value) > 0);
});

test("inspector returns null for no selection", () => {
  const session = createGoldenSession();

  assert.equal(
    buildInspectorModel(null, session.index),
    null,
  );
});

test("status returns the six segments in contract order", () => {
  const segments = buildStatusSegments({
    selection: null,
    inputState: null,
    revision: 0,
    knownViolations: 0,
    zoom: 1,
    divisions: 24,
  });

  assert.deepEqual(
    segments.map((segment) => segment.id),
    [
      "selection",
      "caret",
      "duration",
      "revision",
      "validation",
      "zoom",
    ],
  );
});

test("status describes note selection, caret, revision, validation, and zoom", () => {
  const session = createGoldenSession();
  const location = pitchedLocations(session.index)[0];
  assert.ok(location);

  const selection = eventSelection("note", location);
  const inputState = inputStateFor(location);
  const segments = buildStatusSegments({
    selection,
    inputState,
    revision: session.revision,
    knownViolations: 2,
    zoom: 1,
    divisions: 24,
  });

  const selectionStatus = statusById(
    segments,
    "selection",
  ).text;
  const caretStatus = statusById(
    segments,
    "caret",
  ).text;

  assert.match(selectionStatus, /^note /);
  assert.match(
    selectionStatus,
    new RegExp(location.idParts.measureNumber),
  );
  assert.match(
    caretStatus,
    new RegExp(
      `caret ${location.idParts.partId}:` +
        `${location.idParts.measureNumber}`,
    ),
  );
  assert.match(
    caretStatus,
    new RegExp(
      `s${location.idParts.staff} ` +
        `v${location.idParts.voice} ` +
        `o${location.idParts.onset}`,
    ),
  );
  assert.match(caretStatus, /quarter/);
  assert.equal(
    statusById(segments, "revision").text,
    `rev ${session.revision}`,
  );
  assert.equal(
    statusById(segments, "validation").text,
    "2 known issues",
  );
  assert.equal(
    statusById(segments, "zoom").text,
    "100%",
  );
});

test("status reports no selection and input off for null state", () => {
  const segments = buildStatusSegments({
    selection: null,
    inputState: null,
    revision: 0,
    knownViolations: 0,
    zoom: 1,
    divisions: 24,
  });

  assert.equal(
    statusById(segments, "selection").text,
    "no selection",
  );
  assert.equal(
    statusById(segments, "caret").text,
    "input off",
  );
  assert.equal(
    statusById(segments, "duration").text,
    "duration —",
  );
});

test("voice keypad action pins the input voice", () => {
  const initial = createInitialShellState();
  const next = applyKeypadAction(initial, "keypad-voice-3");
  assert.equal(next.keypad.voice, 3);
  assert.equal(next.keypad.voiceAll, false);
});

test("voice All keypad action follows the selection", () => {
  const initial = createInitialShellState();
  const pinned = applyKeypadAction(initial, "keypad-voice-2");
  const next = applyKeypadAction(pinned, "keypad-voice-all");
  assert.equal(next.keypad.voice, 2);
  assert.equal(next.keypad.voiceAll, true);
});

test("edit keypad actions leave the shell state unchanged", () => {
  const initial = createInitialShellState();
  for (const id of ["keypad-delete", "keypad-undo", "keypad-redo"]) {
    assert.equal(applyKeypadAction(initial, id), initial);
  }
});

test("keypad active ids include the pinned voice", () => {
  const initial = createInitialShellState();
  const next = applyKeypadAction(initial, "keypad-voice-4");
  assert.ok(keypadActiveButtonIds(next).includes("keypad-voice-4"));
  const all = applyKeypadAction(next, "keypad-voice-all");
  assert.ok(keypadActiveButtonIds(all).includes("keypad-voice-all"));
  assert.ok(!keypadActiveButtonIds(all).includes("keypad-voice-4"));
});
