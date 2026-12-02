export type PanelId =
  | "keypad"
  | "inspector"
  | "copilot"
  | "youtube"
  | "navigator"
  | "timeline"
  | "keyboard";

export type LeftRailTab =
  | "navigator"
  | "instruments"
  | "parts"
  | "pages";

export type RightSheetTab =
  | "properties"
  | "input"
  | "comments"
  | "copilot";

export type BottomDockTab = "timeline" | "mixer";

export interface LayoutState {
  leftRailOpen: boolean;
  leftRailTab: LeftRailTab;
  leftRailWidth: number;
  rightSheetOpen: boolean;
  rightSheetTab: RightSheetTab;
  rightSheetWidth: number;
  bottomDockOpen: boolean;
  bottomDockTab: BottomDockTab;
  panels: Record<PanelId, boolean>;
}

export interface LayoutStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const LAYOUT_STORAGE_KEY =
  "orchestration-score.layout.v1";
export const LEFT_RAIL_WIDTH_DEFAULT = 240;
export const LEFT_RAIL_WIDTH_COLLAPSED = 56;
export const RIGHT_SHEET_WIDTH_DEFAULT = 320;
export const RIGHT_SHEET_WIDTH_MIN = 280;
export const RIGHT_SHEET_WIDTH_MAX = 420;

const PANEL_IDS: readonly PanelId[] = [
  "keypad",
  "inspector",
  "copilot",
  "youtube",
  "navigator",
  "timeline",
  "keyboard",
];

const LEFT_RAIL_TABS: readonly LeftRailTab[] = [
  "navigator",
  "instruments",
  "parts",
  "pages",
];

const RIGHT_SHEET_TABS: readonly RightSheetTab[] = [
  "properties",
  "input",
  "comments",
  "copilot",
];

const BOTTOM_DOCK_TABS: readonly BottomDockTab[] = [
  "timeline",
  "mixer",
];

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function clampLeftRailWidth(width: number): number {
  return clamp(
    width,
    LEFT_RAIL_WIDTH_COLLAPSED,
    LEFT_RAIL_WIDTH_DEFAULT,
  );
}

function clampRightSheetWidth(width: number): number {
  return clamp(
    width,
    RIGHT_SHEET_WIDTH_MIN,
    RIGHT_SHEET_WIDTH_MAX,
  );
}

function normalizeWidths(state: LayoutState): LayoutState {
  return {
    ...state,
    leftRailWidth: clampLeftRailWidth(state.leftRailWidth),
    rightSheetWidth: clampRightSheetWidth(state.rightSheetWidth),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isLeftRailTab(value: unknown): value is LeftRailTab {
  return (
    typeof value === "string" &&
    (LEFT_RAIL_TABS as readonly string[]).includes(value)
  );
}

function isRightSheetTab(value: unknown): value is RightSheetTab {
  return (
    typeof value === "string" &&
    (RIGHT_SHEET_TABS as readonly string[]).includes(value)
  );
}

function isBottomDockTab(value: unknown): value is BottomDockTab {
  return (
    typeof value === "string" &&
    (BOTTOM_DOCK_TABS as readonly string[]).includes(value)
  );
}

function numberOrDefault(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : fallback;
}

export function createDefaultLayoutState(): LayoutState {
  return {
    leftRailOpen: true,
    leftRailTab: "navigator",
    leftRailWidth: LEFT_RAIL_WIDTH_DEFAULT,
    rightSheetOpen: true,
    rightSheetTab: "properties",
    rightSheetWidth: RIGHT_SHEET_WIDTH_DEFAULT,
    bottomDockOpen: false,
    bottomDockTab: "timeline",
    panels: {
      keypad: true,
      inspector: true,
      copilot: true,
      youtube: true,
      navigator: true,
      timeline: true,
      keyboard: true,
    },
  };
}

export function toggleLeftRail(state: LayoutState): LayoutState {
  return normalizeWidths({
    ...state,
    leftRailOpen: !state.leftRailOpen,
  });
}

export function setLeftRailTab(
  state: LayoutState,
  tab: LeftRailTab,
): LayoutState {
  return normalizeWidths({
    ...state,
    leftRailTab: tab,
  });
}

export function toggleRightSheet(state: LayoutState): LayoutState {
  return normalizeWidths({
    ...state,
    rightSheetOpen: !state.rightSheetOpen,
  });
}

export function setRightSheetTab(
  state: LayoutState,
  tab: RightSheetTab,
): LayoutState {
  return normalizeWidths({
    ...state,
    rightSheetTab: tab,
  });
}

export function toggleBottomDock(state: LayoutState): LayoutState {
  return normalizeWidths({
    ...state,
    bottomDockOpen: !state.bottomDockOpen,
  });
}

export function setBottomDockTab(
  state: LayoutState,
  tab: BottomDockTab,
): LayoutState {
  return normalizeWidths({
    ...state,
    bottomDockTab: tab,
  });
}

export function setPanelVisible(
  state: LayoutState,
  panelId: PanelId,
  visible: boolean,
): LayoutState {
  return normalizeWidths({
    ...state,
    panels: {
      ...state.panels,
      [panelId]: visible,
    },
  });
}

export function setLeftRailWidth(
  state: LayoutState,
  width: number,
): LayoutState {
  return normalizeWidths({
    ...state,
    leftRailWidth: clampLeftRailWidth(width),
  });
}

export function setRightSheetWidth(
  state: LayoutState,
  width: number,
): LayoutState {
  return normalizeWidths({
    ...state,
    rightSheetWidth: clampRightSheetWidth(width),
  });
}

export function serializeLayoutState(state: LayoutState): string {
  return JSON.stringify(normalizeWidths(state));
}

export function deserializeLayoutState(
  raw: string | null,
): LayoutState {
  const defaults = createDefaultLayoutState();

  if (raw === null) {
    return defaults;
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    return defaults;
  }

  if (!isRecord(parsed)) {
    return defaults;
  }

  const parsedPanels = isRecord(parsed.panels)
    ? parsed.panels
    : {};
  const panels = { ...defaults.panels };

  for (const panelId of PANEL_IDS) {
    if (typeof parsedPanels[panelId] === "boolean") {
      panels[panelId] = parsedPanels[panelId];
    }
  }

  return {
    leftRailOpen:
      typeof parsed.leftRailOpen === "boolean"
        ? parsed.leftRailOpen
        : defaults.leftRailOpen,
    leftRailTab: isLeftRailTab(parsed.leftRailTab)
      ? parsed.leftRailTab
      : defaults.leftRailTab,
    leftRailWidth: clampLeftRailWidth(
      numberOrDefault(
        parsed.leftRailWidth,
        defaults.leftRailWidth,
      ),
    ),
    rightSheetOpen:
      typeof parsed.rightSheetOpen === "boolean"
        ? parsed.rightSheetOpen
        : defaults.rightSheetOpen,
    rightSheetTab: isRightSheetTab(parsed.rightSheetTab)
      ? parsed.rightSheetTab
      : defaults.rightSheetTab,
    rightSheetWidth: clampRightSheetWidth(
      numberOrDefault(
        parsed.rightSheetWidth,
        defaults.rightSheetWidth,
      ),
    ),
    bottomDockOpen:
      typeof parsed.bottomDockOpen === "boolean"
        ? parsed.bottomDockOpen
        : defaults.bottomDockOpen,
    bottomDockTab: isBottomDockTab(parsed.bottomDockTab)
      ? parsed.bottomDockTab
      : defaults.bottomDockTab,
    panels,
  };
}

export function saveLayoutState(
  storage: LayoutStorage,
  state: LayoutState,
): void {
  storage.setItem(
    LAYOUT_STORAGE_KEY,
    serializeLayoutState(state),
  );
}

export function loadLayoutState(
  storage: LayoutStorage,
): LayoutState {
  return deserializeLayoutState(
    storage.getItem(LAYOUT_STORAGE_KEY),
  );
}
