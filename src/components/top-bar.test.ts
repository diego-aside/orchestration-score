import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { JSDOM } from 'jsdom';
import {
  createTopBar,
  TOP_BAR_CLASSES,
  type TopBarCallbacks,
} from './top-bar.ts';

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
  host = document.getElementById('host')!;
});
afterEach(() => { dom.window.close(); });

function createCallbacks(
  overrides: Partial<TopBarCallbacks> = {},
): TopBarCallbacks {
  return {
    onNewFile: () => undefined,
    onVersionHistory: () => undefined,
    onComments: () => undefined,
    onShare: () => undefined,
    ...overrides,
  };
}

test('제품명, 제목과 새 악보 버튼을 렌더링한다', () => {
  createTopBar(host, createCallbacks());

  assert.equal(
    host.querySelector(`.${TOP_BAR_CLASSES.product}`)?.textContent,
    '오케스트레이션 악보 편집기',
  );
  assert.equal(
    host.querySelector(`.${TOP_BAR_CLASSES.title}`)?.textContent,
    '제목 없는 악보',
  );
  assert.equal(
    host.querySelector(`.${TOP_BAR_CLASSES.newFile}`)?.textContent,
    '새 악보',
  );
});

test('setTitle로 제목을 변경한다', () => {
  const topBar = createTopBar(host, createCallbacks());

  topBar.setTitle('교향곡 1번');

  assert.equal(
    host.querySelector(`.${TOP_BAR_CLASSES.title}`)?.textContent,
    '교향곡 1번',
  );
});

test('setDirty로 변경 상태를 표시하고 지운다', () => {
  const topBar = createTopBar(host, createCallbacks());
  const dirty = host.querySelector(`.${TOP_BAR_CLASSES.dirty}`);

  topBar.setDirty(true);
  assert.equal(dirty?.textContent, '변경됨');

  topBar.setDirty(false);
  assert.equal(dirty?.textContent, '');
});

test('setSaveStatus로 저장 상태를 표시한다', () => {
  const topBar = createTopBar(host, createCallbacks());
  const status = host.querySelector(`.${TOP_BAR_CLASSES.saveStatus}`);

  topBar.setSaveStatus('saved');
  assert.equal(status?.textContent, '저장됨');

  topBar.setSaveStatus('saving');
  assert.equal(status?.textContent, '저장 중…');

  topBar.setSaveStatus('unsaved');
  assert.equal(status?.textContent, '저장되지 않음');
});

test('새 악보 버튼을 클릭하면 콜백을 한 번 호출한다', () => {
  let callCount = 0;
  createTopBar(
    host,
    createCallbacks({
      onNewFile: () => {
        callCount += 1;
      },
    }),
  );

  const button = host.querySelector<HTMLButtonElement>(
    `.${TOP_BAR_CLASSES.newFile}`,
  );
  button?.click();

  assert.equal(callCount, 1);
});

test('준비되지 않은 기록, 댓글, 공유 버튼은 비활성화한다', () => {
  createTopBar(host, createCallbacks());

  const disabledButtonClasses = [
    TOP_BAR_CLASSES.history,
    TOP_BAR_CLASSES.comments,
    TOP_BAR_CLASSES.share,
  ];

  for (const className of disabledButtonClasses) {
    const button = host.querySelector<HTMLButtonElement>(`.${className}`);
    assert.ok(button);
    assert.equal(button.disabled, true);
    assert.equal(button.getAttribute('aria-disabled'), 'true');
  }
});

test('destroy는 호스트에서 상단 바를 제거한다', () => {
  const topBar = createTopBar(host, createCallbacks());

  assert.equal(host.contains(topBar.element), true);

  topBar.destroy();

  assert.equal(host.contains(topBar.element), false);
  assert.equal(host.childElementCount, 0);
});
