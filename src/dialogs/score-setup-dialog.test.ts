import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { JSDOM } from "jsdom";

import {
  createScoreSetupDialog,
  type ScoreSetupDialogHandle,
} from "./score-setup-dialog.ts";
import type { ScoreSetup } from "../score-setup.ts";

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

function click(root: ParentNode, selector: string): void {
  requiredElement<HTMLButtonElement>(root, selector).click();
}

function createDialog(
  onConfirm: (setup: ScoreSetup) => void = () => undefined,
  onCancel: () => void = () => undefined,
): { host: HTMLElement; dialog: ScoreSetupDialogHandle } {
  const host = document.createElement("div");
  document.body.append(host);

  return {
    host,
    dialog: createScoreSetupDialog(host, { onConfirm, onCancel }),
  };
}

test("open()은 기본 제목과 피아노 파트 하나를 표시한다", () => {
  const { dialog } = createDialog();

  dialog.open();

  assert.equal(dialog.element.hidden, false);
  assert.equal(
    requiredElement<HTMLInputElement>(dialog.element, ".ssd-title").value,
    "제목 없는 악보",
  );

  const rows = dialog.element.querySelectorAll(".ssd-part-row");
  assert.equal(rows.length, 1);
  assert.equal(
    requiredElement<HTMLSelectElement>(
      rows[0],
      ".ssd-part-instrument",
    ).value,
    "piano",
  );

  dialog.destroy();
});

test("satb 프리셋은 파트 목록을 네 성부로 교체한다", () => {
  const { dialog } = createDialog();
  dialog.open();

  const preset = requiredElement<HTMLSelectElement>(
    dialog.element,
    ".ssd-preset",
  );
  preset.value = "satb";
  preset.dispatchEvent(new Event("change", { bubbles: true }));

  const instrumentIds = Array.from(
    dialog.element.querySelectorAll<HTMLSelectElement>(
      ".ssd-part-instrument",
    ),
    (select) => select.value,
  );

  assert.deepEqual(instrumentIds, [
    "soprano",
    "alto",
    "tenor",
    "bass",
  ]);

  dialog.destroy();
});

test("유효한 입력은 정확한 설정으로 onConfirm을 호출한다", () => {
  const confirmed: ScoreSetup[] = [];
  const { dialog } = createDialog((setup) => confirmed.push(setup));
  dialog.open();

  requiredElement<HTMLInputElement>(
    dialog.element,
    ".ssd-title",
  ).value = " 테스트 곡 ";
  requiredElement<HTMLInputElement>(
    dialog.element,
    ".ssd-composer",
  ).value = " 홍길동 ";
  requiredElement<HTMLInputElement>(
    dialog.element,
    ".ssd-measures",
  ).value = "8";
  requiredElement<HTMLSelectElement>(
    dialog.element,
    ".ssd-beats",
  ).value = "3";
  requiredElement<HTMLSelectElement>(
    dialog.element,
    ".ssd-beat-type",
  ).value = "4";
  requiredElement<HTMLSelectElement>(
    dialog.element,
    ".ssd-fifths",
  ).value = "-1";
  requiredElement<HTMLInputElement>(
    dialog.element,
    ".ssd-tempo",
  ).value = "75";

  click(dialog.element, ".ssd-confirm");

  assert.equal(confirmed.length, 1);
  assert.deepEqual(confirmed[0], {
    title: "테스트 곡",
    composer: "홍길동",
    parts: [{ instrumentId: "piano", partNameKo: "피아노" }],
    measures: 8,
    beats: 3,
    beatType: 4,
    fifths: -1,
    divisions: 24,
    tempoBpm: 75,
  });
  assert.equal(dialog.element.hidden, true);

  dialog.destroy();
});

test("빈 제목은 오류를 표시하고 onConfirm을 호출하지 않는다", () => {
  const confirmed: ScoreSetup[] = [];
  const { dialog } = createDialog((setup) => confirmed.push(setup));
  dialog.open();

  requiredElement<HTMLInputElement>(
    dialog.element,
    ".ssd-title",
  ).value = "   ";
  click(dialog.element, ".ssd-confirm");

  assert.equal(confirmed.length, 0);
  assert.ok(
    requiredElement<HTMLElement>(
      dialog.element,
      ".ssd-errors",
    ).textContent?.trim(),
  );
  assert.equal(dialog.element.hidden, false);

  dialog.destroy();
});

test("파트를 추가한 뒤 삭제할 수 있다", () => {
  const { dialog } = createDialog();
  dialog.open();

  click(dialog.element, ".ssd-part-add");
  assert.equal(
    dialog.element.querySelectorAll(".ssd-part-row").length,
    2,
  );

  const removeButtons =
    dialog.element.querySelectorAll<HTMLButtonElement>(".ssd-part-remove");
  removeButtons[1].click();

  assert.equal(
    dialog.element.querySelectorAll(".ssd-part-row").length,
    1,
  );

  dialog.destroy();
});

test("첫 번째 행의 위로 버튼은 비활성화된다", () => {
  const { dialog } = createDialog();
  dialog.open();

  assert.equal(
    requiredElement<HTMLButtonElement>(
      dialog.element,
      ".ssd-part-up",
    ).disabled,
    true,
  );

  dialog.destroy();
});

test("취소는 onCancel을 호출하고 대화상자를 숨긴다", () => {
  let cancelCount = 0;
  const { dialog } = createDialog(
    () => undefined,
    () => {
      cancelCount += 1;
    },
  );
  dialog.open();

  click(dialog.element, ".ssd-cancel");

  assert.equal(cancelCount, 1);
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

test("악기를 바꾸면 직접 고치지 않은 이름이 함께 바뀐다", () => {
  const { dialog } = createDialog();
  dialog.open();

  const row = requiredElement(dialog.element, ".ssd-part-row");
  const select = requiredElement<HTMLSelectElement>(
    row,
    ".ssd-part-instrument",
  );
  const nameInput = requiredElement<HTMLInputElement>(row, ".ssd-part-name");

  assert.equal(select.value, "piano");
  assert.equal(nameInput.value, "피아노");

  select.value = "flute";
  select.dispatchEvent(new Event("change", { bubbles: true }));

  assert.equal(nameInput.value, "플루트");
  assert.equal(
    requiredElement(dialog.element, ".ssd-part-summary").textContent,
    "",
  );

  dialog.destroy();
});

test("이름을 직접 적은 별칭은 악기를 바꿔도 유지되고 요약을 보여준다", () => {
  const { dialog } = createDialog();
  dialog.open();

  const row = requiredElement(dialog.element, ".ssd-part-row");
  const select = requiredElement<HTMLSelectElement>(
    row,
    ".ssd-part-instrument",
  );
  const nameInput = requiredElement<HTMLInputElement>(row, ".ssd-part-name");

  nameInput.value = "주선율";
  nameInput.dispatchEvent(new Event("input", { bubbles: true }));

  select.value = "flute";
  select.dispatchEvent(new Event("change", { bubbles: true }));

  assert.equal(nameInput.value, "주선율");
  assert.equal(
    requiredElement(dialog.element, ".ssd-part-summary").textContent,
    "플루트 파트의 표시 이름은 '주선율'입니다.",
  );

  dialog.destroy();
});
