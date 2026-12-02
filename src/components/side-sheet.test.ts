import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { JSDOM } from 'jsdom';
import type { RightSheetTab } from '../layout-state.ts';
import { createSideSheet } from './side-sheet.ts';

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

function tabWithText(root: ParentNode, text: string): HTMLButtonElement {
  const tab = Array.from(
    root.querySelectorAll<HTMLButtonElement>('button[role="tab"]'),
  ).find((candidate) => candidate.textContent === text);
  assert.ok(tab, `${text} 탭이 있어야 합니다.`);
  return tab;
}

test('4개 탭을 렌더링하고 속성을 기본 활성 탭으로 설정한다', () => {
  const handle = createSideSheet(host, {
    onTabChange() {},
    onClose() {},
  });
  const tabs = handle.element.querySelectorAll('button[role="tab"]');

  assert.equal(tabs.length, 4);
  assert.equal(tabWithText(handle.element, '속성').getAttribute('aria-selected'), 'true');
  assert.equal(tabWithText(handle.element, '코파일럿').getAttribute('aria-selected'), 'false');
});

test('코파일럿 탭 클릭 시 콜백을 호출하고 해당 패널만 표시한다', () => {
  const changes: RightSheetTab[] = [];
  const handle = createSideSheet(host, {
    onTabChange(tab) {
      changes.push(tab);
    },
    onClose() {},
  });

  tabWithText(handle.element, '코파일럿').click();

  assert.deepEqual(changes, ['copilot' as RightSheetTab]);
  assert.equal(handle.contentHost('copilot' as RightSheetTab).hidden, false);
  assert.equal(handle.contentHost('properties' as RightSheetTab).hidden, true);
  assert.equal(handle.contentHost('input' as RightSheetTab).hidden, true);
  assert.equal(handle.contentHost('comments' as RightSheetTab).hidden, true);
});

test('contentHost는 탭별로 서로 다른 요소를 반환한다', () => {
  const handle = createSideSheet(host, {
    onTabChange() {},
    onClose() {},
  });

  const properties = handle.contentHost('properties' as RightSheetTab);
  const input = handle.contentHost('input' as RightSheetTab);
  const comments = handle.contentHost('comments' as RightSheetTab);
  const copilot = handle.contentHost('copilot' as RightSheetTab);

  assert.notEqual(properties, input);
  assert.notEqual(input, comments);
  assert.notEqual(comments, copilot);
});

test('setOpen으로 시트를 숨기고 표시한다', () => {
  const handle = createSideSheet(host, {
    onTabChange() {},
    onClose() {},
  });

  handle.setOpen(false);
  assert.equal(handle.element.hidden, true);

  handle.setOpen(true);
  assert.equal(handle.element.hidden, false);
});

test('닫기 버튼이 onClose를 호출한다', () => {
  let closeCount = 0;
  const handle = createSideSheet(host, {
    onTabChange() {},
    onClose() {
      closeCount += 1;
    },
  });

  const closeButton = Array.from(
    handle.element.querySelectorAll<HTMLButtonElement>('button'),
  ).find((button) => button.textContent === '닫기');
  assert.ok(closeButton);
  closeButton.click();

  assert.equal(closeCount, 1);
});

test('setWidth가 너비를 픽셀 단위로 설정한다', () => {
  const handle = createSideSheet(host, {
    onTabChange() {},
    onClose() {},
  });

  handle.setWidth(360);
  assert.equal(handle.element.style.width, '360px');
});

test('destroy가 사이드 시트를 제거한다', () => {
  const handle = createSideSheet(host, {
    onTabChange() {},
    onClose() {},
  });

  handle.destroy();
  assert.equal(host.contains(handle.element), false);
});
