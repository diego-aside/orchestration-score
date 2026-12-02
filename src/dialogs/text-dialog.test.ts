import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { JSDOM } from "jsdom";

import {
  createTextDialog,
  type TextDialogHandle,
  type TextDialogResult,
} from "./text-dialog.ts";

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

function setInputValue(root: ParentNode, selector: string, value: string): void {
  const input = requiredElement<HTMLInputElement>(root, selector);
  input.value = value;
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
}

function setSelectValue(root: ParentNode, selector: string, value: string): void {
  const select = requiredElement<HTMLSelectElement>(root, selector);
  select.value = value;
  select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
}

function createDialog(): {
  handle: TextDialogHandle;
  host: HTMLElement;
  results: TextDialogResult[];
  cancels: () => number;
} {
  const host = dom.window.document.createElement("div");
  dom.window.document.body.append(host);
  const results: TextDialogResult[] = [];
  let cancels = 0;
  const handle = createTextDialog(host, {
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

test("가사 대화상자: 가사를 입력하면 확인 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("lyric");
  setInputValue(host, ".td-lyric-text", "la");
  setSelectValue(host, ".td-syllabic", "begin");
  setInputValue(host, ".td-lyric-number", "1");
  clickButton(host, ".td-confirm");
  assert.deepEqual(results, [
    { mode: "lyric", text: "la", syllabic: "begin", number: 1 },
  ]);
});

test("가사 대화상자: 제거 버튼을 누르면 제거 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("lyric");
  setInputValue(host, ".td-lyric-number", "2");
  clickButton(host, ".td-remove");
  assert.deepEqual(results, [{ mode: "lyric-remove", number: 2 }]);
});

test("코드 기호 대화상자: 값을 고르면 확인 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("chord");
  setSelectValue(host, ".td-root-step", "C");
  setSelectValue(host, ".td-kind", "major-seventh");
  setInputValue(host, ".td-kind-text", "maj7");
  clickButton(host, ".td-confirm");
  assert.deepEqual(results, [
    {
      mode: "chord",
      rootStep: "C",
      rootAlter: undefined,
      kind: "major-seventh",
      kindText: "maj7",
      bassStep: undefined,
      bassAlter: undefined,
    },
  ]);
});

test("코드 기호 대화상자: 제거 버튼을 누르면 제거 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("chord");
  clickButton(host, ".td-remove");
  assert.deepEqual(results, [{ mode: "chord-remove" }]);
});

test("리허설 마크 대화상자: 마크를 입력하면 확인 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("rehearsal");
  setInputValue(host, ".td-rehearsal-text", "B");
  clickButton(host, ".td-confirm");
  assert.deepEqual(results, [{ mode: "rehearsal", text: "B" }]);
});

test("리허설 마크 대화상자: 제거 버튼을 누르면 제거 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("rehearsal");
  clickButton(host, ".td-remove");
  assert.deepEqual(results, [{ mode: "rehearsal-remove" }]);
});

test("텍스트 대화상자: 텍스트를 입력하면 확인 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("text");
  setInputValue(host, ".td-text", "Espressivo");
  setSelectValue(host, ".td-placement", "above");
  clickButton(host, ".td-confirm");
  assert.deepEqual(results, [
    { mode: "text", text: "Espressivo", placement: "above" },
  ]);
});

test("텍스트 대화상자: 제거 버튼을 누르면 제거 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("text");
  setInputValue(host, ".td-text", "Espressivo");
  clickButton(host, ".td-remove");
  assert.deepEqual(results, [{ mode: "text-remove", text: "Espressivo" }]);
});

test("취소 버튼을 누르면 취소가 기록된다", () => {
  const { handle, host, cancels } = createDialog();
  handle.open("lyric");
  clickButton(host, ".td-cancel");
  assert.equal(cancels(), 1);
});
