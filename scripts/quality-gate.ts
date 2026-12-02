// Quality gate runner (e8 Round 2, worker direct).
//
// Loads the golden sample, measures the five performance budgets, runs
// runQualityGate, and optionally checks a rendered-SVG snapshot against
// the recorded baseline. Prints the gate report as JSON and exits 0 when
// the gate passes, 1 otherwise. Never throws: a bad input produces a
// failing report (D53), and a runner crash still exits non-zero.
//
// Usage (from app/):
//   node scripts/quality-gate.ts [--svg <path>] [--baseline <path>]
//   node scripts/quality-gate.ts --record-baseline --svg <path>
//
// --svg: path to a captured OSMD SVG of the golden sample (from the
//   browser probe). With a baseline file present, the render-snapshot
//   check runs; without one, the check is skipped and noted.
// --baseline: baseline JSON path (default
//   ../snapshots/golden-svg.baseline.json, relative to app/).
// --record-baseline: write the baseline from --svg and exit 0 (no gate run).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';

Object.assign(globalThis, { DOMParser, XMLSerializer });

import {
  parseMusicXML,
  serializeMusicXML,
  type Score,
} from '../src/musicxml.ts';
import { scoreToMidi } from '../src/midi.ts';
import { validateScore } from '../src/validate.ts';
import { DocumentSession } from '../src/document.ts';
import {
  type EditorCommandEnvelope,
  type PublicCommand,
  type SetPitchCommand,
} from '../src/commands.ts';
import {
  measureSync,
  normalizeSvgForSnapshot,
  runQualityGate,
  snapshotHash,
  type BudgetMeasurement,
  type BudgetName,
} from '../src/quality.ts';

const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url));
const APP_DIR = dirname(SCRIPTS_DIR);
const GOLDEN_PATH = join(APP_DIR, 'public', 'satb-bars31-57.musicxml');
const DEFAULT_BASELINE = join(APP_DIR, 'snapshots', 'golden-svg.baseline.json');
const GOLDEN_DIVISIONS = 24;
const GOLDEN_TEMPO_BPM = 75;
const MEASURE_RUNS = 5;

type Baseline = {
  svgHash: string;
  recordedAt: string;
  osmdVersion: string;
  goldenSampleSha256: string;
  svgBytes: number;
  normalizedBytes: number;
};

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf-8').digest('hex');
}

function parseArgs(argv: string[]): {
  svgPath: string | undefined;
  baselinePath: string;
  recordBaseline: boolean;
} {
  let svgPath: string | undefined;
  let baselinePath = DEFAULT_BASELINE;
  let recordBaseline = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--svg' && i + 1 < argv.length) {
      svgPath = resolve(argv[i + 1]);
      i += 1;
    } else if (argv[i] === '--baseline' && i + 1 < argv.length) {
      baselinePath = resolve(argv[i + 1]);
      i += 1;
    } else if (argv[i] === '--record-baseline') {
      recordBaseline = true;
    } else {
      throw new Error(`unknown argument: ${argv[i]}`);
    }
  }
  return { svgPath, baselinePath, recordBaseline };
}

function nextStep(step: string | undefined): string {
  const steps = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  const index = steps.indexOf(step ?? 'C');
  return steps[(index + 1) % steps.length];
}

/** Five distinct plain pitched notes, each for one timed SetPitch. */
function plainPitchedTargets(session: DocumentSession): Array<{
  eventId: string;
  step: string;
  octave: number;
  alter: number | undefined;
}> {
  // Index lookups (listItemIds/findItem) are O(1) each. Do NOT use
  // listEventIds+resolveEvent here: resolveEvent re-walks the whole score
  // per id (O(n^2) over the golden sample).
  const targets = [];
  for (const id of session.listItemIds()) {
    const location = session.findItem(id);
    const item = location?.item;
    if (
      item === undefined ||
      item.rest ||
      item.chord ||
      item.grace ||
      item.step === undefined ||
      item.octave === undefined ||
      (item.ties?.length ?? 0) > 0
    ) {
      continue;
    }
    targets.push({
      eventId: location.id,
      step: item.step,
      octave: item.octave,
      alter: item.alter,
    });
    if (targets.length >= MEASURE_RUNS + 1) break;
  }
  if (targets.length < MEASURE_RUNS + 1) {
    throw new Error(`only ${targets.length} plain pitched targets found`);
  }
  return targets;
}

function measureBudgets(xml: string, score: Score): BudgetMeasurement[] {
  const timed = <T,>(name: BudgetName, fn: () => T): BudgetMeasurement => {
    // One warmup run (JIT/cold caches) is discarded; the budget sees the
    // max of the steady-state runs.
    fn();
    let worst = 0;
    for (let i = 0; i < MEASURE_RUNS; i += 1) {
      worst = Math.max(worst, measureSync(fn).ms);
    }
    return { name, ms: worst };
  };

  const parse = timed('parseGoldenMs', () => parseMusicXML(xml));
  const validate = timed('validateGoldenMs', () => validateScore(score));
  const serialize = timed('serializeGoldenMs', () => serializeMusicXML(score));
  const midi = timed('midiGoldenMs', () =>
    scoreToMidi(score, { divisions: GOLDEN_DIVISIONS, tempoBpm: GOLDEN_TEMPO_BPM }),
  );

  // One SetPitch per run, each on a different plain note (no undo needed).
  // The first target is a warmup apply (untimed); the rest are timed.
  const commandSession = DocumentSession.fromXML(xml);
  const targets = plainPitchedTargets(commandSession);
  const warmupTarget = targets[0];
  const warmupNext = nextStep(warmupTarget.step);
  const warmupCommand: SetPitchCommand = {
    type: 'SetPitch',
    target: { type: 'event', eventId: warmupTarget.eventId },
    parameters: {
      step: warmupNext,
      octave:
        warmupNext === 'C' && warmupTarget.step === 'B'
          ? warmupTarget.octave + 1
          : warmupTarget.octave,
      alter: warmupTarget.alter,
    },
    preconditions: {
      eventExists: true,
      expectedPitch: {
        step: warmupTarget.step,
        octave: warmupTarget.octave,
        alter: warmupTarget.alter,
      },
    },
    metadata: { source: 'user', label: 'quality-gate warmup' },
  };
  commandSession.applyCommand({
    id: `quality-gate-warmup-${warmupTarget.eventId}`,
    baseRevision: commandSession.revision,
    command: warmupCommand,
  });
  let worstCommand = 0;
  for (const target of targets.slice(1)) {
    const next = nextStep(target.step);
    const command: SetPitchCommand = {
      type: 'SetPitch',
      target: { type: 'event', eventId: target.eventId },
      parameters: {
        step: next,
        octave: next === 'C' && target.step === 'B' ? target.octave + 1 : target.octave,
        alter: target.alter,
      },
      preconditions: {
        eventExists: true,
        expectedPitch: {
          step: target.step,
          octave: target.octave,
          alter: target.alter,
        },
      },
      metadata: { source: 'user', label: 'quality-gate probe' },
    };
    const envelope: EditorCommandEnvelope<PublicCommand> = {
      id: `quality-gate-${target.eventId}`,
      baseRevision: commandSession.revision,
      command,
    };
    worstCommand = Math.max(
      worstCommand,
      measureSync(() => commandSession.applyCommand(envelope)).ms,
    );
  }

  return [
    { name: 'parseGoldenMs', ms: parse.ms },
    { name: 'validateGoldenMs', ms: validate.ms },
    { name: 'serializeGoldenMs', ms: serialize.ms },
    { name: 'midiGoldenMs', ms: midi.ms },
    { name: 'singleCommandMs', ms: worstCommand },
  ];
}

function main(): number {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`quality-gate: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }

  const xml = readFileSync(GOLDEN_PATH, 'utf-8');
  const goldenSha = sha256Hex(xml);

  if (args.recordBaseline) {
    if (args.svgPath === undefined) {
      console.error('quality-gate: --record-baseline needs --svg <path>');
      return 2;
    }
    const svg = readFileSync(args.svgPath, 'utf-8');
    const normalized = normalizeSvgForSnapshot(svg);
    const packageJson = JSON.parse(
      readFileSync(join(APP_DIR, 'package.json'), 'utf-8'),
    ) as { dependencies?: Record<string, string> };
    const baseline: Baseline = {
      svgHash: snapshotHash(normalized),
      recordedAt: new Date().toISOString(),
      osmdVersion:
        packageJson.dependencies?.['opensheetmusicdisplay'] ?? 'unknown',
      goldenSampleSha256: goldenSha,
      svgBytes: svg.length,
      normalizedBytes: normalized.length,
    };
    writeFileSync(args.baselinePath, `${JSON.stringify(baseline, null, 2)}\n`, 'utf-8');
    console.log(JSON.stringify({ recorded: true, ...baseline }, null, 2));
    return 0;
  }

  const score = parseMusicXML(xml);
  const measurements = measureBudgets(xml, score);

  let svgSnapshot: string | undefined;
  let baselineSvgHash: string | undefined;
  let snapshotNote = 'no --svg given; render-snapshot check skipped';
  if (args.svgPath !== undefined) {
    svgSnapshot = readFileSync(args.svgPath, 'utf-8');
    if (existsSync(args.baselinePath)) {
      const baseline = JSON.parse(
        readFileSync(args.baselinePath, 'utf-8'),
      ) as Baseline;
      if (baseline.goldenSampleSha256 !== goldenSha) {
        console.error(
          'quality-gate: baseline golden-sample hash does not match the current sample; re-record the baseline',
        );
        return 2;
      }
      baselineSvgHash = baseline.svgHash;
      snapshotNote = `render-snapshot check against baseline ${args.baselinePath}`;
    } else {
      snapshotNote = `no baseline file at ${args.baselinePath}; render-snapshot check skipped (record one with --record-baseline)`;
    }
  }

  const report = runQualityGate({
    xml,
    divisions: GOLDEN_DIVISIONS,
    expectedMeasureDuration: 96,
    svgSnapshot,
    baselineSvgHash,
    measurements,
  });

  // Full report (the round-trip detail embeds the whole score fingerprint)
  // goes to a file; stdout stays a compact summary.
  const stamp = new Date()
    .toISOString()
    .replace(/[-:T]/g, '')
    .slice(0, 14);
  const outPath = join(
    APP_DIR,
    '..',
    'loop',
    'runs',
    `quality-gate-${stamp}.json`,
  );
  writeFileSync(
    outPath,
    JSON.stringify({ snapshotNote, measurements, report }, null, 2),
    'utf-8',
  );
  const summary = {
    passed: report.passed,
    checks: report.checks.map((c) => ({
      id: c.id,
      passed: c.passed,
      detail:
        c.detail.length > 300 ? `${c.detail.slice(0, 300)}…` : c.detail,
    })),
    failures: report.failures,
    measurements,
    snapshotNote,
    fullReport: outPath,
  };
  console.log(JSON.stringify(summary, null, 2));
  return report.passed ? 0 : 1;
}

process.exitCode = main();
