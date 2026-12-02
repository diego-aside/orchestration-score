export interface CatalogPitch {
  step: "A" | "B" | "C" | "D" | "E" | "F" | "G";
  octave: number;
  alter?: -1 | 0 | 1;
}

export interface CatalogClef {
  sign: "G" | "F" | "C";
  line: number;
  /*
   * The staff this clef belongs to, as written in the source
   * (<clef number="2">). Omitted when the source does not number it.
   * Preserved on rewrite so a clef change does not drop it.
   */
  number?: number;
}

export type InstrumentFamily =
  | "woodwind"
  | "brass"
  | "percussion"
  | "strings"
  | "vocal"
  | "keyboard";

export interface InstrumentEntry {
  id: string;
  nameKo: string;
  nameEn: string;
  family: InstrumentFamily;
  writtenLow: CatalogPitch;
  writtenHigh: CatalogPitch;
  soundingLow: CatalogPitch;
  soundingHigh: CatalogPitch;
  transposeSemitones: number;
  clefs: CatalogClef[];
  staves: 1 | 2;
  percussion?: boolean;
  noteKo?: string;
}

const pitch = (
  step: CatalogPitch["step"],
  octave: number,
  alter?: CatalogPitch["alter"],
): CatalogPitch => (alter === undefined ? { step, octave } : { step, octave, alter });

const clef = (
  sign: CatalogClef["sign"],
  line: number,
): CatalogClef => ({ sign, line });

export const INSTRUMENT_CATALOG: readonly InstrumentEntry[] = [
  {
    id: "flute",
    nameKo: "플루트",
    nameEn: "Flute",
    family: "woodwind",
    writtenLow: pitch("C", 4),
    writtenHigh: pitch("D", 7),
    soundingLow: pitch("C", 4),
    soundingHigh: pitch("D", 7),
    transposeSemitones: 0,
    clefs: [clef("G", 2)],
    staves: 1,
  },
  {
    id: "oboe",
    nameKo: "오보에",
    nameEn: "Oboe",
    family: "woodwind",
    writtenLow: pitch("B", 3, -1),
    writtenHigh: pitch("A", 6),
    soundingLow: pitch("B", 3, -1),
    soundingHigh: pitch("A", 6),
    transposeSemitones: 0,
    clefs: [clef("G", 2)],
    staves: 1,
  },
  {
    id: "clarinet-bb",
    nameKo: "Bb 클라리넷",
    nameEn: "Clarinet in Bb",
    family: "woodwind",
    writtenLow: pitch("E", 3),
    writtenHigh: pitch("C", 7),
    soundingLow: pitch("D", 3),
    soundingHigh: pitch("B", 6, -1),
    transposeSemitones: -2,
    clefs: [clef("G", 2)],
    staves: 1,
  },
  {
    id: "bassoon",
    nameKo: "바순",
    nameEn: "Bassoon",
    family: "woodwind",
    writtenLow: pitch("B", 1, -1),
    writtenHigh: pitch("E", 5),
    soundingLow: pitch("B", 1, -1),
    soundingHigh: pitch("E", 5),
    transposeSemitones: 0,
    clefs: [clef("F", 4), clef("G", 2)],
    staves: 1,
  },
  {
    id: "horn-f",
    nameKo: "F 호른",
    nameEn: "Horn in F",
    family: "brass",
    writtenLow: pitch("F", 2, 1),
    writtenHigh: pitch("C", 6),
    soundingLow: pitch("B", 1),
    soundingHigh: pitch("F", 5),
    transposeSemitones: -7,
    clefs: [clef("G", 2), clef("F", 4)],
    staves: 1,
  },
  {
    id: "trumpet-bb",
    nameKo: "Bb 트럼펫",
    nameEn: "Trumpet in Bb",
    family: "brass",
    writtenLow: pitch("F", 3, 1),
    writtenHigh: pitch("C", 6),
    soundingLow: pitch("E", 3),
    soundingHigh: pitch("B", 5, -1),
    transposeSemitones: -2,
    clefs: [clef("G", 2)],
    staves: 1,
  },
  {
    id: "trombone",
    nameKo: "트롬본",
    nameEn: "Trombone",
    family: "brass",
    writtenLow: pitch("E", 2),
    writtenHigh: pitch("B", 4, -1),
    soundingLow: pitch("E", 2),
    soundingHigh: pitch("B", 4, -1),
    transposeSemitones: 0,
    clefs: [clef("F", 4), clef("G", 2)],
    staves: 1,
  },
  {
    id: "timpani",
    nameKo: "팀파니",
    nameEn: "Timpani",
    family: "percussion",
    writtenLow: pitch("D", 2),
    writtenHigh: pitch("C", 4),
    soundingLow: pitch("D", 2),
    soundingHigh: pitch("C", 4),
    transposeSemitones: 0,
    clefs: [clef("F", 4)],
    staves: 1,
    percussion: true,
    noteKo: "드럼마다 한 음만 내고 페달로 조율한다",
  },
  {
    id: "glockenspiel",
    nameKo: "글로켄슈필",
    nameEn: "Glockenspiel",
    family: "percussion",
    writtenLow: pitch("G", 3),
    writtenHigh: pitch("C", 6),
    soundingLow: pitch("G", 5),
    soundingHigh: pitch("C", 8),
    transposeSemitones: 24,
    clefs: [clef("G", 2)],
    staves: 1,
    percussion: true,
  },
  {
    id: "violin",
    nameKo: "바이올린",
    nameEn: "Violin",
    family: "strings",
    writtenLow: pitch("G", 3),
    writtenHigh: pitch("A", 7),
    soundingLow: pitch("G", 3),
    soundingHigh: pitch("A", 7),
    transposeSemitones: 0,
    clefs: [clef("G", 2)],
    staves: 1,
  },
  {
    id: "viola",
    nameKo: "비올라",
    nameEn: "Viola",
    family: "strings",
    writtenLow: pitch("C", 3),
    writtenHigh: pitch("E", 6),
    soundingLow: pitch("C", 3),
    soundingHigh: pitch("E", 6),
    transposeSemitones: 0,
    clefs: [clef("C", 3), clef("G", 2)],
    staves: 1,
  },
  {
    id: "cello",
    nameKo: "첼로",
    nameEn: "Violoncello",
    family: "strings",
    writtenLow: pitch("C", 2),
    writtenHigh: pitch("A", 5),
    soundingLow: pitch("C", 2),
    soundingHigh: pitch("A", 5),
    transposeSemitones: 0,
    clefs: [clef("F", 4), clef("G", 2)],
    staves: 1,
  },
  {
    id: "double-bass",
    nameKo: "콘트라베이스",
    nameEn: "Double Bass",
    family: "strings",
    writtenLow: pitch("E", 2),
    writtenHigh: pitch("G", 4),
    soundingLow: pitch("E", 1),
    soundingHigh: pitch("G", 3),
    transposeSemitones: -12,
    clefs: [clef("F", 4)],
    staves: 1,
  },
  {
    id: "soprano",
    nameKo: "소프라노",
    nameEn: "Soprano",
    family: "vocal",
    writtenLow: pitch("C", 4),
    writtenHigh: pitch("G", 5),
    soundingLow: pitch("C", 4),
    soundingHigh: pitch("G", 5),
    transposeSemitones: 0,
    clefs: [clef("G", 2)],
    staves: 1,
  },
  {
    id: "alto",
    nameKo: "알토",
    nameEn: "Alto",
    family: "vocal",
    writtenLow: pitch("G", 3),
    writtenHigh: pitch("D", 5),
    soundingLow: pitch("G", 3),
    soundingHigh: pitch("D", 5),
    transposeSemitones: 0,
    clefs: [clef("G", 2)],
    staves: 1,
  },
  {
    id: "tenor",
    nameKo: "테너",
    nameEn: "Tenor",
    family: "vocal",
    writtenLow: pitch("C", 3),
    writtenHigh: pitch("G", 4),
    soundingLow: pitch("C", 2),
    soundingHigh: pitch("G", 3),
    transposeSemitones: -12,
    clefs: [clef("G", 2), clef("F", 4)],
    staves: 1,
    noteKo: "실음은 기보보다 한 옥타브 아래",
  },
  {
    id: "bass",
    nameKo: "베이스",
    nameEn: "Bass",
    family: "vocal",
    writtenLow: pitch("F", 2),
    writtenHigh: pitch("D", 4),
    soundingLow: pitch("F", 2),
    soundingHigh: pitch("D", 4),
    transposeSemitones: 0,
    clefs: [clef("F", 4)],
    staves: 1,
  },
  {
    id: "piano",
    nameKo: "피아노",
    nameEn: "Piano",
    family: "keyboard",
    writtenLow: pitch("A", 0),
    writtenHigh: pitch("C", 8),
    soundingLow: pitch("A", 0),
    soundingHigh: pitch("C", 8),
    transposeSemitones: 0,
    clefs: [clef("G", 2), clef("F", 4)],
    staves: 2,
  },
];

export interface PresetPart {
  instrumentId: string;
  partNameKo?: string;
}

export interface ScorePreset {
  id: string;
  nameKo: string;
  parts: PresetPart[];
}

export const SCORE_PRESETS: readonly ScorePreset[] = [
  {
    id: "satb",
    nameKo: "SATB 합창",
    parts: [
      { instrumentId: "soprano", partNameKo: "소프라노" },
      { instrumentId: "alto", partNameKo: "알토" },
      { instrumentId: "tenor", partNameKo: "테너" },
      { instrumentId: "bass", partNameKo: "베이스" },
    ],
  },
  {
    id: "string-quartet",
    nameKo: "현악 4중주",
    parts: [
      { instrumentId: "violin", partNameKo: "바이올린 1" },
      { instrumentId: "violin", partNameKo: "바이올린 2" },
      { instrumentId: "viola", partNameKo: "비올라" },
      { instrumentId: "cello", partNameKo: "첼로" },
    ],
  },
  {
    id: "orchestra-14",
    nameKo: "관현악 14파트",
    parts: [
      { instrumentId: "flute", partNameKo: "플루트 1" },
      { instrumentId: "flute", partNameKo: "플루트 2" },
      { instrumentId: "oboe", partNameKo: "오보에" },
      { instrumentId: "clarinet-bb", partNameKo: "Bb 클라리넷" },
      { instrumentId: "bassoon", partNameKo: "바순" },
      { instrumentId: "horn-f", partNameKo: "F 호른 1" },
      { instrumentId: "horn-f", partNameKo: "F 호른 2" },
      { instrumentId: "trumpet-bb", partNameKo: "Bb 트럼펫 1" },
      { instrumentId: "trumpet-bb", partNameKo: "Bb 트럼펫 2" },
      { instrumentId: "trombone", partNameKo: "트롬본 1" },
      { instrumentId: "trombone", partNameKo: "트롬본 2" },
      { instrumentId: "timpani", partNameKo: "팀파니" },
      { instrumentId: "glockenspiel", partNameKo: "글로켄슈필" },
      { instrumentId: "glockenspiel", partNameKo: "심벌즈" },
      { instrumentId: "violin", partNameKo: "바이올린 1" },
      { instrumentId: "violin", partNameKo: "바이올린 2" },
      { instrumentId: "viola", partNameKo: "비올라" },
      { instrumentId: "cello", partNameKo: "첼로" },
      { instrumentId: "double-bass", partNameKo: "콘트라베이스" },
    ],
  },
  {
    id: "piano-solo",
    nameKo: "피아노 솔로",
    parts: [{ instrumentId: "piano", partNameKo: "피아노" }],
  },
];

export function findInstrument(id: string): InstrumentEntry | null {
  return INSTRUMENT_CATALOG.find((entry) => entry.id === id) ?? null;
}

export function findPreset(id: string): ScorePreset | null {
  return SCORE_PRESETS.find((preset) => preset.id === id) ?? null;
}

export function instrumentsByFamily(
  family: InstrumentFamily,
): InstrumentEntry[] {
  return INSTRUMENT_CATALOG.filter((entry) => entry.family === family);
}

export function presetParts(presetId: string): PresetPart[] {
  const preset = findPreset(presetId);
  return preset === null
    ? []
    : preset.parts.map((part) => ({ ...part }));
}

export function transposeDiatonic(entry: InstrumentEntry): number {
  switch (entry.id) {
    case "clarinet-bb":
    case "trumpet-bb":
      return -1;
    case "horn-f":
      return -4;
    case "glockenspiel":
      return 14;
    case "double-bass":
    case "tenor":
      return -7;
    default:
      return 0;
  }
}

export function pitchToMidi(pitchValue: CatalogPitch): number {
  const stepBase: Record<CatalogPitch["step"], number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
  };

  return (
    12 * (pitchValue.octave + 1) +
    stepBase[pitchValue.step] +
    (pitchValue.alter ?? 0)
  );
}
