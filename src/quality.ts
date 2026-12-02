// app/src/quality.ts

import {
  parseMusicXML,
  pitchedNotes,
  serializeMusicXML,
  type Note,
  type Score,
} from './musicxml.ts';
import { scoreToMidi } from './midi.ts';
import { validateScore } from './validate.ts';

export type QualityCheck = {
  name: string;
  passed: boolean;
  detail: string;
};

export type GoldenCheckResult = {
  passed: boolean;
  checks: QualityCheck[];
  failures: string[];
};

export type RoundTripDetails = {
  pitchedBefore: number;
  pitchedAfter: number;
  lyricBefore: number;
  lyricAfter: number;
  fingerprintBefore: string;
  fingerprintAfter: string;
  fingerprintEqual: boolean;
};

export type RoundTripResult = {
  passed: boolean;
  details: RoundTripDetails;
};

export type ExportDeterminismResult = {
  passed: boolean;
  xmlEqual: boolean;
  midiEqual: boolean;
  xmlLength: number;
  midiLength: number;
};

export type SnapshotDifference = {
  index: number;
  baselineContext: string;
  currentContext: string;
};

export type SnapshotComparison = {
  equal: boolean;
  baselineHash: string;
  currentHash: string;
  firstDifference: SnapshotDifference | null;
};

export const PERFORMANCE_BUDGETS = {
  // Calibrated by the Round 2 worker probe (2026-11-29, D54): warmup run
  // discarded, max of 5 steady runs on this VM — parse 86ms, validate
  // 8ms, serialize 41ms, midi 4ms, single command 17ms (post-reconcile
  // fix; was 472ms). Budgets are ~5-13x the measured maxima.
  parseGoldenMs: 500,
  validateGoldenMs: 100,
  serializeGoldenMs: 250,
  midiGoldenMs: 50,
  singleCommandMs: 100,
} as const;

export type BudgetName = keyof typeof PERFORMANCE_BUDGETS;

export type BudgetMeasurement = {
  name: BudgetName;
  ms: number;
};

export type BudgetResult = {
  name: BudgetName;
  ms: number;
  budgetMs: number;
  passed: boolean;
};

export type BudgetCheckResult = {
  passed: boolean;
  results: BudgetResult[];
};

export type QualityGateInput = {
  xml: string;
  divisions: number;
  expectedMeasureDuration?: number;
  svgSnapshot?: string;
  baselineSvgHash?: string;
  measurements?: Array<{
    name: BudgetName;
    ms: number;
  }>;
};

export type QualityGateCheck = {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
};

export type QualityGateReport = {
  passed: boolean;
  generatedAt: string;
  checks: QualityGateCheck[];
  failures: string[];
};

export type GoldenDefectiveVoice = {
  partId: string;
  measureNumber: string;
  staff: number;
  voice: number;
  total: number;
};

export type GoldenKnownViolation = {
  code: 'voice-duration-mismatch';
  message: string;
};

export type GoldenSampleExpectations = {
  parts: ReadonlyArray<{
    id: string;
    name: string;
    measureCount: number;
  }>;
  firstMeasureNumber: number;
  lastMeasureNumber: number;
  counts: {
    pitchedNotes: number;
    rests: number;
    chordNotes: number;
    graceNotes: number;
    lyrics: number;
  };
  defectiveVoices: ReadonlyArray<GoldenDefectiveVoice>;
  knownViolations: ReadonlyArray<GoldenKnownViolation>;
};

export const GOLDEN_SAMPLE_EXPECTATIONS: GoldenSampleExpectations = {
  parts: [
    { id: 'P3', name: 'SOLO', measureCount: 27 },
    { id: 'P1', name: 'Soprano/Alto', measureCount: 27 },
    { id: 'P2', name: 'Tenor/Bass', measureCount: 27 },
  ],
  firstMeasureNumber: 31,
  lastMeasureNumber: 57,
  counts: {
    pitchedNotes: 310,
    rests: 50,
    chordNotes: 113,
    graceNotes: 0,
    lyrics: 27,
  },
  defectiveVoices: [
    {
      partId: 'P1',
      measureNumber: '51',
      staff: 1,
      voice: 2,
      total: 24,
    },
    {
      partId: 'P2',
      measureNumber: '47',
      staff: 1,
      voice: 2,
      total: 72,
    },
  ],
  knownViolations: [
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
  ],
};

type VoiceTotal = {
  partId: string;
  measureNumber: string;
  staff: number;
  voice: number;
  total: number;
};

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

function countLyricsInText(text: string): number {
  return text.match(/<lyric(?=[\s>])/g)?.length ?? 0;
}

function countLyricsInScore(score: Score): number {
  let count = 0;

  for (const part of score.parts) {
    for (const measure of part.measures) {
      for (const item of measure.items) {
        if (item.kind === 'note' && typeof item.rawXml === 'string') {
          count += countLyricsInText(item.rawXml);
        }
      }
    }
  }

  return count;
}

function allNotes(score: Score): Note[] {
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

function voiceKey(
  partId: string,
  measureNumber: string,
  staff: number,
  voice: number,
): string {
  return JSON.stringify([partId, measureNumber, staff, voice]);
}

function independentVoiceTotals(score: Score): VoiceTotal[] {
  const totals: VoiceTotal[] = [];

  for (const part of score.parts) {
    for (const measure of part.measures) {
      const measureTotals = new Map<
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

        const key = JSON.stringify([item.staff, item.voice]);
        let entry = measureTotals.get(key);

        if (entry === undefined) {
          entry = {
            staff: item.staff,
            voice: item.voice,
            total: 0,
          };
          measureTotals.set(key, entry);
        }

        if (!item.chord && !item.grace) {
          entry.total += item.duration ?? 0;
        }
      }

      for (const entry of measureTotals.values()) {
        totals.push({
          partId: part.id,
          measureNumber: measure.number,
          staff: entry.staff,
          voice: entry.voice,
          total: entry.total,
        });
      }
    }
  }

  return totals;
}

function expectedMeasureNumbers(): string[] {
  const numbers: string[] = [];

  for (
    let number = GOLDEN_SAMPLE_EXPECTATIONS.firstMeasureNumber;
    number <= GOLDEN_SAMPLE_EXPECTATIONS.lastMeasureNumber;
    number += 1
  ) {
    numbers.push(String(number));
  }

  return numbers;
}

function addGoldenCheck(
  checks: QualityCheck[],
  name: string,
  operation: () => {
    passed: boolean;
    detail: string;
  },
): void {
  try {
    const result = operation();
    checks.push({
      name,
      passed: result.passed,
      detail: result.detail,
    });
  } catch (error: unknown) {
    checks.push({
      name,
      passed: false,
      detail: `Check could not be completed: ${errorMessage(error)}`,
    });
  }
}

export function checkGoldenSample(
  score: Score,
  options: {
    divisions: number;
    expectedMeasureDuration?: number;
  },
): GoldenCheckResult {
  if (typeof score !== 'object' || score === null) {
    throw new TypeError('score must be a Score object.');
  }

  if (
    typeof options !== 'object' ||
    options === null ||
    !Number.isFinite(options.divisions)
  ) {
    throw new TypeError('options.divisions must be a finite number.');
  }

  const expectedDuration = options.expectedMeasureDuration ?? 96;
  const checks: QualityCheck[] = [];

  addGoldenCheck(checks, 'part structure', () => {
    const expectedNumbers = expectedMeasureNumbers();
    const actual = score.parts.map((part) => ({
      id: part.id,
      name: part.name,
      measureCount: part.measures.length,
      measureNumbers: part.measures.map((measure) => measure.number),
    }));
    const expected = GOLDEN_SAMPLE_EXPECTATIONS.parts.map((part) => ({
      ...part,
      measureNumbers: expectedNumbers,
    }));
    const passed = JSON.stringify(actual) === JSON.stringify(expected);

    return {
      passed,
      detail: passed
        ? 'The part order, identifiers, names, counts, and measure numbers match.'
        : `Expected ${JSON.stringify(expected)}; received ${JSON.stringify(actual)}.`,
    };
  });

  addGoldenCheck(checks, 'pitched-note count', () => {
    const actual = pitchedNotes(score).length;
    const expected = GOLDEN_SAMPLE_EXPECTATIONS.counts.pitchedNotes;

    return {
      passed: actual === expected,
      detail: `Expected ${expected}; received ${actual}.`,
    };
  });

  addGoldenCheck(checks, 'rest count', () => {
    const actual = allNotes(score).filter((note) => note.rest).length;
    const expected = GOLDEN_SAMPLE_EXPECTATIONS.counts.rests;

    return {
      passed: actual === expected,
      detail: `Expected ${expected}; received ${actual}.`,
    };
  });

  addGoldenCheck(checks, 'chord-note count', () => {
    const actual = allNotes(score).filter((note) => note.chord).length;
    const expected = GOLDEN_SAMPLE_EXPECTATIONS.counts.chordNotes;

    return {
      passed: actual === expected,
      detail: `Expected ${expected}; received ${actual}.`,
    };
  });

  addGoldenCheck(checks, 'grace-note count', () => {
    const actual = allNotes(score).filter((note) => note.grace).length;
    const expected = GOLDEN_SAMPLE_EXPECTATIONS.counts.graceNotes;

    return {
      passed: actual === expected,
      detail: `Expected ${expected}; received ${actual}.`,
    };
  });

  addGoldenCheck(checks, 'lyric count', () => {
    const actual = countLyricsInScore(score);
    const expected = GOLDEN_SAMPLE_EXPECTATIONS.counts.lyrics;

    return {
      passed: actual === expected,
      detail: `Expected ${expected}; received ${actual}.`,
    };
  });

  addGoldenCheck(checks, 'independent voice totals', () => {
    const totals = independentVoiceTotals(score);
    const defectiveByKey = new Map<string, number>();

    for (const defective of GOLDEN_SAMPLE_EXPECTATIONS.defectiveVoices) {
      defectiveByKey.set(
        voiceKey(
          defective.partId,
          defective.measureNumber,
          defective.staff,
          defective.voice,
        ),
        defective.total,
      );
    }

    const mismatches: string[] = [];
    const foundDefectiveKeys = new Set<string>();

    for (const total of totals) {
      const key = voiceKey(
        total.partId,
        total.measureNumber,
        total.staff,
        total.voice,
      );
      const defectiveExpected = defectiveByKey.get(key);
      const expected = defectiveExpected ?? expectedDuration;

      if (defectiveExpected !== undefined) {
        foundDefectiveKeys.add(key);
      }

      if (total.total !== expected) {
        mismatches.push(
          `${total.partId} measure ${total.measureNumber} staff ${total.staff} ` +
            `voice ${total.voice}: expected ${expected}, received ${total.total}`,
        );
      }
    }

    for (const [key] of defectiveByKey) {
      if (!foundDefectiveKeys.has(key)) {
        mismatches.push(`Expected defective voice slot ${key} was not present.`);
      }
    }

    return {
      passed: mismatches.length === 0,
      detail:
        mismatches.length === 0
          ? `${totals.length} voice totals matched, including both known defects.`
          : mismatches.join('; '),
    };
  });

  addGoldenCheck(checks, 'validator agreement', () => {
    const actual = validateScore(score).map((violation) => ({
      code: violation.code,
      message: violation.message,
    }));
    const expected = GOLDEN_SAMPLE_EXPECTATIONS.knownViolations.map(
      (violation) => ({
        code: violation.code,
        message: violation.message,
      }),
    );
    const passed = JSON.stringify(actual) === JSON.stringify(expected);

    return {
      passed,
      detail: passed
        ? 'The validator returned exactly the two known violations.'
        : `Expected ${JSON.stringify(expected)}; received ${JSON.stringify(actual)}.`,
    };
  });

  const failures = checks
    .filter((check) => !check.passed)
    .map((check) => `${check.name}: ${check.detail}`);

  return {
    passed: failures.length === 0,
    checks,
    failures,
  };
}

function noteFingerprint(note: Note): string {
  return [
    note.step ?? '',
    note.alter ?? 0,
    note.octave ?? '',
    note.grace ? 'grace' : (note.duration ?? ''),
    note.type,
    note.voice,
    note.staff,
    note.chord,
    note.rest,
    note.dots ?? 0,
  ].join('|');
}

export function scoreFingerprint(score: Score): string {
  const fingerprint = {
    parts: score.parts.map((part) => ({
      id: part.id,
      name: part.name,
      measures: part.measures.map((measure) => ({
        number: measure.number,
        items: measure.items.map((item) => {
          if (item.kind === 'note') {
            return `note|${noteFingerprint(item)}`;
          }

          if (item.kind === 'backup') {
            return `backup|${item.duration}`;
          }

          return `raw|${item.xml}`;
        }),
      })),
    })),
  };

  return JSON.stringify(fingerprint);
}

export function checkRoundTrip(xml: string): RoundTripResult {
  if (typeof xml !== 'string') {
    throw new TypeError('xml must be a string.');
  }

  const before = parseMusicXML(xml);
  const serialized = serializeMusicXML(before);
  const after = parseMusicXML(serialized);
  const fingerprintBefore = scoreFingerprint(before);
  const fingerprintAfter = scoreFingerprint(after);
  const details: RoundTripDetails = {
    pitchedBefore: pitchedNotes(before).length,
    pitchedAfter: pitchedNotes(after).length,
    lyricBefore: countLyricsInText(xml),
    lyricAfter: countLyricsInText(serialized),
    fingerprintBefore,
    fingerprintAfter,
    fingerprintEqual: fingerprintBefore === fingerprintAfter,
  };

  return {
    passed:
      details.fingerprintEqual &&
      details.pitchedBefore === details.pitchedAfter &&
      details.lyricBefore === details.lyricAfter,
    details,
  };
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) {
    return false;
  }

  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }

  return true;
}

export function checkExportDeterministic(
  score: Score,
  options: {
    divisions: number;
    tempoBpm?: number;
  },
): ExportDeterminismResult {
  if (typeof score !== 'object' || score === null) {
    throw new TypeError('score must be a Score object.');
  }

  if (
    typeof options !== 'object' ||
    options === null ||
    !Number.isFinite(options.divisions)
  ) {
    throw new TypeError('options.divisions must be a finite number.');
  }

  const firstXml = serializeMusicXML(score);
  const secondXml = serializeMusicXML(score);
  const midiOptions = {
    divisions: options.divisions,
    tempoBpm: options.tempoBpm ?? 120,
  };
  const firstMidi = scoreToMidi(score, midiOptions);
  const secondMidi = scoreToMidi(score, midiOptions);
  const xmlEqual = firstXml === secondXml;
  const midiEqual = bytesEqual(firstMidi, secondMidi);

  return {
    passed: xmlEqual && midiEqual,
    xmlEqual,
    midiEqual,
    xmlLength: firstXml.length,
    midiLength: firstMidi.length,
  };
}

export function normalizeSvgForSnapshot(svg: string): string {
  if (typeof svg !== 'string') {
    throw new TypeError('svg must be a string.');
  }

  return svg
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s+id=(?:"[^"]*"|'[^']*')/g, '')
    .replace(/>\s+</g, '><')
    .trim();
}

export function snapshotHash(text: string): string {
  if (typeof text !== 'string') {
    throw new TypeError('text must be a string.');
  }

  const offsetBasis = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  let hash = offsetBasis;

  for (let index = 0; index < text.length; index += 1) {
    hash ^= BigInt(text.charCodeAt(index));
    hash = (hash * prime) & mask;
  }

  return hash.toString(16).padStart(16, '0');
}

function firstDifferenceIndex(left: string, right: string): number | null {
  const sharedLength = Math.min(left.length, right.length);

  for (let index = 0; index < sharedLength; index += 1) {
    if (left[index] !== right[index]) {
      return index;
    }
  }

  return left.length === right.length ? null : sharedLength;
}

function differenceContext(text: string, index: number): string {
  const radius = 30;
  const start = Math.max(0, index - radius);
  const end = Math.min(text.length, index + radius);

  return text.slice(start, end);
}

export function compareSnapshots(
  baseline: string,
  current: string,
): SnapshotComparison {
  if (typeof baseline !== 'string' || typeof current !== 'string') {
    throw new TypeError('baseline and current must be strings.');
  }

  const normalizedBaseline = normalizeSvgForSnapshot(baseline);
  const normalizedCurrent = normalizeSvgForSnapshot(current);
  const baselineHash = snapshotHash(normalizedBaseline);
  const currentHash = snapshotHash(normalizedCurrent);
  const index = firstDifferenceIndex(normalizedBaseline, normalizedCurrent);

  return {
    equal: baselineHash === currentHash,
    baselineHash,
    currentHash,
    firstDifference:
      index === null
        ? null
        : {
            index,
            baselineContext: differenceContext(normalizedBaseline, index),
            currentContext: differenceContext(normalizedCurrent, index),
          },
  };
}

function currentTimeMs(): number {
  if (
    typeof globalThis.performance === 'object' &&
    globalThis.performance !== null &&
    typeof globalThis.performance.now === 'function'
  ) {
    return globalThis.performance.now();
  }

  return Date.now();
}

export function measureSync<T>(fn: () => T): {
  result: T;
  ms: number;
} {
  if (typeof fn !== 'function') {
    throw new TypeError('fn must be a function.');
  }

  const startedAt = currentTimeMs();
  const result = fn();
  const finishedAt = currentTimeMs();

  return {
    result,
    ms: Math.max(0, finishedAt - startedAt),
  };
}

export function checkBudgets(
  measurements: BudgetMeasurement[],
): BudgetCheckResult {
  if (!Array.isArray(measurements)) {
    throw new TypeError('measurements must be an array.');
  }

  const results = measurements.map((measurement): BudgetResult => {
    const budgetMs = PERFORMANCE_BUDGETS[measurement.name];
    const passed =
      typeof measurement.ms === 'number' &&
      Number.isFinite(measurement.ms) &&
      measurement.ms >= 0 &&
      measurement.ms <= budgetMs;

    return {
      name: measurement.name,
      ms: measurement.ms,
      budgetMs,
      passed,
    };
  });

  return {
    passed: results.every((result) => result.passed),
    results,
  };
}

function detailJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function runQualityGate(input: QualityGateInput): QualityGateReport {
  const checks: QualityGateCheck[] = [];
  const failures: string[] = [];

  const addCheck = (
    id: string,
    name: string,
    passed: boolean,
    detail: string,
  ): void => {
    checks.push({
      id,
      name,
      passed,
      detail,
    });

    if (!passed) {
      failures.push(`${name}: ${detail}`);
    }
  };

  if (typeof input !== 'object' || input === null) {
    addCheck(
      'input',
      'Quality gate input',
      false,
      'Input must be an object.',
    );

    return {
      passed: false,
      generatedAt: new Date().toISOString(),
      checks,
      failures,
    };
  }

  if (typeof input.xml !== 'string') {
    addCheck(
      'input-xml',
      'MusicXML input',
      false,
      'xml must be a string.',
    );

    return {
      passed: false,
      generatedAt: new Date().toISOString(),
      checks,
      failures,
    };
  }

  if (
    typeof input.divisions !== 'number' ||
    !Number.isFinite(input.divisions) ||
    input.divisions <= 0
  ) {
    addCheck(
      'input-divisions',
      'MusicXML divisions',
      false,
      'divisions must be a positive finite number.',
    );

    return {
      passed: false,
      generatedAt: new Date().toISOString(),
      checks,
      failures,
    };
  }

  let score: Score | undefined;

  try {
    score = parseMusicXML(input.xml);
    addCheck(
      'parse',
      'Parse MusicXML',
      true,
      `Parsed ${score.parts.length} parts.`,
    );
  } catch (error: unknown) {
    addCheck(
      'parse',
      'Parse MusicXML',
      false,
      errorMessage(error),
    );
  }

  if (score !== undefined) {
    try {
      const golden = checkGoldenSample(score, {
        divisions: input.divisions,
        expectedMeasureDuration: input.expectedMeasureDuration ?? 96,
      });

      addCheck(
        'golden',
        'Golden sample',
        golden.passed,
        golden.passed
          ? `${golden.checks.length} golden checks passed.`
          : golden.failures.join('; '),
      );
    } catch (error: unknown) {
      addCheck(
        'golden',
        'Golden sample',
        false,
        errorMessage(error),
      );
    }
  }

  try {
    const roundTrip = checkRoundTrip(input.xml);

    addCheck(
      'round-trip',
      'Semantic MusicXML round trip',
      roundTrip.passed,
      detailJson(roundTrip.details),
    );
  } catch (error: unknown) {
    addCheck(
      'round-trip',
      'Semantic MusicXML round trip',
      false,
      errorMessage(error),
    );
  }

  if (score !== undefined) {
    try {
      const deterministic = checkExportDeterministic(score, {
        divisions: input.divisions,
        tempoBpm: 75,
      });

      addCheck(
        'export-determinism',
        'Export determinism',
        deterministic.passed,
        detailJson(deterministic),
      );
    } catch (error: unknown) {
      addCheck(
        'export-determinism',
        'Export determinism',
        false,
        errorMessage(error),
      );
    }
  }

  const hasSnapshot = input.svgSnapshot !== undefined;
  const hasBaselineHash = input.baselineSvgHash !== undefined;

  if (hasSnapshot && hasBaselineHash) {
    try {
      if (
        typeof input.svgSnapshot !== 'string' ||
        typeof input.baselineSvgHash !== 'string'
      ) {
        throw new TypeError(
          'svgSnapshot and baselineSvgHash must both be strings.',
        );
      }

      const currentHash = snapshotHash(
        normalizeSvgForSnapshot(input.svgSnapshot),
      );
      const passed = currentHash === input.baselineSvgHash;

      addCheck(
        'render-snapshot',
        'Render snapshot',
        passed,
        `Expected hash ${input.baselineSvgHash}; received ${currentHash}.`,
      );
    } catch (error: unknown) {
      addCheck(
        'render-snapshot',
        'Render snapshot',
        false,
        errorMessage(error),
      );
    }
  }

  if (input.measurements !== undefined) {
    try {
      const budgets = checkBudgets(input.measurements);

      addCheck(
        'performance-budgets',
        'Performance budgets',
        budgets.passed,
        detailJson(budgets.results),
      );
    } catch (error: unknown) {
      addCheck(
        'performance-budgets',
        'Performance budgets',
        false,
        errorMessage(error),
      );
    }
  }

  return {
    passed: checks.length > 0 && checks.every((check) => check.passed),
    generatedAt: new Date().toISOString(),
    checks,
    failures,
  };
}
