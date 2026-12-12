import { OpenSheetMusicDisplay } from "opensheetmusicdisplay";
import {
  parseMusicXML,
  pitchedNotes,
  pitchName,
  voiceTotals,
  type Score,
} from "./musicxml.ts";
import { abcToModel, modelToABC, ABCError } from "./abc.ts";
import { DocumentSession, type DocumentItemLocation } from "./document.ts";
import {
  createAgentSession,
  handle as handleAgent,
  type AgentRequest,
  type AgentResponse,
  type AgentSession,
} from "./agent.ts";
import type {
  AddArticulationCommand,
  AddChordSymbolCommand,
  AddEndingCommand,
  AddGraceNoteCommand,
  AddHairpinCommand,
  AddLyricCommand,
  AddPartCommand,
  AddRehearsalMarkCommand,
  AddRepeatCommand,
  AddSlurCommand,
  AddTextCommand,
  AddTieCommand,
  ChangeInstrumentCommand,
  EditorCommandEnvelope,
  MergeMeasuresCommand,
  PublicCommand,
  RemoveArticulationCommand,
  RemoveBarlineCommand,
  RemoveChordSymbolCommand,
  RemoveEndingCommand,
  RemoveGraceNoteCommand,
  RemoveHairpinCommand,
  RemoveLyricCommand,
  RemoveNoteheadCommand,
  RemovePartCommand,
  RemoveRehearsalMarkCommand,
  RemoveRepeatCommand,
  RemoveSlurCommand,
  RemoveTextCommand,
  RemoveTieCommand,
  RemoveTremoloCommand,
  RenumberMeasuresCommand,
  ReorderPartCommand,
  SetAccidentalCommand,
  SetBarlineCommand,
  SetClefCommand,
  SetComposerCommand,
  SetKeySignatureCommand,
  SetMovementTitleCommand,
  SetNoteheadCommand,
  SetPickupCommand,
  SetPitchCommand,
  SetScoreTitleCommand,
  SetTimeSignatureCommand,
  SetTremoloCommand,
  SplitMeasureCommand,
  SwapVoicesCommand,
  Transaction,
  TransposePartCommand,
} from "./commands.ts";
import {
  listLineEventIds,
  resolveLineEvent,
} from "./line-commands.ts";
import {
  effectiveAttributes,
  type BarStyle,
} from "./notation-commands.ts";
import {
  applyKeypadAction,
  buildStatusSegments,
  createInitialShellState,
  createShell,
  findKeypadButton,
  keypadButtons,
  type InspectorEditValue,
  type RibbonAction,
  type ShellHandle,
  type ShellState,
} from "./shell.ts";
import {
  applyPatch,
  buildCopilotContext,
  cancelPatch,
  createCopilotSession,
  proposePatch,
  type CopilotSession,
} from "./copilot.ts";
import {
  createCopilotPanel,
  type CopilotPanelHandle,
} from "./copilot-panel.ts";
import {
  createPwaWiring,
  type PwaWiringHandle,
} from "./pwa-wiring.ts";
import {
  buildRecoverySnapshot,
  initialFileState,
  isDirty,
  isRecoveryNewer,
  markSaved,
  markSavedAs,
  newScoreXml,
  openDecision,
  parseOpenedFile,
  parseRecoverySnapshot,
  pushRecent,
  sanitizeFileName,
  suggestFileName,
  type FileWorkflowState,
  type RecentFileEntry,
  type RecoverySnapshot,
} from "./files.ts";
import {
  createRecentFilesList,
  createRecoveryBanner,
  type RecentFilesHandle,
  type RecoveryBannerHandle,
} from "./files-panel.ts";
import { checkSidecarHealth } from "./youtube-client.ts";
import {
  createYoutubePanel,
  type YoutubePanelHandle,
} from "./youtube-panel.ts";
import {
  createFloatingPanel,
  type FloatingPanelHandle,
} from "./panels.ts";
import {
  createNavigatorPanel,
  type NavigatorMeasure,
  type NavigatorPanelHandle,
} from "./navigator-panel.ts";
import {
  createTimelinePanel,
  type TimelinePanelHandle,
} from "./timeline-panel.ts";
import {
  createKeyboardPanel,
  type KeyboardPanelHandle,
} from "./keyboard-panel.ts";
import { themeCssVariables } from "./theme.ts";
import { buildNewScoreXml, type ScoreSetup } from "./score-setup.ts";
import {
  createScoreSetupDialog,
  type ScoreSetupDialogHandle,
} from "./dialogs/score-setup-dialog.ts";
import {
  createInstrumentsDialog,
  type InstrumentsDialogHandle,
} from "./dialogs/instruments-dialog.ts";
import {
  createNotationDialog,
  type NotationDialogHandle,
  type NotationDialogMode,
  type NotationDialogResult,
} from "./dialogs/notation-dialog.ts";
import {
  createNoteDialog,
  type NoteDialogHandle,
  type NoteDialogMode,
  type NoteDialogResult,
} from "./dialogs/note-dialog.ts";
import {
  createLineDialog,
  type LineDialogHandle,
  type LineDialogMode,
  type LineDialogResult,
} from "./dialogs/line-dialog.ts";
import {
  createArticulationDialog,
  type ArticulationDialogHandle,
  type ArticulationDialogMode,
  type ArticulationDialogResult,
} from "./dialogs/articulation-dialog.ts";
import {
  createTextDialog,
  type TextDialogHandle,
  type TextDialogMode,
  type TextDialogResult,
} from "./dialogs/text-dialog.ts";
import {
  createScoreInfoDialog,
  type ScoreInfoDialogHandle,
  type ScoreInfoDialogMode,
  type ScoreInfoDialogResult,
} from "./dialogs/score-info-dialog.ts";
import {
  createKeyboardShortcutsDialog,
  type KeyboardShortcutsDialogHandle,
} from "./dialogs/keyboard-shortcuts-dialog.ts";
import {
  buildPrintHtml,
  buildStandaloneSvg,
  exportFileName,
} from "./print-export.ts";
import {
  INSTRUMENT_CATALOG,
  findInstrument,
} from "./instrument-catalog.ts";
import type { SetupPart } from "./score-setup.ts";
import type { MenuAction } from "./menu-model.ts";
import {
  createDefaultLayoutState,
  loadLayoutState,
  saveLayoutState,
  setRightSheetTab,
  toggleLeftRail as toggleLeftRailState,
  toggleRightSheet as toggleRightSheetState,
  type LayoutState,
  type RightSheetTab,
} from "./layout-state.ts";
import {
  createTopBar,
  type TopBarHandle,
} from "./components/top-bar.ts";
import {
  createMenuBar,
  type MenuBarHandle,
} from "./components/menu-bar.ts";
import {
  createPillToolbar,
  type PillToolbarHandle,
} from "./components/pill-toolbar.ts";
import {
  createSideSheet,
  type SideSheetHandle,
} from "./components/side-sheet.ts";
import {
  createStatusBar,
  type StatusBarHandle,
} from "./components/status-bar.ts";
import { scoreToMidi } from "./midi.ts";
import type { FigmaBridge, FigmaNoteEvent } from "./figma-bridge.ts";
import { initFigmaShell } from "./figma-shell.ts";
import type { Selection } from "./selection.ts";
import {
  adaptOSMDGraphicSheet,
  buildHitTestIndex,
  createSelectionOverlay,
  hitTest,
  navigateSelection,
  rectsForSelection,
  selectionForClick,
  selectionForMeasureDrag,
  type CanvasPoint,
  type CanvasRect,
  type HitTestIndex,
  type OverlayHandle,
} from "./canvas.ts";
import {
  actionForKey,
  caretFromPoint,
  caretFromSelection,
  deleteEventEnvelope,
  durationDivisions,
  enterPitch,
  enterPitchAt,
  enterRest,
  isInputKey,
  moveCaret,
  setDuration,
  type AbsolutePitch,
  type GeometryProvider,
  type InputCaret,
  type InputState,
  type NoteType,
  type StaffGeometry,
} from "./input.ts";

/**
 * Input-mode state machine
 *
 * Selection mode:
 * - inputState === null.
 * - Click, double-click, drag, and navigation keys use the existing selection
 *   behavior.
 * - An input key with a current selection derives an InputCaret from that
 *   selection and applies the key in the same keydown.
 * - An input key without a selection only logs a placement hint.
 * - Alt+click places an input caret directly without replacing the selection.
 *
 * Input mode:
 * - inputState contains the sole active caret.
 * - Input keys update duration/accidental state or enter a note/rest.
 * - Arrow keys, Home, and End move the caret through DocumentIndex.
 * - Escape clears the caret while preserving the selection.
 * - A plain click clears the caret before applying normal selection behavior.
 * - Undo and redo preserve the caret when its measure/lane still resolves.
 *
 * After every document command OSMD, the hit-test index, selection overlay,
 * geometry provider, and caret indicator are rebuilt.
 */

const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;

const osmdHost = $("osmd");
const osmd = new OpenSheetMusicDisplay(osmdHost, {
  autoResize: false,
  drawTitle: true,
});

let session: DocumentSession;
let agentSession: AgentSession | null = null;
let roundTripXml = "";
let currentSelection: Selection | null = null;

// ABC 패널 동기화 상태. 악보를 편집하면 ABC 텍스트가 낡았다고 표시하고,
// "ABC 다시 생성"을 누르면 다시 동기화된 상태가 된다.
let abcStale = false;
let abcGeneratedAt: string | null = null;
let canvasIndex: HitTestIndex | null = null;
let selectionOverlay: OverlayHandle | null = null;
let geometryProvider: GeometryProvider = () => null;
let inputState: InputState | null = null;
let currentDivisions = 1;
let caretElement: HTMLDivElement | null = null;

/* e4 shell state (D23: undo/redo availability is read from the session —
 * session.canUndo / session.canRedo — not tracked with counters). */
let shellState: ShellState = createInitialShellState();
let shellHandle: ShellHandle | null = null;
let pwaWiring: PwaWiringHandle | null = null;
let copilotPanel: CopilotPanelHandle | null = null;
let copilot: CopilotSession | null = null;
let copilotMessageCounter = 0;

// e6 file workflow (P06): local files first — File System Access API with a
// download fallback (D34), recovery snapshot in localStorage (D35), dirty =
// session.revision !== savedRevision (D36).
const RECOVERY_KEY = "orchestration-score.recovery.v1";
const RECENT_KEY = "orchestration-score.recent.v1";
const AUTOSAVE_DELAY_MS = 500;
const MUSICXML_PICKER_TYPES = [
  {
    description: "MusicXML",
    accept: { "application/xml": [".musicxml", ".xml"] },
  },
];

declare global {
  interface Window {
    showOpenFilePicker?: (options?: {
      types?: Array<{
        description?: string;
        accept: Record<string, string[]>;
      }>;
      multiple?: boolean;
    }) => Promise<FileSystemFileHandle[]>;
    showSaveFilePicker?: (options?: {
      types?: Array<{
        description?: string;
        accept: Record<string, string[]>;
      }>;
      suggestedName?: string;
    }) => Promise<FileSystemFileHandle>;
  }
}

let fileState: FileWorkflowState | null = null;
let fileHandle: FileSystemFileHandle | null = null;
let recoveryBanner: RecoveryBannerHandle | null = null;
let recentFilesList: RecentFilesHandle | null = null;
let youtubePanel: YoutubePanelHandle | null = null;
let recentEntries: RecentFileEntry[] = [];
let autosaveTimer: number | undefined;

const ZOOM_STEP = 0.25;
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2.0;
let currentZoom = 1;

interface PointerDragState {
  pointerId: number;
  start: CanvasPoint;
  clientX: number;
  clientY: number;
}

interface RuntimeKeyInstruction {
  keyType: number;
}

interface RuntimeInstructionEntry {
  instructions?: unknown[];
}

interface RuntimeSourceMeasure {
  MeasureNumberXML?: string | number;
  firstInstructionsStaffEntries?: RuntimeInstructionEntry[];
  duration?: {
    wholeValue?: number;
    realValue?: number;
  };
}

interface RuntimeClef {
  clefType?: number;
}

interface RuntimeStaffMeasure {
  InitiallyActiveClef?: RuntimeClef;
}

interface RuntimeStaffLine {
  PositionAndShape?: {
    AbsolutePosition?: {
      y?: number;
    };
  };
  staffHeight?: number;
  measures?: RuntimeStaffMeasure[];
}

interface RuntimeInstrument {
  id?: number;
}

interface RuntimeStaff {
  parentInstrument?: RuntimeInstrument;
}

interface RuntimeGraphicalMeasure {
  parentSourceMeasure?: RuntimeSourceMeasure;
  parentStaff?: RuntimeStaff;
}

interface RuntimeSystem {
  staffLines?: RuntimeStaffLine[];
  graphicalMeasures?: RuntimeGraphicalMeasure[][];
}

interface RuntimePage {
  MusicSystems?: RuntimeSystem[];
}

let pointerDrag: PointerDragState | null = null;
let suppressNextClick = false;

const DRAG_THRESHOLD_PX = 4;

export function getSelection(): Selection | null {
  return currentSelection;
}

const log = (msg: string) => {
  $("log").textContent = `${msg}\n\n${$("log").textContent}`;
};

/**
 * 명령 실패를 악보 위쪽 안내줄에 짧게 보여준다. 개발자 로그에만 남기면
 * 사용자는 왜 안 되는지 알 수 없다. 이미 한국어인 메시지는 그대로 쓰고,
 * 영어 원문은 사람이 읽을 수 있는 안내로 바꾼다.
 */
function noticeTextForError(code: string, message: string): string {
  if (message.includes("same duration")) {
    return (
      "쉼표와 음표의 길이가 달라 바꿀 수 없습니다. " +
      "쉼표와 같은 길이의 음표를 고르거나 쉼표를 먼저 나누세요."
    );
  }

  if (/[가-힣]/.test(message)) {
    return message;
  }

  return `명령을 적용할 수 없습니다 (${code}). ${message}`;
}

function showNotice(message: string): void {
  const notice = $("notice");
  notice.textContent = message;
  notice.hidden = false;
}

function clearNotice(): void {
  const notice = $("notice");
  notice.textContent = "";
  notice.hidden = true;
}

function selectionDescription(selection: Selection | null): string {
  if (!selection) return "cleared";

  switch (selection.type) {
    case "note":
    case "chord":
    case "rest":
      return `${selection.type} ${selection.target}`;

    case "measure":
      return `measure ${selection.partId}:${selection.measureNumber}`;

    case "range":
      return (
        `range ${selection.partId}:` +
        `${selection.startMeasureNumber}-${selection.endMeasureNumber}` +
        ` staff=${selection.staff} voice=${selection.voice}`
      );

    case "part":
      return `part ${selection.partId}`;
  }
}

function caretDescription(state: InputState): string {
  const caret = state.caret;
  return (
    `${caret.partId}:${caret.measureNumber} ` +
    `staff=${caret.staff} voice=${caret.voice} onset=${caret.onset}`
  );
}

function setSelection(selection: Selection | null): void {
  currentSelection = selection;
  selectionOverlay?.rebuild(currentSelection);
  log(`선택: ${selectionDescription(currentSelection)}`);
  syncShell();
  syncNavigatorTimelineSelection();
}

/*
 * Shell sync (e4): push the live editor state into the Sibelius-style
 * shell. Called after every render, selection change, input action,
 * undo/redo, zoom change, and score switch. No-ops until the shell is
 * mounted. The keypad mirror is authoritative from the live InputState
 * when a caret exists; when the caret is gone it keeps the last duration
 * (the pending duration for the next caret).
 */
function syncShell(): void {
  if (shellHandle) {
  shellState = {
    ...shellState,
    keypad: inputState
      ? {
          currentType: inputState.currentType,
          currentDots:
            inputState.currentDots === 1
              ? 1
              : inputState.currentDots === 2
                ? 2
                : 0,
          pendingAlter: inputState.pendingAlter,
          voice: inputState.caret.voice,
          voiceAll: shellState.keypad.voiceAll,
        }
      : shellState.keypad,
    inspector: { selection: currentSelection },
  };
  shellHandle.setSelection(currentSelection, session.index);
  shellHandle.setState(shellState);
  const statusSegments = buildStatusSegments({
    selection: currentSelection,
    inputState,
    revision: session.revision,
    knownViolations: session.validate().length,
    zoom: osmd.zoom,
    divisions: currentDivisions,
  });
  statusSegments.push({
    id: "pwa-version",
    text: pwaWiring ? pwaWiring.versionText() : "PWA off",
  });
  shellHandle.setStatus(statusSegments);
  shellHandle.setUndoRedo(session.canUndo, session.canRedo);
  const wsContext = {
    hasSelection: currentSelection !== null,
    hasCaret: inputState !== null,
    canUndo: session.canUndo,
    canRedo: session.canRedo,
  };
  menuBarHandle?.setContext(wsContext);
  pillToolbarHandle?.setContext(wsContext);
  statusBarHandle?.setSegments(
    statusSegments.map((segment) => ({
      label: STATUS_LABELS[segment.id] ?? segment.id,
      value: segment.text,
    })),
  );
  statusBarHandle?.setZoom(osmd.zoom);
  }
  syncCopilotPanel();
}

function clearInputCaret(reason: string): void {
  if (!inputState) return;

  inputState = null;
  rebuildCaretIndicator();
  log(`입력 커서 해제: ${reason}`);
  syncShell();
}

function musicXmlDivisions(xml: string): number {
  const match = xml.match(
    /<(?:[\w.-]+:)?divisions\b[^>]*>\s*(\d+)\s*<\/(?:[\w.-]+:)?divisions\s*>/i,
  );
  const value = match ? Number(match[1]) : 1;
  return Number.isSafeInteger(value) && value > 0 ? value : 1;
}

function firstMusicXmlFifths(xml: string): number {
  const match = xml.match(
    /<(?:[\w.-]+:)?fifths\b[^>]*>\s*(-?\d+)\s*<\/(?:[\w.-]+:)?fifths\s*>/i,
  );
  const value = match ? Number(match[1]) : 0;
  return Number.isSafeInteger(value) ? value : 0;
}

// D48: MIDI tempo is the score's first <per-minute> metronome mark, or 120
// when the score carries none (the golden sample has no metronome mark).
function scoreTempoBpm(xml: string): number {
  const match = xml.match(
    /<(?:[\w.-]+:)?per-minute\b[^>]*>\s*(\d+)\s*<\/(?:[\w.-]+:)?per-minute\s*>/i,
  );
  const value = match ? Number(match[1]) : 120;
  return Number.isSafeInteger(value) && value > 0 && value <= 1000
    ? value
    : 120;
}

function renderedSvg(): SVGSVGElement | null {
  return osmdHost.querySelector<SVGSVGElement>(
    ":scope > div > svg, :scope > svg",
  );
}

function pointerToSvgPoint(
  clientX: number,
  clientY: number,
): CanvasPoint | null {
  const svg = renderedSvg();
  if (!svg) return null;

  const bounds = svg.getBoundingClientRect();
  return {
    x: clientX - bounds.left,
    y: clientY - bounds.top,
  };
}

function translateRect(
  rect: CanvasRect,
  x: number,
  y: number,
): CanvasRect {
  return {
    left: rect.left + x,
    top: rect.top + y,
    right: rect.right + x,
    bottom: rect.bottom + y,
  };
}

/*
 * adaptOSMDGraphicSheet() produces SVG-local rectangles, while
 * createSelectionOverlay() positions highlights from viewport rectangles
 * relative to its container. Keep hit testing SVG-local and give the overlay
 * a translated, otherwise identical index.
 */
function indexForOverlay(
  index: HitTestIndex,
  svgBounds: DOMRect,
): HitTestIndex {
  const items = index.items.map((item) => ({
    ...item,
    rect: translateRect(item.rect, svgBounds.left, svgBounds.top),
  }));
  const itemById = new Map(items.map((item) => [item.id, item]));
  const measures = index.measures.map((measure) => ({
    ...measure,
    rect: translateRect(
      measure.rect,
      svgBounds.left,
      svgBounds.top,
    ),
  }));

  return {
    items,
    measures,
    itemById,
    documentOrder: [...index.documentOrder],
  };
}

function selectionStillResolves(
  index: HitTestIndex,
  selection: Selection | null,
): boolean {
  return (
    selection === null ||
    rectsForSelection(index, selection).length > 0
  );
}

function runtimeSystems(): RuntimeSystem[] {
  // OSMD's MusicSystem declares staffLines protected, so the structural
  // RuntimeSystem type cannot be reached by a direct cast; go through
  // unknown. Runtime access to staffLines works (verified by probe).
  const pages = osmd.GraphicSheet?.MusicPages as unknown as
    | RuntimePage[]
    | undefined;

  return (pages ?? []).flatMap(
    (page) => page.MusicSystems ?? [],
  );
}

function isRuntimeKeyInstruction(
  value: unknown,
): value is RuntimeKeyInstruction {
  return (
    typeof value === "object" &&
    value !== null &&
    "keyType" in value &&
    typeof (value as { keyType?: unknown }).keyType === "number"
  );
}

/*
 * OSMD exposes one StaffLine per rendered part in the current scores. This
 * maps system.staffLines[partIndex] to the part-list index. A multi-staff
 * instrument would require a richer part/staff mapping.
 */
function buildGeometryProvider(
  display: OpenSheetMusicDisplay,
  partIds: string[],
): GeometryProvider {
  const unit = 10 * display.zoom;
  const fallbackFifths = firstMusicXmlFifths(roundTripXml);
  const loggedFallbacks = new Set<string>();

  return (
    partId: string,
    measureNumber: string,
    staff: number,
  ): StaffGeometry | null => {
    if (staff < 1) return null;

    const partIndex = partIds.indexOf(partId);
    if (partIndex < 0) return null;

    for (const system of runtimeSystems()) {
      const groups = system.graphicalMeasures ?? [];

      for (let groupIndex = 0; groupIndex < groups.length; groupIndex += 1) {
        const group = groups[groupIndex] ?? [];
        const graphicalMeasure = group.find((candidate) => {
          const candidateNumber =
            candidate.parentSourceMeasure?.MeasureNumberXML;
          const instrumentId =
            candidate.parentStaff?.parentInstrument?.id;

          return (
            String(candidateNumber) === measureNumber &&
            instrumentId === partIndex
          );
        });

        if (!graphicalMeasure) continue;

        const staffLine = system.staffLines?.[partIndex];
        const topY =
          staffLine?.PositionAndShape?.AbsolutePosition?.y;
        const staffHeight = staffLine?.staffHeight;
        const clefType =
          staffLine?.measures?.[groupIndex]
            ?.InitiallyActiveClef?.clefType;

        if (
          typeof topY !== "number" ||
          typeof staffHeight !== "number" ||
          staffHeight <= 0
        ) {
          return null;
        }

        const instructions =
          graphicalMeasure.parentSourceMeasure
            ?.firstInstructionsStaffEntries?.[partIndex]
            ?.instructions ?? [];
        const keyInstruction = instructions.find(
          isRuntimeKeyInstruction,
        );
        let fifths = keyInstruction?.keyType;

        if (typeof fifths !== "number") {
          fifths = fallbackFifths;
          const fallbackKey =
            `${partId}:${measureNumber}:${staff}`;

          if (!loggedFallbacks.has(fallbackKey)) {
            loggedFallbacks.add(fallbackKey);
            log(
              `조표 fallback: ${fallbackKey}, fifths=${fifths}`,
            );
          }
        }

        return {
          topLineY: topY * unit,
          lineGap: (staffHeight / 4) * unit,
          clef: clefType === 0 ? "treble" : "bass",
          fifths,
        };
      }
    }

    return null;
  };
}

function measureCapacity(
  partId: string,
  measureNumber: string,
): number | null {
  const partIndex = session.score.parts.findIndex(
    (part) => part.id === partId,
  );
  if (partIndex < 0) return null;

  for (const system of runtimeSystems()) {
    for (const group of system.graphicalMeasures ?? []) {
      const graphicalMeasure = group.find((candidate) => {
        return (
          String(
            candidate.parentSourceMeasure?.MeasureNumberXML,
          ) === measureNumber &&
          candidate.parentStaff?.parentInstrument?.id === partIndex
        );
      });
      const duration =
        graphicalMeasure?.parentSourceMeasure?.duration;
      const wholeValue =
        duration?.wholeValue ?? duration?.realValue;

      if (
        typeof wholeValue === "number" &&
        Number.isFinite(wholeValue) &&
        wholeValue > 0
      ) {
        return wholeValue * currentDivisions * 4;
      }
    }
  }

  return null;
}

function partMeasureNumbers(partId: string): string[] {
  return (
    session.score.parts.find((part) => part.id === partId)
      ?.measures.map((measure) => measure.number) ?? []
  );
}

/*
 * input.ts advances using its DocumentIndex maximum-onset heuristic. The live
 * integration corrects the returned caret with OSMD's source-measure duration
 * when available. This makes short/incomplete voices and empty rendered
 * measures respect their actual time-signature capacity.
 */
function correctAdvanceUsingMeasureCapacity(
  before: InputState,
  after: InputState,
  enteredDuration: number,
): InputState {
  const capacity = measureCapacity(
    before.caret.partId,
    before.caret.measureNumber,
  );
  if (capacity === null) return after;

  const nextOnset = before.caret.onset + enteredDuration;
  if (nextOnset < capacity) {
    return {
      ...after,
      caretAtEnd: false,
      caret: {
        ...after.caret,
        partId: before.caret.partId,
        measureNumber: before.caret.measureNumber,
        staff: before.caret.staff,
        voice: before.caret.voice,
        onset: nextOnset,
      },
    };
  }

  const measures = partMeasureNumbers(before.caret.partId);
  const currentIndex = measures.indexOf(
    before.caret.measureNumber,
  );
  const nextMeasureNumber = measures[currentIndex + 1];

  if (nextMeasureNumber !== undefined) {
    const laneOnsets = Array.from(
      session.index.itemsById.values(),
    )
      .filter(
        (location) =>
          location.idParts.partId === before.caret.partId &&
          location.idParts.measureNumber === nextMeasureNumber &&
          location.idParts.staff === before.caret.staff &&
          location.idParts.voice === before.caret.voice,
      )
      .map((location) => location.idParts.onset)
      .sort((left, right) => left - right);

    return {
      ...after,
      caretAtEnd: false,
      caret: {
        ...after.caret,
        partId: before.caret.partId,
        measureNumber: nextMeasureNumber,
        staff: before.caret.staff,
        voice: before.caret.voice,
        onset: laneOnsets[0] ?? 0,
      },
    };
  }

  return {
    ...after,
    caretAtEnd: true,
    caret: {
      ...after.caret,
      partId: before.caret.partId,
      measureNumber: before.caret.measureNumber,
      staff: before.caret.staff,
      voice: before.caret.voice,
      onset: capacity,
    },
  };
}

function refreshInputClef(state: InputState): InputState {
  const caret = state.caret;
  const geometry = geometryProvider(
    caret.partId,
    caret.measureNumber,
    caret.staff,
  );

  return geometry
    ? {
        ...state,
        clef: geometry.clef,
      }
    : state;
}

function findCaretLocation(caret: InputCaret) {
  return Array.from(session.index.itemsById.values()).find(
    (location) =>
      location.idParts.partId === caret.partId &&
      location.idParts.measureNumber === caret.measureNumber &&
      location.idParts.staff === caret.staff &&
      location.idParts.voice === caret.voice &&
      location.idParts.onset === caret.onset &&
      location.item.kind === "note" &&
      !location.item.grace,
  );
}

function caretMeasureExists(caret: InputCaret): boolean {
  return Boolean(
    canvasIndex?.measures.some(
      (measure) =>
        measure.partId === caret.partId &&
        measure.measureNumber === caret.measureNumber,
    ),
  );
}

function preserveInputCaretAfterRender(): void {
  if (!inputState) return;

  if (!caretMeasureExists(inputState.caret)) {
    clearInputCaret("렌더 후 커서 마디를 찾지 못함");
    return;
  }

  const location = findCaretLocation(inputState.caret);
  if (
    location?.item.kind === "note" &&
    typeof location.item.duration === "number"
  ) {
    inputState = {
      ...inputState,
      currentDots: location.item.dots ?? inputState.currentDots,
      caret: {
        ...inputState.caret,
        duration: location.item.duration,
        dots: location.item.dots ?? 0,
      },
    };
  }

  inputState = refreshInputClef(inputState);
}

function caretMeasureRect(caret: InputCaret): CanvasRect | null {
  const measures = canvasIndex?.measures ?? [];
  const exact = measures.find(
    (measure) =>
      measure.partId === caret.partId &&
      measure.measureNumber === caret.measureNumber &&
      measure.staff === caret.staff,
  );
  const fallback = measures.find(
    (measure) =>
      measure.partId === caret.partId &&
      measure.measureNumber === caret.measureNumber,
  );

  return exact?.rect ?? fallback?.rect ?? null;
}

function caretX(caret: InputCaret, measureRect: CanvasRect): number {
  const exactItem = canvasIndex?.items.find(
    (item) =>
      item.partId === caret.partId &&
      item.measureNumber === caret.measureNumber &&
      item.staff === caret.staff &&
      item.voice === caret.voice &&
      item.onset === caret.onset,
  );

  if (exactItem) {
    return (exactItem.rect.left + exactItem.rect.right) / 2;
  }

  const measureItems = (canvasIndex?.items ?? []).filter(
    (item) =>
      item.partId === caret.partId &&
      item.measureNumber === caret.measureNumber &&
      item.staff === caret.staff &&
      item.voice === caret.voice,
  );
  const measureStart = Math.min(
    0,
    ...measureItems.map((item) => item.onset),
  );
  const indexedTotal = measureItems.reduce(
    (maximum, item) => Math.max(maximum, item.onset),
    0,
  );
  const total =
    measureCapacity(caret.partId, caret.measureNumber) ??
    Math.max(indexedTotal, caret.onset, 1);
  const ratio = Math.max(
    0,
    Math.min(1, (caret.onset - measureStart) / total),
  );

  return (
    measureRect.left +
    ratio * (measureRect.right - measureRect.left)
  );
}

function durationLabel(
  type: NoteType,
  dots: number,
  alter: number | null,
): string {
  const dotText = dots === 0 ? "" : ".".repeat(dots);
  const alterText =
    alter === 1 ? " ♯" : alter === -1 ? " ♭" : alter === 0 ? " ♮" : "";

  return `${type}${dotText}${alterText}`;
}

function rebuildCaretIndicator(): void {
  caretElement?.remove();
  caretElement = null;

  if (!inputState || !canvasIndex) return;

  const svg = renderedSvg();
  const measureRect = caretMeasureRect(inputState.caret);
  const geometry = geometryProvider(
    inputState.caret.partId,
    inputState.caret.measureNumber,
    inputState.caret.staff,
  );
  if (!svg || !measureRect || !geometry) return;

  const svgBounds = svg.getBoundingClientRect();
  const hostBounds = osmdHost.getBoundingClientRect();
  const localX =
    svgBounds.left -
    hostBounds.left +
    caretX(inputState.caret, measureRect);
  const localY =
    svgBounds.top - hostBounds.top + geometry.topLineY;
  const staffHeight = geometry.lineGap * 4;

  if (getComputedStyle(osmdHost).position === "static") {
    osmdHost.style.position = "relative";
  }

  const caret = document.createElement("div");
  caret.dataset.inputCaret = "true";
  caret.setAttribute("aria-hidden", "true");
  caret.style.position = "absolute";
  caret.style.left = `${localX}px`;
  caret.style.top = `${localY - geometry.lineGap}px`;
  caret.style.width = "2px";
  caret.style.height = `${staffHeight + geometry.lineGap * 2}px`;
  caret.style.background = "#0066ff";
  caret.style.boxShadow = "0 0 0 1px rgba(255,255,255,0.85)";
  caret.style.pointerEvents = "none";
  caret.style.zIndex = "20";

  const label = document.createElement("span");
  label.textContent = durationLabel(
    inputState.currentType,
    inputState.currentDots,
    inputState.pendingAlter,
  );
  label.style.position = "absolute";
  label.style.left = "5px";
  label.style.top = "-18px";
  label.style.padding = "1px 4px";
  label.style.borderRadius = "3px";
  label.style.background = "#0066ff";
  label.style.color = "#fff";
  label.style.font = "11px sans-serif";
  label.style.whiteSpace = "nowrap";
  caret.appendChild(label);

  osmdHost.appendChild(caret);
  caretElement = caret;
}

function rebuildCanvasInteraction(xml: string): void {
  selectionOverlay?.destroy();
  selectionOverlay = null;

  const svg = renderedSvg();
  if (!svg) {
    canvasIndex = null;
    geometryProvider = () => null;
    caretElement?.remove();
    caretElement = null;
    if (currentSelection) setSelection(null);
    return;
  }

  currentDivisions = musicXmlDivisions(xml);
  const partIds = session.score.parts.map((part) => part.id);
  const graphicSheet = adaptOSMDGraphicSheet(osmd, {
    partIds,
    divisions: currentDivisions,
  });
  canvasIndex = buildHitTestIndex(graphicSheet, session.index);
  geometryProvider = buildGeometryProvider(osmd, partIds);

  if (!selectionStillResolves(canvasIndex, currentSelection)) {
    currentSelection = null;
    log("선택: cleared");
  }

  const overlayIndex = indexForOverlay(
    canvasIndex,
    svg.getBoundingClientRect(),
  );
  selectionOverlay = createSelectionOverlay(osmdHost, overlayIndex);
  selectionOverlay.rebuild(currentSelection);
  preserveInputCaretAfterRender();
  rebuildCaretIndicator();
}

async function render(xml: string): Promise<void> {
  await osmd.load(xml);
  /* OSMD load() calls reset(), which sets zoom back to 1 — re-apply the
   * stored zoom after every load so zoom survives re-renders (e4 probe). */
  osmd.zoom = currentZoom;
  osmd.render();
  buildPrintSlices();
}

function buildPrintSlices(): void {
  const host = $("osmd");
  host.querySelector("#osmd-print")?.remove();
  const src = host.querySelector<SVGSVGElement>(
    ":scope > div > svg, :scope > svg",
  );
  const page = osmd.GraphicSheet?.MusicPages?.[0];
  if (!src || !page) return;

  const unit = 10 * osmd.zoom;
  const vb = src.viewBox.baseVal;
  const sys = page.MusicSystems.map((system) => {
    const top =
      (
        system.PositionAndShape.AbsolutePosition.y +
        system.PositionAndShape.BorderTop
      ) * unit;
    const bottom =
      (
        system.PositionAndShape.AbsolutePosition.y +
        system.PositionAndShape.BorderBottom
      ) * unit;
    return { top, bottom };
  });
  const wrap = document.createElement("div");
  wrap.id = "osmd-print";

  sys.forEach((system, index) => {
    const y0 =
      index === 0
        ? 0
        : (sys[index - 1].bottom + system.top) / 2;
    const y1 =
      index === sys.length - 1
        ? vb.height
        : (system.bottom + sys[index + 1].top) / 2;
    const copy = src.cloneNode(true) as SVGSVGElement;
    copy.setAttribute(
      "viewBox",
      `0 ${y0} ${vb.width} ${y1 - y0}`,
    );
    copy.setAttribute("width", String(vb.width));
    copy.setAttribute("height", String(y1 - y0));
    copy.classList.add("print-system");
    wrap.appendChild(copy);
  });

  src.parentElement!.appendChild(wrap);
}

function summarize(score: Score) {
  const notes = pitchedNotes(score);
  return {
    count: notes.length,
    pitches: notes.map(pitchName),
  };
}

function verify(): void {
  const current = summarize(session.score);
  const serialized = session.serialize();
  const roundTripScore = parseMusicXML(serialized);
  const roundTrip = summarize(roundTripScore);
  const ok =
    current.count === roundTrip.count &&
    current.pitches.join() === roundTrip.pitches.join();
  const status = $("rt-status");
  status.textContent = ok ? "PASS" : "FAIL";
  status.className = ok ? "pass" : "fail";
  $("rt-detail").textContent =
    `현재 모델: ${current.count}개\n${current.pitches.join(" ")}\n` +
    `왕복 후: ${roundTrip.count}개\n${roundTrip.pitches.join(" ")}\n` +
    `박자 합계(duration, divisions=2 기준 마디당 8):\n` +
    voiceTotals(roundTripScore).join("\n");
}

const EDIT_DEMO_SCORE = "/present-b1-2.musicxml";

/**
 * 현재 문서의 출처. 상단의 "전사 초안" 배지는 전사 초안 문서에서만 보이고,
 * 악보 선택 드롭다운은 현재 문서와 동기화된다. 새 악보·열어온 파일에는
 * 배지를 달지 않는다.
 */
type DocumentOrigin =
  | { kind: "sample"; url: string }
  | { kind: "user"; title: string | null }
  | { kind: "draft"; title: string | null };

const USER_SCORE_OPTION_VALUE = "__user__";

let currentOrigin: DocumentOrigin = {
  kind: "sample",
  url: "/present-b1-2.musicxml",
};

function syncDocumentOrigin(origin: DocumentOrigin): void {
  currentOrigin = origin;
  const banner = $("banner");
  banner.hidden = origin.kind !== "draft";

  const selector = $<HTMLSelectElement>("score-select");
  if (origin.kind === "sample") {
    selector.value = origin.url;
    return;
  }

  const title = origin.title ?? "제목 없는 악보";
  let option = Array.from(selector.options).find(
    (candidate) => candidate.value === USER_SCORE_OPTION_VALUE,
  );

  if (option === undefined) {
    option = document.createElement("option");
    option.value = USER_SCORE_OPTION_VALUE;
    selector.append(option);
  }

  option.textContent =
    origin.kind === "draft" ? `전사 초안: ${title}` : `사용자 문서: ${title}`;
  selector.value = USER_SCORE_OPTION_VALUE;
}

async function loadScore(url: string): Promise<void> {
  const xml = await (await fetch(url)).text();
  const fileName = url.split("/").pop() ?? null;
  await loadScoreFromXml(
    xml,
    fileName,
    null,
    url === "/satb-bars31-57.musicxml"
      ? { kind: "draft", title: fileName }
      : { kind: "sample", url },
  );
}

async function loadScoreFromXml(
  xml: string,
  fileName: string | null,
  handle: FileSystemFileHandle | null,
  origin: DocumentOrigin,
): Promise<void> {
  session = DocumentSession.fromXML(xml);
  copilot = createCopilotSession(session, { permission: "apply" });
  agentSession = createAgentSession(session, { permission: "apply" });
  fileState = initialFileState(fileName, session, xml);
  fileHandle = handle;
  roundTripXml = session.serialize();
  currentSelection = null;
  inputState = null;
  currentDivisions = musicXmlDivisions(xml);
  verify();
  await render(xml);
  rebuildCanvasInteraction(xml);
  refreshNavigatorTimeline();

  $<HTMLButtonElement>("btn-edit").disabled =
    fileName !== "present-b1-2.musicxml";

  try {
    $<HTMLTextAreaElement>("abc-text").value =
      modelToABC(session.score);
    markAbcFresh();
  } catch (error) {
    $<HTMLTextAreaElement>("abc-text").value = "";
    log(`ABC 변환 한계: ${error}`);
  }

  const parts = session.score.parts.length;
  const bars = session.score.parts[0]?.measures.length ?? 0;
  log(
    `${fileName ?? "제목 없는 악보"} 렌더 완료 — 음 ${
      pitchedNotes(session.score).length
    }개, 마디 ${bars}, 파트 ${parts}`,
  );
  syncDocumentOrigin(origin);
  syncShell();
  syncCopilotPanel();
  syncFileUI();
}

async function renderSession(message: string): Promise<void> {
  roundTripXml = session.serialize();
  await render(roundTripXml);
  rebuildCanvasInteraction(roundTripXml);
  refreshNavigatorTimeline();
  verify();
  log(message);
  syncShell();
  syncFileUI();
  clearNotice();
  markAbcStale();
  scheduleAutosave();
}

async function handleAgentRequest(
  request: AgentRequest,
): Promise<AgentResponse | null> {
  if (agentSession === null) {
    return null;
  }

  const revisionBefore = session.revision;
  const response = handleAgent(agentSession, request);

  if (response.ok && session.revision !== revisionBefore) {
    await renderSession(
      `Agent 명령 적용 — revision ${session.revision}`,
    );
  }

  return response;
}

(
  window as unknown as {
    __orchestrationAgent: {
      session: () => AgentSession | null;
      handle: (
        request: AgentRequest,
      ) => Promise<AgentResponse | null>;
    };
  }
).__orchestrationAgent = {
  session: () => agentSession,
  handle: handleAgentRequest,
};

async function doUndo(): Promise<void> {
  const result = session.undo();
  if (!result.ok) {
    log(
      `실행 취소 실패 [${result.error.code}]: ` +
      result.error.message,
    );
    showNotice(
      noticeTextForError(result.error.code, result.error.message),
    );
    syncShell();
    return;
  }

  try {
    await renderSession(
      `실행 취소 완료 — revision ${session.revision}`,
    );
  } catch (error) {
    log(`실행 취소 후 렌더 오류: ${error}`);
  }
}

async function doRedo(): Promise<void> {
  const result = session.redo();
  if (!result.ok) {
    log(
      `다시 실행 실패 [${result.error.code}]: ` +
      result.error.message,
    );
    showNotice(
      noticeTextForError(result.error.code, result.error.message),
    );
    syncShell();
    return;
  }

  try {
    await renderSession(
      `다시 실행 완료 — revision ${session.revision}`,
    );
  } catch (error) {
    log(`다시 실행 후 렌더 오류: ${error}`);
  }
}

/*
 * Route a shell (ribbon/keypad) input action through the exact keyboard
 * path (handleInputKey) so ribbon, keypad, and keyboard can never disagree.
 * The key is the keyboard key the button mirrors (keypadButtons().key).
 */
function applyShellInputKey(key: string): void {
  resultRevisionBeforeRest = session.revision;
  handleInputKey(new KeyboardEvent("keydown", { key }))
    .then(() => syncShell())
    .catch((error) => {
      log(
        `입력 처리 오류: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      syncShell();
    });
}

/*
 * On-screen keyboard: enter the exact clicked pitch at the caret.
 * The pitch branch of handleInputKey is the template — the only
 * difference is that the octave and accidental come from the clicked
 * key (enterPitchAt) instead of the nearest-octave rule.
 */
async function applyKeyboardPitch(pitch: AbsolutePitch): Promise<void> {
  let state = inputState;
  if (!state) {
    if (!currentSelection) {
      log("입력하려면 먼저 음표, 쉼표 또는 마디를 선택하세요.");
      return;
    }

    state = createInputStateFromSelection();
    if (!state) {
      log("선택에서 입력 커서를 만들 수 없습니다.");
      return;
    }
  }

  const enteredDuration = durationDivisions(
    state.currentType,
    state.currentDots,
    currentDivisions,
  );
  const result = enterPitchAt(
    session,
    state,
    pitch,
    currentDivisions,
  );

  if (!result.ok) {
    log(
      `음표 입력 거부 [${result.error.code}]: ` +
        result.error.message,
    );
    showNotice(
      noticeTextForError(result.error.code, result.error.message),
    );
    return;
  }

  inputState = refreshInputClef(
    correctAdvanceUsingMeasureCapacity(
      state,
      result.state,
      enteredDuration,
    ),
  );
  await renderSession(
    `음표 입력: ${pitch.step}${
      pitch.alter === 1 ? "#" : pitch.alter === -1 ? "b" : ""
    }${pitch.octave}, ${caretDescription(inputState)}`,
  );
}

/* D19: event -> its measure; range/measure keep; part/no selection hint. */
function applySelectMeasure(): void {
  const selection = currentSelection;
  if (!selection) {
    log("마디 선택: 먼저 음표, 쉼표 또는 마디를 선택하세요.");
    return;
  }

  if (
    selection.type === "note" ||
    selection.type === "chord" ||
    selection.type === "rest"
  ) {
    const location = session.findItem(selection.target);
    if (!location) {
      log("마디 선택: 선택된 항목이 현재 문서에 없음");
      return;
    }
    setSelection({
      type: "measure",
      partId: location.idParts.partId,
      measureNumber: location.idParts.measureNumber,
    });
    return;
  }

  if (selection.type === "measure" || selection.type === "range") {
    log("마디 선택: 이미 마디 또는 범위를 선택 중입니다.");
    return;
  }

  log("마디 선택: 파트 선택에서는 마디를 선택할 수 없습니다.");
}

/* D22: zoom step 0.25, bounds 0.5-2.0; re-render like any other render. */
async function applyZoom(direction: 1 | -1): Promise<void> {
  const next = Math.min(
    ZOOM_MAX,
    Math.max(ZOOM_MIN, currentZoom + direction * ZOOM_STEP),
  );
  if (next === currentZoom) {
    log(`확대/축소 한계: ${Math.round(currentZoom * 100)}%`);
    return;
  }

  currentZoom = next;
  await renderSession(`확대/축소: ${Math.round(next * 100)}%`);
}

/* Phase A: the status bar zoom slider sets an absolute zoom level. */
async function applyZoomTo(value: number): Promise<void> {
  const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value));
  if (next === currentZoom) return;

  currentZoom = next;
  await renderSession(`확대/축소: ${Math.round(next * 100)}%`);
}

/* D18: cycle between the two bundled scores. */
async function switchScore(): Promise<void> {
  const selector = $<HTMLSelectElement>("score-select");
  const values = Array.from(selector.options).map(
    (option) => option.value,
  );
  const next = values.find((value) => value !== selector.value);
  if (!next) {
    log("전환할 다른 악보가 없습니다.");
    return;
  }

  selector.value = next;
  try {
    await loadScore(next);
  } catch (error) {
    log("오류: " + error);
  }
}

async function applyInspectorEnvelope(
  envelope: EditorCommandEnvelope,
  label: string,
): Promise<void> {
  const result = session.applyCommand(envelope);
  if (!result.ok) {
    log(
      `인스펙터 편집 실패 [${result.error.code}]: ` +
      result.error.message,
    );
    showNotice(
      noticeTextForError(result.error.code, result.error.message),
    );
    return;
  }

  try {
    await renderSession(`인스펙터 편집: ${label}`);
  } catch (error) {
    log(`인스펙터 편집 후 렌더 오류: ${error}`);
    return;
  }

  /* The edit is done; return keyboard focus to the score so the user can
   * keep typing notes without clicking back into the score. */
  osmdHost.focus();
}

async function handleInspectorEdit(
  command: "SetPitch" | "SetAccidental",
  value: InspectorEditValue,
): Promise<void> {
  const selection = currentSelection;
  if (
    !selection ||
    (selection.type !== "note" &&
      selection.type !== "chord" &&
      selection.type !== "rest")
  ) {
    log("인스펙터 편집: 음표·코드·쉼표 선택이 필요합니다.");
    return;
  }

  const target = session.findItem(selection.target);
  if (!target || target.item.kind !== "note" || target.item.rest) {
    log("인스펙터 편집: 선택된 항목은 음높이를 바꿀 수 없습니다.");
    return;
  }

  const preconditions = {
    eventExists: true,
    eventKind: target.item.chord ? ("chord" as const) : ("note" as const),
    expectedPartId: target.idParts.partId,
    expectedMeasureNumber: target.idParts.measureNumber,
    expectedStaff: target.idParts.staff,
    expectedVoice: target.idParts.voice,
    expectedOnset: target.idParts.onset,
    expectedPitch: {
      step: target.item.step!,
      alter: target.item.alter,
      octave: target.item.octave!,
    },
  };
  const before = pitchName(target.item);

  if (command === "SetPitch") {
    if (value.step === undefined || value.octave === undefined) {
      log("인스펙터 편집: 음높이 형식이 올바르지 않습니다.");
      return;
    }

    const envelope: EditorCommandEnvelope<SetPitchCommand> = {
      id: `inspector-set-pitch:${session.revision}`,
      baseRevision: session.revision,
      command: {
        type: "SetPitch",
        target: { type: "event", eventId: target.id },
        parameters: {
          step: value.step,
          octave: value.octave,
          ...(value.alter !== undefined
            ? { alter: value.alter }
            : {}),
        },
        preconditions,
        metadata: {
          source: "user",
          label: `인스펙터 편집: ${before} → ${value.step}${value.octave}`,
        },
      },
    };
    await applyInspectorEnvelope(
      envelope,
      `${before} → ${value.step}${value.octave}`,
    );
    return;
  }

  const envelope: EditorCommandEnvelope<SetAccidentalCommand> = {
    id: `inspector-set-accidental:${session.revision}`,
    baseRevision: session.revision,
    command: {
      type: "SetAccidental",
      target: { type: "event", eventId: target.id },
      parameters: {
        ...(value.alter !== undefined ? { alter: value.alter } : {}),
      },
      preconditions,
      metadata: {
        source: "user",
        label: `인스펙터 편집: ${before} alter ${value.alter}`,
      },
    },
  };
  await applyInspectorEnvelope(
    envelope,
    `${before} alter ${value.alter}`,
  );
}

/*
 * Shell buttons are <button> elements, so clicking one moves keyboard
 * focus off the score — and the input keys are handled on osmdHost. Return
 * focus to the score after every shell action so ribbon/keypad clicks never
 * break the keyboard input flow (e4 probe finding).
 */
function handleShellAction(action: RibbonAction): void {
  dispatchShellAction(action);
  osmdHost.focus();
}

function dispatchShellAction(action: RibbonAction): void {
  switch (action) {
    case "undo":
      void doUndo();
      return;
    case "redo":
      void doRedo();
      return;
    case "selectMeasure":
      applySelectMeasure();
      return;
    case "zoomIn":
      void applyZoom(1);
      return;
    case "zoomOut":
      void applyZoom(-1);
      return;
    case "printPdf":
      handlePrint();
      return;
    case "switchScore":
      void switchScore();
      return;
    default: {
      const key = keypadButtons().find(
        (button) => button.action === action,
      )?.key;
      if (!key) {
        log(`셸 액션 미지원: ${action}`);
        return;
      }
      applyShellInputKey(key);
    }
  }
}

function handleShellKeypad(buttonId: string): void {
  const button = findKeypadButton(buttonId);
  if (!button) {
    log(`키패드 버튼을 찾을 수 없습니다: ${buttonId}`);
    return;
  }

  shellState = applyKeypadAction(shellState, buttonId);

  if (button.action === "editDelete") {
    void applyDeleteSelection();
    osmdHost.focus();
    return;
  }

  if (button.action === "editUndo") {
    void doUndo();
    osmdHost.focus();
    return;
  }

  if (button.action === "editRedo") {
    void doRedo();
    osmdHost.focus();
    return;
  }

  if (
    button.action === "inputVoiceAll" ||
    button.action.startsWith("inputVoice:")
  ) {
    applyKeypadVoice(button.action);
    osmdHost.focus();
    return;
  }

  applyShellInputKey(button.key);
  osmdHost.focus();
}

/*
 * Keypad voice row: 1-4 pin the input voice; All follows the selected
 * note's voice. Without a caret the shell state already records the
 * choice and the next caret mirrors its own voice.
 */
function applyKeypadVoice(action: string): void {
  if (!inputState) {
    syncShell();
    return;
  }

  if (action === "inputVoiceAll") {
    if (currentSelection) {
      const caret = caretFromSelection(
        currentSelection,
        session.index,
        currentDivisions,
      );
      if (caret) {
        inputState = {
          ...inputState,
          caret: { ...inputState.caret, voice: caret.voice },
        };
      }
    }
  } else {
    const voice = Number(action.slice("inputVoice:".length));
    if (voice >= 1 && voice <= 4) {
      inputState = {
        ...inputState,
        caret: { ...inputState.caret, voice },
      };
    }
  }

  syncShell();
}

interface SlurTag {
  type: "start" | "stop";
  number: string;
}

function slurTags(rawXml: string | undefined): SlurTag[] {
  if (!rawXml) return [];
  const tags: SlurTag[] = [];
  for (const match of rawXml.matchAll(
    /<slur\s+type="(start|stop)"(?:\s+number="(\d+)")?[^>]*\/>/g,
  )) {
    tags.push({
      type: match[1] as "start" | "stop",
      number: match[2] ?? "1",
    });
  }
  return tags;
}

/*
 * The validator pairs a slur start with a later stop (same part, staff,
 * voice, number). A deleted endpoint whose partner survives leaves an
 * unmatched slur, which the command validation rejects — so the delete
 * refuses up front with a plain reason.
 */
function slurPartnerSurvives(
  target: DocumentItemLocation,
  tag: SlurTag,
  deletedIds: Set<string>,
): boolean {
  const partnerType = tag.type === "start" ? "stop" : "start";
  const lane: DocumentItemLocation[] = [];
  for (const other of session.index.itemsById.values()) {
    if (
      other.idParts.partId === target.idParts.partId &&
      other.idParts.staff === target.idParts.staff &&
      other.idParts.voice === target.idParts.voice
    ) {
      lane.push(other);
    }
  }
  const targetIndex = lane.findIndex((item) => item.id === target.id);
  if (targetIndex < 0) return false;

  const candidates =
    tag.type === "start"
      ? lane.slice(targetIndex + 1)
      : lane.slice(0, targetIndex);
  return candidates.some(
    (item) =>
      !deletedIds.has(item.id) &&
      item.item.kind === "note" &&
      slurTags(item.item.rawXml).some(
        (candidate) =>
          candidate.type === partnerType &&
          candidate.number === tag.number,
      ),
  );
}

/*
 * Keypad Delete: replace the selected event with an equal-duration rest.
 * A chord needs the D14 pattern — the head becomes a rest and each
 * member is removed — so the whole chord goes in one transaction.
 */
async function applyDeleteSelection(): Promise<void> {
  const selection = currentSelection;
  if (
    !selection ||
    (selection.type !== "note" &&
      selection.type !== "chord" &&
      selection.type !== "rest")
  ) {
    log("지우기: 먼저 지울 음표나 쉼표를 선택하세요.");
    return;
  }

  const location = session.findItem(selection.target);
  if (!location) {
    log("지우기: 선택된 항목이 현재 문서에 없음");
    return;
  }

  if (location.item.kind === "note" && location.item.rest) {
    log("지우기: 쉼표는 지울 수 없습니다. 음표를 입력해 바꾸세요.");
    return;
  }

  const state = inputState ?? createInputStateFromSelection();
  if (!state) {
    log("지우기: 입력 커서를 만들 수 없습니다.");
    return;
  }

  // The chord at a slot is the duration-bearing notes there. The
  // selection target is the first item at the onset, which can be a
  // grace note (present-b1-2 m1: the grace A3 precedes the main A3
  // chord, and the grace A3 carries a slur start whose stop is on the
  // grace C4). Grace notes at the same onset are a separate ornament:
  // they stay, so the head is the first non-grace note at the slot.
  // A slot with only grace notes falls back to the target itself.
  const slotItems = Array.from(
    session.index.itemsById.values(),
  ).filter(
    (other) =>
      other.idParts.partId === location.idParts.partId &&
      other.idParts.measureNumber === location.idParts.measureNumber &&
      other.idParts.staff === location.idParts.staff &&
      other.idParts.voice === location.idParts.voice &&
      other.idParts.onset === location.idParts.onset &&
      other.item.kind === "note",
  );

  let headLocation = location;
  if (selection.type === "chord") {
    const nonGraceHead = slotItems.find(
      (other) =>
        !other.item.rest &&
        other.item.grace !== true &&
        other.item.chord !== true,
    );
    if (nonGraceHead) headLocation = nonGraceHead;
  }

  // Grace notes carry no duration, so they are removed outright;
  // a duration-bearing event becomes an equal-duration rest.
  const isGrace =
    headLocation.item.kind === "note" &&
    headLocation.item.grace === true;
  const headEnvelope = deleteEventEnvelope(
    session.revision,
    state,
    headLocation,
    !isGrace,
    0,
  );

  // Chord members share the head's slot and grace-ness. A
  // duration-bearing chord keeps the D14 order — the head becomes a
  // rest first, then the members go. A grace chord has no rest to hold
  // the slot, so the members go first and the head last; head-first
  // would leave a member without a head and the transaction fails at
  // command 0. Members go out in descending ordinal order: removing
  // an earlier member shifts the ordinals of the later ones and their
  // pre-built envelope ids stop resolving.
  const memberEnvelopes: EditorCommandEnvelope[] = [];
  const memberLocations: DocumentItemLocation[] = [];
  if (selection.type === "chord") {
    const members: Array<{
      location: DocumentItemLocation;
      ordinal: number;
    }> = [];
    for (const other of slotItems) {
      if (other.id === headLocation.id) continue;
      if (
        other.item.chord &&
        (other.item.grace === true) === isGrace
      ) {
        members.push({
          location: other,
          ordinal: Number(other.id.split(":").pop() ?? 0),
        });
      }
    }
    members.sort((a, b) => b.ordinal - a.ordinal);
    let sequence = 1;
    for (const member of members) {
      memberLocations.push(member.location);
      memberEnvelopes.push(
        deleteEventEnvelope(
          session.revision,
          state,
          member.location,
          false,
          sequence,
        ),
      );
      sequence += 1;
    }
  }

  // A slur endpoint cannot go alone: deleting the main A3 below would
  // orphan the slur start on the grace A3 (present-b1-2 m1), and the
  // command is rejected for the invalid score it leaves behind. Refuse
  // with a plain reason instead of the generic validation failure.
  const deletedIds = new Set([
    headLocation.id,
    ...memberLocations.map((member) => member.id),
  ]);
  const deletedTargets = [headLocation, ...memberLocations];
  for (const target of deletedTargets) {
    if (target.item.kind !== "note") continue;
    for (const tag of slurTags(target.item.rawXml)) {
      if (slurPartnerSurvives(target, tag, deletedIds)) {
        log("지우기: 이 음표는 이음줄(슬러)로 연결돼 있어 지울 수 없습니다.");
        return;
      }
    }
  }

  const envelopes = isGrace
    ? [...memberEnvelopes, headEnvelope]
    : [headEnvelope, ...memberEnvelopes];

  const result =
    envelopes.length === 1
      ? session.applyCommand(envelopes[0])
      : session.applyTransaction({
          id: `delete-chord:${headEnvelope.id}`,
          baseRevision: session.revision,
          commands: envelopes,
          metadata: { source: "user", label: "Delete chord" },
        } satisfies Transaction);

  if (!result.ok) {
    log(`지우기 실패 [${result.error.code}]: ${result.error.message}`);
    showNotice(
      noticeTextForError(result.error.code, result.error.message),
    );
    return;
  }

  setSelection(null);
  inputState = null;

  try {
    await renderSession("지우기");
  } catch (error) {
    log(`지우기 후 렌더 오류: ${error}`);
    return;
  }

  osmdHost.focus();
}

function createShellIfReady(): void {
  const ribbon = document.getElementById("shell-ribbon");
  const keypad = document.getElementById("shell-keypad");
  const inspector = document.getElementById("shell-inspector");
  const statusBar = document.getElementById("shell-status");

  if (!ribbon || !keypad || !inspector || !statusBar) {
    log("셸 마운트 지점을 찾지 못함 — 셸 없이 계속합니다.");
    return;
  }

  shellHandle = createShell(
    { ribbon, keypad, inspector, statusBar },
    {
      onAction: handleShellAction,
      onKeypad: handleShellKeypad,
      onInspectorEdit: (command, value) => {
        void handleInspectorEdit(command, value);
      },
      onTabChange: (tabId) => {
        shellState = { ...shellState, activeTab: tabId };
        syncShell();
        osmdHost.focus();
      },
      onPanelToggle: (panel, visible) => {
        // Phase A: the keypad and inspector live in the right side
        // sheet (input / properties tabs), not in floating panels.
        // Hiding a tab hides the whole sheet when that tab is active.
        if (panel === "keypad" || panel === "inspector") {
          const tab: RightSheetTab =
            panel === "keypad" ? "input" : "properties";
          if (visible) showSideSheetTab(tab);
          else if (sideSheetTab === tab) hideSideSheet();
          osmdHost.focus();
          return;
        }
        shellState = {
          ...shellState,
          panels: {
            ...shellState.panels,
            keypadVisible:
              panel === "keypad"
                ? visible
                : shellState.panels.keypadVisible,
            inspectorVisible:
              panel === "inspector"
                ? visible
                : shellState.panels.inspectorVisible,
          },
        };
        syncShell();
        osmdHost.focus();
      },
    },
  );
  syncShell();
  log("셸 마운트 완료: 리본·키패드·인스펙터·상태 표시줄");
}

/*
 * Phase A Workspace shell: top bar + menu bar + pill toolbar + left
 * rail (navigator) + right side sheet (keypad / inspector / copilot)
 * + bottom status bar. The old ribbon and status mounts stay in the
 * DOM (hidden) so shell.ts keeps working unchanged; the menu bar and
 * pill toolbar drive the same actions through dispatchMenuAction.
 * Floating panels remain only for YouTube, timeline and keyboard
 * (compat mode); the sheet and rail own the rest.
 */
type FloatingPanelId = "youtube" | "timeline" | "keyboard";

let floatingPanels: Partial<Record<FloatingPanelId, FloatingPanelHandle>> =
  {};

let navigatorPanelHandle: NavigatorPanelHandle | null = null;
let timelinePanelHandle: TimelinePanelHandle | null = null;
let keyboardPanelHandle: KeyboardPanelHandle | null = null;

let workspaceLayout: LayoutState = createDefaultLayoutState();
let sideSheetTab: RightSheetTab = "properties";
let topBarHandle: TopBarHandle | null = null;
let menuBarHandle: MenuBarHandle | null = null;
let pillToolbarHandle: PillToolbarHandle | null = null;
let sideSheetHandle: SideSheetHandle | null = null;
let statusBarHandle: StatusBarHandle | null = null;
let scoreSetupDialogHandle: ScoreSetupDialogHandle | null = null;
let instrumentsDialogHandle: InstrumentsDialogHandle | null = null;
let instrumentsDialogMode: "add" | "change" = "add";
let changeInstrumentPartId: string | null = null;
let notationDialogHandle: NotationDialogHandle | null = null;
let notationDialogTarget: { partId: string; measureNumber: string } | null =
  null;
let noteDialogHandle: NoteDialogHandle | null = null;
let noteDialogTarget: { partId: string; measureNumber: string } | null = null;
let noteDialogEventId: string | null = null;
let lineDialogHandle: LineDialogHandle | null = null;
let lineDialogTarget: { partId: string; measureNumber: string } | null = null;
let lineDialogRange: { startEventId: string; endEventId: string } | null =
  null;
let articulationDialogHandle: ArticulationDialogHandle | null = null;
let articulationDialogEventId: string | null = null;
let textDialogHandle: TextDialogHandle | null = null;
let textDialogEventId: string | null = null;
let textDialogMeasure: { partId: string; measureNumber: string } | null = null;
let scoreInfoDialogHandle: ScoreInfoDialogHandle | null = null;
let keyboardShortcutsDialogHandle: KeyboardShortcutsDialogHandle | null =
  null;
let scoreInfoDialogMeasure: { partId: string; measureNumber: string } | null =
  null;
let panelToggles: Record<string, boolean> = {};

const STATUS_LABELS: Record<string, string> = {
  selection: "선택",
  caret: "입력",
  duration: "길이",
  revision: "수정",
  validation: "검증",
  zoom: "확대/축소",
  "pwa-version": "버전",
};

function saveWorkspaceLayout(): void {
  try {
    saveLayoutState(localStorage, workspaceLayout);
  } catch {
    // Layout persistence is best-effort.
  }
}

function syncWorkspaceChrome(): void {
  document.body.classList.toggle(
    "ws-rail-closed",
    !workspaceLayout.leftRailOpen,
  );
  document.body.classList.toggle(
    "ws-sheet-closed",
    !workspaceLayout.rightSheetOpen,
  );
  panelToggles = {
    "toggle-keypad":
      workspaceLayout.rightSheetOpen && sideSheetTab === "input",
    "toggle-inspector":
      workspaceLayout.rightSheetOpen && sideSheetTab === "properties",
    "toggle-copilot":
      workspaceLayout.rightSheetOpen && sideSheetTab === "copilot",
    "toggle-youtube": floatingPanels.youtube?.isVisible() ?? true,
    "toggle-navigator": workspaceLayout.leftRailOpen,
    "toggle-timeline": floatingPanels.timeline?.isVisible() ?? true,
    "toggle-keyboard": floatingPanels.keyboard?.isVisible() ?? true,
  };
  pillToolbarHandle?.setToggles(panelToggles);
}

function showSideSheetTab(tab: RightSheetTab): void {
  sideSheetTab = tab;
  workspaceLayout = setRightSheetTab(workspaceLayout, tab);
  workspaceLayout = { ...workspaceLayout, rightSheetOpen: true };
  sideSheetHandle?.setTab(tab);
  sideSheetHandle?.setOpen(true);
  syncWorkspaceChrome();
  saveWorkspaceLayout();
}

function hideSideSheet(): void {
  workspaceLayout = { ...workspaceLayout, rightSheetOpen: false };
  sideSheetHandle?.setOpen(false);
  syncWorkspaceChrome();
  saveWorkspaceLayout();
}

function toggleLeftRail(): void {
  workspaceLayout = toggleLeftRailState(workspaceLayout);
  syncWorkspaceChrome();
  saveWorkspaceLayout();
  osmdHost.focus();
}

function applyScoreOnly(): void {
  const anyVisible =
    workspaceLayout.leftRailOpen ||
    workspaceLayout.rightSheetOpen ||
    Object.values(floatingPanels).some((panel) => panel?.isVisible());
  workspaceLayout = {
    ...workspaceLayout,
    leftRailOpen: !anyVisible,
    rightSheetOpen: !anyVisible,
  };
  if (anyVisible) {
    sideSheetHandle?.setOpen(false);
    for (const panel of Object.values(floatingPanels)) panel?.hide();
  } else {
    sideSheetHandle?.setOpen(true);
  }
  syncWorkspaceChrome();
  saveWorkspaceLayout();
  osmdHost.focus();
}

function dispatchMenuAction(action: MenuAction): void {
  switch (action) {
    case "openFile":
      void handleFileOpen();
      return;
    case "saveFile":
      void handleFileSave();
      return;
    case "saveFileAs":
      void handleFileSaveAs();
      return;
    case "newFile":
      void handleFileNew();
      return;
    case "openRecent": {
      const first = document
        .getElementById("file-recent-list")
        ?.querySelector("button");
      if (first instanceof HTMLButtonElement) first.focus();
      else log("최근 파일이 없습니다.");
      return;
    }
    case "exportMidi":
      handleExportMidi();
      return;
    case "exportPng":
      void handleExportPng();
      return;
    case "exportPdf":
      handlePrint();
      return;
    case "exportSvg":
      handleExportSvg();
      return;
    case "exportMusicXml":
      void handleFileSaveAs();
      return;
    case "togglePanel:keypad":
      showSideSheetTab("input");
      return;
    case "togglePanel:inspector":
      showSideSheetTab("properties");
      return;
    case "togglePanel:copilot":
      showSideSheetTab("copilot");
      return;
    case "togglePanel:youtube":
      floatingPanels.youtube?.toggle();
      return;
    case "togglePanel:navigator":
      toggleLeftRail();
      return;
    case "togglePanel:timeline":
      floatingPanels.timeline?.toggle();
      return;
    case "togglePanel:keyboard":
      floatingPanels.keyboard?.toggle();
      return;
    case "scoreOnly":
      applyScoreOnly();
      return;
    case "showAllPanels": {
      workspaceLayout = {
        ...workspaceLayout,
        leftRailOpen: true,
        rightSheetOpen: true,
      };
      sideSheetHandle?.setOpen(true);
      for (const panel of Object.values(floatingPanels)) panel?.show();
      syncWorkspaceChrome();
      saveWorkspaceLayout();
      return;
    }
    case "addPart":
      openAddPartDialog();
      return;
    case "removePart":
      void removeSelectedPart();
      return;
    case "movePartUp":
      void moveSelectedPart(-1);
      return;
    case "movePartDown":
      void moveSelectedPart(1);
      return;
    case "changeInstrument":
      openChangeInstrumentDialog();
      return;
    case "splitMeasure":
      void splitSelectedMeasure();
      return;
    case "mergeMeasures":
      void mergeSelectedMeasure();
      return;
    case "togglePickup":
      void togglePickup();
      return;
    case "setClef":
      openNotationDialog("clef");
      return;
    case "setKeySignature":
      openNotationDialog("key");
      return;
    case "setTimeSignature":
      openNotationDialog("time");
      return;
    case "setBarline":
      openNotationDialog("barline");
      return;
    case "addTie":
      void applyTieToSelection("add");
      return;
    case "removeTie":
      void applyTieToSelection("remove");
      return;
    case "addGraceNote":
      openNoteDialog("grace");
      return;
    case "removeGraceNote":
      void applyRemoveGraceNoteToSelection();
      return;
    case "swapVoices":
      openNoteDialog("swap-voices");
      return;
    case "transposePart":
      openNoteDialog("transpose");
      return;
    case "addSlur":
      void applySlurToSelection("add");
      return;
    case "removeSlur":
      void applySlurToSelection("remove");
      return;
    case "addHairpin":
      openLineDialog("hairpin");
      return;
    case "removeHairpin":
      void applyRemoveHairpinToSelection();
      return;
    case "addEnding":
      openLineDialog("ending");
      return;
    case "removeEnding":
      void applyRemoveEndingToSelection();
      return;
    case "addRepeat":
      openLineDialog("repeat");
      return;
    case "removeRepeat":
      openLineDialog("repeat");
      return;
    case "addArticulation":
      openArticulationDialog("articulation");
      return;
    case "removeArticulation":
      openArticulationDialog("articulation");
      return;
    case "setTremolo":
      openArticulationDialog("tremolo");
      return;
    case "removeTremolo":
      openArticulationDialog("tremolo");
      return;
    case "setNotehead":
      openArticulationDialog("notehead");
      return;
    case "removeNotehead":
      openArticulationDialog("notehead");
      return;
    case "addLyric":
      openTextDialog("lyric");
      return;
    case "removeLyric":
      openTextDialog("lyric");
      return;
    case "addChordSymbol":
      openTextDialog("chord");
      return;
    case "removeChordSymbol":
      openTextDialog("chord");
      return;
    case "addRehearsalMark":
      openTextDialog("rehearsal");
      return;
    case "removeRehearsalMark":
      openTextDialog("rehearsal");
      return;
    case "addText":
      openTextDialog("text");
      return;
    case "removeText":
      openTextDialog("text");
      return;
    case "scoreInfo":
      openScoreInfoDialog("score-info");
      return;
    case "setMeasureNumber":
      openScoreInfoDialog("measure-number");
      return;
    case "renumberMeasures":
      openScoreInfoDialog("measure-number");
      return;
    case "noop":
    case "exportAudio":
    case "versionHistory":
    case "commandSearch":
    case "about":
      log(`아직 준비되지 않았습니다: ${action}`);
      return;
    case "keyboardShortcuts":
      if (!keyboardShortcutsDialogHandle) {
        log("키보드 단축키 대화상자를 열 수 없습니다.");
        return;
      }
      keyboardShortcutsDialogHandle.open();
      return;
    default:
      dispatchShellAction(action);
      return;
  }
}

function createWorkspaceShellIfReady(): void {
  const topBar = document.getElementById("top-bar");
  const menuBar = document.getElementById("menu-bar");
  const pillToolbar = document.getElementById("pill-toolbar");
  const rightSheet = document.getElementById("right-sheet");
  const statusBar = document.getElementById("status-bar");
  if (!topBar || !menuBar || !pillToolbar || !rightSheet || !statusBar) {
    log("워크스페이스 셸 마운트 지점을 찾지 못함 — 기존 셸로 계속합니다.");
    return;
  }

  if (!document.getElementById("ws-theme-vars")) {
    const style = document.createElement("style");
    style.id = "ws-theme-vars";
    style.textContent = themeCssVariables();
    document.head.append(style);
  }

  try {
    workspaceLayout = loadLayoutState(localStorage);
  } catch {
    workspaceLayout = createDefaultLayoutState();
  }
  sideSheetTab = workspaceLayout.rightSheetTab;

  topBarHandle = createTopBar(topBar, {
    onNewFile: () => {
      void handleFileNew();
    },
    onVersionHistory: () => {
      log("버전 기록은 아직 준비되지 않았습니다.");
    },
    onComments: () => {
      log("댓글은 아직 준비되지 않았습니다.");
    },
    onShare: () => {
      log("공유는 아직 준비되지 않았습니다.");
    },
  });
  menuBarHandle = createMenuBar(menuBar, {
    onAction: (action) => {
      dispatchMenuAction(action);
      osmdHost.focus();
    },
  });
  pillToolbarHandle = createPillToolbar(pillToolbar, {
    onAction: (action) => {
      dispatchMenuAction(action);
      osmdHost.focus();
    },
  });
  sideSheetHandle = createSideSheet(rightSheet, {
    onTabChange: (tab) => {
      sideSheetTab = tab;
      workspaceLayout = setRightSheetTab(workspaceLayout, tab);
      syncWorkspaceChrome();
      saveWorkspaceLayout();
    },
    onClose: () => {
      hideSideSheet();
    },
  });
  sideSheetHandle.setTab(sideSheetTab);
  sideSheetHandle.setWidth(workspaceLayout.rightSheetWidth);
  statusBarHandle = createStatusBar(statusBar, {
    onZoomIn: () => {
      void applyZoom(1);
    },
    onZoomOut: () => {
      void applyZoom(-1);
    },
    onZoomSet: (value) => {
      void applyZoomTo(value);
    },
    onViewChange: () => {
      // Page view is the only view for now.
    },
  });

  syncWorkspaceChrome();
  syncFileUI();
  log("워크스페이스 셸 마운트 완료: 상단바·메뉴바·알약 도구 모음·사이드 시트·상태 표시줄");
}

/*
 * Navigator + timeline data: one summary per measure number, from the
 * live hit-test index. Width is the widest graphical measure for that
 * number (staves share a left edge); note count is the hit-test item
 * count, used only as a density hint in the minimap.
 */
function measureSummaries(): NavigatorMeasure[] {
  if (!canvasIndex) return [];

  const byNumber = new Map<
    string,
    { width: number; noteCount: number }
  >();
  for (const measure of canvasIndex.measures) {
    const entry = byNumber.get(measure.measureNumber) ?? {
      width: 0,
      noteCount: 0,
    };
    entry.width = Math.max(
      entry.width,
      measure.rect.right - measure.rect.left,
    );
    byNumber.set(measure.measureNumber, entry);
  }
  for (const item of canvasIndex.items) {
    const entry = byNumber.get(item.measureNumber);
    if (entry) entry.noteCount += 1;
  }

  return [...byNumber.entries()]
    .map(([measureNumber, entry]) => ({ measureNumber, ...entry }))
    .sort(
      (left, right) =>
        Number(left.measureNumber) - Number(right.measureNumber) ||
        (left.measureNumber < right.measureNumber ? -1 : 1),
    );
}

function selectedMeasureNumber(): string | null {
  const selection = currentSelection;
  if (!selection) return null;
  if (selection.type === "measure") return selection.measureNumber;
  if (selection.type === "range") return selection.startMeasureNumber;
  if (
    selection.type === "note" ||
    selection.type === "chord" ||
    selection.type === "rest"
  ) {
    return session.findItem(selection.target)?.idParts.measureNumber ?? null;
  }
  return null;
}

function selectedPartId(): string | null {
  const selection = currentSelection;
  if (!selection) return null;
  if (selection.type === "measure" || selection.type === "range") {
    return selection.partId;
  }
  if (
    selection.type === "note" ||
    selection.type === "chord" ||
    selection.type === "rest"
  ) {
    return session.findItem(selection.target)?.idParts.partId ?? null;
  }
  return null;
}

/** divisions/fifths/beats/beatType of the score, read from part 1 measure 1 attributes. */
function currentScoreAttributes(): {
  divisions: number;
  fifths: number;
  beats: number;
  beatType: number;
} {
  const fallback = { divisions: 24, fifths: 0, beats: 4, beatType: 4 };
  const first = session.score.parts[0]?.measures[0];
  if (!first) return fallback;
  const raw = first.items.find((item) => item.kind === "raw");
  if (!raw || raw.kind !== "raw") return fallback;
  const read = (tag: string): number | undefined => {
    const match = raw.xml.match(new RegExp(`<${tag}>(-?\\d+)</${tag}>`));
    if (!match) return undefined;
    const value = Number(match[1]);
    return Number.isInteger(value) ? value : undefined;
  };
  return {
    divisions: read("divisions") ?? fallback.divisions,
    fifths: read("fifths") ?? fallback.fifths,
    beats: read("beats") ?? fallback.beats,
    beatType: read("beat-type") ?? fallback.beatType,
  };
}

function fullMeasureDuration(): number {
  const attrs = currentScoreAttributes();
  return attrs.divisions * attrs.beats * (4 / attrs.beatType);
}

async function applyEditorCommand(
  command: PublicCommand,
  label: string,
): Promise<void> {
  const envelope: EditorCommandEnvelope = {
    id: `structure:${command.type}:${session.revision}`,
    baseRevision: session.revision,
    command,
  };
  const result = session.applyCommand(envelope);
  if (!result.ok) {
    log(
      `${label} 실패 [${result.error.code}]: ${result.error.message}`,
    );
    showNotice(
      noticeTextForError(result.error.code, result.error.message),
    );
    return;
  }
  try {
    await renderSession(label);
  } catch (error) {
    log(`${label} 후 렌더 오류: ${error}`);
  }
}

function openAddPartDialog(): void {
  if (!instrumentsDialogHandle) {
    log("악기 대화상자를 열 수 없습니다.");
    return;
  }
  instrumentsDialogMode = "add";
  instrumentsDialogHandle.open([]);
}

async function addPartsFromDialog(parts: SetupPart[]): Promise<void> {
  const attrs = currentScoreAttributes();
  const measures = session.score.parts[0]?.measures.length ?? 4;
  for (const part of parts) {
    const command: AddPartCommand = {
      type: "AddPart",
      target: { type: "score" },
      parameters: {
        instrumentId: part.instrumentId,
        partName: part.partNameKo,
        measures,
        restDuration: fullMeasureDuration(),
        divisions: attrs.divisions,
        fifths: attrs.fifths,
        beats: attrs.beats,
        beatType: attrs.beatType,
      },
      preconditions: {},
      metadata: { source: "user", label: "Add part" },
    };
    await applyEditorCommand(command, "악기 추가");
  }
  osmdHost.focus();
}

function openChangeInstrumentDialog(): void {
  const partId = selectedPartId() ?? session.score.parts[0]?.id;
  if (!partId) {
    log("악보에 파트가 없습니다.");
    return;
  }
  const part = session.score.parts.find(
    (candidate) => candidate.id === partId,
  );
  if (!part) {
    log("선택한 파트를 찾을 수 없습니다.");
    return;
  }
  if (!instrumentsDialogHandle) {
    log("악기 대화상자를 열 수 없습니다.");
    return;
  }
  const entry =
    INSTRUMENT_CATALOG.find((candidate) => candidate.nameKo === part.name) ??
    findInstrument("flute");
  instrumentsDialogMode = "change";
  changeInstrumentPartId = part.id;
  instrumentsDialogHandle.open([
    {
      instrumentId: entry?.id ?? "flute",
      partNameKo: part.name,
    },
  ]);
}

async function removeSelectedPart(): Promise<void> {
  const partId = selectedPartId() ?? session.score.parts[0]?.id;
  if (!partId) {
    log("악보에 파트가 없습니다.");
    return;
  }
  if (session.score.parts.length <= 1) {
    log("마지막 파트는 삭제할 수 없습니다.");
    return;
  }
  const command: RemovePartCommand = {
    type: "RemovePart",
    target: { type: "part", partId },
    parameters: { partId },
    preconditions: {},
    metadata: { source: "user", label: "Remove part" },
  };
  await applyEditorCommand(command, "파트 삭제");
}

async function moveSelectedPart(delta: 1 | -1): Promise<void> {
  const partId = selectedPartId() ?? session.score.parts[0]?.id;
  if (!partId) {
    log("악보에 파트가 없습니다.");
    return;
  }
  const index = session.score.parts.findIndex(
    (part) => part.id === partId,
  );
  const toIndex = index + delta;
  if (index < 0 || toIndex < 0 || toIndex >= session.score.parts.length) {
    log("더 이상 옮길 수 없습니다.");
    return;
  }
  const command: ReorderPartCommand = {
    type: "ReorderPart",
    target: { type: "part", partId },
    parameters: { partId, toIndex },
    preconditions: {},
    metadata: { source: "user", label: "Move part" },
  };
  await applyEditorCommand(command, "파트 순서 변경");
}

function splitOnset(): number | null {
  const partId = selectedPartId();
  const measureNumber = selectedMeasureNumber();
  if (!partId || !measureNumber) return null;
  if (
    inputState &&
    inputState.caret.partId === partId &&
    inputState.caret.measureNumber === measureNumber
  ) {
    return inputState.caret.onset;
  }
  if (
    currentSelection &&
    (currentSelection.type === "note" ||
      currentSelection.type === "chord" ||
      currentSelection.type === "rest")
  ) {
    return (
      session.findItem(currentSelection.target)?.idParts.onset ?? null
    );
  }
  return null;
}

async function splitSelectedMeasure(): Promise<void> {
  const partId = selectedPartId();
  const measureNumber = selectedMeasureNumber();
  if (!partId || !measureNumber) {
    log("마디를 먼저 선택하세요.");
    return;
  }
  const onset = splitOnset();
  if (onset === null) {
    log("나눌 위치를 정하세요. 음표를 고르거나 화살표 키로 캐럿을 옮기세요.");
    return;
  }
  const command: SplitMeasureCommand = {
    type: "SplitMeasure",
    target: { type: "measure", partId, measureNumber },
    parameters: { partId, measureNumber, atOnset: onset },
    preconditions: {},
    metadata: { source: "user", label: "Split measure" },
  };
  await applyEditorCommand(command, "마디 나누기");
}

async function mergeSelectedMeasure(): Promise<void> {
  const partId = selectedPartId();
  const measureNumber = selectedMeasureNumber();
  if (!partId || !measureNumber) {
    log("마디를 먼저 선택하세요.");
    return;
  }
  const command: MergeMeasuresCommand = {
    type: "MergeMeasures",
    target: { type: "measure", partId, measureNumber },
    parameters: { partId, measureNumber },
    preconditions: {},
    metadata: { source: "user", label: "Merge measures" },
  };
  await applyEditorCommand(command, "마디 합치기");
}

async function togglePickup(): Promise<void> {
  const part = session.score.parts.find(
    (candidate) => candidate.id === selectedPartId(),
  );
  if (!part || part.measures.length === 0) {
    log("마디를 먼저 선택하세요.");
    return;
  }
  const first = part.measures[0];
  const command: SetPickupCommand = {
    type: "SetPickup",
    target: { type: "measure", partId: part.id, measureNumber: first.number },
    parameters: {
      partId: part.id,
      measureNumber: first.number,
      pickup: first.implicit !== true,
    },
    preconditions: {},
    metadata: { source: "user", label: "Toggle pickup" },
  };
  await applyEditorCommand(command, "못갖춘마디 변경");
}

/** Current right barline style of a measure, or null when there is none. */
function currentRightBarStyle(
  partId: string,
  measureNumber: string,
): BarStyle | null {
  const part = session.score.parts.find(
    (candidate) => candidate.id === partId,
  );
  const measure = part?.measures.find(
    (candidate) => candidate.number === measureNumber,
  );
  if (!measure) return null;
  for (const item of measure.items) {
    if (item.kind !== "raw") continue;
    const match = item.xml.match(
      /<barline location="right"><bar-style>([^<]+)<\/bar-style>/,
    );
    if (match) return match[1] as BarStyle;
  }
  return null;
}

function selectedEventId(): string | null {
  const selection = currentSelection;
  if (!selection) return null;
  if (
    selection.type === "note" ||
    selection.type === "chord" ||
    selection.type === "rest"
  ) {
    return selection.target;
  }
  return null;
}

async function applyTieToSelection(kind: "add" | "remove"): Promise<void> {
  const eventId = selectedEventId();
  if (!eventId) {
    log("음표를 먼저 선택하세요.");
    return;
  }
  if (kind === "add") {
    const command: AddTieCommand = {
      type: "AddTie",
      target: { type: "event", eventId },
      parameters: { eventId },
      preconditions: {},
      metadata: { source: "user", label: "Add tie" },
    };
    await applyEditorCommand(command, "이음표 추가");
    return;
  }
  const command: RemoveTieCommand = {
    type: "RemoveTie",
    target: { type: "event", eventId },
    parameters: { eventId },
    preconditions: {},
    metadata: { source: "user", label: "Remove tie" },
  };
  await applyEditorCommand(command, "이음표 제거");
}

async function applyRemoveGraceNoteToSelection(): Promise<void> {
  const eventId = selectedEventId();
  if (!eventId) {
    log("꾸밈음을 먼저 선택하세요.");
    return;
  }
  const command: RemoveGraceNoteCommand = {
    type: "RemoveGraceNote",
    target: { type: "event", eventId },
    parameters: { eventId },
    preconditions: {},
    metadata: { source: "user", label: "Remove grace note" },
  };
  await applyEditorCommand(command, "꾸밈음 제거");
}

function openNoteDialog(mode: NoteDialogMode): void {
  if (!noteDialogHandle) {
    log("음표 대화상자를 열 수 없습니다.");
    return;
  }
  const partId = selectedPartId();
  const measureNumber = selectedMeasureNumber();
  if (!partId || !measureNumber) {
    log("마디를 먼저 선택하세요.");
    return;
  }
  if (mode === "grace") {
    const eventId = selectedEventId();
    if (!eventId) {
      log("음표를 먼저 선택하세요.");
      return;
    }
    noteDialogEventId = eventId;
  } else {
    noteDialogEventId = null;
  }
  noteDialogTarget = { partId, measureNumber };
  noteDialogHandle.open(mode, { fifths: currentScoreAttributes().fifths });
}

async function applyNoteDialogResult(
  result: NoteDialogResult,
): Promise<void> {
  if (result.mode === "grace") {
    const eventId = noteDialogEventId;
    if (!eventId) {
      log("꾸밈음 대화상자의 대상 음표가 없습니다.");
      return;
    }
    const command: AddGraceNoteCommand = {
      type: "AddGraceNote",
      target: { type: "event", eventId },
      parameters: {
        eventId,
        step: result.step,
        alter: result.alter,
        octave: result.octave,
        type: result.type,
      },
      preconditions: {},
      metadata: { source: "user", label: "Add grace note" },
    };
    await applyEditorCommand(command, "꾸밈음 추가");
    return;
  }
  const target = noteDialogTarget;
  if (!target) {
    log("음표 대화상자의 대상 마디가 없습니다.");
    return;
  }
  if (result.mode === "swap-voices") {
    const command: SwapVoicesCommand = {
      type: "SwapVoices",
      target: { type: "measure", partId: target.partId, measureNumber: target.measureNumber },
      parameters: {
        partId: target.partId,
        measureNumber: target.measureNumber,
        voiceA: result.voiceA,
        voiceB: result.voiceB,
      },
      preconditions: {},
      metadata: { source: "user", label: "Swap voices" },
    };
    await applyEditorCommand(command, "보이스 바꾸기");
    return;
  }
  const command: TransposePartCommand = {
    type: "TransposePart",
    target: { type: "part", partId: target.partId },
    parameters: {
      partId: target.partId,
      semitones: result.semitones,
      fifths: result.fifths,
    },
    preconditions: {},
    metadata: { source: "user", label: "Transpose part" },
  };
  await applyEditorCommand(command, "조옮김");
}

/**
 * Resolves the current range or measure selection to the first and last
 * pitched notes in it (same staff and voice), for slurs and hairpins.
 * A drag selection carries staff and voice; a measure selection uses
 * staff 1, voice 1. Returns null when fewer than two notes qualify.
 */
function rangeNoteEventIds(): {
  startEventId: string;
  endEventId: string;
} | null {
  const selection = currentSelection;
  if (!selection) return null;
  let partId: string;
  let startMeasureNumber: string;
  let endMeasureNumber: string;
  let staff: number;
  let voice: number;
  if (selection.type === "range") {
    partId = selection.partId;
    startMeasureNumber = selection.startMeasureNumber;
    endMeasureNumber = selection.endMeasureNumber;
    staff = selection.staff;
    voice = selection.voice;
  } else if (selection.type === "measure") {
    partId = selection.partId;
    startMeasureNumber = selection.measureNumber;
    endMeasureNumber = selection.measureNumber;
    staff = 1;
    voice = 1;
  } else {
    return null;
  }
  const partIndex = session.score.parts.findIndex(
    (part) => part.id === partId,
  );
  if (partIndex < 0) return null;
  const measures = session.score.parts[partIndex].measures;
  const startIndex = measures.findIndex(
    (measure) => measure.number === startMeasureNumber,
  );
  const endIndex = measures.findIndex(
    (measure) => measure.number === endMeasureNumber,
  );
  if (startIndex < 0 || endIndex < 0) return null;
  const firstIndex = Math.min(startIndex, endIndex);
  const lastIndex = Math.max(startIndex, endIndex);
  const candidates: string[] = [];
  for (const eventId of listLineEventIds(session.score)) {
    const resolved = resolveLineEvent(session.score, eventId);
    if (!resolved) continue;
    if (resolved.partIndex !== partIndex) continue;
    if (
      resolved.measureIndex < firstIndex ||
      resolved.measureIndex > lastIndex
    ) {
      continue;
    }
    const item = resolved.item;
    if (
      item.rest ||
      item.grace ||
      item.step === undefined ||
      item.staff !== staff ||
      item.voice !== voice
    ) {
      continue;
    }
    candidates.push(eventId);
  }
  if (candidates.length < 2) return null;
  return {
    startEventId: candidates[0],
    endEventId: candidates[candidates.length - 1],
  };
}

async function applySlurToSelection(kind: "add" | "remove"): Promise<void> {
  const range = rangeNoteEventIds();
  if (!range) {
    log("슬러는 구간을 드래그로 선택한 뒤에 쓸 수 있습니다.");
    return;
  }
  if (kind === "add") {
    const command: AddSlurCommand = {
      type: "AddSlur",
      target: { type: "event", eventId: range.startEventId },
      parameters: {
        startEventId: range.startEventId,
        endEventId: range.endEventId,
      },
      preconditions: {},
      metadata: { source: "user", label: "Add slur" },
    };
    await applyEditorCommand(command, "슬러 추가");
    return;
  }
  const command: RemoveSlurCommand = {
    type: "RemoveSlur",
    target: { type: "event", eventId: range.startEventId },
    parameters: {
      startEventId: range.startEventId,
      endEventId: range.endEventId,
    },
    preconditions: {},
    metadata: { source: "user", label: "Remove slur" },
  };
  await applyEditorCommand(command, "슬러 제거");
}

async function applyRemoveHairpinToSelection(): Promise<void> {
  const range = rangeNoteEventIds();
  if (!range) {
    log("헤어핀은 구간을 드래그로 선택한 뒤에 쓸 수 있습니다.");
    return;
  }
  const command: RemoveHairpinCommand = {
    type: "RemoveHairpin",
    target: { type: "event", eventId: range.startEventId },
    parameters: {
      startEventId: range.startEventId,
      endEventId: range.endEventId,
    },
    preconditions: {},
    metadata: { source: "user", label: "Remove hairpin" },
  };
  await applyEditorCommand(command, "헤어핀 제거");
}

async function applyRemoveEndingToSelection(): Promise<void> {
  const partId = selectedPartId();
  const measureNumber = selectedMeasureNumber();
  if (!partId || !measureNumber) {
    log("마디를 먼저 선택하세요.");
    return;
  }
  const command: RemoveEndingCommand = {
    type: "RemoveEnding",
    target: { type: "measure", partId, measureNumber },
    parameters: { partId, measureNumber },
    preconditions: {},
    metadata: { source: "user", label: "Remove ending" },
  };
  await applyEditorCommand(command, "반복 엔딩 제거");
}

function openLineDialog(mode: LineDialogMode): void {
  if (!lineDialogHandle) {
    log("선 대화상자를 열 수 없습니다.");
    return;
  }
  if (mode === "hairpin") {
    const range = rangeNoteEventIds();
    if (!range) {
      log("헤어핀은 구간을 드래그로 선택한 뒤에 쓸 수 있습니다.");
      return;
    }
    lineDialogRange = range;
    lineDialogTarget = null;
  } else {
    const partId = selectedPartId();
    const measureNumber = selectedMeasureNumber();
    if (!partId || !measureNumber) {
      log("마디를 먼저 선택하세요.");
      return;
    }
    lineDialogTarget = { partId, measureNumber };
    lineDialogRange = null;
  }
  lineDialogHandle.open(mode);
}

async function applyLineDialogResult(
  result: LineDialogResult,
): Promise<void> {
  if (result.mode === "hairpin") {
    const range = lineDialogRange;
    if (!range) {
      log("헤어핀 대화상자의 대상 구간이 없습니다.");
      return;
    }
    const command: AddHairpinCommand = {
      type: "AddHairpin",
      target: { type: "event", eventId: range.startEventId },
      parameters: {
        startEventId: range.startEventId,
        endEventId: range.endEventId,
        kind: result.kind,
      },
      preconditions: {},
      metadata: { source: "user", label: "Add hairpin" },
    };
    await applyEditorCommand(command, "헤어핀 추가");
    return;
  }
  const target = lineDialogTarget;
  if (!target) {
    log("선 대화상자의 대상 마디가 없습니다.");
    return;
  }
  if (result.mode === "ending") {
    const command: AddEndingCommand = {
      type: "AddEnding",
      target: {
        type: "measure",
        partId: target.partId,
        measureNumber: target.measureNumber,
      },
      parameters: {
        partId: target.partId,
        measureNumber: target.measureNumber,
        number: result.number,
        type: result.type,
      },
      preconditions: {},
      metadata: { source: "user", label: "Add ending" },
    };
    await applyEditorCommand(command, "반복 엔딩 추가");
    return;
  }
  if (result.mode === "repeat") {
    const command: AddRepeatCommand = {
      type: "AddRepeat",
      target: {
        type: "measure",
        partId: target.partId,
        measureNumber: target.measureNumber,
      },
      parameters: {
        partId: target.partId,
        measureNumber: target.measureNumber,
        location: result.location,
        direction: result.direction,
        times: result.times,
      },
      preconditions: {},
      metadata: { source: "user", label: "Add repeat" },
    };
    await applyEditorCommand(command, "반복 마디선 추가");
    return;
  }
  const command: RemoveRepeatCommand = {
    type: "RemoveRepeat",
    target: {
      type: "measure",
      partId: target.partId,
      measureNumber: target.measureNumber,
    },
    parameters: {
      partId: target.partId,
      measureNumber: target.measureNumber,
      location: result.location,
    },
    preconditions: {},
    metadata: { source: "user", label: "Remove repeat" },
  };
  await applyEditorCommand(command, "반복 마디선 제거");
}

function openArticulationDialog(mode: ArticulationDialogMode): void {
  if (!articulationDialogHandle) {
    log("아티큘레이션 대화상자를 열 수 없습니다.");
    return;
  }
  const eventId = selectedEventId();
  if (!eventId) {
    log("음표를 먼저 선택하세요.");
    return;
  }
  articulationDialogEventId = eventId;
  articulationDialogHandle.open(mode);
}

async function applyArticulationDialogResult(
  result: ArticulationDialogResult,
): Promise<void> {
  const eventId = articulationDialogEventId;
  if (!eventId) {
    log("아티큘레이션 대화상자의 대상 음표가 없습니다.");
    return;
  }
  const target = { type: "event" as const, eventId };
  if (result.mode === "articulation") {
    const command: AddArticulationCommand = {
      type: "AddArticulation",
      target,
      parameters: { eventId, kind: result.kind },
      preconditions: {},
      metadata: { source: "user", label: "Add articulation" },
    };
    await applyEditorCommand(command, "아티큘레이션 추가");
    return;
  }
  if (result.mode === "articulation-remove") {
    const command: RemoveArticulationCommand = {
      type: "RemoveArticulation",
      target,
      parameters: { eventId, kind: result.kind },
      preconditions: {},
      metadata: { source: "user", label: "Remove articulation" },
    };
    await applyEditorCommand(command, "아티큘레이션 제거");
    return;
  }
  if (result.mode === "tremolo") {
    const command: SetTremoloCommand = {
      type: "SetTremolo",
      target,
      parameters: { eventId, marks: result.marks },
      preconditions: {},
      metadata: { source: "user", label: "Set tremolo" },
    };
    await applyEditorCommand(command, "트레몰로 추가");
    return;
  }
  if (result.mode === "tremolo-remove") {
    const command: RemoveTremoloCommand = {
      type: "RemoveTremolo",
      target,
      parameters: { eventId },
      preconditions: {},
      metadata: { source: "user", label: "Remove tremolo" },
    };
    await applyEditorCommand(command, "트레몰로 제거");
    return;
  }
  if (result.mode === "notehead") {
    const command: SetNoteheadCommand = {
      type: "SetNotehead",
      target,
      parameters: { eventId, notehead: result.notehead },
      preconditions: {},
      metadata: { source: "user", label: "Set notehead" },
    };
    await applyEditorCommand(command, "음표머리 변경");
    return;
  }
  const command: RemoveNoteheadCommand = {
    type: "RemoveNotehead",
    target,
    parameters: { eventId },
    preconditions: {},
    metadata: { source: "user", label: "Remove notehead" },
  };
  await applyEditorCommand(command, "음표머리 제거");
}

function openTextDialog(mode: TextDialogMode): void {
  if (!textDialogHandle) {
    log("텍스트 대화상자를 열 수 없습니다.");
    return;
  }
  if (mode === "lyric" || mode === "chord") {
    const eventId = selectedEventId();
    if (!eventId) {
      log("음표를 먼저 선택하세요.");
      return;
    }
    textDialogEventId = eventId;
    textDialogMeasure = null;
  } else {
    const partId = selectedPartId();
    const measureNumber = selectedMeasureNumber();
    if (!partId || !measureNumber) {
      log("마디를 먼저 선택하세요.");
      return;
    }
    textDialogMeasure = { partId, measureNumber };
    textDialogEventId = null;
  }
  textDialogHandle.open(mode);
}

async function applyTextDialogResult(
  result: TextDialogResult,
): Promise<void> {
  if (result.mode === "lyric" || result.mode === "lyric-remove") {
    const eventId = textDialogEventId;
    if (!eventId) {
      log("가사 대화상자의 대상 음표가 없습니다.");
      return;
    }
    const target = { type: "event" as const, eventId };
    if (result.mode === "lyric") {
      const command: AddLyricCommand = {
        type: "AddLyric",
        target,
        parameters: {
          eventId,
          text: result.text,
          syllabic: result.syllabic,
          number: result.number,
        },
        preconditions: {},
        metadata: { source: "user", label: "Add lyric" },
      };
      await applyEditorCommand(command, "가사 추가");
      return;
    }
    const command: RemoveLyricCommand = {
      type: "RemoveLyric",
      target,
      parameters: { eventId, number: result.number },
      preconditions: {},
      metadata: { source: "user", label: "Remove lyric" },
    };
    await applyEditorCommand(command, "가사 제거");
    return;
  }
  if (result.mode === "chord" || result.mode === "chord-remove") {
    const eventId = textDialogEventId;
    if (!eventId) {
      log("코드 기호 대화상자의 대상 음표가 없습니다.");
      return;
    }
    const target = { type: "event" as const, eventId };
    if (result.mode === "chord") {
      const command: AddChordSymbolCommand = {
        type: "AddChordSymbol",
        target,
        parameters: {
          eventId,
          rootStep: result.rootStep,
          rootAlter: result.rootAlter,
          kind: result.kind,
          kindText: result.kindText,
          bassStep: result.bassStep,
          bassAlter: result.bassAlter,
        },
        preconditions: {},
        metadata: { source: "user", label: "Add chord symbol" },
      };
      await applyEditorCommand(command, "코드 기호 추가");
      return;
    }
    const command: RemoveChordSymbolCommand = {
      type: "RemoveChordSymbol",
      target,
      parameters: { eventId },
      preconditions: {},
      metadata: { source: "user", label: "Remove chord symbol" },
    };
    await applyEditorCommand(command, "코드 기호 제거");
    return;
  }
  const measure = textDialogMeasure;
  if (!measure) {
    log("텍스트 대화상자의 대상 마디가 없습니다.");
    return;
  }
  const target = { type: "measure" as const, ...measure };
  if (result.mode === "rehearsal") {
    const command: AddRehearsalMarkCommand = {
      type: "AddRehearsalMark",
      target,
      parameters: { ...measure, text: result.text },
      preconditions: {},
      metadata: { source: "user", label: "Add rehearsal mark" },
    };
    await applyEditorCommand(command, "리허설 마크 추가");
    return;
  }
  if (result.mode === "rehearsal-remove") {
    const command: RemoveRehearsalMarkCommand = {
      type: "RemoveRehearsalMark",
      target,
      parameters: { ...measure },
      preconditions: {},
      metadata: { source: "user", label: "Remove rehearsal mark" },
    };
    await applyEditorCommand(command, "리허설 마크 제거");
    return;
  }
  if (result.mode === "text") {
    const command: AddTextCommand = {
      type: "AddText",
      target,
      parameters: { ...measure, text: result.text, placement: result.placement },
      preconditions: {},
      metadata: { source: "user", label: "Add text" },
    };
    await applyEditorCommand(command, "텍스트 추가");
    return;
  }
  const command: RemoveTextCommand = {
    type: "RemoveText",
    target,
    parameters: { ...measure, text: result.text },
    preconditions: {},
    metadata: { source: "user", label: "Remove text" },
  };
  await applyEditorCommand(command, "텍스트 제거");
}

function openScoreInfoDialog(mode: ScoreInfoDialogMode): void {
  if (!scoreInfoDialogHandle) {
    log("악보 정보 대화상자를 열 수 없습니다.");
    return;
  }
  if (mode === "score-info") {
    scoreInfoDialogMeasure = null;
    scoreInfoDialogHandle.open(mode, {
      title: session.score.title,
      movementTitle: session.score.movementTitle,
      composer: session.score.composer,
    });
    return;
  }
  const partId = selectedPartId();
  const measureNumber = selectedMeasureNumber();
  if (!partId || !measureNumber) {
    log("마디를 먼저 선택하세요.");
    return;
  }
  scoreInfoDialogMeasure = { partId, measureNumber };
  scoreInfoDialogHandle.open(mode);
}

async function applyScoreInfoDialogResult(
  result: ScoreInfoDialogResult,
): Promise<void> {
  if (result.mode === "score-info") {
    if (result.title !== session.score.title) {
      const command: SetScoreTitleCommand = {
        type: "SetScoreTitle",
        target: { type: "score" },
        parameters: { title: result.title },
        preconditions: {},
        metadata: { source: "user", label: "Set score title" },
      };
      await applyEditorCommand(command, "제목 변경");
    }
    if (result.movementTitle !== session.score.movementTitle) {
      const command: SetMovementTitleCommand = {
        type: "SetMovementTitle",
        target: { type: "score" },
        parameters: { movementTitle: result.movementTitle },
        preconditions: {},
        metadata: { source: "user", label: "Set movement title" },
      };
      await applyEditorCommand(command, "부제목 변경");
    }
    if (result.composer !== session.score.composer) {
      const command: SetComposerCommand = {
        type: "SetComposer",
        target: { type: "score" },
        parameters: { composer: result.composer },
        preconditions: {},
        metadata: { source: "user", label: "Set composer" },
      };
      await applyEditorCommand(command, "작곡가 변경");
    }
    return;
  }
  const measure = scoreInfoDialogMeasure;
  if (!measure) {
    log("마디 번호 대화상자의 대상 마디가 없습니다.");
    return;
  }
  if (result.mode === "measure-number") {
    // A single measure number cannot change on its own: the validator
    // requires consecutive measure numbers, so changing one number alone
    // would always be rejected. Renumber the whole part from the start
    // that puts the selected measure on the requested number instead.
    const part = session.score.parts.find((entry) => entry.id === measure.partId);
    const index = part?.measures.findIndex(
      (entry) => entry.number === measure.measureNumber,
    ) ?? -1;
    const requested = Number(result.newNumber);
    if (!part || index < 0 || !Number.isInteger(requested)) {
      log("마디 번호를 바꿀 수 없습니다.");
      return;
    }
    const start = requested - index;
    if (start < 0 || start > 1000) {
      log("마디 번호는 선택한 마디보다 작을 수 없습니다.");
      return;
    }
    const command: RenumberMeasuresCommand = {
      type: "RenumberMeasures",
      target: { type: "part", partId: measure.partId },
      parameters: { partId: measure.partId, start },
      preconditions: {},
      metadata: { source: "user", label: "Renumber measures" },
    };
    await applyEditorCommand(command, "마디 번호 변경");
    return;
  }
  const command: RenumberMeasuresCommand = {
    type: "RenumberMeasures",
    target: { type: "part", partId: measure.partId },
    parameters: { partId: measure.partId, start: result.start },
    preconditions: {},
    metadata: { source: "user", label: "Renumber measures" },
  };
  await applyEditorCommand(command, "마디 다시 매기기");
}

function openNotationDialog(mode: NotationDialogMode): void {
  if (!notationDialogHandle) {
    log("기보 대화상자를 열 수 없습니다.");
    return;
  }
  const partId = selectedPartId();
  const measureNumber = selectedMeasureNumber();
  if (!partId || !measureNumber) {
    log("마디를 먼저 선택하세요.");
    return;
  }
  const attrs = effectiveAttributes(session.score, partId, measureNumber);
  if (!attrs) {
    log("선택한 마디의 속성을 읽을 수 없습니다.");
    return;
  }
  notationDialogTarget = { partId, measureNumber };
  notationDialogHandle.open(mode, {
    staves: attrs.staves,
    clef: attrs.clefs[0] ?? { sign: "G", line: 2 },
    fifths: attrs.fifths,
    beats: attrs.beats,
    beatType: attrs.beatType,
    barStyle: currentRightBarStyle(partId, measureNumber),
  });
}

async function applyNotationDialogResult(
  result: NotationDialogResult,
): Promise<void> {
  const target = notationDialogTarget;
  if (!target) {
    log("기보 대화상자의 대상 마디가 없습니다.");
    return;
  }
  if (result.mode === "clef") {
    const command: SetClefCommand = {
      type: "SetClef",
      target: { type: "measure", partId: target.partId, measureNumber: target.measureNumber },
      parameters: {
        partId: target.partId,
        measureNumber: target.measureNumber,
        staff: result.staff,
        sign: result.sign,
        line: result.line,
      },
      preconditions: {},
      metadata: { source: "user", label: "Set clef" },
    };
    await applyEditorCommand(command, "음자리표 변경");
    return;
  }
  if (result.mode === "key") {
    const command: SetKeySignatureCommand = {
      type: "SetKeySignature",
      target: { type: "measure", partId: target.partId, measureNumber: target.measureNumber },
      parameters: {
        partId: target.partId,
        measureNumber: target.measureNumber,
        fifths: result.fifths,
      },
      preconditions: {},
      metadata: { source: "user", label: "Set key signature" },
    };
    await applyEditorCommand(command, "조표 변경");
    return;
  }
  if (result.mode === "time") {
    const command: SetTimeSignatureCommand = {
      type: "SetTimeSignature",
      target: { type: "measure", partId: target.partId, measureNumber: target.measureNumber },
      parameters: {
        partId: target.partId,
        measureNumber: target.measureNumber,
        beats: result.beats,
        beatType: result.beatType,
      },
      preconditions: {},
      metadata: { source: "user", label: "Set time signature" },
    };
    await applyEditorCommand(command, "박자표 변경");
    return;
  }
  if (result.mode === "barline") {
    const command: SetBarlineCommand = {
      type: "SetBarline",
      target: { type: "measure", partId: target.partId, measureNumber: target.measureNumber },
      parameters: {
        partId: target.partId,
        measureNumber: target.measureNumber,
        location: result.location,
        barStyle: result.barStyle,
      },
      preconditions: {},
      metadata: { source: "user", label: "Set barline" },
    };
    await applyEditorCommand(command, "마디선 변경");
    return;
  }
  const command: RemoveBarlineCommand = {
    type: "RemoveBarline",
    target: { type: "measure", partId: target.partId, measureNumber: target.measureNumber },
    parameters: {
      partId: target.partId,
      measureNumber: target.measureNumber,
      location: result.location,
    },
    preconditions: {},
    metadata: { source: "user", label: "Remove barline" },
  };
  await applyEditorCommand(command, "마디선 제거");
}

function refreshNavigatorTimeline(): void {
  const summaries = measureSummaries();
  navigatorPanelHandle?.refresh(summaries);
  timelinePanelHandle?.refresh(
    summaries.map((summary) => summary.measureNumber),
  );
  const selected = selectedMeasureNumber();
  navigatorPanelHandle?.setSelected(selected);
  timelinePanelHandle?.setSelected(selected);
}

function syncNavigatorTimelineSelection(): void {
  const selected = selectedMeasureNumber();
  navigatorPanelHandle?.setSelected(selected);
  timelinePanelHandle?.setSelected(selected);
}

/*
 * Scroll the canvas column so the measure's left edge is visible.
 * Hit-test rects are in SVG pixel coordinates (the same space the
 * click handler converts client points into), so the live bounding
 * rects of the SVG and the scroll column give the offset without
 * depending on margins, padding, or zoom.
 */
function scrollToMeasure(measureNumber: string): boolean {
  const svg = renderedSvg();
  const column = osmdHost.parentElement;
  if (!svg || !column || !canvasIndex) return false;

  const measure = canvasIndex.measures.find(
    (candidate) => candidate.measureNumber === measureNumber,
  );
  if (!measure) return false;

  const svgBounds = svg.getBoundingClientRect();
  const columnBounds = column.getBoundingClientRect();
  column.scrollLeft +=
    svgBounds.left + measure.rect.left - columnBounds.left - 24;
  column.scrollTop +=
    svgBounds.top + measure.rect.top - columnBounds.top - 24;
  return true;
}

function placePanelsIfReady(): void {
  const keypad = document.getElementById("shell-keypad");
  const inspector = document.getElementById("shell-inspector");
  const copilot = document.getElementById("copilot-panel");
  const youtubeRow = document.getElementById("youtube-row");
  const navigatorHost = document.getElementById("navigator-host");
  const timelineHost = document.createElement("div");
  const keyboardHost = document.createElement("div");

  if (
    !keypad ||
    !inspector ||
    !copilot ||
    !youtubeRow ||
    !navigatorHost ||
    !sideSheetHandle
  ) {
    log("패널을 배치할 요소를 찾지 못함 — 도크 상태로 계속합니다.");
    return;
  }

  // The side sheet owns the keypad, inspector and copilot now.
  sideSheetHandle.contentHost("input").append(keypad);
  sideSheetHandle.contentHost("properties").append(inspector);
  sideSheetHandle.contentHost("copilot").append(copilot);
  const commentsHost = sideSheetHandle.contentHost("comments");
  const commentsEmpty = document.createElement("p");
  commentsEmpty.textContent = "댓글이 없습니다.";
  commentsHost.append(commentsEmpty);
  if (!workspaceLayout.rightSheetOpen) sideSheetHandle.setOpen(false);

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const onVisibilityChange =
    (panel: FloatingPanelId) => (visible: boolean) => {
      panelToggles[`toggle-${panel}`] = visible;
      syncWorkspaceChrome();
    };

  floatingPanels = {
    youtube: createFloatingPanel(document, {
      id: "youtube",
      title: "유튜브 초안",
      content: youtubeRow,
      initialPosition: { x: 16, y: 460 },
      storageKey: "orchestration-score.panel.youtube",
      onVisibilityChange: onVisibilityChange("youtube"),
    }),
    timeline: createFloatingPanel(document, {
      id: "timeline",
      title: "타임라인",
      content: timelineHost,
      initialPosition: {
        x: Math.max(16, vw / 2 - 280),
        y: 120,
      },
      storageKey: "orchestration-score.panel.timeline",
      onVisibilityChange: onVisibilityChange("timeline"),
    }),
    keyboard: createFloatingPanel(document, {
      id: "keyboard",
      title: "키보드",
      content: keyboardHost,
      initialPosition: {
        x: Math.max(16, vw / 2 - 280),
        y: Math.max(120, vh - 290),
      },
      storageKey: "orchestration-score.panel.keyboard",
      onVisibilityChange: onVisibilityChange("keyboard"),
    }),
  };

  // The timeline needs room for its measure buttons in a few rows,
  // and the keyboard needs room for two octaves of keys.
  floatingPanels.timeline?.element?.style.setProperty("width", "560px");
  floatingPanels.keyboard?.element?.style.setProperty("width", "560px");

  navigatorPanelHandle = createNavigatorPanel(navigatorHost, {
    onNavigate: (measureNumber) => {
      scrollToMeasure(measureNumber);
      osmdHost.focus();
    },
  });
  timelinePanelHandle = createTimelinePanel(timelineHost, {
    onSelectMeasure: (measureNumber) => {
      setSelection({
        type: "measure",
        partId: session.score.parts[0]?.id ?? "P1",
        measureNumber,
      });
      scrollToMeasure(measureNumber);
      osmdHost.focus();
    },
  });
  keyboardPanelHandle = createKeyboardPanel(keyboardHost, {
    onKeyPress: (pitch) => {
      applyKeyboardPitch(pitch)
        .then(() => {
          syncShell();
          osmdHost.focus();
        })
        .catch((error) => {
          log(
            `입력 처리 오류: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
          syncShell();
        });
    },
  });
  refreshNavigatorTimeline();

  // A restored or default position can put a tall panel partly below
  // the viewport, leaving its bottom row unreachable. Fit every
  // floating panel fully on screen at load; dragging during the
  // session still only guarantees the header stays visible.
  for (const panel of [
    floatingPanels.youtube,
    floatingPanels.timeline,
    floatingPanels.keyboard,
  ]) {
    const element = panel?.element;
    if (!element) continue;
    const rect = element.getBoundingClientRect();
    const x = Math.min(
      rect.left,
      Math.max(8, window.innerWidth - rect.width - 8),
    );
    const y = Math.min(
      rect.top,
      Math.max(8, window.innerHeight - rect.height - 8),
    );
    element.style.left = `${Math.max(8, x)}px`;
    element.style.top = `${Math.max(8, y)}px`;
  }

  syncWorkspaceChrome();

  log("패널 배치 완료: 사이드 시트(키패드·인스펙터·코파일럿) + 좌측 네비게이터 + 플로팅(유튜브·타임라인·키보드)");
}

/**
 * e5 Round 2c: the copilot chat panel. main.ts owns the CopilotSession
 * (created per score load in loadScore); the panel only renders messages
 * and patch cards and reports user actions through its callbacks.
 * The panel never applies anything by itself (D30).
 */
function nextCopilotMessageId(): string {
  copilotMessageCounter += 1;
  return `copilot-msg-${copilotMessageCounter}`;
}

function syncCopilotPanel(): void {
  if (!copilotPanel || !copilot) return;

  copilotPanel.setContext(buildCopilotContext(session, currentSelection));
}

function handleCopilotSend(text: string): void {
  if (!copilotPanel || !copilot) {
    log("코파일럿이 준비되지 않았습니다.");
    return;
  }

  copilotPanel.addMessage({
    id: nextCopilotMessageId(),
    role: "user",
    text,
  });

  let toolCall: unknown;
  try {
    toolCall = JSON.parse(text) as unknown;
  } catch {
    copilotPanel.addMessage({
      id: nextCopilotMessageId(),
      role: "system",
      text: "자연어 지시는 아직 지원하지 않습니다. {\"tool\":\"setPitch\",...} 형식의 명령 JSON을 입력해 주세요.",
    });
    return;
  }

  copilotPanel.setPending(true);
  const result = proposePatch(copilot, toolCall);
  copilotPanel.setPending(false);

  if (!result.ok) {
    copilotPanel.addMessage({
      id: nextCopilotMessageId(),
      role: "assistant",
      text: `제안 실패: ${result.error.message}`,
    });
    log(`코파일럿 제안 실패 [${result.error.code}]: ${result.error.message}`);
    return;
  }

  copilotPanel.addMessage({
    id: nextCopilotMessageId(),
    role: "assistant",
    text: result.patch.summary,
    patch: result.patch,
  });
  syncCopilotPanel();
}

async function handleCopilotApprove(patchId: string): Promise<void> {
  if (!copilotPanel || !copilot) return;

  const result = applyPatch(copilot, patchId, { approved: true });
  if (!result.ok) {
    copilotPanel.addMessage({
      id: nextCopilotMessageId(),
      role: "assistant",
      text: `적용 실패: ${result.error.message}`,
    });
    log(`코파일럿 적용 실패 [${result.error.code}]: ${result.error.message}`);
    return;
  }

  copilotPanel.updatePatchStatus(patchId, "applied");
  copilotPanel.addMessage({
    id: nextCopilotMessageId(),
    role: "system",
    text: `적용됨 — revision ${result.revision}`,
  });
  try {
    await renderSession(`코파일럿 적용 완료 — revision ${result.revision}`);
  } catch (error) {
    log(`코파일럿 적용 후 렌더 오류: ${error}`);
  }
  syncCopilotPanel();
}

function handleCopilotCancel(patchId: string): void {
  if (!copilotPanel || !copilot) return;

  if (!cancelPatch(copilot, patchId)) {
    log(`코파일럿 취소 실패: 패치를 찾을 수 없습니다 (${patchId}).`);
    return;
  }

  copilotPanel.updatePatchStatus(patchId, "cancelled");
  copilotPanel.addMessage({
    id: nextCopilotMessageId(),
    role: "system",
    text: "패치를 취소했습니다.",
  });
  syncCopilotPanel();
}

function createCopilotPanelIfReady(): void {
  const host = document.getElementById("copilot-panel");
  if (!host) {
    log("코파일럿 패널 마운트 지점을 찾지 못함 — 코파일럿 없이 계속합니다.");
    return;
  }

  copilotPanel = createCopilotPanel(host, osmdHost, {
    onSend: handleCopilotSend,
    onApprove: (patchId) => {
      void handleCopilotApprove(patchId);
    },
    onCancel: handleCopilotCancel,
    onHint: (text) => {
      log(text);
    },
  });
  syncCopilotPanel();
  log("코파일럿 패널 마운트 완료: 채팅·패치 미리보기·승인/취소");
}

function syncFileUI(): void {
  // Phase A: the document title and dirty state live in the top bar
  // now (the old #file-name / #file-dirty spans are gone).
  if (!fileState) {
    topBarHandle?.setTitle("제목 없는 악보");
    topBarHandle?.setDirty(false);
    topBarHandle?.setSaveStatus("saved");
    return;
  }

  const dirty = isDirty(fileState, session);
  topBarHandle?.setTitle(fileState.fileName ?? "제목 없는 악보");
  topBarHandle?.setDirty(dirty);
  topBarHandle?.setSaveStatus(dirty ? "unsaved" : "saved");
}

function writeRecoverySnapshot(): void {
  if (!fileState) return;

  try {
    localStorage.setItem(
      RECOVERY_KEY,
      JSON.stringify(
        buildRecoverySnapshot(session, fileState.fileName),
      ),
    );
  } catch {
    // Autosave is best-effort (private mode, quota). The user still has the
    // explicit Save path, so a failed snapshot write stays silent.
  }
}

function scheduleAutosave(): void {
  if (autosaveTimer !== undefined) {
    window.clearTimeout(autosaveTimer);
  }

  autosaveTimer = window.setTimeout(
    writeRecoverySnapshot,
    AUTOSAVE_DELAY_MS,
  );
}

function loadRecentEntries(): RecentFileEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is RecentFileEntry =>
        typeof entry === "object" &&
        entry !== null &&
        typeof (entry as { fileName?: unknown }).fileName === "string" &&
        typeof (entry as { openedAt?: unknown }).openedAt === "number",
    );
  } catch {
    return [];
  }
}

function persistRecentEntries(): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recentEntries));
  } catch {
    // Recent list is best-effort; the file itself is unaffected.
  }
}

function recordRecentFile(fileName: string): void {
  recentEntries = pushRecent(recentEntries, fileName);
  persistRecentEntries();
  recentFilesList?.setEntries(recentEntries);
}

function checkRecoveryOnLoad(): void {
  if (!fileState || !recoveryBanner) return;

  let snapshot: RecoverySnapshot | null = null;
  try {
    snapshot = parseRecoverySnapshot(
      JSON.parse(localStorage.getItem(RECOVERY_KEY) ?? "null"),
    );
  } catch {
    snapshot = null;
  }

  // The snapshot must be both newer AND different content: after a restore
  // the snapshot's XML equals the loaded file, so the banner must not show
  // again on the next load (D39 refinement).
  if (
    snapshot !== null &&
    isRecoveryNewer(snapshot, fileState.savedRevision) &&
    snapshot.xml !== fileState.savedXml
  ) {
    recoveryBanner.show(snapshot);
  }
}

function createScoreSetupDialogIfReady(): void {
  const host = document.getElementById("score-setup-dialog-host");
  if (!host) {
    log("새 악보 대화상자 마운트 지점을 찾지 못함 — 기본 새 악보로 계속합니다.");
    return;
  }

  scoreSetupDialogHandle = createScoreSetupDialog(host, {
    onConfirm: (setup: ScoreSetup) => {
      void (async () => {
        const xml = buildNewScoreXml(setup);
        await loadScoreFromXml(
          xml,
          sanitizeFileName(setup.title) + ".musicxml",
          null,
          { kind: "user", title: setup.title },
        );
        log("새 악보를 만들었습니다.");
      })().catch((error) => log("오류: " + error));
    },
    onCancel: () => {
      osmdHost.focus();
    },
  });
}

function createInstrumentsDialogIfReady(): void {
  const host = document.getElementById("instruments-dialog-host");
  if (!host) {
    log("악기 대화상자 마운트 지점을 찾지 못함 — 악기 추가·변경을 쓸 수 없습니다.");
    return;
  }
  instrumentsDialogHandle = createInstrumentsDialog(host, {
    onConfirm: (parts: SetupPart[]) => {
      void (async () => {
        if (instrumentsDialogMode === "change") {
          const partId = changeInstrumentPartId;
          const first = parts[0];
          if (!partId || !first) return;
          const command: ChangeInstrumentCommand = {
            type: "ChangeInstrument",
            target: { type: "part", partId },
            parameters: {
              partId,
              instrumentId: first.instrumentId,
              partName: first.partNameKo,
            },
            preconditions: {},
            metadata: { source: "user", label: "Change instrument" },
          };
          await applyEditorCommand(command, "악기 변경");
        } else {
          await addPartsFromDialog(parts);
        }
      })().catch((error) => log("오류: " + error));
    },
    onCancel: () => {
      osmdHost.focus();
    },
  });
}

function createNoteDialogIfReady(): void {
  const host = document.getElementById("note-dialog-host");
  if (!host) {
    log("음표 대화상자 마운트 지점을 찾지 못함 — 꾸밈음·보이스·조옮김을 쓸 수 없습니다.");
    return;
  }
  noteDialogHandle = createNoteDialog(host, {
    onConfirm: (result: NoteDialogResult) => {
      void applyNoteDialogResult(result).catch((error) =>
        log("오류: " + error),
      );
    },
    onCancel: () => {
      osmdHost.focus();
    },
  });
}

function createLineDialogIfReady(): void {
  const host = document.getElementById("line-dialog-host");
  if (!host) {
    log("선 대화상자 마운트 지점을 찾지 못함 — 헤어핀·반복 엔딩·반복 마디선을 쓸 수 없습니다.");
    return;
  }
  lineDialogHandle = createLineDialog(host, {
    onConfirm: (result: LineDialogResult) => {
      void applyLineDialogResult(result).catch((error) =>
        log("오류: " + error),
      );
    },
    onCancel: () => {
      osmdHost.focus();
    },
  });
}

function createArticulationDialogIfReady(): void {
  const host = document.getElementById("articulation-dialog-host");
  if (!host) {
    log("아티큘레이션 대화상자 마운트 지점을 찾지 못함 — 아티큘레이션·트레몰로·음표머리를 쓸 수 없습니다.");
    return;
  }
  articulationDialogHandle = createArticulationDialog(host, {
    onConfirm: (result: ArticulationDialogResult) => {
      void applyArticulationDialogResult(result).catch((error) =>
        log("오류: " + error),
      );
    },
    onCancel: () => {
      osmdHost.focus();
    },
  });
}

function createTextDialogIfReady(): void {
  const host = document.getElementById("text-dialog-host");
  if (!host) {
    log("텍스트 대화상자 마운트 지점을 찾지 못함 — 가사·코드 기호·리허설 마크·텍스트를 쓸 수 없습니다.");
    return;
  }
  textDialogHandle = createTextDialog(host, {
    onConfirm: (result: TextDialogResult) => {
      void applyTextDialogResult(result).catch((error) =>
        log("오류: " + error),
      );
    },
    onCancel: () => {
      osmdHost.focus();
    },
  });
}

function createKeyboardShortcutsDialogIfReady(): void {
  const host = document.getElementById("keyboard-shortcuts-dialog-host");
  if (!host) {
    log("키보드 단축키 대화상자 마운트 지점을 찾지 못함 — 단축키 안내를 쓸 수 없습니다.");
    return;
  }
  keyboardShortcutsDialogHandle = createKeyboardShortcutsDialog(host);
}

function createScoreInfoDialogIfReady(): void {
  const host = document.getElementById("score-info-dialog-host");
  if (!host) {
    log("악보 정보 대화상자 마운트 지점을 찾지 못함 — 악보 정보·마디 번호를 쓸 수 없습니다.");
    return;
  }
  scoreInfoDialogHandle = createScoreInfoDialog(host, {
    onConfirm: (result: ScoreInfoDialogResult) => {
      void applyScoreInfoDialogResult(result).catch((error) =>
        log("오류: " + error),
      );
    },
    onCancel: () => {
      osmdHost.focus();
    },
  });
}

function createNotationDialogIfReady(): void {
  const host = document.getElementById("notation-dialog-host");
  if (!host) {
    log("기보 대화상자 마운트 지점을 찾지 못함 — 음자리표·조표·박자표·마디선 변경을 쓸 수 없습니다.");
    return;
  }
  notationDialogHandle = createNotationDialog(host, {
    onConfirm: (result: NotationDialogResult) => {
      void applyNotationDialogResult(result).catch((error) =>
        log("오류: " + error),
      );
    },
    onCancel: () => {
      osmdHost.focus();
    },
  });
}

function createFilesPanelIfReady(): void {
  const bannerHost = document.getElementById("file-recovery-banner");
  const recentHost = document.getElementById("file-recent-list");
  if (!bannerHost || !recentHost) {
    log("파일 패널 마운트 지점을 찾지 못함 — 파일 워크플로 없이 계속합니다.");
    return;
  }

  recoveryBanner = createRecoveryBanner(bannerHost, {
    onRestore: (snapshot) => {
      void restoreRecovery(snapshot);
    },
    onDiscard: () => {
      try {
        localStorage.removeItem(RECOVERY_KEY);
      } catch {
        // Best-effort.
      }
      log("자동 저장본을 버렸습니다.");
    },
  });
  recentFilesList = createRecentFilesList(recentHost, {
    onSelect: (fileName) => {
      log(
        `최근 파일 '${fileName}' — 파일 선택 창에서 같은 파일을 다시 고르세요.`,
      );
      void openFilePicker();
    },
  });
  recentFilesList.setEntries(recentEntries);
}

function createYoutubePanelIfReady(): void {
  const host = document.getElementById("youtube-panel");
  if (!host) {
    log("YouTube 패널 마운트 지점을 찾지 못함 — 초안 연결 없이 계속합니다.");
    return;
  }

  youtubePanel = createYoutubePanel(host, {
    onDraftReady: (xml, fileName) => {
      void openYoutubeDraft(xml, fileName);
    },
    onLog: (message) => {
      log(message);
    },
  });
  void checkSidecarHealth().then((available) => {
    youtubePanel?.setSidecarAvailable(available);
  });
}

async function openYoutubeDraft(xml: string, fileName: string): Promise<void> {
  if (
    fileState &&
    openDecision(fileState, session) === "confirm-discard"
  ) {
    if (
      !window.confirm(
        "저장하지 않은 변경이 있습니다. 버리고 초안을 여시겠습니까?",
      )
    ) {
      return;
    }
  }

  await openFileText(xml, fileName, null, { kind: "draft", title: fileName });
}

async function restoreRecovery(snapshot: RecoverySnapshot): Promise<void> {
  const result = parseOpenedFile(snapshot.xml);
  if (!result.ok) {
    log(`복구 실패: ${result.error}`);
    return;
  }

  await loadScoreFromXml(snapshot.xml, snapshot.fileName, null, {
    kind: "user",
    title: snapshot.fileName,
  });
  // The live session (same XML, fresh parse) — not the parseOpenedFile
  // session, which is a separate object.
  fileState = markSaved(fileState!, session, snapshot.xml);
  // The snapshot is consumed: the restored content is now the live file
  // (marked saved), so the banner must not offer it again on the next
  // load. A later edit writes a fresh snapshot through autosave.
  try {
    localStorage.removeItem(RECOVERY_KEY);
  } catch {
    // Best-effort.
  }
  syncFileUI();
  log(
    `복구 완료 — ${snapshot.fileName ?? "제목 없는 악보"} (revision ${snapshot.revision})`,
  );
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function triggerDownload(xml: string, fileName: string): void {
  triggerBlobDownload(new Blob([xml], { type: "application/xml" }), fileName);
}

function exportBaseName(): string {
  const name = fileState?.fileName ?? "score";
  return name.replace(/\.(?:musicxml|xml)$/i, "") || "score";
}

function handleExportMidi(): void {
  const bytes = scoreToMidi(session.score, {
    divisions: currentDivisions,
    tempoBpm: scoreTempoBpm(session.serialize()),
  });
  const fileName = `${exportBaseName()}.mid`;
  triggerBlobDownload(
    new Blob([new Uint8Array(bytes)], { type: "audio/midi" }),
    fileName,
  );
  log(`MIDI 내보내기 완료 — ${fileName} (${bytes.length} bytes)`);
}

async function handleExportPng(): Promise<void> {
  const svg = renderedSvg();
  if (!svg) {
    log("PNG 내보내기 실패 — 렌더된 악보가 없습니다.");
    return;
  }
  const width = Number(svg.getAttribute("width")) || svg.getBoundingClientRect().width;
  const height = Number(svg.getAttribute("height")) || svg.getBoundingClientRect().height;
  if (!width || !height) {
    log("PNG 내보내기 실패 — 악보 크기를 알 수 없습니다.");
    return;
  }
  const scale = 2;
  const svgText = new XMLSerializer().serializeToString(svg);
  const svgUrl = URL.createObjectURL(
    new Blob([svgText], { type: "image/svg+xml;charset=utf-8" }),
  );
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("SVG 이미지를 불러오지 못했습니다."));
      img.src = svgUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      log("PNG 내보내기 실패 — 캔버스를 만들 수 없습니다.");
      return;
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (!blob) {
      log("PNG 내보내기 실패 — PNG로 변환하지 못했습니다.");
      return;
    }
    const fileName = `${exportBaseName()}.png`;
    triggerBlobDownload(blob, fileName);
    log(`PNG 내보내기 완료 — ${fileName} (${blob.size} bytes)`);
  } catch (error) {
    log(`PNG 내보내기 실패 — ${error instanceof Error ? error.message : error}`);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

/**
 * Prints the score through the browser print dialog. The print page holds
 * only the rendered score (A4, no app chrome), so the user saves a clean
 * score PDF from the dialog. PDF export uses the same path.
 */
function handlePrint(): void {
  const svg = renderedSvg();
  if (!svg) {
    log("인쇄 실패 — 렌더된 악보가 없습니다.");
    return;
  }
  const html = buildPrintHtml(
    new XMLSerializer().serializeToString(svg),
    session.score.title,
  );
  const win = window.open("", "_blank");
  if (!win) {
    log("인쇄 실패 — 팝업이 차단되었습니다. 브라우저에서 팝업을 허용해 주세요.");
    return;
  }
  win.document.write(html);
  win.document.close();
  win.focus();
  win.print();
  log("인쇄 창을 열었습니다 — 브라우저 인쇄 대화상자에서 PDF로 저장할 수 있습니다.");
}

function handleExportSvg(): void {
  const svg = renderedSvg();
  if (!svg) {
    log("SVG 내보내기 실패 — 렌더된 악보가 없습니다.");
    return;
  }
  try {
    const fileText = buildStandaloneSvg(
      new XMLSerializer().serializeToString(svg),
      session.score.title,
    );
    const fileName = exportFileName(session.score.title, "svg");
    triggerBlobDownload(
      new Blob([fileText], { type: "image/svg+xml;charset=utf-8" }),
      fileName,
    );
    log(`SVG 내보내기 완료 — ${fileName} (${fileText.length} bytes)`);
  } catch (error) {
    log(
      `SVG 내보내기 실패 — ${error instanceof Error ? error.message : error}`,
    );
  }
}

async function writeViaHandle(
  handle: FileSystemFileHandle,
  xml: string,
): Promise<boolean> {
  try {
    const writable = await handle.createWritable();
    await writable.write(xml);
    await writable.close();
    return true;
  } catch (error) {
    log(`파일 쓰기 실패 — 다운로드로 대신 저장합니다: ${error}`);
    fileHandle = null;
    return false;
  }
}

async function openFileText(
  text: string,
  name: string,
  handle: FileSystemFileHandle | null,
  origin: DocumentOrigin = { kind: "user", title: name },
): Promise<void> {
  const result = parseOpenedFile(text);
  if (!result.ok) {
    log(`열기 실패: ${result.error}`);
    return;
  }

  await loadScoreFromXml(text, name, handle, origin);
  recordRecentFile(name);
  log(`열기 완료 — ${name}`);
}

async function openFilePicker(): Promise<void> {
  if (window.showOpenFilePicker) {
    try {
      const handles = await window.showOpenFilePicker({
        types: MUSICXML_PICKER_TYPES,
        multiple: false,
      });
      const handle = handles[0];
      if (!handle) return;
      const file = await handle.getFile();
      await openFileText(await file.text(), file.name, handle);
    } catch (error) {
      if ((error as { name?: string }).name !== "AbortError") {
        log(`열기 실패: ${error}`);
      }
    }
    return;
  }

  // Fallback: the hidden file input.
  $<HTMLInputElement>("file-open-input").click();
}

async function handleFileOpen(): Promise<void> {
  if (
    fileState &&
    openDecision(fileState, session) === "confirm-discard"
  ) {
    if (
      !window.confirm(
        "저장하지 않은 변경이 있습니다. 버리고 여시겠습니까?",
      )
    ) {
      return;
    }
  }

  await openFilePicker();
}

async function handleFileSave(): Promise<void> {
  const xml = session.serialize();

  if (fileHandle) {
    if (await writeViaHandle(fileHandle, xml)) {
      fileState = markSaved(fileState!, session, xml);
      afterSave(fileState.fileName ?? "제목 없는 악보");
      return;
    }
    // The handle write failed: fall through to the download fallback.
  }

  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        types: MUSICXML_PICKER_TYPES,
        suggestedName: suggestFileName(fileState?.fileName ?? null),
      });
      if (await writeViaHandle(handle, xml)) {
        fileHandle = handle;
        fileState = markSavedAs(fileState!, session, xml, handle.name);
        afterSave(handle.name);
        return;
      }
    } catch (error) {
      if ((error as { name?: string }).name === "AbortError") return;
      log(`저장 대화상자 실패 — 다운로드로 대신 저장합니다: ${error}`);
    }
  }

  const name = suggestFileName(fileState?.fileName ?? null);
  triggerDownload(xml, name);
  fileState = markSavedAs(fileState!, session, xml, name);
  afterSave(name);
}

async function handleFileSaveAs(): Promise<void> {
  const xml = session.serialize();
  const suggested = suggestFileName(fileState?.fileName ?? null);

  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        types: MUSICXML_PICKER_TYPES,
        suggestedName: suggested,
      });
      if (await writeViaHandle(handle, xml)) {
        fileHandle = handle;
        fileState = markSavedAs(fileState!, session, xml, handle.name);
        afterSave(handle.name);
        return;
      }
    } catch (error) {
      if ((error as { name?: string }).name === "AbortError") return;
      log(`저장 대화상자 실패 — 다운로드로 대신 저장합니다: ${error}`);
    }
  }

  const input = window.prompt("다른 이름으로 저장", suggested);
  if (input === null) return;
  const name = sanitizeFileName(input);
  if (name === "untitled" && input.trim() === "") return;
  const finalName = name.endsWith(".musicxml")
    ? name
    : `${name}.musicxml`;
  triggerDownload(xml, finalName);
  fileState = markSavedAs(fileState!, session, xml, finalName);
  afterSave(finalName);
}

function afterSave(fileName: string): void {
  try {
    localStorage.removeItem(RECOVERY_KEY);
  } catch {
    // Best-effort.
  }
  recordRecentFile(fileName);
  syncFileUI();
  log(`저장 완료 — ${fileName} (revision ${session.revision})`);
}

async function handleFileNew(): Promise<void> {
  if (
    fileState &&
    openDecision(fileState, session) === "confirm-discard"
  ) {
    if (
      !window.confirm(
        "저장하지 않은 변경이 있습니다. 버리고 새로 만드시겠습니까?",
      )
    ) {
      return;
    }
  }

  if (scoreSetupDialogHandle) {
    scoreSetupDialogHandle.open();
    return;
  }

  await loadScoreFromXml(newScoreXml(), null, null, {
    kind: "user",
    title: null,
  });
  log("새 악보를 만들었습니다.");
}

function createInputStateFromSelection(): InputState | null {
  if (!currentSelection) return null;

  const caret = caretFromSelection(
    currentSelection,
    session.index,
    currentDivisions,
  );
  if (!caret) return null;

  const state = refreshInputClef({
    caret,
    currentType: noteTypeForDuration(
      caret.duration,
      currentDivisions,
    ),
    currentDots: caret.dots,
    pendingAlter: null,
    lastPitch: null,
    caretAtEnd: false,
  });

  inputState = state;
  rebuildCaretIndicator();
  log(`입력 커서 생성: ${caretDescription(state)}`);
  return state;
}

function noteTypeForDuration(
  duration: number,
  divisions: number,
): NoteType {
  const types: NoteType[] = [
    "whole",
    "half",
    "quarter",
    "eighth",
    "16th",
    "32nd",
  ];

  for (const type of types) {
    try {
      if (durationDivisions(type, 0, divisions) === duration) {
        return type;
      }
    } catch {
      continue;
    }
  }

  return "quarter";
}

async function handleInputKey(
  event: KeyboardEvent,
): Promise<boolean> {
  if (!isInputKey(event.key)) return false;

  event.preventDefault();

  let state = inputState;
  if (!state) {
    if (!currentSelection) {
      log("입력하려면 먼저 음표, 쉼표 또는 마디를 선택하세요.");
      return true;
    }

    state = createInputStateFromSelection();
    if (!state) {
      log("선택에서 입력 커서를 만들 수 없습니다.");
      return true;
    }
  }

  const action = actionForKey(event.key, state);

  switch (action.kind) {
    case "duration":
      try {
        inputState = setDuration(
          state,
          action.type,
          action.dots,
          currentDivisions,
        );
        rebuildCaretIndicator();
        log(
          `입력 길이: ${durationLabel(
            action.type,
            action.dots,
            inputState.pendingAlter,
          )}`,
        );
      } catch (error) {
        log(
          `입력 길이 거부: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      return true;

    case "alter":
      inputState = {
        ...state,
        pendingAlter: action.alter,
      };
      rebuildCaretIndicator();
      log(`입력 임시표: ${action.alter}`);
      return true;

    case "pitch": {
      const enteredDuration = durationDivisions(
        state.currentType,
        state.currentDots,
        currentDivisions,
      );
      const result = enterPitch(
        session,
        state,
        action.step,
        currentDivisions,
      );

      if (!result.ok) {
        log(
          `음표 입력 거부 [${result.error.code}]: ` +
          result.error.message,
        );
        return true;
      }

      inputState = refreshInputClef(
        correctAdvanceUsingMeasureCapacity(
          state,
          result.state,
          enteredDuration,
        ),
      );
      await renderSession(
        `음표 입력: ${action.step}, ${caretDescription(inputState)}`,
      );
      return true;
    }

    case "rest": {
      const enteredDuration = durationDivisions(
        state.currentType,
        state.currentDots,
        currentDivisions,
      );
      const result = enterRest(
        session,
        state,
        currentDivisions,
      );

      if (!result.ok) {
        log(
          `쉼표 입력 거부 [${result.error.code}]: ` +
          result.error.message,
        );
        return true;
      }

      inputState = refreshInputClef(
        correctAdvanceUsingMeasureCapacity(
          state,
          result.state,
          enteredDuration,
        ),
      );

      if (session.revision === resultRevisionBeforeRest) {
        rebuildCaretIndicator();
        log(`쉼표 통과: ${caretDescription(inputState)}`);
      } else {
        await renderSession(
          `쉼표 입력: ${caretDescription(inputState)}`,
        );
      }
      return true;
    }

    case "move":
    case "none":
      return true;
  }
}

let resultRevisionBeforeRest = -1;

async function init(): Promise<void> {
  osmdHost.tabIndex = 0;
  osmdHost.setAttribute("role", "application");
  osmdHost.setAttribute(
    "aria-label",
    "악보. 입력 키로 음표를 입력하고 Alt+클릭으로 입력 커서를 놓습니다.",
  );

  const queryScore = new URLSearchParams(location.search).get(
    "score",
  );
  const selector = $<HTMLSelectElement>("score-select");

  if (
    queryScore &&
    Array.from(selector.options).some(
      (option) => option.value === queryScore,
    )
  ) {
    selector.value = queryScore;
  }

  await loadScore(selector.value);
  createShellIfReady();
  createCopilotPanelIfReady();
  createWorkspaceShellIfReady();
  createScoreSetupDialogIfReady();
  createInstrumentsDialogIfReady();
  createNotationDialogIfReady();
  createNoteDialogIfReady();
  createLineDialogIfReady();
  createArticulationDialogIfReady();
  createTextDialogIfReady();
  createScoreInfoDialogIfReady();
  createKeyboardShortcutsDialogIfReady();
  recentEntries = loadRecentEntries();
  createFilesPanelIfReady();
  createYoutubePanelIfReady();
  placePanelsIfReady();
  pwaWiring = createPwaWiring({
    onStateChange: () => {
      syncShell();
    },
  });
  await pwaWiring.start();
  checkRecoveryOnLoad();
}

$<HTMLSelectElement>("score-select").addEventListener(
  "change",
  (event) => {
    const value = (event.target as HTMLSelectElement).value;

    // "사용자 문서"는 이미 열린 문서를 가리키는 표시용 항목이라 다시 열지
    // 않는다. 샘플을 보고 있을 때 고르면 선택을 현재 문서로 되돌린다.
    if (value === USER_SCORE_OPTION_VALUE) {
      if (currentOrigin.kind === "sample") {
        (event.target as HTMLSelectElement).value = currentOrigin.url;
      }
      return;
    }

    loadScore(value).catch((error) => log("오류: " + error));
  },
);

$("btn-toggle-ref").addEventListener("click", () => {
  document.body.classList.toggle("ref-open");
});
$("btn-toggle-devtools").addEventListener("click", () => {
  document.body.classList.toggle("devtools-open");
});

$("file-open-input").addEventListener("change", (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  void file
    .text()
    .then((text) => openFileText(text, file.name, null))
    .catch((error) => log(`열기 실패: ${error}`));
});

window.addEventListener("beforeunload", (event) => {
  if (fileState && isDirty(fileState, session)) {
    event.preventDefault();
  }
});

$("btn-rerender").addEventListener("click", async () => {
  await renderSession("왕복(직렬화) MusicXML 재렌더 완료");
});

$("btn-edit").addEventListener("click", async () => {
  let target =
    currentSelection &&
    (
      currentSelection.type === "note" ||
      currentSelection.type === "chord" ||
      currentSelection.type === "rest"
    )
      ? session.index.itemsById.get(currentSelection.target)
      : undefined;

  if (
    currentSelection &&
    currentSelection.type !== "note" &&
    currentSelection.type !== "chord" &&
    currentSelection.type !== "rest"
  ) {
    log(
      `편집하지 않음: ${currentSelection.type} 선택은 ` +
      "SetPitch 대상이 아님",
    );
    return;
  }

  if (!target && currentSelection) {
    log("편집하지 않음: 선택된 항목이 현재 문서에 없음");
    return;
  }

  if (!target) {
    target = Array.from(session.index.itemsById.values()).find(
      (location) =>
        location.idParts.measureNumber === "2" &&
        !location.item.rest &&
        location.item.step === "B" &&
        location.item.alter === -1 &&
        location.item.octave === 4,
    );
  }

  if (!target) {
    log(
      "편집 대상(선택 또는 2마디 Bb4)을 찾지 못함 — " +
      "이미 편집되었을 수 있음",
    );
    return;
  }

  const before = target.item.rest
    ? "쉼표"
    : pitchName(target.item);
  const expectedPitch = target.item.rest
    ? {}
    : {
        expectedPitch: {
          step: target.item.step!,
          alter: target.item.alter,
          octave: target.item.octave!,
        },
      };

  const command: SetPitchCommand = {
    type: "SetPitch",
    target: {
      type: "event",
      eventId: target.id,
    },
    parameters: {
      step: "A",
      octave: 4,
    },
    preconditions: {
      eventExists: true,
      eventKind: target.item.chord ? "chord" : "note",
      expectedPartId: target.idParts.partId,
      expectedMeasureNumber: target.idParts.measureNumber,
      expectedStaff: target.idParts.staff,
      expectedVoice: target.idParts.voice,
      expectedOnset: target.idParts.onset,
      ...expectedPitch,
    },
    metadata: {
      source: "user",
      label: `편집 데모: ${before}를 A4로 변경`,
    },
  };
  const envelope: EditorCommandEnvelope<SetPitchCommand> = {
    id: `demo-set-pitch:${session.revision}`,
    baseRevision: session.revision,
    command,
  };
  const result = session.applyCommand(envelope);

  if (!result.ok) {
    log(
      `편집 명령 실패 [${result.error.code}]: ` +
      result.error.message,
    );
    showNotice(
      noticeTextForError(result.error.code, result.error.message),
    );
    return;
  }

  try {
    await renderSession(`편집: ${before} → A4`);
  } catch (error) {
    log(`편집 후 렌더 오류: ${error}`);
    return;
  }

  const after = summarize(session.score);
  log(`편집 후 음높이: ${after.pitches.join(" ")}`);
  $("rt-detail").textContent +=
    `\n[편집 후] ${after.pitches.join(" ")}`;
});

$("btn-abc-regen").addEventListener("click", regenerateAbc);

function abcGeneratedTime(): string {
  return new Date().toLocaleTimeString("ko-KR", { hour12: false });
}

function syncAbcStatus(): void {
  const status = $("abc-status");
  const generated = abcGeneratedAt ?? "없음";
  status.textContent = abcStale
    ? `동기화되지 않음 · 마지막 생성 ${generated}`
    : `동기화됨 · 마지막 생성 ${generated}`;
}

function markAbcFresh(): void {
  abcStale = false;
  abcGeneratedAt = abcGeneratedTime();
  syncAbcStatus();
}

function markAbcStale(): void {
  abcStale = true;
  syncAbcStatus();
}

function regenerateAbc(): void {
  try {
    $<HTMLTextAreaElement>("abc-text").value =
      modelToABC(session.score);
    markAbcFresh();
  } catch (error) {
    log(`ABC 변환 한계: ${error}`);
    return;
  }
  log("모델에서 ABC 다시 생성 완료");
}

$("btn-abc-apply").addEventListener("click", () => {
  void applyAbc();
});

async function applyAbc(): Promise<void> {
  let next: Score;
  let nextSession: DocumentSession;
  let xml: string;

  try {
    const result = abcToModel(
      $<HTMLTextAreaElement>("abc-text").value,
      session.score,
    );
    next = result.score;
    nextSession = new DocumentSession(next);
    xml = nextSession.serialize();

    if (result.warnings.length) {
      log("ABC 경고:\n" + result.warnings.join("\n"));
    }
  } catch (error) {
    log(
      `ABC 오류 (이전 렌더 유지): ${
        error instanceof ABCError ? error.message : error
      }`,
    );
    return;
  }

  // ABC 적용은 악보 전체를 바꾸고 실행 취소 이력을 지운다. 적용 전에
  // 확인을 받고, 취소하면 악보와 이력을 그대로 둔다.
  const confirmed = window.confirm(
    "ABC를 적용하면 악보 전체가 ABC 내용으로 바뀌고, 실행 취소 이력이 사라집니다. 계속할까요?",
  );
  if (!confirmed) {
    log("ABC 적용을 취소했습니다. 악보와 실행 취소 이력은 그대로입니다.");
    return;
  }

  try {
    await render(xml);
  } catch (error) {
    log(`렌더 오류 (이전 렌더 유지): ${error}`);
    await render(session.serialize()).catch(() => {});
    rebuildCanvasInteraction(session.serialize());
    return;
  }

  session = nextSession;
  roundTripXml = xml;
  inputState = null;
  rebuildCanvasInteraction(xml);
  verify();
  markAbcFresh();
  log(
    `ABC 적용 완료: ${
      pitchedNotes(session.score).length
    }개 음, 마디 ${session.score.parts
      .map((part) => part.measures.length)
      .join("/")} — undo/redo 이력 초기화`,
  );
  syncShell();
}

osmdHost.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || !canvasIndex) return;

  const point = pointerToSvgPoint(event.clientX, event.clientY);
  if (!point || !hitTest(canvasIndex, point)) return;

  if (event.altKey) {
    osmdHost.focus();
    return;
  }

  pointerDrag = {
    pointerId: event.pointerId,
    start: point,
    clientX: event.clientX,
    clientY: event.clientY,
  };
  osmdHost.setPointerCapture(event.pointerId);
  osmdHost.focus();
});

osmdHost.addEventListener("pointerup", (event) => {
  const drag = pointerDrag;
  pointerDrag = null;

  if (!drag || drag.pointerId !== event.pointerId) return;

  if (osmdHost.hasPointerCapture(event.pointerId)) {
    osmdHost.releasePointerCapture(event.pointerId);
  }

  const distance = Math.hypot(
    event.clientX - drag.clientX,
    event.clientY - drag.clientY,
  );
  if (distance <= DRAG_THRESHOLD_PX || !canvasIndex) return;

  const end = pointerToSvgPoint(event.clientX, event.clientY);
  if (!end) return;

  let selection = selectionForMeasureDrag(
    canvasIndex,
    drag.start,
    end,
  );

  if (
    selection?.type === "range" &&
    selection.startMeasureNumber === selection.endMeasureNumber
  ) {
    selection = {
      type: "measure",
      partId: selection.partId,
      measureNumber: selection.startMeasureNumber,
    };
  }

  clearInputCaret("드래그 선택");
  suppressNextClick = true;
  setSelection(selection);
});

osmdHost.addEventListener("pointercancel", (event) => {
  if (pointerDrag?.pointerId === event.pointerId) {
    pointerDrag = null;
  }
});

osmdHost.addEventListener("click", (event) => {
  if (suppressNextClick) {
    suppressNextClick = false;
    return;
  }
  if (!canvasIndex || event.detail > 1) return;

  const point = pointerToSvgPoint(event.clientX, event.clientY);
  if (!point) return;

  if (event.altKey) {
    const currentDuration =
      inputState?.caret.duration ?? currentDivisions;
    const currentDots = inputState?.currentDots ?? 0;
    const caret = caretFromPoint(
      canvasIndex,
      point,
      geometryProvider,
      currentDuration,
      currentDots,
    );

    if (!caret) {
      log("Alt+클릭 위치에 입력 커서를 놓을 수 없습니다.");
      return;
    }

    inputState = refreshInputClef({
      caret,
      currentType:
        inputState?.currentType ??
        noteTypeForDuration(currentDuration, currentDivisions),
      currentDots,
      pendingAlter: inputState?.pendingAlter ?? null,
      lastPitch: inputState?.lastPitch ?? null,
      caretAtEnd: false,
    });
    rebuildCaretIndicator();
    log(`입력 커서 배치: ${caretDescription(inputState)}`);
    syncShell();
    osmdHost.focus();
    return;
  }

  clearInputCaret("마우스 선택");
  setSelection(
    selectionForClick(
      canvasIndex,
      point,
      currentSelection,
      event.shiftKey,
      1,
    ),
  );
  osmdHost.focus();
});

osmdHost.addEventListener("dblclick", (event) => {
  if (!canvasIndex || event.altKey) return;

  const point = pointerToSvgPoint(event.clientX, event.clientY);
  if (!point) return;

  clearInputCaret("마디 선택");
  setSelection(
    selectionForClick(
      canvasIndex,
      point,
      currentSelection,
      event.shiftKey,
      2,
    ),
  );
  osmdHost.focus();
});

osmdHost.addEventListener("keydown", async (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;

  if (isInputKey(event.key)) {
    if (event.key === " ") event.preventDefault();
    resultRevisionBeforeRest = session.revision;

    try {
      await handleInputKey(event);
    } catch (error) {
      log(
        `입력 처리 오류: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    syncShell();
    return;
  }

  const keys = [
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "ArrowDown",
    "Home",
    "End",
    "Escape",
  ] as const;
  const key = keys.find((candidate) => candidate === event.key);

  if (!key || !canvasIndex) return;

  event.preventDefault();

  if (inputState) {
    if (key === "Escape") {
      clearInputCaret("Escape");
      return;
    }

    inputState = refreshInputClef(
      moveCaret(inputState, session.index, key),
    );
    rebuildCaretIndicator();
    log(`입력 커서 이동: ${caretDescription(inputState)}`);
    syncShell();
    return;
  }

  setSelection(
    navigateSelection(canvasIndex, currentSelection, key),
  );
});

document.addEventListener("keydown", async (event) => {
  const target = event.target;
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  ) {
    return;
  }

  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;

  const key = event.key.toLowerCase();
  const undoRequested = key === "z" && !event.shiftKey;
  const redoRequested =
    key === "y" || (key === "z" && event.shiftKey);

  if (!undoRequested && !redoRequested) return;

  event.preventDefault();

  if (undoRequested) {
    await doUndo();
  } else {
    await doRedo();
  }
});


// ---- 피그마 화면 셸 연결 (figma-shell.ts) ----
function figmaNotes(): FigmaNoteEvent[] {
  const events: FigmaNoteEvent[] = [];
  const divisions = currentDivisions || 1;
  session.score.parts.forEach((part, partIndex) => {
    let beat = 0;
    for (const measure of part.measures) {
      let cursor = beat;
      let measureEnd = beat;
      for (const item of measure.items) {
        if (item.kind === "backup") {
          cursor -= item.duration / divisions;
          continue;
        }
        if (item.kind !== "note") continue;
        const dur = (item.duration ?? 0) / divisions;
        if (!item.rest && item.step && item.octave !== undefined) {
          const base: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
          const midi = 12 * (item.octave + 1) + (base[item.step] ?? 0) + (item.alter ?? 0);
          events.push({ partIndex, midi, start: item.chord ? cursor - dur : cursor, dur: Math.max(dur, 0.1) });
        }
        if (!item.chord && !item.grace) {
          cursor += dur;
          measureEnd = Math.max(measureEnd, cursor);
        }
      }
      beat = Math.max(measureEnd, beat);
    }
  });
  return events.sort((a, b) => a.start - b.start);
}

const figmaBridge: FigmaBridge = {
  info() {
    const xml = session.serialize();
    const tempoMatch = xml.match(/<per-minute[^>]*>\s*(\d+)\s*<\/per-minute>/i);
    const fifthsMatch = xml.match(/<fifths[^>]*>\s*(-?\d+)\s*<\/fifths>/i);
    return {
      title: session.score.title ?? "",
      movementTitle: session.score.movementTitle ?? "",
      composer: session.score.composer ?? "",
      fileName: fileState?.fileName ?? "",
      parts: session.score.parts.map((p) => ({ id: p.id, name: p.name ?? "" })),
      tempo: tempoMatch ? Number(tempoMatch[1]) : null,
      keyFifths: fifthsMatch ? Number(fifthsMatch[1]) : null,
      measures: session.score.parts[0]?.measures.length ?? 0,
      divisions: currentDivisions,
      xml,
    };
  },
  notes: figmaNotes,
  async loadXml(xml, fileName) {
    await loadScoreFromXml(xml, fileName, null, { kind: "user", title: fileName });
  },
  async loadSample() {
    await loadScore("/satb-bars31-57.musicxml");
  },
  exportPdf() { handlePrint(); },
  exportMidi(partIndex) {
    if (partIndex === null) { handleExportMidi(); return; }
    const part = session.score.parts[partIndex];
    if (!part) return;
    const bytes = scoreToMidi({ ...session.score, parts: [part] }, {
      divisions: currentDivisions,
      tempoBpm: scoreTempoBpm(session.serialize()),
    });
    triggerBlobDownload(new Blob([new Uint8Array(bytes)], { type: "audio/midi" }), `${exportBaseName()}-part${partIndex + 1}.mid`);
  },
  musicXmlFor(partIndex) {
    const xml = session.serialize();
    if (partIndex === null) return xml;
    const part = session.score.parts[partIndex];
    if (!part) return xml;
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    doc.querySelectorAll("part-list > score-part").forEach((el) => {
      if (el.getAttribute("id") !== part.id) el.remove();
    });
    doc.querySelectorAll("part").forEach((el) => {
      if (el.getAttribute("id") !== part.id) el.remove();
    });
    return new XMLSerializer().serializeToString(doc);
  },
  async transposeAll(semitones) {
    for (const part of session.score.parts) {
      const measures = part.measures;
      if (measures.length === 0) continue;
      const lanes = new Set<string>();
      for (const measure of measures) {
        for (const item of measure.items) {
          if (item.kind === "note") lanes.add(`${item.staff}:${item.voice}`);
        }
      }
      for (const lane of lanes) {
        const [staff, voice] = lane.split(":").map(Number);
        await applyEditorCommand({
          type: "TransposeRange",
          target: {
            type: "range",
            partId: part.id,
            startMeasureNumber: measures[0].number,
            endMeasureNumber: measures[measures.length - 1].number,
            staff,
            voice,
          },
          parameters: { semitones },
          preconditions: { expectedRevision: session.revision },
          metadata: { source: "user", label: "조옮김" },
        }, `조옮김 ${semitones > 0 ? "+" : ""}${semitones}반음`);
      }
    }
    return true;
  },
  openCopilot() { showSideSheetTab("copilot"); },
  openInstruments() { openChangeInstrumentDialog(); },
  openScoreInfo() { openScoreInfoDialog("score-info"); },
  mountEditor(host) {
    const main = document.querySelector("body > main") ?? document.querySelector("main:not(#figma-app main)");
    if (main && main.parentElement !== host) host.append(main);
  },
  unmountEditor() {
    const main = document.querySelector("#fx-editor-host > main") ?? document.querySelector("body > main");
    const anchor = document.getElementById("panel-sources");
    if (main && anchor && main.parentElement !== document.body) document.body.insertBefore(main, anchor);
  },
  applyDisplaySettings(values) {
    const opts: Record<string, unknown> = {};
    if (values["제목 표시 Show title"]) opts.drawTitle = values["제목 표시 Show title"] === "켜짐";
    if (values["마디 번호 Bar numbers"]) opts.drawMeasureNumbers = values["마디 번호 Bar numbers"] !== "Off";
    if (Object.keys(opts).length > 0) {
      (osmd as unknown as { setOptions(o: Record<string, unknown>): void }).setOptions(opts);
      void render(session.serialize());
    }
  },
};
(window as unknown as { __figmaBridge: FigmaBridge }).__figmaBridge = figmaBridge;

init().then(() => initFigmaShell()).catch((error) => log("오류: " + error));
