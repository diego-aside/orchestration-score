import type { Note, Score } from './musicxml.ts';

export type ScoreToMidiOptions = {
  divisions: number;
  tempoBpm?: number;
  ticksPerQuarter?: number;
  velocity?: number;
};

type MidiEvent = {
  tick: number;
  kind: 'noteOff' | 'noteOn';
  note: number;
  velocity: number;
  sequence: number;
};

type OpenTie = {
  note: number;
  endTick: number;
};

const STEP_BASE: Readonly<Record<string, number>> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const DEFAULT_TEMPO_BPM = 120;
const DEFAULT_TICKS_PER_QUARTER = 480;
const DEFAULT_VELOCITY = 96;
const NOTE_OFF_VELOCITY = 64;
const MAX_MIDI_DIVISION = 0x7fff;
const MAX_VLQ_VALUE = 0x0fffffff;

export function midiNoteNumber(
  step: string,
  octave: number,
  alter = 0,
): number {
  const base = STEP_BASE[step.toUpperCase()];
  if (base === undefined) {
    return Number.NaN;
  }

  return 12 * (octave + 1) + base + alter;
}

export function scoreToMidi(
  score: Score,
  options: ScoreToMidiOptions,
): Uint8Array {
  const divisions = options.divisions;
  const ticksPerQuarter =
    options.ticksPerQuarter ?? DEFAULT_TICKS_PER_QUARTER;
  const tempoBpm = options.tempoBpm ?? DEFAULT_TEMPO_BPM;
  const velocity = normalizeVelocity(options.velocity ?? DEFAULT_VELOCITY);

  if (!Number.isFinite(divisions) || divisions <= 0) {
    throw new RangeError('divisions must be greater than zero');
  }

  if (!Number.isFinite(ticksPerQuarter) || ticksPerQuarter <= 0) {
    throw new RangeError('ticksPerQuarter must be greater than zero');
  }

  if (
    !Number.isInteger(ticksPerQuarter)
    || ticksPerQuarter > MAX_MIDI_DIVISION
  ) {
    throw new RangeError(
      'ticksPerQuarter must be an integer between 1 and 32767',
    );
  }

  if (!Number.isFinite(tempoBpm) || tempoBpm <= 0) {
    throw new RangeError('tempoBpm must be greater than zero');
  }

  const tracks: Uint8Array[] = [
    buildConductorTrack(tempoBpm),
    ...score.parts.map((part, partIndex) => {
      // Scores handled by this application contain only a handful of parts,
      // so the zero-based part index never reaches General MIDI channel 9.
      const channel = partIndex & 0x0f;
      const events: MidiEvent[] = [];
      const openTies = new Map<string, OpenTie>();
      let cursorDivisions = 0;
      let maximumTick = 0;
      let previousNonChordOnsetDivisions = 0;
      let hasPreviousNonChordOnset = false;
      let sequence = 0;

      const divisionsToTicks = (value: number): number => {
        return Math.max(
          0,
          Math.round(value * ticksPerQuarter / divisions),
        );
      };

      const addEvent = (
        tick: number,
        kind: MidiEvent['kind'],
        note: number,
        eventVelocity: number,
      ): void => {
        events.push({
          tick,
          kind,
          note,
          velocity: eventVelocity,
          sequence,
        });
        sequence += 1;
        maximumTick = Math.max(maximumTick, tick);
      };

      for (const measure of part.measures) {
        for (const item of measure.items) {
          if (item.kind === 'backup') {
            cursorDivisions = Math.max(
              0,
              cursorDivisions - item.duration,
            );
            continue;
          }

          if (item.kind !== 'note') {
            continue;
          }

          const note = item;
          const onsetDivisions =
            note.chord && hasPreviousNonChordOnset
              ? previousNonChordOnsetDivisions
              : cursorDivisions;

          if (!note.chord) {
            previousNonChordOnsetDivisions = onsetDivisions;
            hasPreviousNonChordOnset = true;
          }

          if (note.grace || note.duration === undefined) {
            continue;
          }

          const duration = Math.max(0, note.duration);
          const endDivisions = onsetDivisions + duration;
          const onsetTick = divisionsToTicks(onsetDivisions);
          const endTick = divisionsToTicks(endDivisions);

          maximumTick = Math.max(
            maximumTick,
            divisionsToTicks(cursorDivisions),
            endTick,
          );

          if (!note.chord) {
            cursorDivisions += duration;
            maximumTick = Math.max(
              maximumTick,
              divisionsToTicks(cursorDivisions),
            );
          }

          if (note.rest) {
            continue;
          }

          const midiNote = noteToMidiNumber(note);
          if (
            midiNote === undefined
            || midiNote < 0
            || midiNote > 127
          ) {
            continue;
          }

          const tieKey = makeTieKey(note, midiNote);
          const hasTieStart = hasTie(note, 'start');
          const hasTieStop = hasTie(note, 'stop');
          const openTie = hasTieStop
            ? openTies.get(tieKey)
            : undefined;

          if (openTie !== undefined) {
            openTie.endTick = Math.max(openTie.endTick, endTick);

            if (!hasTieStart) {
              addEvent(
                openTie.endTick,
                'noteOff',
                openTie.note,
                NOTE_OFF_VELOCITY,
              );
              openTies.delete(tieKey);
            }

            continue;
          }

          addEvent(onsetTick, 'noteOn', midiNote, velocity);

          if (hasTieStart) {
            openTies.set(tieKey, {
              note: midiNote,
              endTick,
            });
          } else {
            addEvent(
              endTick,
              'noteOff',
              midiNote,
              NOTE_OFF_VELOCITY,
            );
          }
        }
      }

      for (const openTie of openTies.values()) {
        addEvent(
          openTie.endTick,
          'noteOff',
          openTie.note,
          NOTE_OFF_VELOCITY,
        );
      }

      maximumTick = Math.max(
        maximumTick,
        divisionsToTicks(cursorDivisions),
      );

      return buildPartTrack(
        part.name,
        channel,
        events,
        maximumTick,
      );
    }),
  ];

  const header = makeChunk('MThd', [
    0x00,
    0x01,
    ...uint16Bytes(tracks.length),
    ...uint16Bytes(ticksPerQuarter),
  ]);

  return concatenateBytes([header, ...tracks]);
}

function noteToMidiNumber(note: Note): number | undefined {
  if (note.step === undefined || note.octave === undefined) {
    return undefined;
  }

  const value = midiNoteNumber(
    note.step,
    note.octave,
    note.alter ?? 0,
  );

  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    return undefined;
  }

  return value;
}

function hasTie(note: Note, type: string): boolean {
  return note.ties?.some((tie) => tie.type === type) ?? false;
}

function makeTieKey(note: Note, midiNote: number): string {
  return `${note.staff}:${note.voice}:${midiNote}`;
}

function normalizeVelocity(value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError('velocity must be finite');
  }

  return Math.max(0, Math.min(127, Math.round(value)));
}

function buildConductorTrack(tempoBpm: number): Uint8Array {
  const microsecondsPerQuarter = Math.max(
    1,
    Math.min(
      0xffffff,
      Math.round(60_000_000 / tempoBpm),
    ),
  );

  return makeChunk('MTrk', [
    0x00,
    0xff,
    0x51,
    0x03,
    (microsecondsPerQuarter >>> 16) & 0xff,
    (microsecondsPerQuarter >>> 8) & 0xff,
    microsecondsPerQuarter & 0xff,
    0x00,
    0xff,
    0x2f,
    0x00,
  ]);
}

function buildPartTrack(
  name: string,
  channel: number,
  events: readonly MidiEvent[],
  finalTick: number,
): Uint8Array {
  const bytes: number[] = [];
  const nameBytes = new TextEncoder().encode(name);

  bytes.push(
    ...encodeVariableLength(0),
    0xff,
    0x03,
    ...encodeVariableLength(nameBytes.length),
    ...nameBytes,
  );

  const sortedEvents = [...events].sort((left, right) => {
    if (left.tick !== right.tick) {
      return left.tick - right.tick;
    }

    const leftPriority = left.kind === 'noteOff' ? 0 : 1;
    const rightPriority = right.kind === 'noteOff' ? 0 : 1;

    if (leftPriority !== rightPriority) {
      return leftPriority - rightPriority;
    }

    return left.sequence - right.sequence;
  });

  let previousTick = 0;

  for (const event of sortedEvents) {
    bytes.push(...encodeVariableLength(event.tick - previousTick));

    if (event.kind === 'noteOn') {
      bytes.push(
        0x90 | channel,
        event.note,
        event.velocity,
      );
    } else {
      bytes.push(
        0x80 | channel,
        event.note,
        event.velocity,
      );
    }

    previousTick = event.tick;
  }

  const endTick = Math.max(finalTick, previousTick);
  bytes.push(
    ...encodeVariableLength(endTick - previousTick),
    0xff,
    0x2f,
    0x00,
  );

  return makeChunk('MTrk', bytes);
}

function encodeVariableLength(value: number): number[] {
  if (
    !Number.isSafeInteger(value)
    || value < 0
    || value > MAX_VLQ_VALUE
  ) {
    throw new RangeError(
      'MIDI delta time must be an integer between 0 and 268435455',
    );
  }

  let remaining = value;
  const bytes = [remaining & 0x7f];

  while ((remaining >>>= 7) > 0) {
    bytes.unshift((remaining & 0x7f) | 0x80);
  }

  return bytes;
}

function makeChunk(
  type: 'MThd' | 'MTrk',
  data: readonly number[] | Uint8Array,
): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const lengthBytes = uint32Bytes(data.length);
  const chunk = new Uint8Array(8 + data.length);

  chunk.set(typeBytes, 0);
  chunk.set(lengthBytes, 4);
  chunk.set(data, 8);

  return chunk;
}

function uint16Bytes(value: number): number[] {
  return [
    (value >>> 8) & 0xff,
    value & 0xff,
  ];
}

function uint32Bytes(value: number): number[] {
  return [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ];
}

function concatenateBytes(chunks: readonly Uint8Array[]): Uint8Array {
  const length = chunks.reduce(
    (total, chunk) => total + chunk.length,
    0,
  );
  const result = new Uint8Array(length);
  let offset = 0;

  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }

  return result;
}
