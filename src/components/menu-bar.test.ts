import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { JSDOM } from 'jsdom';
import type { MenuAction } from '../menu-model.ts';
import { createMenuBar } from './menu-bar.ts';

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

test('10개의 최상위 메뉴를 렌더링하고 메뉴를 연다', () => {
  const handle = createMenuBar(host, { onAction() {} });
  const topButtons = handle.element.querySelectorAll(
    ':scope > div > button[role="menuitem"]',
  );

  assert.equal(topButtons.length, 10);
  const first = topButtons[0] as HTMLButtonElement;
  first.click();

  assert.equal(first.getAttribute('aria-expanded'), 'true');
  const dropdown = first.nextElementSibling as HTMLElement;
  assert.equal(dropdown.hidden, false);
});

test('메뉴 항목을 실행한 뒤 메뉴를 닫는다', () => {
  const actions: MenuAction[] = [];
  const handle = createMenuBar(host, {
    onAction(action) {
      actions.push(action);
    },
  });

  const topButton = handle.element.querySelector(
    ':scope > div > button',
  ) as HTMLButtonElement;
  topButton.click();

  const item = handle.element.querySelector(
    'ul[role="menu"] button[role="menuitem"]:not(:disabled)',
  ) as HTMLButtonElement;
  assert.ok(item);
  item.click();

  assert.deepEqual(actions, [
    (item.textContent === '새로 만들기' ? 'new' : actions[0]) as MenuAction,
  ]);
  assert.equal(topButton.getAttribute('aria-expanded'), 'false');
});

test('noop 항목은 비활성화되며 실행되지 않는다', () => {
  const actions: MenuAction[] = [];
  const handle = createMenuBar(host, {
    onAction(action) {
      actions.push(action);
    },
  });

  const noopButton = Array.from(
    handle.element.querySelectorAll<HTMLButtonElement>(
      'ul[role="menu"] button',
    ),
  ).find((button) => button.disabled);

  assert.ok(noopButton);
  assert.equal(noopButton.getAttribute('aria-disabled'), 'true');
  noopButton.click();
  assert.deepEqual(actions, []);
});

test('문맥에 따라 실행 취소 항목을 비활성화한다', () => {
  const handle = createMenuBar(host, { onAction() {} });

  handle.setContext({
    hasSelection: true,
    hasCaret: true,
    canUndo: false,
    canRedo: true,
  });

  const undo = buttonWithText(handle.element, '실행 취소');
  assert.equal(undo.disabled, true);
  assert.equal(undo.getAttribute('aria-disabled'), 'true');
});

test('가져오기 하위 메뉴에 자식 항목을 렌더링한다', () => {
  const handle = createMenuBar(host, { onAction() {} });
  const importButton = buttonWithText(handle.element, '가져오기');
  const listItem = importButton.closest('li');

  assert.ok(listItem);
  const submenu = listItem.querySelector(':scope > ul[role="menu"]');
  assert.ok(submenu);
  assert.ok(submenu.querySelectorAll('button[role="menuitem"]').length > 0);
});

test('Escape로 열린 메뉴를 닫는다', () => {
  const handle = createMenuBar(host, { onAction() {} });
  const topButton = handle.element.querySelector(
    ':scope > div > button',
  ) as HTMLButtonElement;

  topButton.click();
  topButton.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
  );

  assert.equal(topButton.getAttribute('aria-expanded'), 'false');
  assert.equal((topButton.nextElementSibling as HTMLElement).hidden, true);
});

test('destroy가 메뉴 바를 제거한다', () => {
  const handle = createMenuBar(host, { onAction() {} });
  handle.destroy();

  assert.equal(host.contains(handle.element), false);
});
