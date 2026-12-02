import assert from "node:assert/strict";
import test from "node:test";

import {
  MENU_IDS,
  findMenuItem,
  flattenMenuItems,
  menuItemEnabled,
  menuModel,
  type MenuItem,
} from "./menu-model.ts";

test("10개 메뉴가 지정된 순서로 제공된다", () => {
  const menus = menuModel();

  assert.equal(menus.length, 10);
  assert.deepEqual(
    menus.map((menu) => menu.id),
    [...MENU_IDS],
  );
});

test("모든 메뉴 항목 id는 전체 모델에서 고유하다", () => {
  const items = flattenMenuItems(menuModel());
  const ids = items.map((item) => item.id);

  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) {
    assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  }
});

test("모든 메뉴와 항목의 label은 비어 있지 않은 한글 또는 영문 텍스트이다", () => {
  const menus = menuModel();
  const textPattern = /[가-힣A-Za-z]/;

  for (const menu of menus) {
    assert.ok(menu.label.trim().length > 0);
    assert.match(menu.label, textPattern);
  }

  for (const item of flattenMenuItems(menus)) {
    assert.ok(item.label.trim().length > 0);
    assert.match(item.label, textPattern);
  }
});

test("findMenuItem은 중첩 항목을 깊이 우선으로 찾고 없으면 null을 반환한다", () => {
  const menus = menuModel();

  assert.equal(findMenuItem(menus, "file-export-musicxml")?.label, "MusicXML");
  assert.equal(findMenuItem(menus, "view-zoom-in")?.action, "zoomIn");
  assert.equal(findMenuItem(menus, "no-such-item"), null);
});

test("menuItemEnabled는 각 활성화 조건을 컨텍스트에서 읽는다", () => {
  const context = {
    hasSelection: false,
    hasCaret: true,
    canUndo: false,
    canRedo: true,
  };

  const item = (
    enabledWhen: MenuItem["enabledWhen"],
    action: MenuItem["action"] = "saveFile"
  ): MenuItem => ({
    id: `condition-${enabledWhen}`,
    label: "조건",
    action,
    enabledWhen,
  });

  assert.equal(menuItemEnabled(item("always"), context), true);
  assert.equal(menuItemEnabled(item("hasSelection"), context), false);
  assert.equal(menuItemEnabled(item("hasCaret"), context), true);
  assert.equal(menuItemEnabled(item("canUndo"), context), false);
  assert.equal(menuItemEnabled(item("canRedo"), context), true);

  const oppositeContext = {
    hasSelection: true,
    hasCaret: false,
    canUndo: true,
    canRedo: false,
  };

  assert.equal(menuItemEnabled(item("hasSelection"), oppositeContext), true);
  assert.equal(menuItemEnabled(item("hasCaret"), oppositeContext), false);
  assert.equal(menuItemEnabled(item("canUndo"), oppositeContext), true);
  assert.equal(menuItemEnabled(item("canRedo"), oppositeContext), false);
});

test("모든 noop 항목은 menuItemEnabled에서 비활성화된다", () => {
  const context = {
    hasSelection: true,
    hasCaret: true,
    canUndo: true,
    canRedo: true,
  };
  const noopItems = flattenMenuItems(menuModel()).filter(
    (item) => item.action === "noop",
  );

  assert.ok(noopItems.length > 0);
  for (const item of noopItems) {
    assert.equal(menuItemEnabled(item, context), false, item.id);
  }
});

test("flattenMenuItems 길이는 재귀적으로 센 항목 수와 같다", () => {
  const menus = menuModel();

  const countItems = (items: MenuItem[]): number =>
    items.reduce(
      (total, item) =>
        total + 1 + (item.children === undefined ? 0 : countItems(item.children)),
      0,
    );

  const counted = menus.reduce(
    (total, menu) => total + countItems(menu.items),
    0,
  );

  assert.equal(flattenMenuItems(menus).length, counted);
});
