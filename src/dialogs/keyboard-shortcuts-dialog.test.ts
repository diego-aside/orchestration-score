import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { JSDOM } from "jsdom";

import {
  createKeyboardShortcutsDialog,
  type KeyboardShortcutsDialogHandle,
} from "./keyboard-shortcuts-dialog.ts";

const dom = new JSDOM("<!doctype html><html><body></body></html>");
const globals = globalThis as unknown as Record<string, unknown>;
const previousGlobals = new Map<string, unknown>();

const DOM_GLOBALS = [
  "window",
  "document",
  "HTMLElement",
  "HTMLButtonElement",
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

function createDialog(): {
  host: HTMLElement;
  dialog: KeyboardShortcutsDialogHandle;
} {
  const host = document.createElement("div");
  document.body.append(host);

  return {
    host,
    dialog: createKeyboardShortcutsDialog(host),
  };
}

test("open()은 실제로 동작하는 단축키 목록을 보여준다", () => {
  const { dialog } = createDialog();

  dialog.open();

  assert.equal(dialog.element.hidden, false);
  assert.equal(
    dialog.element.getAttribute("role"),
    "dialog",
  );
  assert.match(dialog.element.textContent ?? "", /실행 취소/);
  assert.match(dialog.element.textContent ?? "", /다시 실행/);
  assert.match(dialog.element.textContent ?? "", /음높이 입력/);
  assert.match(dialog.element.textContent ?? "", /Ctrl\+Z|⌘\+Z/);

  dialog.destroy();
});

test("닫기 버튼은 대화상자를 숨긴다", () => {
  const { dialog } = createDialog();
  dialog.open();

  const closeButton = dialog.element.querySelector<HTMLButtonElement>(
    ".ks-close",
  );
  assert.ok(closeButton);
  closeButton.click();

  assert.equal(dialog.element.hidden, true);

  dialog.destroy();
});

test("destroy()는 호스트에서 대화상자를 제거한다", () => {
  const { host, dialog } = createDialog();
  dialog.open();

  assert.equal(host.contains(dialog.element), true);
  dialog.destroy();
  assert.equal(host.contains(dialog.element), false);
});
