import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  DOMParser,
  XMLSerializer,
} from '@xmldom/xmldom';

import {
  midiNoteNumber,
  scoreToMidi,
} from './midi.ts';
import {
  parseMusicXML,
  type Note,
  type Score,
} from './musicxml.ts';

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
});

type ParsedEvent = {
  tick: number;
  status?: number;
  data?: number[];
  metaType?: number;
  metaData?: number[];
};

type ParsedTrack = {
  dataLength: number;
  events: ParsedEvent[];
};

type ParsedMidi = {
  format: number;
  trackCount: number;
  division: number;
  tracks: ParsedTrack[];
};

const goldenXml = readFileSync(
  new URL(
    '../public/satb-bars31-57.musicxml',
    import.meta.url,
  ),
  'utf8',
);

const presentXml = readFileSync(
  new URL(
    '../public/present-b1-2.musicxml',
    import.meta.url,
  ),
  'utf8',
);

const goldenScore = parseMusicXML(goldenXml);
const presentScore = parseMusicXML(presentXml);

function readUint16(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint32(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] * 0x1000000
    + (bytes[offset + 1] << 16)
    + (bytes[offset + 2] << 8)
    + bytes[offset + 3]
  );
}

function readText(
  bytes: Uint8Array,
  offset: number,
  length: number,
): string {
  return new TextDecoder().decode(
    bytes.subarray(offset, offset + length),
  );
}

function readVariableLength(
  bytes: Uint8Array,
  initialOffset: number,
): {
  value: number;
  offset: number;
} {
  let value = 0;
  let offset = initialOffset;

  for (;;) {
    assert.ok(offset < bytes.length, 'VLQ stays within the track');

    const byte = bytes[offset];
    offset += 1;
    value = value * 128 + (byte & 0x7f);

    if ((byte & 0x80) === 0) {
      return { value, offset };
    }
  }
}

function parseMidi(bytes: Uint8Array): ParsedMidi {
  assert.equal(readText(bytes, 0, 4), 'MThd');
  assert.equal(readUint32(bytes, 4), 6);

  const format = readUint16(bytes, 8);
  const trackCount = readUint16(bytes, 10);
  const division = readUint16(bytes, 12);
  const tracks: ParsedTrack[] = [];
  let offset = 14;

  for (let trackIndex = 0; trackIndex < trackCount; trackIndex += 1) {
    assert.equal(readText(bytes, offset, 4), 'MTrk');

    const dataLength = readUint32(bytes, offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + dataLength;
    const events: ParsedEvent[] = [];
    let eventOffset = dataStart;
    let tick = 0;

    assert.ok(dataEnd <= bytes.length, 'track length is in bounds');

    while (eventOffset < dataEnd) {
      const delta = readVariableLength(bytes, eventOffset);
      tick += delta.value;
      eventOffset = delta.offset;

      const status = bytes[eventOffset];
      eventOffset += 1;

      if (status === 0xff) {
        const metaType = bytes[eventOffset];
        eventOffset += 1;

        const length = readVariableLength(bytes, eventOffset);
        eventOffset = length.offset;

        const metaData = Array.from(
          bytes.subarray(
            eventOffset,
            eventOffset + length.value,
          ),
        );
        eventOffset += length.value;
        events.push({
          tick,
          metaType,
          metaData,
        });
        continue;
      }

      const messageType = status & 0xf0;
      assert.ok(
        messageType === 0x80 || messageType === 0x90,
        `unexpected MIDI status 0x${status.toString(16)}`,
      );

      assert.ok(
        eventOffset + 2 <= dataEnd,
        'channel message stays within the track',
      );

      events.push({
        tick,
        status,
        data: [
          bytes[eventOffset],
          bytes[eventOffset + 1],
        ],
      });
      eventOffset += 2;
    }

    assert.equal(eventOffset, dataEnd);
    tracks.push({
      dataLength,
      events,
    });
    offset = dataEnd;
  }

  assert.equal(offset, bytes.length);

  return {
    format,
    trackCount,
    division,
    tracks,
  };
}

function noteEvents(track: ParsedTrack): ParsedEvent[] {
  return track.events.filter((event) => {
    const type = (event.status ?? 0) & 0xf0;
    return type === 0x80 || type === 0x90;
  });
}

function noteOnEvents(track: ParsedTrack): ParsedEvent[] {
  return track.events.filter((event) => {
    return (
      ((event.status ?? 0) & 0xf0) === 0x90
      && (event.data?.[1] ?? 0) > 0
    );
  });
}

function noteOffEvents(track: ParsedTrack): ParsedEvent[] {
  return track.events.filter((event) => {
    return ((event.status ?? 0) & 0xf0) === 0x80;
  });
}

function trackName(track: ParsedTrack): string | undefined {
  const event = track.events.find(
    (candidate) => candidate.metaType === 0x03,
  );

  return event?.metaData === undefined
    ? undefined
    : new TextDecoder().decode(
      Uint8Array.from(event.metaData),
    );
}

function pitchedNote(
  overrides: Partial<Note> = {},
): Note {
  return {
    kind: 'note',
    rest: false,
    step: 'C',
    octave: 4,
    duration: 24,
    type: 'quarter',
    voice: 1,
    staff: 1,
    chord: false,
    grace: false,
    ...overrides,
  };
}

function restNote(duration: number): Note {
  return pitchedNote({
    rest: true,
    step: undefined,
    octave: undefined,
    duration,
  });
}

function scoreWithItems(
  items: Score['parts'][number]['measures'][number]['items'],
  partName = 'Part',
): Score {
  return {
    title: 'Synthetic score',
    movementTitle: '',
    composer: '',
    parts: [
      {
        id: 'P1',
        name: partName,
        measures: [
          {
            number: '1',
            items,
          },
        ],
      },
    ],
  };
}

function parseSynthetic(
  score: Score,
  divisions = 24,
  ticksPerQuarter = 480,
): ParsedMidi {
  return parseMidi(
    scoreToMidi(score, {
      divisions,
      ticksPerQuarter,
      tempoBpm: 120,
      velocity: 96,
    }),
  );
}

function deepFreeze(value: unknown): void {
  if (
    value === null
    || typeof value !== 'object'
    || Object.isFrozen(value)
  ) {
    return;
  }

  Object.freeze(value);

  for (const child of Object.values(
    value as Record<string, unknown>,
  )) {
    deepFreeze(child);
  }
}

test('midiNoteNumber maps standard and altered pitches', () => {
  assert.equal(midiNoteNumber('C', 4), 60);
  assert.equal(midiNoteNumber('A', 4), 69);
  assert.equal(midiNoteNumber('B', 3, -1), 58);
  assert.equal(midiNoteNumber('F', 5, 1), 78);
});

test('golden score produces a format 1 header', () => {
  const bytes = scoreToMidi(goldenScore, {
    divisions: 24,
  });
  const midi = parseMidi(bytes);

  assert.equal(readText(bytes, 0, 4), 'MThd');
  assert.deepEqual(
    Array.from(bytes.subarray(4, 8)),
    [0x00, 0x00, 0x00, 0x06],
  );
  assert.equal(midi.format, 1);
  assert.equal(midi.trackCount, 4);
  assert.equal(midi.division, 480);
});

test('120 BPM is encoded as 500000 microseconds per quarter', () => {
  const midi = parseSynthetic(scoreWithItems([]));
  const tempo = midi.tracks[0].events.find(
    (event) => event.metaType === 0x51,
  );

  assert.deepEqual(tempo, {
    tick: 0,
    metaType: 0x51,
    metaData: [0x07, 0xa1, 0x20],
  });
});

test('conductor track contains only tempo and end-of-track events', () => {
  const midi = parseSynthetic(scoreWithItems([]));

  assert.deepEqual(
    midi.tracks[0].events.map((event) => event.metaType),
    [0x51, 0x2f],
  );
  assert.deepEqual(
    midi.tracks[0].events.map((event) => event.tick),
    [0, 0],
  );
});

test('golden score part tracks retain Score.parts order and names', () => {
  const midi = parseMidi(
    scoreToMidi(goldenScore, {
      divisions: 24,
    }),
  );

  assert.deepEqual(
    midi.tracks.slice(1).map(trackName),
    goldenScore.parts.map((part) => part.name),
  );
  assert.deepEqual(
    goldenScore.parts.map((part) => part.id),
    ['P3', 'P1', 'P2'],
  );
});

test('golden score emits 310 note-on events', () => {
  const midi = parseMidi(
    scoreToMidi(goldenScore, {
      divisions: 24,
    }),
  );

  const count = midi.tracks
    .slice(1)
    .reduce(
      (total, track) => total + noteOnEvents(track).length,
      0,
    );

  assert.equal(count, 310);
});

test('golden score emits one note-off per note-on', () => {
  const midi = parseMidi(
    scoreToMidi(goldenScore, {
      divisions: 24,
    }),
  );

  const onCount = midi.tracks
    .slice(1)
    .reduce(
      (total, track) => total + noteOnEvents(track).length,
      0,
    );
  const offCount = midi.tracks
    .slice(1)
    .reduce(
      (total, track) => total + noteOffEvents(track).length,
      0,
    );

  assert.equal(offCount, onCount);
});

test('chord notes share their preceding non-chord onset', () => {
  const score = scoreWithItems([
    pitchedNote({
      step: 'C',
      duration: 24,
    }),
    pitchedNote({
      step: 'E',
      duration: 24,
      chord: true,
    }),
    pitchedNote({
      step: 'G',
      duration: 24,
    }),
  ]);
  const midi = parseSynthetic(score);
  const onEvents = noteOnEvents(midi.tracks[1]);

  assert.deepEqual(
    onEvents.map((event) => ({
      tick: event.tick,
      note: event.data?.[0],
    })),
    [
      { tick: 0, note: 60 },
      { tick: 0, note: 64 },
      { tick: 480, note: 67 },
    ],
  );
});

test('a whole-measure rest advances the following note to tick 1920', () => {
  const score = scoreWithItems([
    restNote(96),
    pitchedNote({
      step: 'D',
      duration: 24,
    }),
  ]);
  const midi = parseSynthetic(score);
  const onEvents = noteOnEvents(midi.tracks[1]);

  assert.equal(onEvents.length, 1);
  assert.equal(onEvents[0].tick, 1920);
  assert.equal(onEvents[0].data?.[0], 62);
});

test('equivalent durations at divisions 24 and 48 produce equal ticks', () => {
  const at24 = scoreWithItems([
    pitchedNote({
      duration: 24,
    }),
    pitchedNote({
      step: 'D',
      duration: 24,
    }),
  ]);
  const at48 = scoreWithItems([
    pitchedNote({
      duration: 48,
    }),
    pitchedNote({
      step: 'D',
      duration: 48,
    }),
  ]);

  const ticksAt24 = noteEvents(
    parseSynthetic(at24, 24).tracks[1],
  ).map((event) => event.tick);
  const ticksAt48 = noteEvents(
    parseSynthetic(at48, 48).tracks[1],
  ).map((event) => event.tick);

  assert.deepEqual(ticksAt24, ticksAt48);
  assert.deepEqual(ticksAt24, [0, 480, 480, 960]);
});

test('out-of-range pitches are skipped without throwing', () => {
  const score = scoreWithItems([
    pitchedNote({
      step: 'C',
      octave: -2,
    }),
    pitchedNote({
      step: 'C',
      octave: 11,
    }),
    pitchedNote({
      step: 'A',
      octave: 4,
    }),
  ]);

  const midi = parseSynthetic(score);
  const onEvents = noteOnEvents(midi.tracks[1]);

  assert.equal(onEvents.length, 1);
  assert.equal(onEvents[0].data?.[0], 69);
  assert.equal(onEvents[0].tick, 960);
});

test('a two-note tie sounds once for the combined duration', () => {
  const score = scoreWithItems([
    pitchedNote({
      step: 'C',
      duration: 24,
      ties: [{ type: 'start' }],
    }),
    pitchedNote({
      step: 'C',
      duration: 24,
      ties: [{ type: 'stop' }],
    }),
  ]);
  const midi = parseSynthetic(score);
  const track = midi.tracks[1];

  assert.deepEqual(
    noteOnEvents(track).map((event) => event.tick),
    [0],
  );
  assert.deepEqual(
    noteOffEvents(track).map((event) => event.tick),
    [960],
  );
});

test('a stop-and-start middle note extends a tie chain', () => {
  const score = scoreWithItems([
    pitchedNote({
      duration: 24,
      ties: [{ type: 'start' }],
    }),
    pitchedNote({
      duration: 24,
      ties: [
        { type: 'stop' },
        { type: 'start' },
      ],
    }),
    pitchedNote({
      duration: 24,
      ties: [{ type: 'stop' }],
    }),
  ]);
  const midi = parseSynthetic(score);
  const track = midi.tracks[1];

  assert.equal(noteOnEvents(track).length, 1);
  assert.deepEqual(
    noteOffEvents(track).map((event) => event.tick),
    [1440],
  );
});

test('an unmatched tie stop is treated as a normal note', () => {
  const score = scoreWithItems([
    pitchedNote({
      ties: [{ type: 'stop' }],
    }),
  ]);
  const midi = parseSynthetic(score);
  const track = midi.tracks[1];

  assert.equal(noteOnEvents(track).length, 1);
  assert.equal(noteOffEvents(track).length, 1);
  assert.equal(noteOffEvents(track)[0].tick, 480);
});

test('grace notes in present-b1-2 are skipped', () => {
  const expectedNonGracePitched = presentScore.parts
    .flatMap((part) => part.measures)
    .flatMap((measure) => measure.items)
    .filter((item) => {
      return (
        item.kind === 'note'
        && !item.rest
        && !item.grace
        && item.step !== undefined
        && item.octave !== undefined
      );
    })
    .length;

  const graceCount = presentScore.parts
    .flatMap((part) => part.measures)
    .flatMap((measure) => measure.items)
    .filter((item) => item.kind === 'note' && item.grace)
    .length;

  const midi = parseMidi(
    scoreToMidi(presentScore, {
      divisions: 24,
    }),
  );
  const actualNoteOns = midi.tracks
    .slice(1)
    .reduce(
      (total, track) => total + noteOnEvents(track).length,
      0,
    );

  assert.equal(graceCount, 2);
  assert.equal(actualNoteOns, expectedNonGracePitched);
});

test('a rest-only part still gets a named track and end-of-track', () => {
  const score = scoreWithItems(
    [restNote(96)],
    'Silent part',
  );
  const midi = parseSynthetic(score);
  const track = midi.tracks[1];

  assert.equal(trackName(track), 'Silent part');
  assert.equal(noteEvents(track).length, 0);
  assert.deepEqual(
    track.events.map((event) => ({
      tick: event.tick,
      metaType: event.metaType,
    })),
    [
      { tick: 0, metaType: 0x03 },
      { tick: 1920, metaType: 0x2f },
    ],
  );
});

test('backup rewinds the part cursor for a second voice', () => {
  const score = scoreWithItems([
    pitchedNote({
      step: 'C',
      duration: 48,
      voice: 1,
    }),
    {
      kind: 'backup',
      duration: 48,
    },
    pitchedNote({
      step: 'E',
      duration: 48,
      voice: 2,
    }),
  ]);
  const midi = parseSynthetic(score);

  assert.deepEqual(
    noteOnEvents(midi.tracks[1]).map((event) => ({
      tick: event.tick,
      note: event.data?.[0],
    })),
    [
      { tick: 0, note: 60 },
      { tick: 0, note: 64 },
    ],
  );
});

test('note-off sorts before note-on at the same tick', () => {
  const score = scoreWithItems([
    pitchedNote({
      step: 'C',
      duration: 24,
    }),
    pitchedNote({
      step: 'D',
      duration: 24,
    }),
  ]);
  const midi = parseSynthetic(score);
  const eventsAt480 = noteEvents(midi.tracks[1]).filter(
    (event) => event.tick === 480,
  );

  assert.deepEqual(
    eventsAt480.map((event) => ({
      type: (event.status ?? 0) & 0xf0,
      note: event.data?.[0],
    })),
    [
      { type: 0x80, note: 60 },
      { type: 0x90, note: 62 },
    ],
  );
});

test('large delta times round-trip through variable-length encoding', () => {
  const score = scoreWithItems([
    restNote(8192),
    pitchedNote({
      duration: 24,
    }),
  ]);
  const midi = parseSynthetic(score);
  const event = noteOnEvents(midi.tracks[1])[0];

  assert.equal(event.tick, 163840);
});

test('track chunk lengths exactly delimit every track', () => {
  const bytes = scoreToMidi(goldenScore, {
    divisions: 24,
  });
  const midi = parseMidi(bytes);

  assert.equal(midi.tracks.length, 4);
  assert.ok(
    midi.tracks.every((track) => track.dataLength > 0),
  );
  assert.ok(
    midi.tracks.every((track) => {
      return track.events[track.events.length - 1]?.metaType === 0x2f;
    }),
  );
});

test('zero divisions throws RangeError', () => {
  assert.throws(
    () => {
      scoreToMidi(scoreWithItems([]), {
        divisions: 0,
      });
    },
    RangeError,
  );
});

test('negative divisions throws RangeError', () => {
  assert.throws(
    () => {
      scoreToMidi(scoreWithItems([]), {
        divisions: -24,
      });
    },
    RangeError,
  );
});

test('non-positive ticksPerQuarter throws RangeError', () => {
  assert.throws(
    () => {
      scoreToMidi(scoreWithItems([]), {
        divisions: 24,
        ticksPerQuarter: 0,
      });
    },
    RangeError,
  );
});

test('scoreToMidi does not mutate a deeply frozen score', () => {
  const score = scoreWithItems([
    pitchedNote({
      step: 'F',
      alter: 1,
      dots: 1,
      ties: [{ type: 'start' }],
    }),
    pitchedNote({
      step: 'F',
      alter: 1,
      ties: [{ type: 'stop' }],
    }),
  ]);
  const before = JSON.stringify(score);

  deepFreeze(score);

  assert.doesNotThrow(() => {
    scoreToMidi(score, {
      divisions: 24,
      tempoBpm: 90,
      ticksPerQuarter: 480,
      velocity: 100,
    });
  });
  assert.equal(JSON.stringify(score), before);
});
