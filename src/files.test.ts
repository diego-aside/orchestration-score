import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  DOMParser as XmldomParser,
  XMLSerializer as XmldomSerializer,
} from '@xmldom/xmldom';

import type {
  EditorCommandEnvelope,
  SetPitchCommand,
} from './commands.ts';
import { DocumentSession } from './document.ts';
import {
  buildRecoverySnapshot,
  initialFileState,
  isDirty,
  isRecoveryNewer,
  markSaved,
  markSavedAs,
  newScoreXml,
  openDecision,
  parseOpenedFile,
  parseRecoverySnapshot,
  pushRecent,
  sanitizeFileName,
  suggestFileName,
} from './files.ts';
import type {
  FileWorkflowState,
  RecentFileEntry,
  RecoverySnapshot,
} from './files.ts';
import type { Note } from './musicxml.ts';
import { validateScore } from './validate.ts';

Object.assign(globalThis, {
  DOMParser: XmldomParser,
  XMLSerializer: XmldomSerializer,
});

const GOLDEN_XML = readFileSync(
  new URL('../public/satb-bars31-57.musicxml', import.meta.url),
  'utf8',
);

const SCORE_WITHOUT_PARTS = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list/>
</score-partwise>`;

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null;
}

function isPitchedNote(value: unknown): value is Note {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.id === 'string' &&
    typeof value.step === 'string' &&
    typeof value.octave === 'number' &&
    (
      value.alter === undefined ||
      typeof value.alter === 'number'
    )
  );
}

function differentStep(step: string): string {
  return step === 'C' ? 'D' : 'C';
}

function bumpRevision(session: DocumentSession): void {
  const location = [...session.index.itemsById.values()].find(
    (candidate) => (
      candidate.item.kind === 'note'
      && candidate.item.rest !== true
      && typeof candidate.item.step === 'string'
      && typeof candidate.item.octave === 'number'
    ),
  );
  assert.ok(location, 'golden score must contain at least one pitched note');
  const note = location.item;
  const step = note.step;
  const octave = note.octave;
  assert.ok(typeof step === 'string' && typeof octave === 'number');

  const command: SetPitchCommand = {
    type: 'SetPitch',
    target: {
      type: 'event',
      eventId: location.id,
    },
    parameters: {
      step: differentStep(step),
      octave,
      alter: note.alter,
    },
    preconditions: {
      eventExists: true,
      expectedPitch: {
        step,
        octave,
        alter: note.alter,
      },
    },
    metadata: {
      source: 'user',
      label: 'bump revision',
    },
  };

  const envelope: EditorCommandEnvelope = {
    id: 'test-bump',
    baseRevision: session.revision,
    command,
  };

  session.applyCommand(envelope);
}

function goldenSession(): DocumentSession {
  return DocumentSession.fromXML(GOLDEN_XML);
}

test('parseOpenedFile opens the golden score', () => {
  const result = parseOpenedFile(GOLDEN_XML);

  assert.equal(result.ok, true);

  if (!result.ok) {
    return;
  }

  assert.equal(result.session.score.parts.length, 3);
  assert.equal(result.session.score.parts[0]?.measures.length, 27);
});

test('parseOpenedFile rejects malformed XML with a safe Korean error', () => {
  const malformed = '<this-is-private><broken></this-is-private>';
  const result = parseOpenedFile(malformed);

  assert.equal(result.ok, false);

  if (result.ok) {
    return;
  }

  assert.match(result.error, /^MusicXML을 읽을 수 없습니다:/);
  assert.equal(result.error.includes(malformed), false);
});

test('parseOpenedFile rejects text longer than 5,000,000 characters', () => {
  const result = parseOpenedFile('x'.repeat(5_000_001));

  assert.deepEqual(result, {
    ok: false,
    error: '파일이 너무 큽니다 (5MB 이하의 MusicXML만 열 수 있습니다).',
  });
});

test('parseOpenedFile rejects a score with no parts', () => {
  const result = parseOpenedFile(SCORE_WITHOUT_PARTS);

  assert.deepEqual(result, {
    ok: false,
    error: '악보에 파트나 마디가 없습니다.',
  });
});

test('newScoreXml creates a valid one-part, one-measure score', () => {
  const session = DocumentSession.fromXML(newScoreXml());

  assert.equal(session.score.parts.length, 1);
  assert.equal(session.score.parts[0]?.id, 'P1');
  assert.equal(session.score.parts[0]?.measures.length, 1);
  assert.deepEqual(validateScore(session.score), []);
});

test('initialFileState records the opened revision and is initially clean', () => {
  const session = goldenSession();
  const state = initialFileState(
    'golden.musicxml',
    session,
    GOLDEN_XML,
    1_000,
  );

  assert.deepEqual(state, {
    fileName: 'golden.musicxml',
    savedRevision: session.revision,
    savedXml: GOLDEN_XML,
    lastSavedAt: 1_000,
  });
  assert.equal(isDirty(state, session), false);
});

test('isDirty becomes true after the session revision moves', () => {
  const session = goldenSession();
  const state = initialFileState(
    'golden.musicxml',
    session,
    GOLDEN_XML,
    1_000,
  );

  bumpRevision(session);

  assert.equal(isDirty(state, session), true);
});

test('markSaved clears dirty state without mutating the prior state', () => {
  const session = goldenSession();
  const state = initialFileState(
    'golden.musicxml',
    session,
    GOLDEN_XML,
    1_000,
  );
  const stateBeforeSave = { ...state };

  bumpRevision(session);

  const xml = session.serialize();
  const saved = markSaved(state, session, xml, 2_000);

  assert.equal(isDirty(saved, session), false);
  assert.equal(saved.fileName, 'golden.musicxml');
  assert.equal(saved.savedRevision, session.revision);
  assert.equal(saved.savedXml, xml);
  assert.equal(saved.lastSavedAt, 2_000);
  assert.deepEqual(state, stateBeforeSave);
  assert.notEqual(saved, state);
});

test('markSavedAs clears dirty state and changes the file name', () => {
  const session = goldenSession();
  const state = initialFileState(
    'old.musicxml',
    session,
    GOLDEN_XML,
    1_000,
  );

  bumpRevision(session);

  const xml = session.serialize();
  const saved = markSavedAs(
    state,
    session,
    xml,
    'new.musicxml',
    2_000,
  );

  assert.equal(isDirty(saved, session), false);
  assert.equal(saved.fileName, 'new.musicxml');
  assert.equal(saved.savedRevision, session.revision);
  assert.equal(saved.savedXml, xml);
  assert.equal(saved.lastSavedAt, 2_000);
  assert.equal(state.fileName, 'old.musicxml');
});

test('openDecision proceeds when the session is clean', () => {
  const session = goldenSession();
  const state = initialFileState(
    'golden.musicxml',
    session,
    GOLDEN_XML,
    1_000,
  );

  assert.equal(openDecision(state, session), 'proceed');
});

test('openDecision requests confirmation when the session is dirty', () => {
  const session = goldenSession();
  const state = initialFileState(
    'golden.musicxml',
    session,
    GOLDEN_XML,
    1_000,
  );

  bumpRevision(session);

  assert.equal(openDecision(state, session), 'confirm-discard');
});

test('recovery snapshot builds and parses as a round trip', () => {
  const session = goldenSession();
  const snapshot = buildRecoverySnapshot(
    session,
    'golden.musicxml',
    7_500,
  );
  const parsed = parseRecoverySnapshot(snapshot);

  assert.deepEqual(snapshot, {
    xml: session.serialize(),
    fileName: 'golden.musicxml',
    revision: session.revision,
    savedAt: 7_500,
  });
  assert.deepEqual(parsed, snapshot);
  assert.notEqual(parsed, snapshot);
});

test('recovery snapshot supports an unnamed document', () => {
  const session = DocumentSession.fromXML(newScoreXml());
  const snapshot = buildRecoverySnapshot(session, null, 10);

  assert.equal(snapshot.fileName, null);
  assert.deepEqual(parseRecoverySnapshot(snapshot), snapshot);
});

test('parseRecoverySnapshot rejects non-object values', () => {
  assert.equal(parseRecoverySnapshot(null), null);
  assert.equal(parseRecoverySnapshot('snapshot'), null);
});

test('parseRecoverySnapshot rejects an object missing xml', () => {
  assert.equal(
    parseRecoverySnapshot({
      fileName: 'score.musicxml',
      revision: 1,
      savedAt: 100,
    }),
    null,
  );
});

test('parseRecoverySnapshot rejects a wrong-type revision', () => {
  assert.equal(
    parseRecoverySnapshot({
      xml: '<score-partwise/>',
      fileName: null,
      revision: '1',
      savedAt: 100,
    }),
    null,
  );
});

test('parseRecoverySnapshot rejects invalid ancillary fields', () => {
  assert.equal(
    parseRecoverySnapshot({
      xml: '<score-partwise/>',
      fileName: 10,
      revision: 1,
      savedAt: 100,
    }),
    null,
  );

  assert.equal(
    parseRecoverySnapshot({
      xml: '<score-partwise/>',
      fileName: null,
      revision: 1,
      savedAt: Number.NaN,
    }),
    null,
  );
});

test('isRecoveryNewer is true only for a greater revision', () => {
  const snapshot: RecoverySnapshot = {
    xml: '<score-partwise/>',
    fileName: null,
    revision: 4,
    savedAt: 100,
  };

  assert.equal(isRecoveryNewer(snapshot, 3), true);
  assert.equal(isRecoveryNewer(snapshot, 4), false);
  assert.equal(isRecoveryNewer(snapshot, 5), false);
});

test('pushRecent puts the newest entry first and de-duplicates names', () => {
  const original: RecentFileEntry[] = [
    {
      fileName: 'one.musicxml',
      openedAt: 1,
    },
    {
      fileName: 'two.musicxml',
      openedAt: 2,
    },
  ];
  const before = original.map((entry: RecentFileEntry) => ({ ...entry }));

  const result = pushRecent(original, 'two.musicxml', 10);

  assert.deepEqual(result, [
    {
      fileName: 'two.musicxml',
      openedAt: 10,
    },
    {
      fileName: 'one.musicxml',
      openedAt: 1,
    },
  ]);
  assert.deepEqual(original, before);
  assert.notEqual(result, original);
});

test('pushRecent caps the returned list at five entries', () => {
  const original: RecentFileEntry[] = [
    { fileName: 'one.musicxml', openedAt: 1 },
    { fileName: 'two.musicxml', openedAt: 2 },
    { fileName: 'three.musicxml', openedAt: 3 },
    { fileName: 'four.musicxml', openedAt: 4 },
    { fileName: 'five.musicxml', openedAt: 5 },
  ];

  const result = pushRecent(original, 'six.musicxml', 6);

  assert.equal(result.length, 5);
  assert.deepEqual(
    result.map((entry: RecentFileEntry) => entry.fileName),
    [
      'six.musicxml',
      'one.musicxml',
      'two.musicxml',
      'three.musicxml',
      'four.musicxml',
    ],
  );
  assert.equal(original.length, 5);
});

test('sanitizeFileName replaces illegal and control characters', () => {
  assert.equal(
    sanitizeFileName('  movement/:*?"<>|\\\u0001final  '),
    'movement_final',
  );
  assert.equal(sanitizeFileName('one___two'), 'one_two');
});

test('sanitizeFileName falls back for unusable names', () => {
  assert.equal(sanitizeFileName(''), 'untitled');
  assert.equal(sanitizeFileName('   '), 'untitled');
  assert.equal(sanitizeFileName('.'), 'untitled');
  assert.equal(sanitizeFileName('..'), 'untitled');
});

test('suggestFileName adds a MusicXML suffix when needed', () => {
  assert.equal(
    suggestFileName('My / Score', 123),
    'My _ Score.musicxml',
  );
  assert.equal(
    suggestFileName('already.musicxml', 123),
    'already.musicxml',
  );
  assert.equal(
    suggestFileName('UPPER.MUSICXML', 123),
    'UPPER.MUSICXML',
  );
});

test('suggestFileName falls back for a missing or blank base name', () => {
  assert.equal(suggestFileName(null), 'untitled.musicxml');
  assert.equal(suggestFileName(''), 'untitled.musicxml');
  assert.equal(suggestFileName('   '), 'untitled.musicxml');
});

test('file state helpers produce immutable replacement values', () => {
  const session = goldenSession();
  const state: FileWorkflowState = initialFileState(
    null,
    session,
    GOLDEN_XML,
    10,
  );

  const saved = markSaved(state, session, GOLDEN_XML, 20);
  const savedAs = markSavedAs(
    state,
    session,
    GOLDEN_XML,
    'score.musicxml',
    30,
  );

  assert.notEqual(saved, state);
  assert.notEqual(savedAs, state);
  assert.deepEqual(state, {
    fileName: null,
    savedRevision: session.revision,
    savedXml: GOLDEN_XML,
    lastSavedAt: 10,
  });
});
