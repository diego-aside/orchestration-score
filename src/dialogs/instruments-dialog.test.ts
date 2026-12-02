import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { JSDOM } from "jsdom";

import {
  createInstrumentsDialog,
  type InstrumentsDialogHandle,
} from "./instruments-dialog.ts";
import type { SetupPart } from "../score-setup.ts";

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

function createDialog(
  onConfirm: (parts: SetupPart[]) => void = () => undefined,
  onCancel: () => void = () => undefined,
): InstrumentsDialogHandle {
  const host = document.createElement("div");
  document.body.append(host);
  return createInstrumentsDialog(host, { onConfirm, onCancel });
}

test("open()은 전달된 두 파트를 두 행으로 표시한다", () => {
  const dialog = createDialog();

  dialog.open([
    { instrumentId: "flute" },
    { instrumentId: "piano" },
  ]);

  assert.equal(dialog.element.hidden, false);
  assert.equal(
    dialog.element.querySelectorAll(".ssd-part-row").length,
    2,
  );

  dialog.destroy();
});

test("확인은 두 악기 ID로 onConfirm을 호출한다", () => {
  const confirmed: SetupPart[][] = [];
  const dialog = createDialog((parts) => confirmed.push(parts));

  dialog.open([
    { instrumentId: "flute" },
    { instrumentId: "piano" },
  ]);
  requiredElement<HTMLButtonElement>(
    dialog.element,
    ".isd-confirm",
  ).click();

  assert.equal(confirmed.length, 1);
  assert.deepEqual(
    confirmed[0].map((part) => part.instrumentId),
    ["flute", "piano"],
  );
  assert.equal(dialog.element.hidden, true);

  dialog.destroy();
});

test("빈 목록 확인은 하나 이상 오류를 표시하고 확인하지 않는다", () => {
  const confirmed: SetupPart[][] = [];
  const dialog = createDialog((parts) => confirmed.push(parts));

  dialog.open([]);
  requiredElement<HTMLButtonElement>(
    dialog.element,
    ".isd-confirm",
  ).click();

  assert.equal(confirmed.length, 0);
  assert.match(
    requiredElement<HTMLElement>(
      dialog.element,
      ".isd-errors",
    ).textContent ?? "",
    /하나 이상/,
  );
  assert.equal(dialog.element.hidden, false);

  dialog.destroy();
});

test("취소는 onCancel을 호출하고 대화상자를 숨긴다", () => {
  let cancelCount = 0;
  const dialog = createDialog(
    () => undefined,
    () => {
      cancelCount += 1;
    },
  );

  dialog.open([{ instrumentId: "piano" }]);
  requiredElement<HTMLButtonElement>(
    dialog.element,
    ".isd-cancel",
  ).click();

  assert.equal(cancelCount, 1);
  assert.equal(dialog.element.hidden, true);

  dialog.destroy();
});
