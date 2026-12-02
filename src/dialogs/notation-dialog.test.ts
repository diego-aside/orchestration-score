import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { JSDOM } from "jsdom";

import {
  createNotationDialog,
  type NotationDialogCurrent,
  type NotationDialogHandle,
  type NotationDialogResult,
} from "./notation-dialog.ts";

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

const CURRENT: NotationDialogCurrent = {
  staves: 2,
  clef: { sign: "G", line: 2 },
  fifths: 0,
  beats: 4,
  beatType: 4,
  barStyle: null,
};

function createDialog(): {
  handle: NotationDialogHandle;
  host: HTMLElement;
  results: NotationDialogResult[];
  cancels: number;
} {
  const host = dom.window.document.createElement("div");
  dom.window.document.body.append(host);
  const results: NotationDialogResult[] = [];
  let cancels = 0;
  const handle = createNotationDialog(host, {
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

test("음자리표 대화상자는 선택한 보표와 음자리표를 확인으로 넘긴다", () => {
  const dialog = createDialog();
  dialog.handle.open("clef", CURRENT);
  assert.equal(dialog.handle.element.hidden, false);

  setSelectValue(dialog.host, ".nt-staff", "2");
  setSelectValue(dialog.host, ".nt-sign", "F");
  setSelectValue(dialog.host, ".nt-line", "4");
  requiredElement(dialog.host, ".nt-confirm").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true }),
  );

  assert.deepEqual(dialog.results, [
    { mode: "clef", staff: 2, sign: "F", line: 4 },
  ]);
  assert.equal(dialog.handle.element.hidden, true);
});

test("조표 대화상자는 선택한 조표를 확인으로 넘긴다", () => {
  const dialog = createDialog();
  dialog.handle.open("key", CURRENT);

  setSelectValue(dialog.host, ".nt-fifths", "-1");
  requiredElement(dialog.host, ".nt-confirm").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true }),
  );

  assert.deepEqual(dialog.results, [{ mode: "key", fifths: -1 }]);
});

test("박자표 대화상자는 선택한 박자를 확인으로 넘긴다", () => {
  const dialog = createDialog();
  dialog.handle.open("time", CURRENT);

  setSelectValue(dialog.host, ".nt-beats", "3");
  setSelectValue(dialog.host, ".nt-beat-type", "4");
  requiredElement(dialog.host, ".nt-confirm").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true }),
  );

  assert.deepEqual(dialog.results, [
    { mode: "time", beats: 3, beatType: 4 },
  ]);
});

test("마디선 대화상자는 모양 확인과 제거를 구분해 넘긴다", () => {
  const dialog = createDialog();
  dialog.handle.open("barline", CURRENT);
  assert.equal(
    requiredElement<HTMLElement>(dialog.host, ".nt-remove").hidden,
    false,
  );

  setSelectValue(dialog.host, ".nt-location", "right");
  setSelectValue(dialog.host, ".nt-bar-style", "light-heavy");
  requiredElement(dialog.host, ".nt-confirm").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true }),
  );
  assert.deepEqual(dialog.results, [
    { mode: "barline", location: "right", barStyle: "light-heavy" },
  ]);

  dialog.handle.open("barline", { ...CURRENT, barStyle: "light-heavy" });
  setSelectValue(dialog.host, ".nt-location", "right");
  requiredElement(dialog.host, ".nt-remove").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true }),
  );
  assert.deepEqual(dialog.results[1], {
    mode: "barline-remove",
    location: "right",
  });
});

test("취소는 대화상자를 닫고 확인 결과를 남기지 않는다", () => {
  const dialog = createDialog();
  dialog.handle.open("key", CURRENT);
  requiredElement(dialog.host, ".nt-cancel").dispatchEvent(
    new dom.window.MouseEvent("click", { bubbles: true }),
  );

  assert.equal(dialog.results.length, 0);
  assert.equal(dialog.cancels, 1);
  assert.equal(dialog.handle.element.hidden, true);
});
