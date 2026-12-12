import type { FigmaNoteEvent } from "./figma-bridge.ts";
import { sharedSampleEngine } from "./sample-engine.ts";

export function validateMediaLink(
  url: string,
): { ok: boolean; kind: "youtube" | "instagram" | "tiktok" | null } {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, kind: null };
    }

    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const path = parsed.pathname;

    if (
      (host === "youtube.com" &&
        (/^\/watch\/?$/.test(path) || /^\/shorts\/[^/]+\/?$/.test(path))) ||
      (host === "youtu.be" && /^\/[^/]+\/?$/.test(path))
    ) {
      return { ok: true, kind: "youtube" };
    }

    if (
      host === "instagram.com" &&
      /^\/(?:reel|p)\/[^/]+\/?$/.test(path)
    ) {
      return { ok: true, kind: "instagram" };
    }

    if (
      host === "tiktok.com" &&
      /^\/@[^/]+\/video\/\d+\/?$/.test(path)
    ) {
      return { ok: true, kind: "tiktok" };
    }
  } catch {
    return { ok: false, kind: null };
  }

  return { ok: false, kind: null };
}

export function countPdfPages(buf: ArrayBuffer): number {
  try {
    const text = new TextDecoder("latin1").decode(new Uint8Array(buf));
    return text.match(/\/Type\s*\/Page(?!s)\b/g)?.length ?? 0;
  } catch {
    return 0;
  }
}

interface MidiNote {
  pitch: number;
  start: number;
  end: number;
}

interface MidiTrack {
  name: string;
  notes: MidiNote[];
}

interface ActiveMidiNote {
  pitch: number;
  start: number;
}

interface MusicSegment {
  start: number;
  duration: number;
  pitches: number[];
  rest: boolean;
}

const MUSIC_DIVISIONS = 480;
const MEASURE_TICKS = 1920;

function readUint32(data: Uint8Array, offset: number): number {
  return (
    data[offset] * 0x1000000 +
    data[offset + 1] * 0x10000 +
    data[offset + 2] * 0x100 +
    data[offset + 3]
  );
}

function readVariableLength(
  data: Uint8Array,
  initialOffset: number,
  limit: number,
): { value: number; offset: number } {
  let value = 0;
  let offset = initialOffset;
  let count = 0;

  while (offset < limit && count < 4) {
    const byte = data[offset++];
    value = value * 128 + (byte & 0x7f);
    count += 1;
    if ((byte & 0x80) === 0) {
      return { value, offset };
    }
  }

  throw new Error("잘못된 MIDI 가변 길이 값");
}

function decodeMidiText(data: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return new TextDecoder("latin1").decode(data);
  }
}

function parseMidiTrack(
  data: Uint8Array,
  start: number,
  end: number,
): MidiTrack {
  const notes: MidiNote[] = [];
  const active = new Map<string, ActiveMidiNote[]>();
  let name = "";
  let offset = start;
  let absoluteTick = 0;
  let runningStatus = 0;

  const finishNote = (channel: number, pitch: number): void => {
    const key = `${channel}:${pitch}`;
    const queue = active.get(key);
    const current = queue?.shift();

    if (current !== undefined) {
      notes.push({
        pitch: current.pitch,
        start: current.start,
        end: Math.max(current.start + 1, absoluteTick),
      });
    }

    if (queue !== undefined && queue.length === 0) {
      active.delete(key);
    }
  };

  while (offset < end) {
    const delta = readVariableLength(data, offset, end);
    absoluteTick += delta.value;
    offset = delta.offset;

    if (offset >= end) {
      break;
    }

    let status = data[offset];
    let firstData: number | null = null;

    if (status < 0x80) {
      if (runningStatus === 0) {
        throw new Error("MIDI running status가 없습니다");
      }
      status = runningStatus;
      firstData = data[offset++];
    } else {
      offset += 1;
      if (status < 0xf0) {
        runningStatus = status;
      }
    }

    if (status === 0xff) {
      if (offset >= end) {
        throw new Error("잘못된 MIDI 메타 이벤트");
      }

      const type = data[offset++];
      const lengthInfo = readVariableLength(data, offset, end);
      offset = lengthInfo.offset;
      const metaEnd = offset + lengthInfo.value;

      if (metaEnd > end) {
        throw new Error("잘못된 MIDI 메타 길이");
      }

      if (type === 0x03 && name === "") {
        name = decodeMidiText(data.subarray(offset, metaEnd));
      }

      offset = metaEnd;
      runningStatus = 0;

      if (type === 0x2f) {
        break;
      }
      continue;
    }

    if (status === 0xf0 || status === 0xf7) {
      const lengthInfo = readVariableLength(data, offset, end);
      offset = lengthInfo.offset + lengthInfo.value;
      if (offset > end) {
        throw new Error("잘못된 MIDI SysEx 길이");
      }
      runningStatus = 0;
      continue;
    }

    if (status >= 0xf0) {
      const systemLengths: Record<number, number> = {
        0xf1: 1,
        0xf2: 2,
        0xf3: 1,
        0xf6: 0,
        0xf8: 0,
        0xf9: 0,
        0xfa: 0,
        0xfb: 0,
        0xfc: 0,
        0xfd: 0,
        0xfe: 0,
      };
      offset += systemLengths[status] ?? 0;
      runningStatus = 0;
      continue;
    }

    const eventType = status & 0xf0;
    const channel = status & 0x0f;
    const dataLength = eventType === 0xc0 || eventType === 0xd0 ? 1 : 2;
    const first = firstData ?? data[offset++];

    if (dataLength === 1) {
      continue;
    }

    if (offset >= end) {
      throw new Error("잘못된 MIDI 채널 이벤트");
    }

    const second = data[offset++];

    if (eventType === 0x90 && second > 0) {
      const key = `${channel}:${first}`;
      const queue = active.get(key) ?? [];
      queue.push({ pitch: first, start: absoluteTick });
      active.set(key, queue);
    } else if (eventType === 0x80 || (eventType === 0x90 && second === 0)) {
      finishNote(channel, first);
    }
  }

  for (const queue of active.values()) {
    for (const current of queue) {
      notes.push({
        pitch: current.pitch,
        start: current.start,
        end: Math.max(current.start + 1, absoluteTick),
      });
    }
  }

  notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  return { name, notes };
}

function midiPitchXml(pitch: number): string {
  const pitchClasses: ReadonlyArray<readonly [string, number]> = [
    ["C", 0],
    ["C", 1],
    ["D", 0],
    ["D", 1],
    ["E", 0],
    ["F", 0],
    ["F", 1],
    ["G", 0],
    ["G", 1],
    ["A", 0],
    ["A", 1],
    ["B", 0],
  ];
  const normalized = Math.max(0, Math.min(127, Math.round(pitch)));
  const [step, alter] = pitchClasses[normalized % 12];
  const octave = Math.floor(normalized / 12) - 1;
  const alterXml = alter === 0 ? "" : `<alter>${alter}</alter>`;
  return `<pitch><step>${step}</step>${alterXml}<octave>${octave}</octave></pitch>`;
}

function durationType(duration: number): string {
  const candidates: ReadonlyArray<readonly [number, string]> = [
    [1920, "whole"],
    [960, "half"],
    [480, "quarter"],
    [240, "eighth"],
    [120, "16th"],
  ];

  let best = candidates[0];
  let bestDistance = Math.abs(duration - best[0]);

  for (const candidate of candidates.slice(1)) {
    const distance = Math.abs(duration - candidate[0]);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }

  return best[1];
}

function noteXml(
  pitch: number | null,
  duration: number,
  chord: boolean,
): string {
  const chordXml = chord ? "<chord/>" : "";
  const pitchXml = pitch === null ? "<rest/>" : midiPitchXml(pitch);
  return `<note>${chordXml}${pitchXml}<duration>${duration}</duration><voice>1</voice><type>${durationType(duration)}</type></note>`;
}

function trackSegments(track: MidiTrack, scale: number): MusicSegment[] {
  const grouped = new Map<number, { end: number; pitches: number[] }>();

  for (const note of track.notes) {
    const start = Math.max(0, Math.round(note.start * scale));
    const end = Math.max(start + 1, Math.round(note.end * scale));
    const group = grouped.get(start);

    if (group === undefined) {
      grouped.set(start, { end, pitches: [note.pitch] });
    } else {
      group.end = Math.max(group.end, end);
      if (!group.pitches.includes(note.pitch)) {
        group.pitches.push(note.pitch);
      }
    }
  }

  const groups = [...grouped.entries()]
    .map(([start, value]) => ({
      start,
      end: value.end,
      pitches: value.pitches.sort((a, b) => a - b),
    }))
    .sort((a, b) => a.start - b.start);

  const segments: MusicSegment[] = [];
  let cursor = 0;

  for (const group of groups) {
    const start = Math.max(cursor, group.start);
    if (start > cursor) {
      segments.push({
        start: cursor,
        duration: start - cursor,
        pitches: [],
        rest: true,
      });
    }

    const duration = Math.max(1, group.end - start);
    segments.push({
      start,
      duration,
      pitches: group.pitches,
      rest: false,
    });
    cursor = start + duration;
  }

  return segments;
}

function splitSegmentsIntoMeasures(
  segments: MusicSegment[],
): MusicSegment[][] {
  const lastEnd = segments.reduce(
    (maximum, segment) => Math.max(maximum, segment.start + segment.duration),
    0,
  );
  const measureCount = Math.max(1, Math.ceil(lastEnd / MEASURE_TICKS));
  const measures: MusicSegment[][] = Array.from(
    { length: measureCount },
    () => [],
  );

  for (let measureIndex = 0; measureIndex < measureCount; measureIndex += 1) {
    const measureStart = measureIndex * MEASURE_TICKS;
    const measureEnd = measureStart + MEASURE_TICKS;
    let cursor = measureStart;

    for (const segment of segments) {
      const segmentStart = segment.start;
      const segmentEnd = segment.start + segment.duration;

      if (segmentEnd <= measureStart || segmentStart >= measureEnd) {
        continue;
      }

      const clippedStart = Math.max(segmentStart, measureStart, cursor);
      const clippedEnd = Math.min(segmentEnd, measureEnd);

      if (clippedStart > cursor) {
        measures[measureIndex].push({
          start: cursor,
          duration: clippedStart - cursor,
          pitches: [],
          rest: true,
        });
      }

      if (clippedEnd > clippedStart) {
        measures[measureIndex].push({
          start: clippedStart,
          duration: clippedEnd - clippedStart,
          pitches: segment.pitches,
          rest: segment.rest,
        });
        cursor = clippedEnd;
      }
    }

    if (cursor < measureEnd) {
      measures[measureIndex].push({
        start: cursor,
        duration: measureEnd - cursor,
        pitches: [],
        rest: true,
      });
    }
  }

  return measures;
}

function measureContentXml(segments: MusicSegment[]): string {
  return segments
    .map((segment) => {
      if (segment.rest || segment.pitches.length === 0) {
        return noteXml(null, segment.duration, false);
      }

      return segment.pitches
        .map((pitch, index) => noteXml(pitch, segment.duration, index > 0))
        .join("");
    })
    .join("");
}

export function midiToMusicXml(
  buf: ArrayBuffer,
  _fileName: string,
): string {
  try {
    const data = new Uint8Array(buf);
    if (
      data.length < 14 ||
      String.fromCharCode(...data.subarray(0, 4)) !== "MThd"
    ) {
      throw new Error("MIDI 헤더가 없습니다");
    }

    const headerLength = readUint32(data, 4);
    if (headerLength < 6 || 8 + headerLength > data.length) {
      throw new Error("잘못된 MIDI 헤더");
    }

    const format = data[8] * 256 + data[9];
    const trackCount = data[10] * 256 + data[11];
    const division = data[12] * 256 + data[13];

    if ((format !== 0 && format !== 1) || (division & 0x8000) !== 0 || division === 0) {
      throw new Error("지원하지 않는 MIDI 형식");
    }

    const tracks: MidiTrack[] = [];
    let offset = 8 + headerLength;

    for (let index = 0; index < trackCount; index += 1) {
      if (
        offset + 8 > data.length ||
        String.fromCharCode(...data.subarray(offset, offset + 4)) !== "MTrk"
      ) {
        throw new Error("MIDI 트랙이 없습니다");
      }

      const length = readUint32(data, offset + 4);
      const start = offset + 8;
      const end = start + length;

      if (end > data.length) {
        throw new Error("잘못된 MIDI 트랙 길이");
      }

      tracks.push(parseMidiTrack(data, start, end));
      offset = end;
    }

    const scale = MUSIC_DIVISIONS / division;
    const partList = tracks
      .map(
        (track, index) =>
          `<score-part id="P${index + 1}"><part-name>${escapeHtml(track.name)}</part-name></score-part>`,
      )
      .join("");

    const parts = tracks
      .map((track, partIndex) => {
        const measures = splitSegmentsIntoMeasures(trackSegments(track, scale));
        const measureXml = measures
          .map((segments, measureIndex) => {
            const attributes =
              measureIndex === 0
                ? `<attributes><divisions>${MUSIC_DIVISIONS}</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`
                : "";
            return `<measure number="${measureIndex + 1}">${attributes}${measureContentXml(segments)}</measure>`;
          })
          .join("");

        return `<part id="P${partIndex + 1}">${measureXml}</part>`;
      })
      .join("");

    return `<?xml version="1.0" encoding="UTF-8" standalone="no"?><!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd"><score-partwise version="4.0"><work><work-title></work-title></work><part-list>${partList}</part-list>${parts}</score-partwise>`;
  } catch {
    return blankScoreXml();
  }
}

export function blankScoreXml(): string {
  const measures = Array.from({ length: 4 }, (_, index) => {
    const attributes =
      index === 0
        ? `<attributes><divisions>480</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`
        : "";
    return `<measure number="${index + 1}">${attributes}<note><rest measure="yes"/><duration>1920</duration><voice>1</voice><type>whole</type></note></measure>`;
  }).join("");

  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?><!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd"><score-partwise version="4.0"><work><work-title></work-title></work><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">${measures}</part></score-partwise>`;
}

let crcTable: Uint32Array | null = null;

function getCrcTable(): Uint32Array {
  if (crcTable !== null) {
    return crcTable;
  }

  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value =
        (value & 1) !== 0
          ? 0xedb88320 ^ (value >>> 1)
          : value >>> 1;
    }
    table[index] = value >>> 0;
  }

  crcTable = table;
  return table;
}

function crc32(data: Uint8Array): number {
  const table = getCrcTable();
  let crc = 0xffffffff;

  for (const byte of data) {
    crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

function writeUint16(view: DataView, offset: number, value: number): void {
  view.setUint16(offset, value, true);
}

function writeUint32(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value >>> 0, true);
}

export function zipStore(
  files: { name: string; data: Uint8Array }[],
): Uint8Array {
  const encoder = new TextEncoder();
  const entries = files.map((file) => {
    const name = encoder.encode(file.name.replace(/\\/g, "/"));
    return {
      name,
      data: file.data,
      crc: crc32(file.data),
      offset: 0,
    };
  });

  const localSize = entries.reduce(
    (total, entry) => total + 30 + entry.name.length + entry.data.length,
    0,
  );
  const centralSize = entries.reduce(
    (total, entry) => total + 46 + entry.name.length,
    0,
  );
  const output = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(output.buffer);
  let offset = 0;

  for (const entry of entries) {
    entry.offset = offset;
    writeUint32(view, offset, 0x04034b50);
    writeUint16(view, offset + 4, 20);
    writeUint16(view, offset + 6, 0x0800);
    writeUint16(view, offset + 8, 0);
    writeUint16(view, offset + 10, 0);
    writeUint16(view, offset + 12, 0);
    writeUint32(view, offset + 14, entry.crc);
    writeUint32(view, offset + 18, entry.data.length);
    writeUint32(view, offset + 22, entry.data.length);
    writeUint16(view, offset + 26, entry.name.length);
    writeUint16(view, offset + 28, 0);
    output.set(entry.name, offset + 30);
    output.set(entry.data, offset + 30 + entry.name.length);
    offset += 30 + entry.name.length + entry.data.length;
  }

  const centralOffset = offset;

  for (const entry of entries) {
    writeUint32(view, offset, 0x02014b50);
    writeUint16(view, offset + 4, 20);
    writeUint16(view, offset + 6, 20);
    writeUint16(view, offset + 8, 0x0800);
    writeUint16(view, offset + 10, 0);
    writeUint16(view, offset + 12, 0);
    writeUint16(view, offset + 14, 0);
    writeUint32(view, offset + 16, entry.crc);
    writeUint32(view, offset + 20, entry.data.length);
    writeUint32(view, offset + 24, entry.data.length);
    writeUint16(view, offset + 28, entry.name.length);
    writeUint16(view, offset + 30, 0);
    writeUint16(view, offset + 32, 0);
    writeUint16(view, offset + 34, 0);
    writeUint16(view, offset + 36, 0);
    writeUint32(view, offset + 38, 0);
    writeUint32(view, offset + 42, entry.offset);
    output.set(entry.name, offset + 46);
    offset += 46 + entry.name.length;
  }

  writeUint32(view, offset, 0x06054b50);
  writeUint16(view, offset + 4, 0);
  writeUint16(view, offset + 6, 0);
  writeUint16(view, offset + 8, entries.length);
  writeUint16(view, offset + 10, entries.length);
  writeUint32(view, offset + 12, offset - centralOffset);
  writeUint32(view, offset + 16, centralOffset);
  writeUint16(view, offset + 20, 0);

  return output;
}

export function musicXmlToMxl(xml: string): Uint8Array {
  const encoder = new TextEncoder();
  const containerXml =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">` +
    `<rootfiles><rootfile full-path="score.musicxml" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles>` +
    `</container>`;

  return zipStore([
    {
      name: "META-INF/container.xml",
      data: encoder.encode(containerXml),
    },
    {
      name: "score.musicxml",
      data: encoder.encode(xml),
    },
  ]);
}

function extractPartNames(xml: string): string[] {
  try {
    const documentNode = new DOMParser().parseFromString(
      xml,
      "application/xml",
    );

    if (documentNode.querySelector("parsererror") !== null) {
      return [];
    }

    return Array.from(documentNode.getElementsByTagName("part-name")).map(
      (node) => node.textContent ?? "",
    );
  } catch {
    return [];
  }
}

export function scoreToGuitarPro(
  xml: string,
  title: string,
): Uint8Array {
  const encoder = new TextEncoder();
  const names = extractPartNames(xml);
  const tracks = (names.length > 0 ? names : [""])
    .map(
      (name, index) =>
        `<Track id="${index + 1}"><Name>${escapeHtml(name)}</Name></Track>`,
    )
    .join("");

  const gpif =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<GPIF><Score><Title>${escapeHtml(title)}</Title></Score>` +
    `<Tracks>${tracks}</Tracks></GPIF>`;

  const containerXml =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">` +
    `<rootfiles><rootfile full-path="Content/score.gpif" media-type="application/x-guitar-pro"/></rootfiles>` +
    `</container>`;

  return zipStore([
    {
      name: "META-INF/container.xml",
      data: encoder.encode(containerXml),
    },
    {
      name: "Content/score.gpif",
      data: encoder.encode(gpif),
    },
  ]);
}

function eventRecord(event: FigmaNoteEvent): Record<string, unknown> {
  return event as unknown as Record<string, unknown>;
}

function firstFiniteNumber(
  record: Record<string, unknown>,
  keys: string[],
  fallback: number,
): number {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
  }
  return fallback;
}

function encodeWav(audio: AudioBuffer): Blob {
  const channels = Math.max(1, audio.numberOfChannels);
  const frameCount = audio.length;
  const blockAlign = channels * 2;
  const dataSize = frameCount * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeText = (offset: number, text: string): void => {
    for (let index = 0; index < text.length; index += 1) {
      view.setUint8(offset + index, text.charCodeAt(index));
    }
  };

  writeText(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, audio.sampleRate, true);
  view.setUint32(28, audio.sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, dataSize, true);

  const channelData = Array.from(
    { length: channels },
    (_, channel) => audio.getChannelData(channel),
  );

  let offset = 44;
  for (let frame = 0; frame < frameCount; frame += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      const sample = Math.max(-1, Math.min(1, channelData[channel][frame]));
      const pcm = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      view.setInt16(offset, Math.round(pcm), true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export async function renderWav(
  events: FigmaNoteEvent[],
  tempoBpm: number,
  opts: { volume?: number; bankForPart?: (partIndex: number) => string } = {},
): Promise<Blob> {
  const sampleRate = 44100;
  const tempo =
    Number.isFinite(tempoBpm) && tempoBpm > 0 ? tempoBpm : 120;
  const secondsPerBeat = 60 / tempo;
  const volume = Math.max(0, Math.min(1, opts.volume ?? 0.25));

  const normalized = events.map((event) => {
    const record = eventRecord(event);
    const pitch = firstFiniteNumber(
      record,
      ["midi", "pitch", "note", "midiNote"],
      60,
    );
    const startBeat = Math.max(
      0,
      firstFiniteNumber(
        record,
        ["startBeat", "beat", "start", "time"],
        0,
      ),
    );
    const durationBeat = Math.max(
      0.01,
      firstFiniteNumber(
        record,
        ["durationBeats", "durationBeat", "duration", "length"],
        1,
      ),
    );
    const velocity = Math.max(
      0,
      Math.min(
        1,
        firstFiniteNumber(record, ["velocity"], 1) > 1
          ? firstFiniteNumber(record, ["velocity"], 127) / 127
          : firstFiniteNumber(record, ["velocity"], 1),
      ),
    );

    return {
      pitch,
      start: startBeat * secondsPerBeat,
      duration: durationBeat * secondsPerBeat,
      velocity,
    };
  });

  const contentEnd = normalized.reduce(
    (maximum, event) => Math.max(maximum, event.start + event.duration),
    0,
  );
  const totalDuration =
    normalized.length === 0 ? 1 : Math.max(1, contentEnd + 0.05);
  const frameCount = Math.ceil(totalDuration * sampleRate);
  const OfflineContext = globalThis.OfflineAudioContext;

  if (typeof OfflineContext !== "function") {
    throw new Error("OfflineAudioContext를 지원하지 않는 브라우저입니다");
  }

  const context = new OfflineContext(2, frameCount, sampleRate);

  // 샘플 음원을 먼저 불러오고, 실패한 음만 합성음으로 렌더한다.
  const sampled = new Set<number>();
  if (opts.bankForPart) {
    const wanted = new Map<string, Set<number>>();
    normalized.forEach((event, index) => {
      const bank = opts.bankForPart!(events[index]?.partIndex ?? 0);
      if (!wanted.has(bank)) wanted.set(bank, new Set());
      wanted.get(bank)!.add(event.pitch);
    });
    await Promise.all([...wanted].map(([bank, midis]) => sharedSampleEngine.preload(context, bank, [...midis])));
    for (let index = 0; index < normalized.length; index += 1) {
      const event = normalized[index];
      const bank = opts.bankForPart(events[index]?.partIndex ?? 0);
      const ok = await sharedSampleEngine.playNote(context, context.destination, {
        bankId: bank, midi: event.pitch, when: event.start, duration: event.duration,
        gain: volume * event.velocity,
      });
      if (ok) sampled.add(index);
    }
  }

  normalized.forEach((event, index) => {
    if (sampled.has(index)) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const frequency = 440 * 2 ** ((event.pitch - 69) / 12);
    const attack = Math.min(0.01, event.duration / 4);
    const release = Math.min(0.05, event.duration / 3);
    const sustainEnd = Math.max(
      event.start + attack,
      event.start + event.duration - release,
    );
    const peak = volume * event.velocity;

    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, event.start);
    gain.gain.setValueAtTime(0, event.start);
    gain.gain.linearRampToValueAtTime(peak, event.start + attack);
    gain.gain.setValueAtTime(peak, sustainEnd);
    gain.gain.linearRampToValueAtTime(0, event.start + event.duration);

    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(event.start);
    oscillator.stop(event.start + event.duration);
  });

  const rendered = await context.startRendering();
  return encodeWav(rendered);
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function formatTime(sec: number): string {
  const totalSeconds = Math.max(
    0,
    Math.floor(Number.isFinite(sec) ? sec : 0),
  );
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function keyName(fifths: number | null): string {
  if (fifths === null || !Number.isFinite(fifths)) {
    return "";
  }

  const names: Record<number, string> = {
    [-7]: "Cb",
    [-6]: "Gb",
    [-5]: "Db",
    [-4]: "Ab",
    [-3]: "Eb",
    [-2]: "Bb",
    [-1]: "F",
    0: "C",
    1: "G",
    2: "D",
    3: "A",
    4: "E",
    5: "B",
    6: "F#",
    7: "C#",
  };

  return names[Math.trunc(fifths)] ?? "";
}

export function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character] ?? character,
  );
}
