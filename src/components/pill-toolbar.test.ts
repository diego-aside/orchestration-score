import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { JSDOM } from 'jsdom';
import type { MenuAction } from '../menu-model.ts';
import {
  flattenToolbarItems,
  toolbarGroups,
} from '../toolbar-model.ts';
import { createPillToolbar } from './pill-toolbar.ts';

let dom: JSDOM;
let host: HTMLElement;
beforeEach(() => {
  dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', { url: 'http://127.0.0.1:4173/' });
  globalThis.window = dom.window as unknown as Window & typeof globalThis;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement as unknown as typeof HTMLElement;
  globalThis.HTMLButtonElement = dom.window.HTMLButtonElement as unknown as typeof HTMLButtonElement;
  globalThis.HTMLInputElement = dom.window.HTMLInputElement as unknown as typeof HTMLInputElement;
  globalThis.Event = dom.window.Event as unknown as typeof Event;
  globalThis.KeyboardEvent = dom.window.KeyboardEvent as unknown as typeof KeyboardEvent;
  globalThis.MouseEvent = dom.window.MouseEvent as unknown as typeof MouseEvent;
  host = document.getElementById('host')!;
});
afterEach(() => { dom.window.close(); });

function buttonWithText(root: ParentNode, text: string): HTMLButtonElement {
  const button = Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
    .find((candidate) => candidate.textContent === text);
  assert.ok(button, `${text} 버튼이 있어야 합니다.`);
  return button;
}

test('기록 그룹을 첫 번째로 렌더링하고 넓은 폭에서는 더보기를 숨긴다', () => {
  const handle = createPillToolbar(
    host,
    { onAction() {} },
    { availableWidthPx: 100_000 },
  );

  const firstGroup = handle.element.querySelector(
    ':scope > .ws-pill-toolbar-group',
  );
  assert.ok(firstGroup);
  assert.ok(firstGroup.querySelectorAll('button').length > 0);
  assert.equal(buttonWithTextOrNull(handle.element, '더보기'), null);
});

function buttonWithTextOrNull(
  root: ParentNode,
  text: string,
): HTMLButtonElement | null {
  return (
    Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
      .find((candidate) => candidate.textContent === text) ?? null
  );
}

test('좁은 폭에서는 더보기와 오버플로 항목을 렌더링한다', () => {
  const handle = createPillToolbar(
    host,
    { onAction() {} },
    { availableWidthPx: 80 },
  );

  const more = buttonWithText(handle.element, '더보기');
  more.click();

  const menu = handle.element.querySelector('ul[role="menu"]');
  assert.ok(menu);
  assert.ok(menu.querySelectorAll('button[role="menuitem"]').length > 0);
});

test('활성 항목을 클릭하면 액션을 전달한다', () => {
  const actions: MenuAction[] = [];
  const handle = createPillToolbar(
    host,
    {
      onAction(action) {
        actions.push(action);
      },
    },
    { availableWidthPx: 100_000 },
  );

  const button = handle.element.querySelector(
    '.ws-pill-toolbar-group button:not(:disabled)',
  ) as HTMLButtonElement;
  assert.ok(button);
  button.click();

  assert.equal(actions.length, 1);
});

test('noop 항목은 비활성화된다', () => {
  const actions: MenuAction[] = [];
  const handle = createPillToolbar(
    host,
    {
      onAction(action) {
        actions.push(action);
      },
    },
    { availableWidthPx: 100_000 },
  );

  const disabled = handle.element.querySelector(
    'button:disabled',
  ) as HTMLButtonElement | null;

  assert.ok(disabled);
  assert.equal(disabled.getAttribute('aria-disabled'), 'true');
  disabled.click();
  assert.deepEqual(actions, []);
});

test('setToggles가 토글 버튼의 aria-pressed를 갱신한다', () => {
  const handle = createPillToolbar(
    host,
    { onAction() {} },
    { availableWidthPx: 100_000 },
  );

  const toggleItem = flattenToolbarItems(toolbarGroups()).find(
    (item) => item.kind === 'toggle',
  );
  assert.ok(toggleItem);

  const before = buttonWithText(handle.element, toggleItem.label);
  assert.equal(before.getAttribute('aria-pressed'), 'false');

  handle.setToggles({ [toggleItem.id]: true });

  const updated = buttonWithText(handle.element, toggleItem.label);
  assert.equal(updated.getAttribute('aria-pressed'), 'true');
});

test('setAvailableWidth가 다시 렌더링한다', () => {
  const handle = createPillToolbar(
    host,
    { onAction() {} },
    { availableWidthPx: 80 },
  );

  assert.ok(buttonWithTextOrNull(handle.element, '더보기'));
  handle.setAvailableWidth(100_000);
  assert.equal(buttonWithTextOrNull(handle.element, '더보기'), null);
});

test('destroy가 툴바를 제거한다', () => {
  const handle = createPillToolbar(host, { onAction() {} });
  handle.destroy();

  assert.equal(host.contains(handle.element), false);
});
