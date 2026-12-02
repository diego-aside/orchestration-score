import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { JSDOM } from 'jsdom';
import {
  createStatusBar,
  STATUS_BAR_CLASSES,
  type StatusBarCallbacks,
} from './status-bar.ts';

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
  overrides: Partial<StatusBarCallbacks> = {},
): StatusBarCallbacks {
  return {
    onZoomIn: () => undefined,
    onZoomOut: () => undefined,
    onZoomSet: () => undefined,
    onViewChange: () => undefined,
    ...overrides,
  };
}

test('세그먼트를 label value 형식으로 렌더링한다', () => {
  const statusBar = createStatusBar(host, createCallbacks());

  statusBar.setSegments([
    { label: '마디', value: '12' },
    { label: '재생 시간', value: '01:24' },
  ]);

  const segments = Array.from(
    host.querySelectorAll(`.${STATUS_BAR_CLASSES.segment}`),
    (segment) => segment.textContent,
  );
  assert.deepEqual(segments, ['마디 12', '재생 시간 01:24']);
});

test('setSegments는 기존 세그먼트를 교체한다', () => {
  const statusBar = createStatusBar(host, createCallbacks());

  statusBar.setSegments([{ label: '마디', value: '12' }]);
  statusBar.setSegments([{ label: '템포', value: '120' }]);

  const segments = Array.from(
    host.querySelectorAll(`.${STATUS_BAR_CLASSES.segment}`),
    (segment) => segment.textContent,
  );
  assert.deepEqual(segments, ['템포 120']);
});

test('setZoom은 확대 비율과 슬라이더 값을 갱신한다', () => {
  const statusBar = createStatusBar(host, createCallbacks());

  statusBar.setZoom(1.5);

  const slider = host.querySelector<HTMLInputElement>(
    `.${STATUS_BAR_CLASSES.zoomSlider}`,
  );
  const label = host.querySelector(`.${STATUS_BAR_CLASSES.zoomLabel}`);

  assert.equal(slider?.value, '1.5');
  assert.equal(label?.textContent, '150%');
});

test('확대와 축소 버튼이 각각 콜백을 호출한다', () => {
  let zoomInCalls = 0;
  let zoomOutCalls = 0;
  createStatusBar(
    host,
    createCallbacks({
      onZoomIn: () => {
        zoomInCalls += 1;
      },
      onZoomOut: () => {
        zoomOutCalls += 1;
      },
    }),
  );

  host.querySelector<HTMLButtonElement>(
    `.${STATUS_BAR_CLASSES.zoomIn}`,
  )?.click();
  host.querySelector<HTMLButtonElement>(
    `.${STATUS_BAR_CLASSES.zoomOut}`,
  )?.click();

  assert.equal(zoomInCalls, 1);
  assert.equal(zoomOutCalls, 1);
});

test('슬라이더 입력은 숫자 확대 비율로 onZoomSet을 호출한다', () => {
  const receivedValues: number[] = [];
  createStatusBar(
    host,
    createCallbacks({
      onZoomSet: (value) => {
        receivedValues.push(value);
      },
    }),
  );

  const slider = host.querySelector<HTMLInputElement>(
    `.${STATUS_BAR_CLASSES.zoomSlider}`,
  );
  assert.ok(slider);

  slider.value = '1.75';
  slider.dispatchEvent(new Event('input', { bubbles: true }));

  assert.deepEqual(receivedValues, [1.75]);
});

test('페이지 보기 모드는 aria-pressed 상태를 갱신한다', () => {
  const statusBar = createStatusBar(host, createCallbacks());

  statusBar.setViewMode('page');

  const pageButton = host.querySelector<HTMLButtonElement>(
    `.${STATUS_BAR_CLASSES.viewPage}`,
  );
  const panoramaButton = host.querySelector<HTMLButtonElement>(
    `.${STATUS_BAR_CLASSES.viewPanorama}`,
  );

  assert.equal(pageButton?.getAttribute('aria-pressed'), 'true');
  assert.equal(panoramaButton?.getAttribute('aria-pressed'), 'false');
});

test('파노라마 버튼은 비활성화한다', () => {
  createStatusBar(host, createCallbacks());

  const panoramaButton = host.querySelector<HTMLButtonElement>(
    `.${STATUS_BAR_CLASSES.viewPanorama}`,
  );

  assert.ok(panoramaButton);
  assert.equal(panoramaButton.disabled, true);
});

test('destroy는 호스트에서 상태 바를 제거한다', () => {
  const statusBar = createStatusBar(host, createCallbacks());

  assert.equal(host.contains(statusBar.element), true);

  statusBar.destroy();

  assert.equal(host.contains(statusBar.element), false);
  assert.equal(host.childElementCount, 0);
});
