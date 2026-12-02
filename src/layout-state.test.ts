import assert from "node:assert/strict";
import test from "node:test";

import {
  LAYOUT_STORAGE_KEY,
  LEFT_RAIL_WIDTH_COLLAPSED,
  LEFT_RAIL_WIDTH_DEFAULT,
  RIGHT_SHEET_WIDTH_DEFAULT,
  RIGHT_SHEET_WIDTH_MAX,
  RIGHT_SHEET_WIDTH_MIN,
  createDefaultLayoutState,
  deserializeLayoutState,
  loadLayoutState,
  saveLayoutState,
  serializeLayoutState,
  setBottomDockTab,
  setLeftRailTab,
  setLeftRailWidth,
  setPanelVisible,
  setRightSheetTab,
  setRightSheetWidth,
  toggleBottomDock,
  toggleLeftRail,
  toggleRightSheet,
  type LayoutStorage,
} from "./layout-state.ts";

class MapStorage implements LayoutStorage {
  readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

test("기본 레이아웃은 명세와 일치한다", () => {
  assert.deepEqual(createDefaultLayoutState(), {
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
  });
});

test("토글은 새 객체를 반환하고 입력 상태를 변경하지 않는다", () => {
  const original = createDefaultLayoutState();
  const snapshot = structuredClone(original);

  const left = toggleLeftRail(original);
  const right = toggleRightSheet(original);
  const bottom = toggleBottomDock(original);

  assert.notStrictEqual(left, original);
  assert.notStrictEqual(right, original);
  assert.notStrictEqual(bottom, original);

  assert.equal(left.leftRailOpen, false);
  assert.equal(right.rightSheetOpen, false);
  assert.equal(bottom.bottomDockOpen, true);
  assert.deepEqual(original, snapshot);
});

test("탭 설정 함수는 새 상태에 지정된 탭을 적용한다", () => {
  const original = createDefaultLayoutState();

  const left = setLeftRailTab(original, "parts");
  const right = setRightSheetTab(original, "comments");
  const bottom = setBottomDockTab(original, "mixer");

  assert.notStrictEqual(left, original);
  assert.notStrictEqual(right, original);
  assert.notStrictEqual(bottom, original);
  assert.equal(left.leftRailTab, "parts");
  assert.equal(right.rightSheetTab, "comments");
  assert.equal(bottom.bottomDockTab, "mixer");
  assert.equal(original.leftRailTab, "navigator");
  assert.equal(original.rightSheetTab, "properties");
  assert.equal(original.bottomDockTab, "timeline");
});

test("setPanelVisible은 지정한 패널만 변경한다", () => {
  const original = createDefaultLayoutState();
  const updated = setPanelVisible(
    original,
    "youtube",
    false,
  );

  assert.notStrictEqual(updated, original);
  assert.notStrictEqual(updated.panels, original.panels);
  assert.equal(updated.panels.youtube, false);
  assert.deepEqual(
    {
      ...updated.panels,
      youtube: true,
    },
    original.panels,
  );
  assert.equal(original.panels.youtube, true);
});

test("왼쪽 레일 너비는 양 끝에서 제한된다", () => {
  const state = createDefaultLayoutState();

  assert.equal(
    setLeftRailWidth(state, -100).leftRailWidth,
    LEFT_RAIL_WIDTH_COLLAPSED,
  );
  assert.equal(
    setLeftRailWidth(state, 1_000).leftRailWidth,
    LEFT_RAIL_WIDTH_DEFAULT,
  );
  assert.equal(
    setLeftRailWidth(state, 180).leftRailWidth,
    180,
  );
});

test("오른쪽 시트 너비는 양 끝에서 제한된다", () => {
  const state = createDefaultLayoutState();

  assert.equal(
    setRightSheetWidth(state, -100).rightSheetWidth,
    RIGHT_SHEET_WIDTH_MIN,
  );
  assert.equal(
    setRightSheetWidth(state, 1_000).rightSheetWidth,
    RIGHT_SHEET_WIDTH_MAX,
  );
  assert.equal(
    setRightSheetWidth(state, 350).rightSheetWidth,
    350,
  );
});

test("직렬화와 역직렬화가 상태를 왕복 보존한다", () => {
  let state = createDefaultLayoutState();
  state = toggleLeftRail(state);
  state = setLeftRailTab(state, "pages");
  state = setRightSheetTab(state, "copilot");
  state = setRightSheetWidth(state, 390);
  state = toggleBottomDock(state);
  state = setBottomDockTab(state, "mixer");
  state = setPanelVisible(state, "keyboard", false);

  assert.deepEqual(
    deserializeLayoutState(serializeLayoutState(state)),
    state,
  );
});

test("잘못된 JSON과 null은 안전한 기본값을 반환한다", () => {
  const defaults = createDefaultLayoutState();

  assert.deepEqual(
    deserializeLayoutState("not json"),
    defaults,
  );
  assert.deepEqual(deserializeLayoutState(null), defaults);
});

test("잘못된 필드는 해당 기본값으로 대체된다", () => {
  const defaults = createDefaultLayoutState();

  assert.deepEqual(
    deserializeLayoutState('{"leftRailOpen":"yes"}'),
    defaults,
  );
});

test("누락되거나 손상된 일부 필드는 나머지 유효한 값을 보존한다", () => {
  const restored = deserializeLayoutState(
    JSON.stringify({
      leftRailOpen: false,
      leftRailTab: "wrong",
      rightSheetWidth: 999,
      panels: {
        keypad: false,
        inspector: "yes",
      },
    }),
  );

  assert.equal(restored.leftRailOpen, false);
  assert.equal(restored.leftRailTab, "navigator");
  assert.equal(
    restored.rightSheetWidth,
    RIGHT_SHEET_WIDTH_MAX,
  );
  assert.equal(restored.panels.keypad, false);
  assert.equal(restored.panels.inspector, true);
  assert.equal(restored.panels.keyboard, true);
});

test("Map 기반 저장소를 통해 저장하고 불러올 수 있다", () => {
  const storage = new MapStorage();
  let state = createDefaultLayoutState();

  state = setLeftRailWidth(state, 160);
  state = setPanelVisible(state, "copilot", false);
  state = toggleBottomDock(state);

  saveLayoutState(storage, state);

  assert.equal(
    storage.values.get(LAYOUT_STORAGE_KEY),
    serializeLayoutState(state),
  );
  assert.deepEqual(loadLayoutState(storage), state);
});
