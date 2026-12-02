import assert from 'node:assert/strict';
import test from 'node:test';

import type {
  RecentFileEntry,
  RecoverySnapshot,
} from './files.ts';
import {
  formatRecentEntry,
  formatRecentHint,
  formatRecoverySavedAt,
  formatRecoveryTitle,
} from './files-panel.ts';

const TIMESTAMP = 1_735_739_109_000;
const SECOND_TIMESTAMP = 1_740_000_000_000;

function pad(value: number, length: number = 2): string {
  return String(value).padStart(length, '0');
}

function expectedLocalDateTime(timestamp: number): string {
  const date = new Date(timestamp);

  return [
    `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}`,
    `${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`,
  ].join('-');
}

test(
  'formatRecoverySavedAt formats a timestamp in the local timezone',
  (): void => {
    const date = new Date(TIMESTAMP);
    const expected = [
      pad(date.getFullYear(), 4),
      '-',
      pad(date.getMonth() + 1),
      '-',
      pad(date.getDate()),
      ' ',
      pad(date.getHours()),
      ':',
      pad(date.getMinutes()),
    ].join('');

    assert.equal(formatRecoverySavedAt(TIMESTAMP), expected);
  },
);

test(
  'formatRecoverySavedAt zero-pads every date-time component',
  (): void => {
    const date = new Date(TIMESTAMP);
    const formatted = formatRecoverySavedAt(TIMESTAMP);
    const expected = [
      pad(date.getFullYear(), 4),
      pad(date.getMonth() + 1),
      pad(date.getDate()),
      pad(date.getHours()),
      pad(date.getMinutes()),
    ].join('');

    assert.equal(formatted.replace(/[- :]/g, ''), expected);
    assert.match(formatted, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  },
);

test(
  'formatRecoverySavedAt omits seconds and milliseconds',
  (): void => {
    const formatted = formatRecoverySavedAt(TIMESTAMP);

    assert.match(formatted, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  },
);

test(
  'formatRecoveryTitle includes a named snapshot',
  (): void => {
    const snapshot: RecoverySnapshot = {
      xml: '<score-partwise/>',
      fileName: '연습곡.musicxml',
      revision: 12,
      savedAt: TIMESTAMP,
    };

    assert.equal(
      formatRecoveryTitle(snapshot),
      `연습곡.musicxml · ${formatRecoverySavedAt(TIMESTAMP)} · revision 12`,
    );
  },
);

test(
  'formatRecoveryTitle uses the untitled label for a null file name',
  (): void => {
    const snapshot: RecoverySnapshot = {
      xml: '<score-partwise/>',
      fileName: null,
      revision: 3,
      savedAt: TIMESTAMP,
    };

    assert.equal(
      formatRecoveryTitle(snapshot),
      `제목 없는 악보 · ${formatRecoverySavedAt(TIMESTAMP)} · revision 3`,
    );
  },
);

test(
  'formatRecoveryTitle preserves a zero revision',
  (): void => {
    const snapshot: RecoverySnapshot = {
      xml: '<score-partwise/>',
      fileName: '새 악보.musicxml',
      revision: 0,
      savedAt: SECOND_TIMESTAMP,
    };

    assert.equal(
      formatRecoveryTitle(snapshot),
      `새 악보.musicxml · ${formatRecoverySavedAt(SECOND_TIMESTAMP)} · revision 0`,
    );
  },
);

test(
  'formatRecentEntry includes the file name and local opening time',
  (): void => {
    const entry: RecentFileEntry = {
      fileName: '합주.musicxml',
      openedAt: TIMESTAMP,
    };

    assert.equal(
      formatRecentEntry(entry),
      `합주.musicxml · ${formatRecoverySavedAt(TIMESTAMP)}`,
    );
  },
);

test(
  'formatRecentEntry uses openedAt rather than the current time',
  (): void => {
    const first: RecentFileEntry = {
      fileName: '합주.musicxml',
      openedAt: TIMESTAMP,
    };
    const second: RecentFileEntry = {
      fileName: '합주.musicxml',
      openedAt: SECOND_TIMESTAMP,
    };

    assert.notEqual(
      formatRecentEntry(first),
      formatRecentEntry(second),
    );
    assert.equal(
      formatRecentEntry(second),
      `합주.musicxml · ${formatRecoverySavedAt(SECOND_TIMESTAMP)}`,
    );
  },
);

test(
  'formatRecentHint returns the exact file-selection guidance',
  (): void => {
    assert.equal(
      formatRecentHint(),
      '목록에서 고르면 파일 선택 창이 열립니다. 같은 파일을 다시 고르세요.',
    );
  },
);

test(
  'formatRecoverySavedAt returns the same result for the same input',
  (): void => {
    const first = formatRecoverySavedAt(TIMESTAMP);
    const second = formatRecoverySavedAt(TIMESTAMP);

    assert.equal(first, second);
  },
);

test(
  'formatRecoveryTitle returns the same result for the same input',
  (): void => {
    const snapshot: RecoverySnapshot = {
      xml: '<score-partwise/>',
      fileName: '고정.musicxml',
      revision: 8,
      savedAt: TIMESTAMP,
    };

    const first = formatRecoveryTitle(snapshot);
    const second = formatRecoveryTitle(snapshot);

    assert.equal(first, second);
  },
);

test(
  'formatRecentEntry returns the same result for the same input',
  (): void => {
    const entry: RecentFileEntry = {
      fileName: '고정.musicxml',
      openedAt: TIMESTAMP,
    };

    const first = formatRecentEntry(entry);
    const second = formatRecentEntry(entry);

    assert.equal(first, second);
  },
);

test(
  'formatRecentHint returns the same result on repeated calls',
  (): void => {
    const first = formatRecentHint();
    const second = formatRecentHint();

    assert.equal(first, second);
  },
);

test(
  'formatRecoveryTitle does not mutate its snapshot',
  (): void => {
    const snapshot: RecoverySnapshot = {
      xml: '<score-partwise version="4.0"/>',
      fileName: '원본.musicxml',
      revision: 21,
      savedAt: TIMESTAMP,
    };
    const before = { ...snapshot };

    formatRecoveryTitle(snapshot);

    assert.deepEqual(snapshot, before);
  },
);

test(
  'formatRecentEntry does not mutate its entry',
  (): void => {
    const entry: RecentFileEntry = {
      fileName: '원본.musicxml',
      openedAt: TIMESTAMP,
    };
    const before = { ...entry };

    formatRecentEntry(entry);

    assert.deepEqual(entry, before);
  },
);
