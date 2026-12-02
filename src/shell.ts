/**
 * Sibelius-style score-editor shell.
 *
 * Panel layout contract:
 * - `SHELL_MOUNT_POINTS.ribbon` mounts above the score workspace.
 * - `SHELL_MOUNT_POINTS.keypad` mounts to the left of the score.
 * - `SHELL_MOUNT_POINTS.inspector` mounts to the right of the score.
 * - `SHELL_MOUNT_POINTS.statusBar` mounts below the workspace.
 * - Keypad and inspector visibility is controlled by ShellState.panels.
 * - Round 2 supplies all CSS. This module creates DOM and class names only.
 *
 * Every CSS class created here begins with `sh-`. The complete public class
 * contract is exported as SHELL_CLASSES.
 *
 * The shell owns presentation state only. It never owns a DocumentSession,
 * changes the score, parses MusicXML, or positions the input caret. Round 2
 * connects ShellCallbacks to main.ts and mirrors InputState into ShellState.
 */

import type {
  DocumentIndex,
  DocumentItemLocation,
} from "./document.ts";
import {
  DURATION_KEYS,
  DOT_KEY,
  DOUBLE_DOT_KEY,
  actionForKey,
  type InputState,
  type NoteType,
} from "./input.ts";
import type { Selection } from "./selection.ts";

export const SHELL_MOUNT_POINTS = {
  ribbon: "top",
  keypad: "left",
  inspector: "right",
  statusBar: "bottom",
} as const;

export const SHELL_CLASSES = {
  ribbon: "sh-ribbon",
  ribbonTabs: "sh-ribbon-tabs",
  ribbonTab: "sh-ribbon-tab",
  tabActive: "sh-tab-active",
  ribbonContent: "sh-ribbon-content",
  ribbonGroup: "sh-ribbon-group",
  ribbonGroupButtons: "sh-ribbon-group-buttons",
  ribbonGroupLabel: "sh-ribbon-group-label",
  button: "sh-button",
  buttonActive: "sh-button-active",
  buttonDisabled: "sh-button-disabled",
  buttonLabel: "sh-button-label",
  shortcut: "sh-shortcut",
  panelHeader: "sh-panel-header",
  panelTitle: "sh-panel-title",
  panelToggle: "sh-panel-toggle",
  panelHidden: "sh-panel-hidden",
  keypad: "sh-keypad",
  keypadGrid: "sh-keypad-grid",
  keypadRow: "sh-keypad-row",
  keypadButton: "sh-keypad-button",
  inspector: "sh-inspector",
  inspectorEmpty: "sh-inspector-empty",
  inspectorTitle: "sh-inspector-title",
  inspectorRows: "sh-inspector-rows",
  inspectorRow: "sh-inspector-row",
  inspectorLabel: "sh-inspector-label",
  inspectorValue: "sh-inspector-value",
  inspectorEditor: "sh-inspector-editor",
  inspectorHint: "sh-inspector-hint",
  status: "sh-status",
  statusSegment: "sh-status-segment",
} as const;

export type ShellClassName =
  (typeof SHELL_CLASSES)[keyof typeof SHELL_CLASSES];

export interface ShellState {
  activeTab: string;
  keypad: {
    currentType: NoteType;
    currentDots: 0 | 1 | 2;
    pendingAlter: number | null;
    voice: number;
    voiceAll: boolean;
  };
  panels: {
    keypadVisible: boolean;
    inspectorVisible: boolean;
  };
  inspector: {
    selection: Selection | null;
  };
}

export function createInitialShellState(): ShellState {
  return {
    activeTab: "home",
    keypad: {
      currentType: "quarter",
      currentDots: 0,
      pendingAlter: null,
      voice: 1,
      voiceAll: false,
    },
    panels: {
      keypadVisible: true,
      inspectorVisible: true,
    },
    inspector: {
      selection: null,
    },
  };
}

export type RibbonAction =
  | "undo"
  | "redo"
  | `inputDuration:${NoteType}`
  | "inputDot"
  | "inputDoubleDot"
  | "inputSharp"
  | "inputFlat"
  | "inputNatural"
  | "inputRest"
  | "selectMeasure"
  | "zoomIn"
  | "zoomOut"
  | "printPdf"
  | "switchScore";

export type RibbonEnabledWhen =
  | "always"
  | "hasSelection"
  | "hasCaret"
  | "canUndo"
  | "canRedo";

export interface RibbonButton {
  id: string;
  label: string;
  shortcut?: string;
  action: RibbonAction;
  enabledWhen: RibbonEnabledWhen;
}

export interface RibbonGroup {
  id: string;
  label: string;
  buttons: RibbonButton[];
}

export interface RibbonTab {
  id: string;
  label: string;
  groups: RibbonGroup[];
}

export interface RibbonEnablementContext {
  hasSelection: boolean;
  hasCaret: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export function ribbonTabs(): RibbonTab[] {
  return [
    {
      id: "home",
      label: "Home",
      groups: [
        {
          id: "history",
          label: "History",
          buttons: [
            {
              id: "undo",
              label: "Undo",
              shortcut: "Ctrl/Cmd+Z",
              action: "undo",
              enabledWhen: "canUndo",
            },
            {
              id: "redo",
              label: "Redo",
              shortcut: "Ctrl/Cmd+Y / Shift+Z",
              action: "redo",
              enabledWhen: "canRedo",
            },
          ],
        },
        {
          id: "selection",
          label: "Selection",
          buttons: [
            {
              id: "select-measure",
              label: "Select measure",
              shortcut: "Double-click measure",
              action: "selectMeasure",
              enabledWhen: "hasSelection",
            },
          ],
        },
      ],
    },
    {
      id: "noteInput",
      label: "Note input",
      groups: [
        {
          id: "durations",
          label: "Duration",
          buttons: [
            durationRibbonButton("whole", "Whole", "6"),
            durationRibbonButton("half", "Half", "5"),
            durationRibbonButton("quarter", "Quarter", "4"),
            durationRibbonButton("eighth", "Eighth", "3"),
            durationRibbonButton("16th", "16th", "2"),
            durationRibbonButton("32nd", "32nd", "1"),
            {
              id: "input-dot",
              label: "Dot",
              shortcut: DOT_KEY,
              action: "inputDot",
              enabledWhen: "hasCaret",
            },
            {
              id: "input-double-dot",
              label: "Double dot",
              shortcut: DOUBLE_DOT_KEY,
              action: "inputDoubleDot",
              enabledWhen: "hasCaret",
            },
          ],
        },
        {
          id: "accidentals",
          label: "Accidental",
          buttons: [
            {
              id: "input-sharp",
              label: "Sharp",
              shortcut: "#",
              action: "inputSharp",
              enabledWhen: "hasCaret",
            },
            {
              id: "input-flat",
              label: "Flat",
              shortcut: "-",
              action: "inputFlat",
              enabledWhen: "hasCaret",
            },
            {
              id: "input-natural",
              label: "Natural",
              shortcut: "n",
              action: "inputNatural",
              enabledWhen: "hasCaret",
            },
          ],
        },
        {
          id: "rest",
          label: "Rest",
          buttons: [
            {
              id: "input-rest",
              label: "Rest",
              shortcut: "Space",
              action: "inputRest",
              enabledWhen: "hasCaret",
            },
          ],
        },
      ],
    },
    {
      id: "score",
      label: "Score",
      groups: [
        {
          id: "score",
          label: "Score",
          buttons: [
            {
              id: "switch-score",
              label: "Switch score",
              action: "switchScore",
              enabledWhen: "always",
            },
            {
              id: "zoom-out",
              label: "Zoom out",
              action: "zoomOut",
              enabledWhen: "always",
            },
            {
              id: "zoom-in",
              label: "Zoom in",
              action: "zoomIn",
              enabledWhen: "always",
            },
            {
              id: "print-pdf",
              label: "Print PDF",
              action: "printPdf",
              enabledWhen: "always",
            },
          ],
        },
      ],
    },
  ];
}

export function ribbonButtonEnabled(
  button: RibbonButton,
  context: RibbonEnablementContext,
): boolean {
  switch (button.enabledWhen) {
    case "always":
      return true;
    case "hasSelection":
      return context.hasSelection;
    case "hasCaret":
      return context.hasCaret;
    case "canUndo":
      return context.canUndo;
    case "canRedo":
      return context.canRedo;
  }
}

function durationRibbonButton(
  type: NoteType,
  label: string,
  shortcut: string,
): RibbonButton {
  return {
    id: `input-duration-${type}`,
    label,
    shortcut,
    action: `inputDuration:${type}`,
    enabledWhen: "hasCaret",
  };
}

export type KeypadAction =
  | `inputDuration:${NoteType}`
  | "inputDot"
  | "inputDoubleDot"
  | "inputSharp"
  | "inputFlat"
  | "inputNatural"
  | "inputRest"
  | "editDelete"
  | "editUndo"
  | "editRedo"
  | `inputVoice:${1 | 2 | 3 | 4}`
  | "inputVoiceAll";

export interface KeypadButton {
  id: string;
  label: string;
  key: string;
  action: KeypadAction;
}

export const KEYPAD_BUTTONS: readonly KeypadButton[] = [
  {
    id: "keypad-whole",
    label: "Whole",
    key: "6",
    action: "inputDuration:whole",
  },
  {
    id: "keypad-half",
    label: "Half",
    key: "5",
    action: "inputDuration:half",
  },
  {
    id: "keypad-quarter",
    label: "Quarter",
    key: "4",
    action: "inputDuration:quarter",
  },
  {
    id: "keypad-eighth",
    label: "Eighth",
    key: "3",
    action: "inputDuration:eighth",
  },
  {
    id: "keypad-16th",
    label: "16th",
    key: "2",
    action: "inputDuration:16th",
  },
  {
    id: "keypad-32nd",
    label: "32nd",
    key: "1",
    action: "inputDuration:32nd",
  },
  {
    id: "keypad-dot",
    label: "Dot",
    key: DOT_KEY,
    action: "inputDot",
  },
  {
    id: "keypad-double-dot",
    label: "Double dot",
    key: DOUBLE_DOT_KEY,
    action: "inputDoubleDot",
  },
  {
    id: "keypad-sharp",
    label: "Sharp",
    key: "#",
    action: "inputSharp",
  },
  {
    id: "keypad-flat",
    label: "Flat",
    key: "-",
    action: "inputFlat",
  },
  {
    id: "keypad-natural",
    label: "Natural",
    key: "n",
    action: "inputNatural",
  },
  {
    id: "keypad-rest",
    label: "Rest",
    key: " ",
    action: "inputRest",
  },
] as const;

export function keypadButtons(): KeypadButton[] {
  return KEYPAD_BUTTONS.map((button) => ({ ...button }));
}

/*
 * Sibelius keypad top row: delete the selected event, undo, redo.
 * These are shell actions, not input keys — they have no key binding,
 * so their key is "" and main.ts dispatches them by action.
 */
export const KEYPAD_EDIT_BUTTONS: readonly KeypadButton[] = [
  { id: "keypad-delete", label: "Delete", key: "", action: "editDelete" },
  { id: "keypad-undo", label: "Undo", key: "", action: "editUndo" },
  { id: "keypad-redo", label: "Redo", key: "", action: "editRedo" },
] as const;

/*
 * Sibelius keypad bottom row: the voice the next note goes into.
 * 1-4 pin the input voice; All follows the selected note's voice
 * (main.ts recomputes the caret voice from the selection).
 */
export const KEYPAD_VOICE_BUTTONS: readonly KeypadButton[] = [
  { id: "keypad-voice-1", label: "1", key: "", action: "inputVoice:1" },
  { id: "keypad-voice-2", label: "2", key: "", action: "inputVoice:2" },
  { id: "keypad-voice-3", label: "3", key: "", action: "inputVoice:3" },
  { id: "keypad-voice-4", label: "4", key: "", action: "inputVoice:4" },
  { id: "keypad-voice-all", label: "All", key: "", action: "inputVoiceAll" },
] as const;

export function findKeypadButton(
  buttonId: string,
): KeypadButton | undefined {
  return (
    KEYPAD_BUTTONS.find((button) => button.id === buttonId) ??
    KEYPAD_EDIT_BUTTONS.find((button) => button.id === buttonId) ??
    KEYPAD_VOICE_BUTTONS.find((button) => button.id === buttonId)
  );
}

export function applyKeypadAction(
  state: ShellState,
  buttonId: string,
): ShellState {
  const button = findKeypadButton(buttonId);
  if (!button) return state;

  // Edit buttons act through main.ts (delete/undo/redo) — no keypad
  // state changes.
  if (
    button.action === "editDelete" ||
    button.action === "editUndo" ||
    button.action === "editRedo"
  ) {
    return state;
  }

  // Voice buttons pin the input voice; All follows the selection.
  if (button.action === "inputVoiceAll") {
    return withKeypad(state, {
      ...state.keypad,
      voiceAll: true,
    });
  }
  if (button.action.startsWith("inputVoice:")) {
    const voice = Number(button.action.slice("inputVoice:".length));
    if (voice >= 1 && voice <= 4) {
      return withKeypad(state, {
        ...state.keypad,
        voice,
        voiceAll: false,
      });
    }
    return state;
  }

  const inputState = shellInputState(state);
  const action = actionForKey(button.key, inputState);

  switch (action.kind) {
    case "duration":
      if (isDurationAction(button.action)) {
        return withKeypad(state, {
          currentType: action.type,
          currentDots: 0,
          pendingAlter: state.keypad.pendingAlter,
          voice: state.keypad.voice,
          voiceAll: state.keypad.voiceAll,
        });
      }

      return withKeypad(state, {
        currentType: state.keypad.currentType,
        currentDots: normalizeDots(action.dots),
        pendingAlter: state.keypad.pendingAlter,
        voice: state.keypad.voice,
        voiceAll: state.keypad.voiceAll,
      });

    case "alter":
      return withKeypad(state, {
        ...state.keypad,
        pendingAlter: action.alter,
      });

    case "rest":
    case "pitch":
    case "move":
    case "none":
      return state;
  }
}

export function keypadActiveButtonIds(
  state: ShellState,
): string[] {
  const active = [
    `keypad-${state.keypad.currentType}`,
  ];

  if (state.keypad.currentDots === 1) {
    active.push("keypad-dot");
  } else if (state.keypad.currentDots === 2) {
    active.push("keypad-double-dot");
  }

  if (state.keypad.pendingAlter === 1) {
    active.push("keypad-sharp");
  } else if (state.keypad.pendingAlter === -1) {
    active.push("keypad-flat");
  } else if (state.keypad.pendingAlter === 0) {
    active.push("keypad-natural");
  }

  active.push(
    state.keypad.voiceAll
      ? "keypad-voice-all"
      : `keypad-voice-${state.keypad.voice}`,
  );

  return active;
}

function shellInputState(state: ShellState): InputState {
  return {
    caret: {
      partId: "",
      measureNumber: "",
      staff: 1,
      voice: 1,
      onset: 0,
      duration: 1,
      dots: state.keypad.currentDots,
    },
    currentType: state.keypad.currentType,
    currentDots: state.keypad.currentDots,
    pendingAlter: state.keypad.pendingAlter,
    lastPitch: null,
  };
}

function withKeypad(
  state: ShellState,
  keypad: ShellState["keypad"],
): ShellState {
  return {
    ...state,
    keypad,
  };
}

function normalizeDots(value: number): 0 | 1 | 2 {
  if (value === 1) return 1;
  if (value === 2) return 2;
  return 0;
}

function isDurationAction(
  action: KeypadAction,
): action is `inputDuration:${NoteType}` {
  return action.startsWith("inputDuration:");
}

export type InspectorCommand =
  | "SetPitch"
  | "SetDuration"
  | "SetAccidental";

export interface InspectorRow {
  key: string;
  label: string;
  value: string;
  editable: boolean;
  command?: InspectorCommand;
  hint?: string;
}

export interface InspectorModel {
  title: string;
  rows: InspectorRow[];
}

export function buildInspectorModel(
  selection: Selection | null,
  index: DocumentIndex,
): InspectorModel | null {
  if (!selection) return null;

  switch (selection.type) {
    case "note":
    case "chord":
    case "rest":
      return buildEventInspector(selection, index);

    case "measure":
      return buildMeasureInspector(selection, index);

    case "range":
      return buildRangeInspector(selection, index);

    case "part":
      return buildPartInspector(selection, index);
  }
}

function buildEventInspector(
  selection: Extract<
    Selection,
    { type: "note" | "chord" | "rest" }
  >,
  index: DocumentIndex,
): InspectorModel | null {
  const location = index.itemsById.get(selection.target);
  if (!location || location.item.kind !== "note") return null;

  const item = location.item;
  const pitched = !item.rest;
  const chordSize = chordLocations(location, index).length;
  const rows: InspectorRow[] = [
    {
      key: "pitch",
      label: "Pitch",
      value: pitched
        ? absolutePitchName(
            item.step,
            item.alter,
            item.octave,
          )
        : "rest",
      editable: pitched,
      command: pitched ? "SetPitch" : undefined,
    },
    {
      key: "alter",
      label: "Accidental",
      value: pitched
        ? accidentalLabel(item.alter)
        : "—",
      editable: pitched,
      command: pitched ? "SetAccidental" : undefined,
    },
    {
      key: "duration",
      label: "Duration",
      value: durationDescription(
        item.type,
        item.dots ?? 0,
        item.duration,
      ),
      editable: false,
      command: "SetDuration",
      hint: "duration change needs compensation (i29)",
    },
    {
      key: "voice",
      label: "Voice",
      value: String(location.idParts.voice),
      editable: false,
    },
    {
      key: "staff",
      label: "Staff",
      value: String(location.idParts.staff),
      editable: false,
    },
    {
      key: "measure",
      label: "Measure",
      value: location.idParts.measureNumber,
      editable: false,
    },
    {
      key: "part",
      label: "Part",
      value: location.idParts.partId,
      editable: false,
    },
    {
      key: "chord",
      label: "Chord membership",
      value: chordSize > 1 ? `chord of ${chordSize}` : "single event",
      editable: false,
    },
  ];

  // D17: the Note model has no lyric field — lyrics are preserved only
  // inside rawXml (serialized source <note>). Read the lyric text from
  // there; my Round 1 prompt wrongly listed lyric as a Note field.
  const lyric = lyricFromRawXml(item.rawXml);
  if (lyric !== undefined) {
    rows.push({
      key: "lyric",
      label: "Lyric",
      value: lyric,
      editable: false,
    });
  }

  return {
    title: item.rest ? "Rest" : chordSize > 1 ? "Chord note" : "Note",
    rows,
  };
}

function buildMeasureInspector(
  selection: Extract<Selection, { type: "measure" }>,
  index: DocumentIndex,
): InspectorModel {
  const locations = locationsInMeasure(
    index,
    selection.partId,
    selection.measureNumber,
  );
  const lanes = laneDescription(locations);

  return {
    title: "Measure",
    rows: [
      readOnlyRow("part", "Part", selection.partId),
      readOnlyRow(
        "measures",
        "Measures",
        selection.measureNumber,
      ),
      readOnlyRow("staff", "Staff", lanes.staff),
      readOnlyRow("voice", "Voice", lanes.voice),
      readOnlyRow(
        "item-count",
        "Items",
        String(locations.length),
      ),
    ],
  };
}

function buildRangeInspector(
  selection: Extract<Selection, { type: "range" }>,
  index: DocumentIndex,
): InspectorModel {
  const locations = Array.from(index.itemsById.values()).filter(
    (location) =>
      location.idParts.partId === selection.partId &&
      measureInRange(
        location.idParts.measureNumber,
        selection.startMeasureNumber,
        selection.endMeasureNumber,
      ) &&
      location.idParts.staff === selection.staff &&
      location.idParts.voice === selection.voice,
  );

  return {
    title: "Range",
    rows: [
      readOnlyRow("part", "Part", selection.partId),
      readOnlyRow(
        "measures",
        "Measures",
        selection.startMeasureNumber ===
          selection.endMeasureNumber
          ? selection.startMeasureNumber
          : `${selection.startMeasureNumber}–${selection.endMeasureNumber}`,
      ),
      readOnlyRow(
        "staff",
        "Staff",
        String(selection.staff),
      ),
      readOnlyRow(
        "voice",
        "Voice",
        String(selection.voice),
      ),
      readOnlyRow(
        "item-count",
        "Items",
        String(locations.length),
      ),
    ],
  };
}

function buildPartInspector(
  selection: Extract<Selection, { type: "part" }>,
  index: DocumentIndex,
): InspectorModel {
  const locations = Array.from(index.itemsById.values()).filter(
    (location) => location.idParts.partId === selection.partId,
  );
  const measures = new Set(
    locations.map(
      (location) => location.idParts.measureNumber,
    ),
  );
  const lanes = laneDescription(locations);

  return {
    title: "Part",
    rows: [
      readOnlyRow("part", "Part", selection.partId),
      readOnlyRow(
        "measures",
        "Measures",
        String(measures.size),
      ),
      readOnlyRow("staff", "Staff", lanes.staff),
      readOnlyRow("voice", "Voice", lanes.voice),
      readOnlyRow(
        "item-count",
        "Items",
        String(locations.length),
      ),
    ],
  };
}

function readOnlyRow(
  key: string,
  label: string,
  value: string,
): InspectorRow {
  return {
    key,
    label,
    value,
    editable: false,
  };
}

function chordLocations(
  location: DocumentItemLocation,
  index: DocumentIndex,
): DocumentItemLocation[] {
  if (location.item.kind !== "note" || location.item.rest) {
    return [location];
  }

  return Array.from(index.itemsById.values()).filter(
    (candidate) =>
      candidate.item.kind === "note" &&
      !candidate.item.rest &&
      candidate.idParts.partId === location.idParts.partId &&
      candidate.idParts.measureNumber ===
        location.idParts.measureNumber &&
      candidate.idParts.staff === location.idParts.staff &&
      candidate.idParts.voice === location.idParts.voice &&
      candidate.idParts.onset === location.idParts.onset,
  );
}

function locationsInMeasure(
  index: DocumentIndex,
  partId: string,
  measureNumber: string,
): DocumentItemLocation[] {
  return Array.from(index.itemsById.values()).filter(
    (location) =>
      location.idParts.partId === partId &&
      location.idParts.measureNumber === measureNumber,
  );
}

function laneDescription(
  locations: readonly DocumentItemLocation[],
): { staff: string; voice: string } {
  const staffs = uniqueNumbers(
    locations.map((location) => location.idParts.staff),
  );
  const voices = uniqueNumbers(
    locations.map((location) => location.idParts.voice),
  );

  return {
    staff: staffs.length > 0 ? staffs.join(", ") : "—",
    voice: voices.length > 0 ? voices.join(", ") : "—",
  };
}

function uniqueNumbers(values: readonly number[]): number[] {
  return Array.from(new Set(values)).sort(
    (left, right) => left - right,
  );
}

function measureInRange(
  candidate: string,
  first: string,
  second: string,
): boolean {
  const low =
    compareMeasureNumbers(first, second) <= 0 ? first : second;
  const high = low === first ? second : first;

  return (
    compareMeasureNumbers(candidate, low) >= 0 &&
    compareMeasureNumbers(candidate, high) <= 0
  );
}

function compareMeasureNumbers(
  left: string,
  right: string,
): number {
  const leftNumber = Number(left);
  const rightNumber = Number(right);

  if (
    Number.isFinite(leftNumber) &&
    Number.isFinite(rightNumber) &&
    leftNumber !== rightNumber
  ) {
    return leftNumber - rightNumber;
  }

  return left.localeCompare(right, undefined, {
    numeric: true,
  });
}

function absolutePitchName(
  step: string | undefined,
  alter: number | undefined,
  octave: number | undefined,
): string {
  if (!step || octave === undefined) return "—";

  const accidental =
    alter === 1
      ? "♯"
      : alter === -1
        ? "♭"
        : alter === 0 || alter === undefined
          ? ""
          : alter > 0
            ? `+${alter}`
            : String(alter);

  return `${step.toUpperCase()}${accidental}${octave}`;
}

function accidentalLabel(
  alter: number | undefined,
): string {
  if (alter === 1) return "♯";
  if (alter === -1) return "♭";
  if (alter === 0 || alter === undefined) return "♮";
  return alter > 0 ? `+${alter}` : String(alter);
}

function durationDescription(
  type: NoteType | string | undefined,
  dots: number,
  divisions: number | undefined,
): string {
  const base =
    type ??
    (divisions === undefined
      ? "unknown"
      : `${divisions} divisions`);

  if (dots === 1) return `${base}, 1 dot`;
  if (dots === 2) return `${base}, 2 dots`;
  return String(base);
}

/*
 * Extract the first <lyric><text> from a note's serialized source XML.
 * Lyric text in this corpus is plain text (no nested markup or entities
 * inside <text>); a targeted match is enough for the inspector display.
 */
function lyricFromRawXml(rawXml: string | undefined): string | undefined {
  if (rawXml === undefined) return undefined;
  const match = /<lyric\b[^>]*>[\s\S]*?<text>([^<]*)<\/text>/.exec(rawXml);
  return match ? match[1] : undefined;
}

export interface StatusSegment {
  id: string;
  text: string;
}

export interface StatusInput {
  selection: Selection | null;
  inputState: InputState | null;
  revision: number;
  knownViolations: number;
  zoom: number;
  divisions: number;
}

export function buildStatusSegments(
  input: StatusInput,
): StatusSegment[] {
  return [
    {
      id: "selection",
      text: statusSelection(input.selection),
    },
    {
      id: "caret",
      text: statusCaret(input.inputState),
    },
    {
      id: "duration",
      text: statusDuration(input.inputState),
    },
    {
      id: "revision",
      text: `rev ${input.revision}`,
    },
    {
      id: "validation",
      text:
        input.knownViolations > 0
          ? `${input.knownViolations} known ${
              input.knownViolations === 1 ? "issue" : "issues"
            }`
          : "score valid",
    },
    {
      id: "zoom",
      text: `${Math.round(input.zoom * 100)}%`,
    },
  ];
}

function statusSelection(
  selection: Selection | null,
): string {
  if (!selection) return "no selection";

  switch (selection.type) {
    case "note":
    case "chord":
    case "rest": {
      const parsed = parseStableItemId(selection.target);
      return parsed
        ? `${selection.type} ${parsed}`
        : `${selection.type} ${selection.target}`;
    }

    case "measure":
      return `measure ${selection.partId}:${selection.measureNumber}`;

    case "range":
      return (
        `range ${selection.partId}:` +
        `${selection.startMeasureNumber}–` +
        `${selection.endMeasureNumber} ` +
        `s${selection.staff} v${selection.voice}`
      );

    case "part":
      return `part ${selection.partId}`;
  }
}

function statusCaret(
  inputState: InputState | null,
): string {
  if (!inputState) return "input off";

  const caret = inputState.caret;
  return (
    `caret ${caret.partId}:${caret.measureNumber} ` +
    `s${caret.staff} v${caret.voice} o${caret.onset}, ` +
    inputState.currentType
  );
}

function statusDuration(
  inputState: InputState | null,
): string {
  if (!inputState) return "duration —";

  const parts: string[] = [inputState.currentType];

  if (inputState.currentDots === 1) {
    parts.push("1 dot");
  } else if (inputState.currentDots === 2) {
    parts.push("2 dots");
  }

  if (inputState.pendingAlter === 1) {
    parts.push("♯");
  } else if (inputState.pendingAlter === -1) {
    parts.push("♭");
  } else if (inputState.pendingAlter === 0) {
    parts.push("♮");
  }

  return parts.join(", ");
}

function parseStableItemId(id: string): string | null {
  const parts = id.split(":");
  if (parts.length < 6) return null;

  const onsetIndex = parts.length - 2;
  const voiceIndex = parts.length - 3;
  const staffIndex = parts.length - 4;
  const measureIndex = parts.length - 5;
  const partId = parts.slice(0, measureIndex).join(":");

  if (!partId) return null;

  return (
    `${partId}:${parts[measureIndex]} ` +
    `s${parts[staffIndex]} ` +
    `v${parts[voiceIndex]} ` +
    `o${parts[onsetIndex]}`
  );
}

export interface ShellHosts {
  ribbon: HTMLElement;
  keypad: HTMLElement;
  inspector: HTMLElement;
  statusBar: HTMLElement;
}

export interface InspectorEditValue {
  step?: string;
  octave?: number;
  alter?: number;
}

export interface ShellCallbacks {
  onAction(action: RibbonAction): void;
  onKeypad(buttonId: string): void;
  onInspectorEdit(
    command: "SetPitch" | "SetAccidental",
    value: InspectorEditValue,
  ): void;
  onTabChange(tabId: string): void;
  onPanelToggle(
    panel: "keypad" | "inspector",
    visible: boolean,
  ): void;
}

export interface ShellHandle {
  setState(state: ShellState): void;
  setSelection(
    selection: Selection | null,
    index: DocumentIndex,
  ): void;
  setStatus(segments: StatusSegment[]): void;
  setUndoRedo(canUndo: boolean, canRedo: boolean): void;
  destroy(): void;
}

interface ShellDom {
  ribbonTabs: HTMLElement;
  ribbonContent: HTMLElement;
  keypadEditRow: HTMLElement;
  keypadGrid: HTMLElement;
  keypadVoiceRow: HTMLElement;
  keypadToggle: HTMLButtonElement;
  inspectorBody: HTMLElement;
  inspectorToggle: HTMLButtonElement;
}

export function createShell(
  hosts: ShellHosts,
  callbacks: ShellCallbacks,
): ShellHandle {
  clearHosts(hosts);

  let state = createInitialShellState();
  let canUndo = false;
  let canRedo = false;
  let selectionIndex: DocumentIndex | null = null;
  let statusSegments: StatusSegment[] = [
    { id: "selection", text: "no selection" },
    { id: "caret", text: "input off" },
    { id: "duration", text: "quarter" },
    { id: "revision", text: "rev 0" },
    { id: "validation", text: "score valid" },
    { id: "zoom", text: "100%" },
  ];
  const disposers: Array<() => void> = [];

  const dom = buildShellDom(hosts);
  const tabs = ribbonTabs();

  const renderRibbon = (): void => {
    replaceChildren(dom.ribbonTabs);
    replaceChildren(dom.ribbonContent);

    for (const tab of tabs) {
      const tabButton = makeButton(
        tab.label,
        SHELL_CLASSES.ribbonTab,
      );
      tabButton.dataset.tabId = tab.id;
      tabButton.setAttribute(
        "aria-selected",
        String(tab.id === state.activeTab),
      );
      tabButton.classList.toggle(
        SHELL_CLASSES.tabActive,
        tab.id === state.activeTab,
      );

      listen(tabButton, "click", () => {
        if (state.activeTab === tab.id) return;

        state = {
          ...state,
          activeTab: tab.id,
        };
        callbacks.onTabChange(tab.id);
        renderRibbon();
      }, disposers);

      dom.ribbonTabs.appendChild(tabButton);
    }

    const activeTab =
      tabs.find((tab) => tab.id === state.activeTab) ??
      tabs[0];
    if (!activeTab) return;

    const enablement: RibbonEnablementContext = {
      hasSelection: state.inspector.selection !== null,
      hasCaret:
        state.inspector.selection !== null ||
        state.activeTab === "noteInput",
      canUndo,
      canRedo,
    };

    for (const group of activeTab.groups) {
      const groupElement = element(
        "section",
        SHELL_CLASSES.ribbonGroup,
      );
      groupElement.dataset.groupId = group.id;

      const buttonsElement = element(
        "div",
        SHELL_CLASSES.ribbonGroupButtons,
      );

      for (const button of group.buttons) {
        const enabled = ribbonButtonEnabled(
          button,
          enablement,
        );
        const buttonElement = makeButton(
          button.label,
          SHELL_CLASSES.button,
        );
        buttonElement.dataset.buttonId = button.id;
        buttonElement.dataset.action = button.action;
        buttonElement.disabled = !enabled;
        buttonElement.classList.toggle(
          SHELL_CLASSES.buttonDisabled,
          !enabled,
        );

        if (button.shortcut) {
          buttonElement.appendChild(
            textElement(
              "span",
              button.shortcut,
              SHELL_CLASSES.shortcut,
            ),
          );
          buttonElement.title =
            `${button.label} (${button.shortcut})`;
        }

        listen(buttonElement, "click", () => {
          if (!buttonElement.disabled) {
            callbacks.onAction(button.action);
          }
        }, disposers);

        buttonsElement.appendChild(buttonElement);
      }

      groupElement.appendChild(buttonsElement);
      groupElement.appendChild(
        textElement(
          "div",
          group.label,
          SHELL_CLASSES.ribbonGroupLabel,
        ),
      );
      dom.ribbonContent.appendChild(groupElement);
    }
  };

  const renderKeypad = (): void => {
    const visible = state.panels.keypadVisible;
    hosts.keypad.hidden = !visible;
    hosts.keypad.classList.toggle(
      SHELL_CLASSES.panelHidden,
      !visible,
    );
    dom.keypadToggle.textContent = visible ? "Hide" : "Show";
    dom.keypadToggle.setAttribute(
      "aria-expanded",
      String(visible),
    );

    const renderKeypadButtons = (
      container: HTMLElement,
      buttons: readonly KeypadButton[],
      active: Set<string>,
    ): void => {
      replaceChildren(container);
      for (const button of buttons) {
        const buttonElement = makeButton(
          button.label,
          SHELL_CLASSES.keypadButton,
        );
        buttonElement.dataset.keypadId = button.id;
        buttonElement.dataset.action = button.action;
        buttonElement.title =
          button.key === " "
            ? `${button.label} (Space)`
            : button.key
              ? `${button.label} (${button.key})`
              : button.label;
        buttonElement.classList.toggle(
          SHELL_CLASSES.buttonActive,
          active.has(button.id),
        );
        buttonElement.setAttribute(
          "aria-pressed",
          String(active.has(button.id)),
        );

        listen(buttonElement, "click", () => {
          callbacks.onKeypad(button.id);
        }, disposers);

        container.appendChild(buttonElement);
      }
    };

    const active = new Set(keypadActiveButtonIds(state));
    renderKeypadButtons(dom.keypadEditRow, KEYPAD_EDIT_BUTTONS, active);
    renderKeypadButtons(dom.keypadGrid, KEYPAD_BUTTONS, active);
    renderKeypadButtons(dom.keypadVoiceRow, KEYPAD_VOICE_BUTTONS, active);
  };

  const renderInspector = (): void => {
    const visible = state.panels.inspectorVisible;
    hosts.inspector.hidden = !visible;
    hosts.inspector.classList.toggle(
      SHELL_CLASSES.panelHidden,
      !visible,
    );
    dom.inspectorToggle.textContent = visible
      ? "Hide"
      : "Show";
    dom.inspectorToggle.setAttribute(
      "aria-expanded",
      String(visible),
    );

    if (selectionIndex) {
      renderInspectorModel(
        dom.inspectorBody,
        buildInspectorModel(
          state.inspector.selection,
          selectionIndex,
        ),
        callbacks,
        disposers,
      );
    }
  };

  const renderStatus = (): void => {
    renderStatusSegments(hosts.statusBar, statusSegments);
  };

  listen(dom.keypadToggle, "click", () => {
    const visible = !state.panels.keypadVisible;
    state = {
      ...state,
      panels: {
        ...state.panels,
        keypadVisible: visible,
      },
    };
    callbacks.onPanelToggle("keypad", visible);
    renderKeypad();
  }, disposers);

  listen(dom.inspectorToggle, "click", () => {
    const visible = !state.panels.inspectorVisible;
    state = {
      ...state,
      panels: {
        ...state.panels,
        inspectorVisible: visible,
      },
    };
    callbacks.onPanelToggle("inspector", visible);
    renderInspector();
  }, disposers);

  renderRibbon();
  renderKeypad();
  renderInspectorModel(
    dom.inspectorBody,
    null,
    callbacks,
    disposers,
  );
  renderStatus();

  return {
    setState(nextState: ShellState): void {
      state = cloneShellState(nextState);
      renderRibbon();
      renderKeypad();
      renderInspector();
    },

    setSelection(
      selection: Selection | null,
      index: DocumentIndex,
    ): void {
      selectionIndex = index;
      state = {
        ...state,
        inspector: {
          selection,
        },
      };
      renderRibbon();
      renderInspectorModel(
        dom.inspectorBody,
        buildInspectorModel(selection, index),
        callbacks,
        disposers,
      );
    },

    setStatus(segments: StatusSegment[]): void {
      statusSegments = segments.map((segment) => ({
        ...segment,
      }));
      renderStatus();
    },

    setUndoRedo(
      nextCanUndo: boolean,
      nextCanRedo: boolean,
    ): void {
      canUndo = nextCanUndo;
      canRedo = nextCanRedo;
      renderRibbon();
    },

    destroy(): void {
      for (const dispose of disposers.splice(0)) {
        dispose();
      }
      clearHosts(hosts);
    },
  };
}

function buildShellDom(hosts: ShellHosts): ShellDom {
  hosts.ribbon.classList.add(SHELL_CLASSES.ribbon);
  hosts.keypad.classList.add(SHELL_CLASSES.keypad);
  hosts.inspector.classList.add(SHELL_CLASSES.inspector);
  hosts.statusBar.classList.add(SHELL_CLASSES.status);

  const ribbonTabsElement = element(
    "div",
    SHELL_CLASSES.ribbonTabs,
  );
  ribbonTabsElement.setAttribute("role", "tablist");

  const ribbonContent = element(
    "div",
    SHELL_CLASSES.ribbonContent,
  );
  hosts.ribbon.append(
    ribbonTabsElement,
    ribbonContent,
  );

  const keypadHeader = panelHeader("Keypad");
  const keypadToggle = panelToggle("Hide", "keypad");
  keypadHeader.appendChild(keypadToggle);
  const keypadEditRow = element(
    "div",
    SHELL_CLASSES.keypadRow,
  );
  const keypadGrid = element(
    "div",
    SHELL_CLASSES.keypadGrid,
  );
  const keypadVoiceRow = element(
    "div",
    SHELL_CLASSES.keypadRow,
  );
  hosts.keypad.append(
    keypadHeader,
    keypadEditRow,
    keypadGrid,
    keypadVoiceRow,
  );

  const inspectorHeader = panelHeader("Inspector");
  const inspectorToggle = panelToggle(
    "Hide",
    "inspector",
  );
  inspectorHeader.appendChild(inspectorToggle);
  const inspectorBody = element(
    "div",
    SHELL_CLASSES.inspectorRows,
  );
  hosts.inspector.append(inspectorHeader, inspectorBody);

  return {
    ribbonTabs: ribbonTabsElement,
    ribbonContent,
    keypadEditRow,
    keypadGrid,
    keypadVoiceRow,
    keypadToggle,
    inspectorBody,
    inspectorToggle,
  };
}

function panelHeader(title: string): HTMLElement {
  const header = element(
    "header",
    SHELL_CLASSES.panelHeader,
  );
  header.appendChild(
    textElement(
      "span",
      title,
      SHELL_CLASSES.panelTitle,
    ),
  );
  return header;
}

function panelToggle(
  label: string,
  panel: "keypad" | "inspector",
): HTMLButtonElement {
  const button = makeButton(
    label,
    SHELL_CLASSES.panelToggle,
  );
  button.dataset.panel = panel;
  button.setAttribute("aria-expanded", "true");
  return button;
}

function renderInspectorModel(
  host: HTMLElement,
  model: InspectorModel | null,
  callbacks: ShellCallbacks,
  disposers: Array<() => void>,
): void {
  replaceChildren(host);

  if (!model) {
    host.appendChild(
      textElement(
        "p",
        "No selection",
        SHELL_CLASSES.inspectorEmpty,
      ),
    );
    return;
  }

  host.appendChild(
    textElement(
      "h2",
      model.title,
      SHELL_CLASSES.inspectorTitle,
    ),
  );

  const rows = element(
    "div",
    SHELL_CLASSES.inspectorRows,
  );

  for (const row of model.rows) {
    const rowElement = element(
      "div",
      SHELL_CLASSES.inspectorRow,
    );
    rowElement.dataset.rowKey = row.key;
    rowElement.appendChild(
      textElement(
        "span",
        row.label,
        SHELL_CLASSES.inspectorLabel,
      ),
    );

    if (
      row.editable &&
      (row.command === "SetPitch" ||
        row.command === "SetAccidental")
    ) {
      rowElement.appendChild(
        inspectorEditor(row, callbacks, disposers),
      );
    } else {
      rowElement.appendChild(
        textElement(
          "span",
          row.value,
          SHELL_CLASSES.inspectorValue,
        ),
      );
    }

    if (row.hint) {
      rowElement.appendChild(
        textElement(
          "small",
          row.hint,
          SHELL_CLASSES.inspectorHint,
        ),
      );
    }

    rows.appendChild(rowElement);
  }

  host.appendChild(rows);
}

function inspectorEditor(
  row: InspectorRow,
  callbacks: ShellCallbacks,
  disposers: Array<() => void>,
): HTMLElement {
  if (row.command === "SetPitch") {
    const input = document.createElement("input");
    input.className = SHELL_CLASSES.inspectorEditor;
    input.type = "text";
    input.value = row.value;
    input.setAttribute(
      "aria-label",
      `${row.label}; enter a pitch such as C4, C#4, or Bb4`,
    );

    listen(input, "change", () => {
      const parsed = parseInspectorPitch(input.value);
      if (!parsed) {
        input.setCustomValidity(
          "Enter a pitch such as C4, C#4, or Bb4",
        );
        input.reportValidity();
        return;
      }

      input.setCustomValidity("");
      callbacks.onInspectorEdit("SetPitch", parsed);
    }, disposers);

    return input;
  }

  const select = document.createElement("select");
  select.className = SHELL_CLASSES.inspectorEditor;
  select.setAttribute("aria-label", row.label);

  const options: Array<{
    label: string;
    value: string;
  }> = [
    { label: "Sharp", value: "1" },
    { label: "Natural", value: "0" },
    { label: "Flat", value: "-1" },
  ];

  for (const option of options) {
    const optionElement = document.createElement("option");
    optionElement.value = option.value;
    optionElement.textContent = option.label;
    optionElement.selected =
      accidentalLabel(Number(option.value)) === row.value;
    select.appendChild(optionElement);
  }

  listen(select, "change", () => {
    callbacks.onInspectorEdit("SetAccidental", {
      alter: Number(select.value),
    });
  }, disposers);

  return select;
}

function parseInspectorPitch(
  value: string,
): { step: string; octave: number; alter?: number } | null {
  const match = value.trim().match(
    /^([A-Ga-g])([#♯b♭n♮]?)(-?\d+)$/,
  );
  if (!match) return null;

  const accidental = match[2];
  const result: {
    step: string;
    octave: number;
    alter?: number;
  } = {
    step: match[1].toUpperCase(),
    octave: Number(match[3]),
  };

  if (accidental === "#" || accidental === "♯") {
    result.alter = 1;
  } else if (accidental === "b" || accidental === "♭") {
    result.alter = -1;
  } else if (accidental === "n" || accidental === "♮") {
    result.alter = 0;
  }

  return result;
}

function renderStatusSegments(
  host: HTMLElement,
  segments: readonly StatusSegment[],
): void {
  replaceChildren(host);

  for (const segment of segments) {
    const element = textElement(
      "span",
      segment.text,
      SHELL_CLASSES.statusSegment,
    );
    element.dataset.segmentId = segment.id;
    host.appendChild(element);
  }
}

function cloneShellState(state: ShellState): ShellState {
  return {
    activeTab: state.activeTab,
    keypad: {
      currentType: state.keypad.currentType,
      currentDots: state.keypad.currentDots,
      pendingAlter: state.keypad.pendingAlter,
      voice: state.keypad.voice,
      voiceAll: state.keypad.voiceAll,
    },
    panels: {
      keypadVisible: state.panels.keypadVisible,
      inspectorVisible: state.panels.inspectorVisible,
    },
    inspector: {
      selection: state.inspector.selection,
    },
  };
}

function clearHosts(hosts: ShellHosts): void {
  replaceChildren(hosts.ribbon);
  replaceChildren(hosts.keypad);
  replaceChildren(hosts.inspector);
  replaceChildren(hosts.statusBar);

  for (const host of [
    hosts.ribbon,
    hosts.keypad,
    hosts.inspector,
    hosts.statusBar,
  ]) {
    for (const className of Object.values(SHELL_CLASSES)) {
      host.classList.remove(className);
    }
    host.hidden = false;
  }
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: ShellClassName,
): HTMLElementTagNameMap[K] {
  const result = document.createElement(tag);
  result.className = className;
  return result;
}

function textElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text: string,
  className: ShellClassName,
): HTMLElementTagNameMap[K] {
  const result = element(tag, className);
  result.textContent = text;
  return result;
}

function makeButton(
  label: string,
  className: ShellClassName,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.classList.add(
    SHELL_CLASSES.button,
    className,
  );
  button.appendChild(
    textElement(
      "span",
      label,
      SHELL_CLASSES.buttonLabel,
    ),
  );
  return button;
}

function replaceChildren(host: HTMLElement): void {
  while (host.firstChild) {
    host.removeChild(host.firstChild);
  }
}

function listen<K extends keyof HTMLElementEventMap>(
  target: HTMLElement,
  type: K,
  listener: (event: HTMLElementEventMap[K]) => void,
  disposers: Array<() => void>,
): void {
  const eventListener = listener as EventListener;
  target.addEventListener(type, eventListener);
  disposers.push(() => {
    target.removeEventListener(type, eventListener);
  });
}
