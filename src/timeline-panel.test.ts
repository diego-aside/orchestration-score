import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { JSDOM } from 'jsdom';

import {
  TIMELINE_PANEL_CLASSES,
  createTimelinePanel,
} from './timeline-panel.ts';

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

function buttons(): HTMLButtonElement[] {
  return Array.from(
    host.querySelectorAll(`.${TIMELINE_PANEL_CLASSES.measure}`),
  ) as HTMLButtonElement[];
}

test('refresh renders one numbered button per measure', () => {
  const handle = createTimelinePanel(host, {
    onSelectMeasure: () => {},
  });
  handle.refresh(['1', '2', '3']);

  const rendered = buttons();
  assert.equal(rendered.length, 3);
  assert.deepEqual(
    rendered.map((button) => button.textContent),
    ['1', '2', '3'],
  );
});

test('clicking a button selects that measure', () => {
  const selected: string[] = [];
  const handle = createTimelinePanel(host, {
    onSelectMeasure: (measureNumber) => {
      selected.push(measureNumber);
    },
  });
  handle.refresh(['1', '2', '3']);

  buttons()[1].click();

  assert.deepEqual(selected, ['2']);
});

test('setSelected highlights the button', () => {
  const handle = createTimelinePanel(host, {
    onSelectMeasure: () => {},
  });
  handle.refresh(['1', '2', '3']);

  handle.setSelected('3');

  const rendered = buttons();
  assert.equal(
    rendered[2].classList.contains(TIMELINE_PANEL_CLASSES.active),
    true,
  );
  assert.equal(
    rendered[0].classList.contains(TIMELINE_PANEL_CLASSES.active),
    false,
  );
});

test('refresh replaces the old buttons', () => {
  const handle = createTimelinePanel(host, {
    onSelectMeasure: () => {},
  });
  handle.refresh(['1', '2', '3']);
  handle.refresh(['1']);

  assert.equal(buttons().length, 1);
});

test('destroy clears the container and ignores later calls', () => {
  const selected: string[] = [];
  const handle = createTimelinePanel(host, {
    onSelectMeasure: (measureNumber) => {
      selected.push(measureNumber);
    },
  });
  handle.refresh(['1', '2']);
  handle.destroy();

  assert.equal(host.children.length, 0);
  handle.refresh(['1']);
  handle.setSelected('1');
  assert.equal(host.children.length, 0);
  assert.deepEqual(selected, []);
});
