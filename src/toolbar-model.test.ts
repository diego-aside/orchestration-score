import assert from "node:assert/strict";
import test from "node:test";

import {
  GROUP_GAP_PX,
  ITEM_WIDTH_PX,
  TOOLBAR_PADDING_PX,
  flattenToolbarItems,
  toolbarGroups,
  toolbarItemEnabled,
  toolbarOverflow,
} from "./toolbar-model.ts";

test("toolbarGroups는 문서화된 순서로 9개 그룹을 제공한다", () => {
  const groups = toolbarGroups();

  assert.equal(groups.length, 9);
  assert.deepEqual(
    groups.map((group) => group.id),
    [
      "history",
      "selection",
      "noteInput",
      "voice",
      "structure",
      "text",
      "lines",
      "playback",
      "view",
    ],
  );
  assert.ok(groups.every((group) => group.items.length > 0));
});

test("모든 툴바 항목 ID는 고유하다", () => {
  const items = flattenToolbarItems(toolbarGroups());
  const ids = items.map((item) => item.id);

  assert.equal(new Set(ids).size, ids.length);
});

test("toolbarItemEnabled는 편집 컨텍스트를 따른다", () => {
  const items = flattenToolbarItems(toolbarGroups());
  const item = (id: string) => {
    const found = items.find((candidate) => candidate.id === id);
    assert.ok(found, `툴바 항목을 찾을 수 없음: ${id}`);
    return found;
  };

  const disabledContext = {
    hasSelection: false,
    hasCaret: false,
    canUndo: false,
    canRedo: false,
  };

  assert.equal(
    toolbarItemEnabled(item("undo"), disabledContext),
    false,
  );
  assert.equal(
    toolbarItemEnabled(item("redo"), disabledContext),
    false,
  );
  assert.equal(
    toolbarItemEnabled(item("input-quarter"), disabledContext),
    false,
  );
  assert.equal(
    toolbarItemEnabled(item("select-measure"), disabledContext),
    false,
  );

  assert.equal(
    toolbarItemEnabled(item("undo"), {
      ...disabledContext,
      canUndo: true,
    }),
    true,
  );
  assert.equal(
    toolbarItemEnabled(item("redo"), {
      ...disabledContext,
      canRedo: true,
    }),
    true,
  );
  assert.equal(
    toolbarItemEnabled(item("input-quarter"), {
      ...disabledContext,
      hasCaret: true,
    }),
    true,
  );
  assert.equal(
    toolbarItemEnabled(item("select-measure"), {
      ...disabledContext,
      hasSelection: true,
    }),
    true,
  );
});

test("noop 동작을 사용하는 모든 항목은 비활성화된다", () => {
  const noopItems = flattenToolbarItems(toolbarGroups()).filter(
    (item) => item.action === "noop",
  );
  const fullyEnabledContext = {
    hasSelection: true,
    hasCaret: true,
    canUndo: true,
    canRedo: true,
  };

  assert.ok(noopItems.length > 0);

  for (const item of noopItems) {
    assert.equal(
      toolbarItemEnabled(item, fullyEnabledContext),
      false,
      `${item.id} 항목은 비활성화되어야 함`,
    );
  }
});

test("넓은 예산에서는 모든 항목이 표시된다", () => {
  const groups = toolbarGroups();
  const itemCount = flattenToolbarItems(groups).length;
  const requiredWidth =
    TOOLBAR_PADDING_PX +
    itemCount * ITEM_WIDTH_PX +
    (groups.length - 1) * GROUP_GAP_PX;

  const result = toolbarOverflow(groups, requiredWidth);

  assert.equal(result.visible.length, itemCount);
  assert.deepEqual(result.overflow, []);
});

test("좁은 예산에서는 우선순위가 높은 항목부터 표시한다", () => {
  const groups = toolbarGroups();
  const budget =
    TOOLBAR_PADDING_PX + ITEM_WIDTH_PX * 3 + GROUP_GAP_PX;
  const result = toolbarOverflow(groups, budget);

  assert.deepEqual(
    result.visible.map((item) => item.id),
    ["undo", "redo", "input-whole"],
  );
  assert.deepEqual(
    result.overflow.map((item) => item.id),
    flattenToolbarItems([
      groups[2],
      groups[1],
      groups[8],
      groups[3],
      groups[4],
      groups[5],
      groups[6],
      groups[7],
    ])
      .map((item) => item.id)
      .slice(1),
  );
});

test("120px 미만에서는 모든 항목이 오버플로에 들어간다", () => {
  const groups = toolbarGroups();
  const result = toolbarOverflow(groups, 119);
  const expectedOrder = flattenToolbarItems([
    groups[0],
    groups[2],
    groups[1],
    groups[8],
    groups[3],
    groups[4],
    groups[5],
    groups[6],
    groups[7],
  ]);

  assert.deepEqual(result.visible, []);
  assert.deepEqual(result.overflow, expectedOrder);
});

test("flattenToolbarItems 길이는 각 그룹 항목 수의 합과 같다", () => {
  const groups = toolbarGroups();
  const countedItems = groups.reduce(
    (total, group) => total + group.items.length,
    0,
  );

  assert.equal(
    flattenToolbarItems(groups).length,
    countedItems,
  );
});
