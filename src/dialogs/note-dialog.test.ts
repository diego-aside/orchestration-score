import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { JSDOM } from "jsdom";

import {
  createNoteDialog,
  type NoteDialogCurrent,
  type NoteDialogHandle,
  type NoteDialogResult,
} from "./note-dialog.ts";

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

const CURRENT: NoteDialogCurrent = { fifths: -1 };

function createDialog(): {
  handle: NoteDialogHandle;
  host: HTMLElement;
  results: NoteDialogResult[];
  cancels: number;
} {
  const host = dom.window.document.createElement("div");
  dom.window.document.body.append(host);
  const results: NoteDialogResult[] = [];
  let cancels = 0;
  const handle = createNoteDialog(host, {
    onConfirm: (result) => {
      results.push(result);
    },
    onCancel: () => {
      cancels += 1;
    },
  });
  return {
    handle,
    host,
    results,
    get cancels() {
      return cancels;
    },
  };
}

test("꾸밈음 대화상자는 선택한 음높이와 길이를 확인으로 넘긴다", () => {
  const dialog = createDialog();
  dialog.handle.open("grace", CURRENT);
  assert.equal(dialog.handle.element.hidden, false);

  setSelectValue(dialog.host, ".nd-step", "D");
  setSelectValue(dialog.host, ".nd-alter", "0");
  setSelectValue(dialog.host, ".nd-octave", "5");
  setSelectValue(dialog.host, ".nd-type", "eighth");
  requiredElement(dialog.host, ".nd-confirm").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true }),
  );

  assert.deepEqual(dialog.results, [
    { mode: "grace", step: "D", alter: undefined, octave: 5, type: "eighth" },
  ]);
  assert.equal(dialog.handle.element.hidden, true);
});

test("꾸밈음 대화상자는 샾을 담은 채로 확인으로 넘긴다", () => {
  const dialog = createDialog();
  dialog.handle.open("grace", CURRENT);

  setSelectValue(dialog.host, ".nd-step", "F");
  setSelectValue(dialog.host, ".nd-alter", "1");
  setSelectValue(dialog.host, ".nd-octave", "4");
  setSelectValue(dialog.host, ".nd-type", "16th");
  requiredElement(dialog.host, ".nd-confirm").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true }),
  );

  assert.deepEqual(dialog.results, [
    { mode: "grace", step: "F", alter: 1, octave: 4, type: "16th" },
  ]);
});

test("보이스 바꾸기 대화상자는 서로 다른 보이스를 확인으로 넘긴다", () => {
  const dialog = createDialog();
  dialog.handle.open("swap-voices", CURRENT);

  setSelectValue(dialog.host, ".nd-voice-a", "1");
  setSelectValue(dialog.host, ".nd-voice-b", "2");
  requiredElement(dialog.host, ".nd-confirm").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true }),
  );

  assert.deepEqual(dialog.results, [
    { mode: "swap-voices", voiceA: 1, voiceB: 2 },
  ]);
});

test("보이스 바꾸기 대화상자는 같은 보이스를 거부한다", () => {
  const dialog = createDialog();
  dialog.handle.open("swap-voices", CURRENT);

  setSelectValue(dialog.host, ".nd-voice-a", "2");
  setSelectValue(dialog.host, ".nd-voice-b", "2");
  requiredElement(dialog.host, ".nd-confirm").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true }),
  );

  assert.equal(dialog.results.length, 0);
  assert.equal(dialog.handle.element.hidden, false);
});

test("조옮김 대화상자는 반음 수만 확인으로 넘긴다", () => {
  const dialog = createDialog();
  dialog.handle.open("transpose", CURRENT);

  setSelectValue(dialog.host, ".nd-semitones", "-2");
  requiredElement(dialog.host, ".nd-confirm").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true }),
  );

  assert.deepEqual(dialog.results, [
    { mode: "transpose", semitones: -2 },
  ]);
});

test("조옮김 대화상자는 조표 변경을 켜면 바뀐 조표를 함께 넘긴다", () => {
  const dialog = createDialog();
  dialog.handle.open("transpose", CURRENT);

  setSelectValue(dialog.host, ".nd-semitones", "2");
  const checkbox = requiredElement<HTMLInputElement>(
    dialog.host,
    ".nd-change-key",
  );
  checkbox.checked = true;
  checkbox.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  setSelectValue(dialog.host, ".nd-fifths", "1");
  requiredElement(dialog.host, ".nd-confirm").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true }),
  );

  assert.deepEqual(dialog.results, [
    { mode: "transpose", semitones: 2, fifths: 1 },
  ]);
});

test("취소는 대화상자를 닫고 확인 결과를 남기지 않는다", () => {
  const dialog = createDialog();
  dialog.handle.open("transpose", CURRENT);
  requiredElement(dialog.host, ".nd-cancel").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true }),
  );

  assert.equal(dialog.results.length, 0);
  assert.equal(dialog.cancels, 1);
  assert.equal(dialog.handle.element.hidden, true);
});
