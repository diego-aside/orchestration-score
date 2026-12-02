import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { JSDOM } from "jsdom";

import {
  createArticulationDialog,
  type ArticulationDialogHandle,
  type ArticulationDialogResult,
} from "./articulation-dialog.ts";

const dom = new JSDOM("<!doctype html><html><body></body></html>");
const globals = globalThis as unknown as Record<string, unknown>;
const previousGlobals = new Map<string, unknown>();

const DOM_GLOBALS = [
  "window",
  "document",
  "HTMLElement",
  "HTMLButtonElement",
  "HTMLInputElement",
  "HTMLSelectElement",
  "HTMLTextAreaElement",
  "Event",
  "MouseEvent",
] as const;

before(() => {
  for (const name of DOM_GLOBALS) {
    previousGlobals.set(name, globals[name]);
    globals[name] = dom.window[name];
  }
});

beforeEach(() => {
  dom.window.document.body.replaceChildren();
});

after(() => {
  dom.window.close();

  for (const name of DOM_GLOBALS) {
    const previous = previousGlobals.get(name);
    if (previous === undefined) {
      delete globals[name];
    } else {
      globals[name] = previous;
    }
  }
});

function requiredElement<T extends Element>(
  root: ParentNode,
  selector: string,
): T {
  const element = root.querySelector<T>(selector);
  assert.ok(element, `요소를 찾을 수 없습니다: ${selector}`);
  return element;
}

function setSelectValue(root: ParentNode, selector: string, value: string): void {
  const select = requiredElement<HTMLSelectElement>(root, selector);
  select.value = value;
  select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
}

function createDialog(): {
  handle: ArticulationDialogHandle;
  host: HTMLElement;
  results: ArticulationDialogResult[];
  cancels: () => number;
} {
  const host = dom.window.document.createElement("div");
  dom.window.document.body.append(host);
  const results: ArticulationDialogResult[] = [];
  let cancels = 0;
  const handle = createArticulationDialog(host, {
    onConfirm: (result) => {
      results.push(result);
    },
    onCancel: () => {
      cancels += 1;
    },
  });
  return { handle, host, results, cancels: () => cancels };
}

function clickButton(root: ParentNode, selector: string): void {
  const button = requiredElement<HTMLButtonElement>(root, selector);
  button.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
}

test("아티큘레이션 대화상자: 종류를 고르면 확인 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("articulation");
  setSelectValue(host, ".ad-kind", "accent");
  clickButton(host, ".ad-confirm");
  assert.deepEqual(results, [{ mode: "articulation", kind: "accent" }]);
});

test("아티큘레이션 대화상자: 제거 버튼을 누르면 제거 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("articulation");
  setSelectValue(host, ".ad-kind", "staccato");
  clickButton(host, ".ad-remove");
  assert.deepEqual(results, [
    { mode: "articulation-remove", kind: "staccato" },
  ]);
});

test("트레몰로 대화상자: 줄 수를 고르면 확인 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("tremolo");
  setSelectValue(host, ".ad-marks", "2");
  clickButton(host, ".ad-confirm");
  assert.deepEqual(results, [{ mode: "tremolo", marks: 2 }]);
});

test("트레몰로 대화상자: 제거 버튼을 누르면 제거 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("tremolo");
  clickButton(host, ".ad-remove");
  assert.deepEqual(results, [{ mode: "tremolo-remove" }]);
});

test("음표머리 대화상자: 종류를 고르면 확인 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("notehead");
  setSelectValue(host, ".ad-notehead", "diamond");
  clickButton(host, ".ad-confirm");
  assert.deepEqual(results, [{ mode: "notehead", notehead: "diamond" }]);
});

test("음표머리 대화상자: 제거 버튼을 누르면 제거 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("notehead");
  clickButton(host, ".ad-remove");
  assert.deepEqual(results, [{ mode: "notehead-remove" }]);
});

test("취소 버튼을 누르면 취소가 기록된다", () => {
  const { handle, host, cancels } = createDialog();
  handle.open("articulation");
  clickButton(host, ".ad-cancel");
  assert.equal(cancels(), 1);
});
