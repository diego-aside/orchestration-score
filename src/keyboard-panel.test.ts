import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { JSDOM } from 'jsdom';

import {
  KEYBOARD_PANEL_CLASSES,
  createKeyboardPanel,
  type KeyboardPitch,
} from './keyboard-panel.ts';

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

function whiteKeys(): HTMLButtonElement[] {
  return Array.from(
    host.querySelectorAll(`.${KEYBOARD_PANEL_CLASSES.white}`),
  ) as HTMLButtonElement[];
}

function blackKeys(): HTMLButtonElement[] {
  return Array.from(
    host.querySelectorAll(`.${KEYBOARD_PANEL_CLASSES.black}`),
  ) as HTMLButtonElement[];
}

function rangeLabel(): string {
  return (
    host.querySelector(`.${KEYBOARD_PANEL_CLASSES.rangeLabel}`)
      ?.textContent ?? ''
  );
}

test('renders two octaves: 14 white keys, 10 black keys, C4–B5', () => {
  createKeyboardPanel(host, { onKeyPress: () => {} });

  assert.equal(whiteKeys().length, 14);
  assert.equal(blackKeys().length, 10);
  assert.equal(rangeLabel(), 'C4–B5');
  assert.equal(whiteKeys()[0].getAttribute('aria-label'), 'C4');
  assert.equal(whiteKeys()[7].getAttribute('aria-label'), 'C5');
  assert.equal(whiteKeys()[13].getAttribute('aria-label'), 'B5');
});

test('clicking a white key reports its exact pitch', () => {
  const pressed: KeyboardPitch[] = [];
  createKeyboardPanel(host, {
    onKeyPress: (pitch) => {
      pressed.push(pitch);
    },
  });

  whiteKeys()[4].click();

  assert.deepEqual(pressed, [{ step: 'G', octave: 4, alter: 0 }]);
});

test('clicking a black key reports a sharp', () => {
  const pressed: KeyboardPitch[] = [];
  createKeyboardPanel(host, {
    onKeyPress: (pitch) => {
      pressed.push(pitch);
    },
  });

  blackKeys()[0].click();
  blackKeys()[5].click();

  assert.deepEqual(pressed, [
    { step: 'C', octave: 4, alter: 1 },
    { step: 'C', octave: 5, alter: 1 },
  ]);
});

test('octave shift moves the range and the reported pitches', () => {
  const pressed: KeyboardPitch[] = [];
  createKeyboardPanel(host, {
    onKeyPress: (pitch) => {
      pressed.push(pitch);
    },
  });

  const up = host.querySelector(
    `.${KEYBOARD_PANEL_CLASSES.octaveUp}`,
  ) as HTMLButtonElement;
  up.click();

  assert.equal(rangeLabel(), 'C5–B6');
  whiteKeys()[0].click();
  assert.deepEqual(pressed, [{ step: 'C', octave: 5, alter: 0 }]);

  const down = host.querySelector(
    `.${KEYBOARD_PANEL_CLASSES.octaveDown}`,
  ) as HTMLButtonElement;
  down.click();
  down.click();

  assert.equal(rangeLabel(), 'C3–B4');
  whiteKeys()[0].click();
  assert.deepEqual(pressed[1], { step: 'C', octave: 3, alter: 0 });
});

test('octave buttons disable at the limits', () => {
  createKeyboardPanel(host, { onKeyPress: () => {} });

  const up = host.querySelector(
    `.${KEYBOARD_PANEL_CLASSES.octaveUp}`,
  ) as HTMLButtonElement;
  const down = host.querySelector(
    `.${KEYBOARD_PANEL_CLASSES.octaveDown}`,
  ) as HTMLButtonElement;

  assert.equal(down.disabled, false);
  assert.equal(up.disabled, false);

  up.click();
  assert.equal(up.disabled, true);
  assert.equal(down.disabled, false);
  assert.equal(rangeLabel(), 'C5–B6');

  down.click();
  down.click();
  down.click();
  assert.equal(down.disabled, true);
  assert.equal(up.disabled, false);
  assert.equal(rangeLabel(), 'C2–B3');
});

test('destroy clears the container', () => {
  const handle = createKeyboardPanel(host, { onKeyPress: () => {} });
  handle.destroy();

  assert.equal(host.children.length, 0);
  assert.equal(whiteKeys().length, 0);
});
