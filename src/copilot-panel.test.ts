import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { afterEach, beforeEach } from 'node:test';

import {
  DOMParser,
  XMLSerializer,
} from '@xmldom/xmldom';
import { JSDOM } from 'jsdom';

import {
  buildCopilotContext,
  type CopilotContext,
  type PatchPreview,
} from './copilot.ts';
import {
  DocumentSession,
  type DocumentItemLocation,
} from './document.ts';
import type { Selection } from './selection.ts';
import {
  buildExampleActions,
  createCopilotPanel,
  formatContextLine,
  formatPatchCard,
  parseSendInput,
} from './copilot-panel.ts';

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
});

const GOLDEN_XML = readFileSync(
  new URL('../public/satb-bars31-57.musicxml', import.meta.url),
  'utf8',
);

function createSession(): DocumentSession {
  return DocumentSession.fromXML(GOLDEN_XML);
}

function findPitchedLocation(
  session: DocumentSession,
): DocumentItemLocation {
  const location = Array.from(session.index.itemsById.values()).find((candidate) => (
    candidate.item.rest !== true
    && typeof candidate.item.step === 'string'
    && typeof candidate.item.octave === 'number'
  ));

  assert.ok(location, 'golden sample should contain a pitched note');
  return location;
}

function findRestLocation(
  session: DocumentSession,
): DocumentItemLocation {
  const location = Array.from(session.index.itemsById.values()).find(
    (candidate) => candidate.item.rest === true,
  );

  assert.ok(location, 'golden sample should contain a rest');
  return location;
}

function pitchedSelection(
  location: DocumentItemLocation,
): Selection {
  return {
    type: 'note',
    target: location.id,
  };
}

function restSelection(
  location: DocumentItemLocation,
): Selection {
  return {
    type: 'rest',
    target: location.id,
  };
}

function samplePatch(): PatchPreview {
  return {
    id: 'patch-1',
    label: '선택 음 높이 변경',
    tool: 'setPitch',
    summary: 'C4 음을 D4로 변경',
    beforeRevision: 7,
    afterRevision: 8,
    resultXml: '<score-partwise/>',
    changeCount: 1,
  };
}

test('buildExampleActions returns both actions for a pitched note', () => {
  const session = createSession();
  const location = findPitchedLocation(session);
  const selection = pitchedSelection(location);

  const actions = buildExampleActions(selection, session.index);

  assert.equal(actions.length, 2);
  assert.deepEqual(
    actions.map((action) => action.id),
    ['octave-up', 'set-d'],
  );
});

test('buildExampleActions gives the actions their Korean labels', () => {
  const session = createSession();
  const location = findPitchedLocation(session);

  const actions = buildExampleActions(
    pitchedSelection(location),
    session.index,
  );

  assert.equal(actions[0]?.label, '선택 음 한 옥타브 올리기');
  assert.equal(actions[1]?.label, '선택 음을 D로');
});

test('octave-up preserves the step and raises the octave by one', () => {
  const session = createSession();
  const location = findPitchedLocation(session);
  const actions = buildExampleActions(
    pitchedSelection(location),
    session.index,
  );

  const action = actions.find((candidate) => (
    candidate.id === 'octave-up'
  ));
  assert.ok(action);
  assert.equal(action.toolCall.tool, 'setPitch');

  if (action.toolCall.tool !== 'setPitch') {
    assert.fail('octave-up should produce a setPitch tool call');
  }

  assert.equal(action.toolCall.eventId, location.id);
  assert.equal(action.toolCall.step, location.item.step);
  assert.equal(action.toolCall.octave, location.item.octave! + 1);
});

test('octave-up preserves an existing accidental', () => {
  const session = createSession();
  const location = findPitchedLocation(session);
  const actions = buildExampleActions(
    pitchedSelection(location),
    session.index,
  );

  const action = actions.find((candidate) => (
    candidate.id === 'octave-up'
  ));
  assert.ok(action);
  assert.equal(action.toolCall.tool, 'setPitch');

  if (action.toolCall.tool !== 'setPitch') {
    assert.fail('octave-up should produce a setPitch tool call');
  }

  if (typeof location.item.alter === 'number') {
    assert.equal(action.toolCall.alter, location.item.alter);
  } else {
    assert.equal('alter' in action.toolCall, false);
  }
});

test('set-d changes the step to D and preserves the octave', () => {
  const session = createSession();
  const location = findPitchedLocation(session);
  const actions = buildExampleActions(
    pitchedSelection(location),
    session.index,
  );

  const action = actions.find((candidate) => candidate.id === 'set-d');
  assert.ok(action);
  assert.equal(action.toolCall.tool, 'setPitch');

  if (action.toolCall.tool !== 'setPitch') {
    assert.fail('set-d should produce a setPitch tool call');
  }

  assert.equal(action.toolCall.eventId, location.id);
  assert.equal(action.toolCall.step, 'D');
  assert.equal(action.toolCall.octave, location.item.octave);
});

test('buildExampleActions returns no actions for a rest selection', () => {
  const session = createSession();
  const location = findRestLocation(session);

  const actions = buildExampleActions(
    restSelection(location),
    session.index,
  );

  assert.deepEqual(actions, []);
});

test('buildExampleActions returns no actions for a null selection', () => {
  const session = createSession();

  const actions = buildExampleActions(null, session.index);

  assert.deepEqual(actions, []);
});

test('buildExampleActions returns no actions for a measure selection', () => {
  const session = createSession();
  const firstPart = session.score.parts[0];
  assert.ok(firstPart, 'golden sample should contain a part');

  const selection: Selection = {
    type: 'measure',
    partId: firstPart.id,
    measureNumber: "31",
  };

  const actions = buildExampleActions(selection, session.index);

  assert.deepEqual(actions, []);
});

test('buildExampleActions returns no actions without an index', () => {
  const session = createSession();
  const location = findPitchedLocation(session);

  const actions = buildExampleActions(
    pitchedSelection(location),
    null,
  );

  assert.deepEqual(actions, []);
});

test('formatContextLine reports golden-sample context counts', () => {
  const session = createSession();
  const location = findPitchedLocation(session);
  const context = buildCopilotContext(
    session,
    pitchedSelection(location),
  );

  const line = formatContextLine(context);
  const partCount = context.score.parts.length;
  const measureCount = context.score.parts.reduce(
    (maximum, part) => Math.max(maximum, part.measureCount),
    0,
  );

  assert.match(line, new RegExp(`${partCount}개 파트`));
  assert.match(line, new RegExp(`${measureCount}마디`));
  assert.match(
    line,
    new RegExp(`선택 ${context.scope.itemIds.length}개 항목`),
  );
  assert.match(
    line,
    new RegExp(`알려진 문제 ${context.knownViolations.length}건`),
  );
});

test('formatContextLine uses zero for a score with no parts', () => {
  const context: CopilotContext = {
    score: {
      parts: [],
    },
    scope: {
      selection: null,
      itemIds: [],
      items: [],
      truncated: false,
    },
    knownViolations: [],
  };

  assert.equal(
    formatContextLine(context),
    '0개 파트 · 0마디 · 선택 0개 항목 · 알려진 문제 0건',
  );
});

test('formatPatchCard uses the patch label as its title', () => {
  const patch = samplePatch();

  const card = formatPatchCard(patch);

  assert.equal(card.title, patch.label);
});

test('formatPatchCard includes summary, change count, and revisions', () => {
  const patch = samplePatch();

  const card = formatPatchCard(patch);

  assert.match(card.detail, /C4 음을 D4로 변경/);
  assert.match(card.detail, /변경 1건/);
  assert.match(card.detail, /revision 7 → 8/);
});

test('parseSendInput parses valid tool-call JSON', () => {
  const result = parseSendInput(
    '{"tool":"setPitch","eventId":"P1:32:s1:v1:o36:0","step":"D","octave":4}',
  );

  if (!result.ok) {
    assert.fail(result.error);
  }

  assert.deepEqual(result.value, {
    tool: 'setPitch',
    eventId: 'P1:32:s1:v1:o36:0',
    step: 'D',
    octave: 4,
  });
});

test('parseSendInput trims surrounding whitespace', () => {
  const result = parseSendInput(' \n\t {"tool":"deleteEvent","eventId":"x"} \n ');

  if (!result.ok) {
    assert.fail(result.error);
  }

  assert.deepEqual(result.value, {
    tool: 'deleteEvent',
    eventId: 'x',
  });
});

test('parseSendInput rejects empty input', () => {
  const result = parseSendInput('');

  assert.equal(result.ok, false);
  if (result.ok) {
    assert.fail('empty input should fail');
  }

  assert.match(result.error, /입력/);
});

test('parseSendInput rejects whitespace-only input', () => {
  const result = parseSendInput(' \n\t ');

  assert.equal(result.ok, false);
});

test('parseSendInput rejects invalid JSON with a Korean error prefix', () => {
  const result = parseSendInput('{"tool":');

  assert.equal(result.ok, false);
  if (result.ok) {
    assert.fail('invalid JSON should fail');
  }

  assert.match(result.error, /^JSON 형식이 아닙니다:/);
});

test('parseSendInput accepts valid JSON that is not an object', () => {
  const numberResult = parseSendInput('42');
  const arrayResult = parseSendInput('["setPitch"]');
  const nullResult = parseSendInput('null');

  assert.equal(numberResult.ok, true);
  assert.equal(arrayResult.ok, true);
  assert.equal(nullResult.ok, true);

  if (numberResult.ok) {
    assert.equal(numberResult.value, 42);
  }
  if (arrayResult.ok) {
    assert.deepEqual(arrayResult.value, ['setPitch']);
  }
  if (nullResult.ok) {
    assert.equal(nullResult.value, null);
  }
});

let dom: JSDOM;
let host: HTMLElement;
let scoreHost: HTMLElement;

beforeEach(() => {
  dom = new JSDOM(
    '<!doctype html><html><body><div id="host"></div><div id="score" tabindex="0"></div></body></html>',
    { url: 'http://127.0.0.1:4173/' },
  );
  globalThis.window = dom.window as unknown as Window & typeof globalThis;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement as unknown as typeof HTMLElement;
  globalThis.HTMLButtonElement = dom.window.HTMLButtonElement as unknown as typeof HTMLButtonElement;
  globalThis.HTMLTextAreaElement = dom.window.HTMLTextAreaElement as unknown as typeof HTMLTextAreaElement;
  globalThis.Event = dom.window.Event as unknown as typeof Event;
  globalThis.KeyboardEvent = dom.window.KeyboardEvent as unknown as typeof KeyboardEvent;
  globalThis.MouseEvent = dom.window.MouseEvent as unknown as typeof MouseEvent;
  host = document.getElementById('host')!;
  scoreHost = document.getElementById('score')!;
});

afterEach(() => {
  dom.window.close();
});

test('parseSendInput rejects natural language with guidance, not a raw JSON error', () => {
  const result = parseSendInput('이 부분을 한 옥타브 올려줘');

  assert.equal(result.ok, false);
  if (result.ok) {
    assert.fail('natural language should fail');
  }

  assert.match(result.error, /자연어 지시는 아직 지원하지 않습니다/);
  assert.match(result.error, /명령 JSON/);
});

test('panel labels itself as experimental command JSON and disables presets without a note selection', () => {
  const handle = createCopilotPanel(host, scoreHost, {
    onSend() {},
    onApprove() {},
    onCancel() {},
    onHint() {},
  });

  const title = host.querySelector('.cp-title');
  assert.ok(title);
  assert.match(title.textContent ?? '', /명령 JSON/);

  const notice = host.querySelector('.cp-notice');
  assert.ok(notice);
  assert.match(notice.textContent ?? '', /자연어 지시는 아직 지원하지 않습니다/);

  const buttons = Array.from(
    host.querySelectorAll<HTMLButtonElement>('.cp-example-button'),
  );
  assert.equal(buttons.length, 2);
  for (const button of buttons) {
    assert.equal(button.disabled, true);
    assert.equal(button.title, '음표를 먼저 선택하세요.');
  }

  const session = createSession();
  const location = findPitchedLocation(session);
  handle.setContext(
    buildCopilotContext(session, pitchedSelection(location)),
  );

  for (const button of buttons) {
    assert.equal(button.disabled, false);
  }

  handle.setContext(buildCopilotContext(session, null));

  for (const button of buttons) {
    assert.equal(button.disabled, true);
  }

  handle.destroy();
});
