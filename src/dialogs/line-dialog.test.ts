import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { JSDOM } from "jsdom";

import {
  createLineDialog,
  type LineDialogHandle,
  type LineDialogResult,
} from "./line-dialog.ts";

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

function setInputValue(root: ParentNode, selector: string, value: string): void {
  const input = requiredElement<HTMLInputElement>(root, selector);
  input.value = value;
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
}

function createDialog(): {
  handle: LineDialogHandle;
  host: HTMLElement;
  results: LineDialogResult[];
  cancels: () => number;
} {
  const host = dom.window.document.createElement("div");
  dom.window.document.body.append(host);
  const results: LineDialogResult[] = [];
  let cancels = 0;
  const handle = createLineDialog(host, {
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

test("헤어핀 대화상자: 종류를 고르면 확인 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("hairpin");
  setSelectValue(host, ".ld-kind", "diminuendo");
  clickButton(host, ".ld-confirm");
  assert.deepEqual(results, [{ mode: "hairpin", kind: "diminuendo" }]);
});

test("엔딩 대화상자: 번호와 종류를 입력하면 확인 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("ending");
  setInputValue(host, ".ld-number", "2");
  setSelectValue(host, ".ld-type", "stop");
  clickButton(host, ".ld-confirm");
  assert.deepEqual(results, [
    { mode: "ending", number: "2", type: "stop" },
  ]);
});

test("엔딩 대화상자: 번호가 비어 있으면 오류를 보여주고 결과를 내지 않는다", () => {
  const { handle, host, results } = createDialog();
  handle.open("ending");
  setInputValue(host, ".ld-number", "   ");
  clickButton(host, ".ld-confirm");
  assert.equal(results.length, 0);
  assert.match(
    requiredElement(host, ".ld-errors").textContent ?? "",
    /엔딩 번호/,
  );
});

test("반복 대화상자: 방향과 횟수를 입력하면 확인 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("repeat");
  setSelectValue(host, ".ld-location", "right");
  setSelectValue(host, ".ld-direction", "backward");
  setInputValue(host, ".ld-times", "2");
  clickButton(host, ".ld-confirm");
  assert.deepEqual(results, [
    { mode: "repeat", location: "right", direction: "backward", times: 2 },
  ]);
});

test("반복 대화상자: 횟수를 비워두면 횟수 없이 확인 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("repeat");
  clickButton(host, ".ld-confirm");
  assert.deepEqual(results, [
    { mode: "repeat", location: "right", direction: "forward" },
  ]);
});

test("반복 대화상자: 제거 버튼을 누르면 제거 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("repeat");
  setSelectValue(host, ".ld-location", "left");
  clickButton(host, ".ld-remove");
  assert.deepEqual(results, [{ mode: "repeat-remove", location: "left" }]);
});

test("취소 버튼을 누르면 취소가 기록된다", () => {
  const { handle, host, cancels } = createDialog();
  handle.open("hairpin");
  clickButton(host, ".ld-cancel");
  assert.equal(cancels(), 1);
});
