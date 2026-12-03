import {
  menuItemEnabled,
  type MenuAction,
  type MenuEnabledWhen,
} from "./menu-model.ts";

export type ToolbarItemKind = "button" | "toggle";

export interface ToolbarItem {
  id: string;
  label: string;
  action: MenuAction;
  enabledWhen: MenuEnabledWhen;
  shortcut?: string;
  kind: ToolbarItemKind;
}

export interface ToolbarGroup {
  id: string;
  label: string;
  priority: number;
  items: ToolbarItem[];
}

export const ITEM_WIDTH_PX = 40;
export const GROUP_GAP_PX = 8;
export const TOOLBAR_PADDING_PX = 16;

interface ToolbarEnablementContext {
  hasSelection: boolean;
  hasCaret: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

function button(
  id: string,
  label: string,
  action: MenuAction,
  enabledWhen: MenuEnabledWhen = "always",
  shortcut?: string,
): ToolbarItem {
  return {
    id,
    label,
    action,
    enabledWhen,
    kind: "button",
    ...(shortcut === undefined ? {} : { shortcut }),
  };
}

function toggle(
  id: string,
  label: string,
  action: MenuAction,
): ToolbarItem {
  return {
    id,
    label,
    action,
    enabledWhen: "always",
    kind: "toggle",
  };
}

export function toolbarGroups(): ToolbarGroup[] {
  return [
    {
      id: "history",
      label: "실행 기록",
      priority: 1,
      items: [
        button("undo", "실행 취소", "undo", "canUndo", "Ctrl/Cmd+Z"),
        button("redo", "다시 실행", "redo", "canRedo"),
      ],
    },
    {
      id: "selection",
      label: "선택",
      priority: 2,
      items: [
        button(
          "select-measure",
          "마디 선택",
          "selectMeasure",
          "hasSelection",
        ),
      ],
    },
    {
      id: "noteInput",
      label: "음표 입력",
      priority: 1,
      items: [
        button(
          "input-whole",
          "온음표",
          "inputDuration:whole",
          "hasCaret",
          "6",
        ),
        button(
          "input-half",
          "2분음표",
          "inputDuration:half",
          "hasCaret",
          "5",
        ),
        button(
          "input-quarter",
          "4분음표",
          "inputDuration:quarter",
          "hasCaret",
          "4",
        ),
        button(
          "input-eighth",
          "8분음표",
          "inputDuration:eighth",
          "hasCaret",
          "3",
        ),
        button(
          "input-16th",
          "16분음표",
          "inputDuration:16th",
          "hasCaret",
          "2",
        ),
        button(
          "input-32nd",
          "32분음표",
          "inputDuration:32nd",
          "hasCaret",
          "1",
        ),
        button("input-dot", "점", "inputDot", "hasCaret", "."),
        button(
          "input-double-dot",
          "겹점",
          "inputDoubleDot",
          "hasCaret",
          ":",
        ),
        button("input-sharp", "샾", "inputSharp", "hasCaret", "#"),
        button("input-flat", "플랫", "inputFlat", "hasCaret", "-"),
        button(
          "input-natural",
          "제자리표",
          "inputNatural",
          "hasCaret",
          "n",
        ),
        button("input-rest", "쉼표", "inputRest", "hasCaret", "Space"),
      ],
    },
    {
      id: "voice",
      label: "보이스",
      priority: 3,
      items: [
        button("voice-1", "보이스 1", "noop"),
        button("voice-2", "보이스 2", "noop"),
        button("voice-3", "보이스 3", "noop"),
        button("voice-4", "보이스 4", "noop"),
        button("voice-all", "보이스 전체", "noop"),
      ],
    },
    {
      id: "structure",
      label: "구조",
      priority: 4,
      items: [
        button("switch-score", "악보 전환", "switchScore"),
        button("add-measure", "마디 추가", "noop"),
        button("clef", "음자리표", "noop"),
        button("key-signature", "조표", "noop"),
        button("time-signature", "박자표", "noop"),
      ],
    },
    {
      id: "text",
      label: "텍스트",
      priority: 5,
      items: [
        button("text", "텍스트", "noop"),
        button("lyrics", "가사", "addLyric", "hasSelection"),
        button("chord-symbol", "코드 기호", "noop"),
      ],
    },
    {
      id: "lines",
      label: "선",
      priority: 5,
      items: [
        button("slur", "슬러", "noop"),
        button("hairpin", "헤어핀", "noop"),
      ],
    },
    {
      id: "playback",
      label: "재생",
      priority: 6,
      items: [
        button("play", "재생", "noop"),
        button("stop", "정지", "noop"),
        button("loop", "루프", "noop"),
      ],
    },
    {
      id: "view",
      label: "보기",
      priority: 2,
      items: [
        toggle("toggle-keypad", "키패드", "togglePanel:keypad"),
        toggle(
          "toggle-inspector",
          "인스펙터",
          "togglePanel:inspector",
        ),
        toggle("toggle-copilot", "코파일럿", "togglePanel:copilot"),
        toggle(
          "toggle-youtube",
          "유튜브 초안",
          "togglePanel:youtube",
        ),
        toggle(
          "toggle-navigator",
          "네비게이터",
          "togglePanel:navigator",
        ),
        toggle(
          "toggle-timeline",
          "타임라인",
          "togglePanel:timeline",
        ),
        toggle(
          "toggle-keyboard",
          "키보드",
          "togglePanel:keyboard",
        ),
        toggle("score-only", "악보만 보기", "scoreOnly"),
        button("zoom-out", "축소", "zoomOut"),
        button("zoom-in", "확대", "zoomIn"),
      ],
    },
  ];
}

export function toolbarItemEnabled(
  item: ToolbarItem,
  context: ToolbarEnablementContext,
): boolean {
  return menuItemEnabled(item, context);
}

export function flattenToolbarItems(
  groups: ToolbarGroup[],
): ToolbarItem[] {
  return groups.flatMap((group) => group.items);
}

export function toolbarOverflow(
  groups: ToolbarGroup[],
  availableWidthPx: number,
): { visible: ToolbarItem[]; overflow: ToolbarItem[] } {
  const orderedGroups = groups
    .map((group, index) => ({ group, index }))
    .sort(
      (left, right) =>
        left.group.priority - right.group.priority ||
        left.index - right.index,
    )
    .map(({ group }) => group);

  const allItems = flattenToolbarItems(orderedGroups);

  if (availableWidthPx < 120) {
    return {
      visible: [],
      overflow: allItems,
    };
  }

  const budget = Math.max(
    0,
    availableWidthPx - TOOLBAR_PADDING_PX,
  );
  const visible: ToolbarItem[] = [];
  const overflow: ToolbarItem[] = [];
  let usedWidth = 0;
  let visibleGroupCount = 0;
  let overflowing = false;

  for (const group of orderedGroups) {
    if (overflowing) {
      overflow.push(...group.items);
      continue;
    }

    let groupHasVisibleItem = false;

    for (const item of group.items) {
      if (overflowing) {
        overflow.push(item);
        continue;
      }

      const groupGap =
        !groupHasVisibleItem && visibleGroupCount > 0
          ? GROUP_GAP_PX
          : 0;
      const itemCost = groupGap + ITEM_WIDTH_PX;

      if (usedWidth + itemCost > budget) {
        overflowing = true;
        overflow.push(item);
        continue;
      }

      usedWidth += itemCost;
      visible.push(item);

      if (!groupHasVisibleItem) {
        groupHasVisibleItem = true;
        visibleGroupCount += 1;
      }
    }
  }

  return { visible, overflow };
}
