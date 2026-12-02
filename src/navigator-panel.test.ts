import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { JSDOM } from 'jsdom';

import {
  NAVIGATOR_PANEL_CLASSES,
  createNavigatorPanel,
  type NavigatorMeasure,
} from './navigator-panel.ts';

let dom: JSDOM;
let host: HTMLElement;

beforeEach(() => {
  dom = new JSDOM(
    '<!doctype html><html><body><div id="host"></div></body></html>',
    { url: 'http://127.0.0.1:4173/' },
  );

  globalThis.window =
    dom.window as unknown as Window & typeof globalThis;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement =
    dom.window.HTMLElement as unknown as typeof HTMLElement;
  globalThis.HTMLButtonElement =
    dom.window.HTMLButtonElement as unknown as typeof HTMLButtonElement;
  globalThis.Event =
    dom.window.Event as unknown as typeof Event;

  host = document.getElementById('host')!;
});

afterEach(() => {
  dom.window.close();
});

const MEASURES: NavigatorMeasure[] = [
  { measureNumber: '1', width: 200, noteCount: 8 },
  { measureNumber: '2', width: 100, noteCount: 4 },
  { measureNumber: '3', width: 300, noteCount: 2 },
];

function buttons(): HTMLButtonElement[] {
  return Array.from(
    host.querySelectorAll(
      `.${NAVIGATOR_PANEL_CLASSES.measure}`,
    ),
  ) as HTMLButtonElement[];
}

test('refresh renders one block per measure, wider for wider measures', () => {
  const handle = createNavigatorPanel(host, { onNavigate: () => {} });
  handle.refresh(MEASURES);

  const rendered = buttons();
  assert.equal(rendered.length, 3);
  assert.deepEqual(
    rendered.map((button) =>
      button.getAttribute('data-measure-number'),
    ),
    ['1', '2', '3'],
  );

  const widths = rendered.map((button) =>
    Number.parseInt(button.style.width, 10),
  );
  assert.ok(widths[0] > widths[1]);
  assert.ok(widths[2] > widths[0]);
});

test('clicking a block navigates to that measure', () => {
  const navigated: string[] = [];
  const handle = createNavigatorPanel(host, {
    onNavigate: (measureNumber) => {
      navigated.push(measureNumber);
    },
  });
  handle.refresh(MEASURES);

  buttons()[2].click();

  assert.deepEqual(navigated, ['3']);
});

test('setSelected highlights the block and updates the label', () => {
  const handle = createNavigatorPanel(host, { onNavigate: () => {} });
  handle.refresh(MEASURES);

  handle.setSelected('2');

  const rendered = buttons();
  assert.equal(
    rendered[1].classList.contains(NAVIGATOR_PANEL_CLASSES.active),
    true,
  );
  assert.equal(
    rendered[0].classList.contains(NAVIGATOR_PANEL_CLASSES.active),
    false,
  );
  assert.equal(
    host.querySelector(`.${NAVIGATOR_PANEL_CLASSES.label}`)
      ?.textContent,
    '마디 2 / 3',
  );
});

test('refresh replaces the old blocks', () => {
  const handle = createNavigatorPanel(host, { onNavigate: () => {} });
  handle.refresh(MEASURES);
  handle.refresh([{ measureNumber: '1', width: 100, noteCount: 1 }]);

  assert.equal(buttons().length, 1);
  assert.equal(
    host.querySelector(`.${NAVIGATOR_PANEL_CLASSES.label}`)
      ?.textContent,
    '마디 —',
  );
});

test('destroy clears the container and ignores later calls', () => {
  const navigated: string[] = [];
  const handle = createNavigatorPanel(host, {
    onNavigate: (measureNumber) => {
      navigated.push(measureNumber);
    },
  });
  handle.refresh(MEASURES);
  handle.destroy();

  assert.equal(host.children.length, 0);
  handle.refresh(MEASURES);
  handle.setSelected('1');
  assert.equal(host.children.length, 0);
  assert.deepEqual(navigated, []);
});
