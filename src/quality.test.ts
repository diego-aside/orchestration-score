// app/src/quality.test.ts

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  DOMParser,
  XMLSerializer,
} from '@xmldom/xmldom';
import {
  parseMusicXML,
  serializeMusicXML,
  type Note,
  type Score,
} from './musicxml.ts';
import { scoreToMidi } from './midi.ts';
import { validateScore } from './validate.ts';
import {
  GOLDEN_SAMPLE_EXPECTATIONS,
  PERFORMANCE_BUDGETS,
  checkBudgets,
  checkExportDeterministic,
  checkGoldenSample,
  checkRoundTrip,
  compareSnapshots,
  measureSync,
  normalizeSvgForSnapshot,
  runQualityGate,
  scoreFingerprint,
  snapshotHash,
  type BudgetName,
} from './quality.ts';

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
});

const goldenXml = readFileSync(
  new URL('../public/satb-bars31-57.musicxml', import.meta.url),
  'utf8',
);
const goldenScore = parseMusicXML(goldenXml);

type TestVoiceTotal = {
  partId: string;
  measureNumber: string;
  staff: number;
  voice: number;
  total: number;
};

function notesInScore(score: Score): Note[] {
  const notes: Note[] = [];

  for (const part of score.parts) {
    for (const measure of part.measures) {
      for (const item of measure.items) {
        if (item.kind === 'note') {
          notes.push(item);
        }
      }
    }
  }

  return notes;
}

function testVoiceTotals(score: Score): TestVoiceTotal[] {
  const totals: TestVoiceTotal[] = [];

  for (const part of score.parts) {
    for (const measure of part.measures) {
      const byVoice = new Map<
        string,
        {
          staff: number;
          voice: number;
          total: number;
        }
      >();

      for (const item of measure.items) {
        if (item.kind !== 'note') {
          continue;
        }

        const key = `${item.staff}/${item.voice}`;
        let total = byVoice.get(key);

        if (total === undefined) {
          total = {
            staff: item.staff,
            voice: item.voice,
            total: 0,
          };
          byVoice.set(key, total);
        }

        if (!item.chord && !item.grace) {
          total.total += item.duration ?? 0;
        }
      }

      for (const total of byVoice.values()) {
        totals.push({
          partId: part.id,
          measureNumber: measure.number,
          staff: total.staff,
          voice: total.voice,
          total: total.total,
        });
      }
    }
  }

  return totals;
}

function lyricCount(score: Score): number {
  let count = 0;

  for (const note of notesInScore(score)) {
    if (note.rawXml !== undefined) {
      count += note.rawXml.match(/<lyric(?=[\s>])/g)?.length ?? 0;
    }
  }

  return count;
}

test('checkGoldenSample passes on the real golden score', () => {
  const result = checkGoldenSample(goldenScore, {
    divisions: 24,
  });

  assert.equal(result.passed, true);
  assert.deepEqual(result.failures, []);
  assert.equal(result.checks.every((check) => check.passed), true);
});

test('the real golden score contains exactly 27 lyrics', () => {
  assert.equal(lyricCount(goldenScore), 27);

  const result = checkGoldenSample(goldenScore, {
    divisions: 24,
  });
  const lyricCheck = result.checks.find(
    (check) => check.name === 'lyric count',
  );

  assert.ok(lyricCheck);
  assert.equal(lyricCheck.passed, true);
  assert.match(lyricCheck.detail, /Expected 27; received 27/);
});

test('the known P1 measure 51 voice 2 total is exactly 24', () => {
  const total = testVoiceTotals(goldenScore).find(
    (entry) =>
      entry.partId === 'P1' &&
      entry.measureNumber === '51' &&
      entry.staff === 1 &&
      entry.voice === 2,
  );

  assert.ok(total);
  assert.equal(total.total, 24);
});

test('the known P2 measure 47 voice 2 total is exactly 72', () => {
  const total = testVoiceTotals(goldenScore).find(
    (entry) =>
      entry.partId === 'P2' &&
      entry.measureNumber === '47' &&
      entry.staff === 1 &&
      entry.voice === 2,
  );

  assert.ok(total);
  assert.equal(total.total, 72);
});

test('every voice total other than the two known defects is 96', () => {
  const ordinaryTotals = testVoiceTotals(goldenScore).filter(
    (entry) =>
      !(
        entry.partId === 'P1' &&
        entry.measureNumber === '51' &&
        entry.staff === 1 &&
        entry.voice === 2
      ) &&
      !(
        entry.partId === 'P2' &&
        entry.measureNumber === '47' &&
        entry.staff === 1 &&
        entry.voice === 2
      ),
  );

  assert.ok(ordinaryTotals.length > 0);

  for (const total of ordinaryTotals) {
    assert.equal(
      total.total,
      96,
      `${total.partId} measure ${total.measureNumber} ` +
        `staff ${total.staff} voice ${total.voice}`,
    );
  }
});

test('the independent voice-total golden check passes', () => {
  const result = checkGoldenSample(goldenScore, {
    divisions: 24,
    expectedMeasureDuration: 96,
  });
  const voiceCheck = result.checks.find(
    (check) => check.name === 'independent voice totals',
  );

  assert.ok(voiceCheck);
  assert.equal(voiceCheck.passed, true);
  assert.match(voiceCheck.detail, /including both known defects/);
});

test('validator agreement is exactly the two known code-message pairs', () => {
  const actual = validateScore(goldenScore).map((violation) => ({
    code: violation.code,
    message: violation.message,
  }));

  assert.deepEqual(actual, [
    {
      code: 'voice-duration-mismatch',
      message:
        'Duration total 24 does not equal expected measure duration 96 for staff 1, voice 2.',
    },
    {
      code: 'voice-duration-mismatch',
      message:
        'Duration total 72 does not equal expected measure duration 96 for staff 1, voice 2.',
    },
  ]);

  assert.deepEqual(
    actual,
    GOLDEN_SAMPLE_EXPECTATIONS.knownViolations.map((violation) => ({
      code: violation.code,
      message: violation.message,
    })),
  );

  const result = checkGoldenSample(goldenScore, {
    divisions: 24,
  });
  const validatorCheck = result.checks.find(
    (check) => check.name === 'validator agreement',
  );

  assert.ok(validatorCheck);
  assert.equal(validatorCheck.passed, true);
});

test('checkGoldenSample rejects a corrupted part name', () => {
  const corruptedXml = goldenXml.replace(
    'Soprano/Alto',
    'Soprano',
  );

  assert.notEqual(corruptedXml, goldenXml);

  const result = checkGoldenSample(parseMusicXML(corruptedXml), {
    divisions: 24,
  });
  const structureCheck = result.checks.find(
    (check) => check.name === 'part structure',
  );

  assert.equal(result.passed, false);
  assert.ok(structureCheck);
  assert.equal(structureCheck.passed, false);
  assert.ok(
    result.failures.some((failure) =>
      failure.startsWith('part structure:'),
    ),
  );
});

test('checkGoldenSample rejects an incorrect expected measure duration', () => {
  const result = checkGoldenSample(goldenScore, {
    divisions: 24,
    expectedMeasureDuration: 95,
  });
  const voiceCheck = result.checks.find(
    (check) => check.name === 'independent voice totals',
  );

  assert.equal(result.passed, false);
  assert.ok(voiceCheck);
  assert.equal(voiceCheck.passed, false);
});

test('checkRoundTrip passes despite non-byte-identical serialized XML', () => {
  const serialized = serializeMusicXML(parseMusicXML(goldenXml));

  assert.notEqual(serialized, goldenXml);

  const result = checkRoundTrip(goldenXml);

  assert.equal(result.passed, true);
  assert.equal(result.details.pitchedBefore, 310);
  assert.equal(result.details.pitchedAfter, 310);
  assert.equal(result.details.lyricBefore, 27);
  assert.equal(result.details.lyricAfter, 27);
});

test('checkRoundTrip produces identical semantic fingerprints', () => {
  const result = checkRoundTrip(goldenXml);

  assert.equal(result.details.fingerprintEqual, true);
  assert.equal(
    result.details.fingerprintBefore,
    result.details.fingerprintAfter,
  );
});

test('scoreFingerprint changes when one note step changes', () => {
  const before = scoreFingerprint(goldenScore);
  const mutated = JSON.parse(JSON.stringify(goldenScore)) as Score;
  const firstPitched = mutated.parts
    .flatMap((part) => part.measures)
    .flatMap((measure) => measure.items)
    .find(
      (item): item is Note => item.kind === 'note' && !item.rest,
    );

  assert.ok(firstPitched);
  firstPitched.step = firstPitched.step === 'C' ? 'D' : 'C';

  assert.notEqual(scoreFingerprint(mutated), before);
});

test('golden MusicXML and MIDI exports are deterministic', () => {
  const result = checkExportDeterministic(goldenScore, {
    divisions: 24,
    tempoBpm: 75,
  });

  assert.equal(result.passed, true);
  assert.equal(result.xmlEqual, true);
  assert.equal(result.midiEqual, true);
  assert.equal(result.midiLength, 2801);
});

test('the golden MIDI export is exactly 2,801 bytes', () => {
  const midi = scoreToMidi(goldenScore, {
    divisions: 24,
    tempoBpm: 75,
  });

  assert.equal(midi.length, 2801);
});

test('normalizeSvgForSnapshot removes comments and id attributes', () => {
  const svg = `
    <!-- generated output -->
    <svg id="root">
      <g id='system'>
        <path id="note-1" d="M0 0" />
      </g>
    </svg>
  `;

  assert.equal(
    normalizeSvgForSnapshot(svg),
    '<svg><g><path d="M0 0" /></g></svg>',
  );
});

test('normalizeSvgForSnapshot collapses inter-tag whitespace', () => {
  const svg = '<svg>\n  <g>\n    <path />\n  </g>\n</svg>';

  assert.equal(
    normalizeSvgForSnapshot(svg),
    '<svg><g><path /></g></svg>',
  );
});

test('snapshotHash is deterministic and returns 16 lowercase hex digits', () => {
  const first = snapshotHash('<svg><path /></svg>');
  const second = snapshotHash('<svg><path /></svg>');

  assert.equal(first, second);
  assert.match(first, /^[0-9a-f]{16}$/);
});

test('snapshotHash changes when one character changes', () => {
  const first = snapshotHash('<svg><path /></svg>');
  const second = snapshotHash('<svg><math /></svg>');

  assert.notEqual(first, second);
});

test('compareSnapshots reports normalized snapshots as equal', () => {
  const baseline = '<svg id="old">\n<!-- old --><path /></svg>';
  const current = '<svg id="new"><path /></svg>';
  const result = compareSnapshots(baseline, current);

  assert.equal(result.equal, true);
  assert.equal(result.baselineHash, result.currentHash);
  assert.equal(result.firstDifference, null);
});

test('compareSnapshots reports the first differing character', () => {
  const result = compareSnapshots(
    '<svg><text>cat</text></svg>',
    '<svg><text>cut</text></svg>',
  );
  const expectedIndex =
    '<svg><text>cat</text></svg>'.indexOf('a');

  assert.equal(result.equal, false);
  assert.ok(result.firstDifference);
  assert.equal(result.firstDifference.index, expectedIndex);
  assert.match(result.firstDifference.baselineContext, /cat/);
  assert.match(result.firstDifference.currentContext, /cut/);
});

test('compareSnapshots fails when one normalized character changes', () => {
  const result = compareSnapshots(
    '<svg><path d="M0 0" /></svg>',
    '<svg><path d="M0 1" /></svg>',
  );

  assert.equal(result.equal, false);
  assert.notEqual(result.baselineHash, result.currentHash);
  assert.notEqual(result.firstDifference, null);
});

test('measureSync returns the function result and non-negative duration', () => {
  const measured = measureSync(() => ({
    answer: 42,
  }));

  assert.deepEqual(measured.result, {
    answer: 42,
  });
  assert.equal(Number.isFinite(measured.ms), true);
  assert.ok(measured.ms >= 0);
});

test('checkBudgets passes measurements within their budgets', () => {
  const names = Object.keys(PERFORMANCE_BUDGETS) as BudgetName[];
  const result = checkBudgets(
    names.map((name) => ({
      name,
      ms: PERFORMANCE_BUDGETS[name],
    })),
  );

  assert.equal(result.passed, true);
  assert.equal(result.results.length, names.length);
  assert.equal(
    result.results.every((entry) => entry.passed),
    true,
  );
});

test('checkBudgets fails a measurement over budget', () => {
  const result = checkBudgets([
    {
      name: 'singleCommandMs',
      ms: PERFORMANCE_BUDGETS.singleCommandMs + 0.01,
    },
  ]);

  assert.equal(result.passed, false);
  assert.deepEqual(result.results, [
    {
      name: 'singleCommandMs',
      ms: PERFORMANCE_BUDGETS.singleCommandMs + 0.01,
      budgetMs: PERFORMANCE_BUDGETS.singleCommandMs,
      passed: false,
    },
  ]);
});

test('checkBudgets rejects negative and non-finite measurements', () => {
  const negative = checkBudgets([
    {
      name: 'parseGoldenMs',
      ms: -1,
    },
  ]);
  const infinite = checkBudgets([
    {
      name: 'validateGoldenMs',
      ms: Number.POSITIVE_INFINITY,
    },
  ]);

  assert.equal(negative.passed, false);
  assert.equal(infinite.passed, false);
});

test('runQualityGate passes the real golden XML without optional inputs', () => {
  const report = runQualityGate({
    xml: goldenXml,
    divisions: 24,
  });

  assert.equal(report.passed, true);
  assert.deepEqual(report.failures, []);
  assert.match(report.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(
    report.checks.map((check) => check.id),
    [
      'parse',
      'golden',
      'round-trip',
      'export-determinism',
    ],
  );
});

test('runQualityGate reports truncated XML without throwing', () => {
  const truncated = goldenXml.slice(
    0,
    Math.floor(goldenXml.length / 2),
  );

  let report: ReturnType<typeof runQualityGate> | undefined;

  assert.doesNotThrow(() => {
    report = runQualityGate({
      xml: truncated,
      divisions: 24,
    });
  });

  assert.ok(report);
  assert.equal(report.passed, false);
  assert.ok(report.failures.length > 0);
  assert.ok(report.checks.some((check) => !check.passed));
});

test('runQualityGate reports invalid divisions without throwing', () => {
  let report: ReturnType<typeof runQualityGate> | undefined;

  assert.doesNotThrow(() => {
    report = runQualityGate({
      xml: goldenXml,
      divisions: Number.NaN,
    });
  });

  assert.ok(report);
  assert.equal(report.passed, false);
  assert.equal(report.checks[0]?.id, 'input-divisions');
  assert.ok(report.failures.length > 0);
});

test('runQualityGate fails a deliberately wrong snapshot hash', () => {
  const report = runQualityGate({
    xml: goldenXml,
    divisions: 24,
    svgSnapshot: '<svg><path /></svg>',
    baselineSvgHash: '0000000000000000',
  });
  const snapshotCheck = report.checks.find(
    (check) => check.id === 'render-snapshot',
  );

  assert.equal(report.passed, false);
  assert.ok(snapshotCheck);
  assert.equal(snapshotCheck.passed, false);
  assert.ok(
    report.failures.some((failure) =>
      failure.startsWith('Render snapshot:'),
    ),
  );
});

test('runQualityGate passes a matching normalized snapshot hash', () => {
  const svg = '<svg id="volatile">\n<!-- comment --><path /></svg>';
  const baselineSvgHash = snapshotHash(
    normalizeSvgForSnapshot('<svg><path /></svg>'),
  );
  const report = runQualityGate({
    xml: goldenXml,
    divisions: 24,
    svgSnapshot: svg,
    baselineSvgHash,
  });
  const snapshotCheck = report.checks.find(
    (check) => check.id === 'render-snapshot',
  );

  assert.ok(snapshotCheck);
  assert.equal(snapshotCheck.passed, true);
  assert.equal(report.passed, true);
});

test('runQualityGate fails an over-budget measurement', () => {
  const report = runQualityGate({
    xml: goldenXml,
    divisions: 24,
    measurements: [
      {
        name: 'midiGoldenMs',
        ms: PERFORMANCE_BUDGETS.midiGoldenMs + 1,
      },
    ],
  });
  const budgetCheck = report.checks.find(
    (check) => check.id === 'performance-budgets',
  );

  assert.ok(budgetCheck);
  assert.equal(budgetCheck.passed, false);
  assert.equal(report.passed, false);
});

test('runQualityGate output is fully JSON-serializable', () => {
  const report = runQualityGate({
    xml: goldenXml,
    divisions: 24,
    measurements: [
      {
        name: 'parseGoldenMs',
        ms: 1,
      },
    ],
  });

  const serialized = JSON.stringify(report);
  const reparsed = JSON.parse(serialized) as {
    passed: boolean;
    checks: unknown[];
    failures: string[];
  };

  assert.equal(reparsed.passed, true);
  assert.ok(Array.isArray(reparsed.checks));
  assert.deepEqual(reparsed.failures, []);
});
