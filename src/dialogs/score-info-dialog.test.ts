import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { JSDOM } from "jsdom";

import {
  createScoreInfoDialog,
  type ScoreInfoDialogHandle,
  type ScoreInfoDialogResult,
} from "./score-info-dialog.ts";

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

function createDialog(): {
  handle: ScoreInfoDialogHandle;
  host: HTMLElement;
  results: ScoreInfoDialogResult[];
  cancels: () => number;
} {
  const host = dom.window.document.createElement("div");
  dom.window.document.body.append(host);
  const results: ScoreInfoDialogResult[] = [];
  let cancels = 0;
  const handle = createScoreInfoDialog(host, {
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

test("악보 정보 대화상자: 값을 입력하면 확인 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("score-info", {
    title: "옛 제목",
    movementTitle: "옛 부제목",
    composer: "옛 작곡가",
  });
  assert.equal(
    requiredElement<HTMLInputElement>(host, ".si-title").value,
    "옛 제목",
  );
  setInputValue(host, ".si-title", "새 제목");
  setInputValue(host, ".si-movement-title", "새 부제목");
  setInputValue(host, ".si-composer", "홍길동");
  clickButton(host, ".si-confirm");
  assert.deepEqual(results, [
    {
      mode: "score-info",
      title: "새 제목",
      movementTitle: "새 부제목",
      composer: "홍길동",
    },
  ]);
});

test("마디 번호 대화상자: 새 번호를 입력하면 확인 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("measure-number");
  setInputValue(host, ".si-new-number", "5");
  clickButton(host, ".si-confirm");
  assert.deepEqual(results, [{ mode: "measure-number", newNumber: "5" }]);
});

test("마디 번호 대화상자: 다시 매기기 버튼을 누르면 다시 매기기 결과가 나온다", () => {
  const { handle, host, results } = createDialog();
  handle.open("measure-number");
  setInputValue(host, ".si-renumber-start", "10");
  clickButton(host, ".si-secondary");
  assert.deepEqual(results, [{ mode: "renumber", start: 10 }]);
});

test("취소 버튼을 누르면 취소가 기록된다", () => {
  const { handle, host, cancels } = createDialog();
  handle.open("score-info", { title: "", movementTitle: "", composer: "" });
  clickButton(host, ".si-cancel");
  assert.equal(cancels(), 1);
});
