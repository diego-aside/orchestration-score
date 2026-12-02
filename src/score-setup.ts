import {
  type CatalogClef,
  type InstrumentEntry,
  findInstrument,
  findPreset,
  presetParts,
  transposeDiatonic,
} from "./instrument-catalog.ts";

export interface SetupPart {
  instrumentId: string;
  partNameKo?: string;
  clef?: CatalogClef;
}

export interface ScoreSetup {
  title: string;
  composer?: string;
  parts: SetupPart[];
  measures: number;
  beats: number;
  beatType: number;
  fifths: number;
  divisions?: number;
  tempoBpm?: number;
}

export function validateScoreSetup(setup: ScoreSetup): string[] {
  const errors: string[] = [];

  if (setup.title.trim().length === 0) {
    errors.push("악보 제목을 입력해 주세요.");
  }

  if (setup.parts.length < 1 || setup.parts.length > 32) {
    errors.push("파트 수는 1개 이상 32개 이하여야 합니다.");
  }

  setup.parts.forEach((part, index) => {
    if (findInstrument(part.instrumentId) === null) {
      errors.push(
        `${index + 1}번째 파트의 악기 ID를 찾을 수 없습니다: ${part.instrumentId}`,
      );
    }
  });

  if (
    !Number.isInteger(setup.measures) ||
    setup.measures < 1 ||
    setup.measures > 200
  ) {
    errors.push("마디 수는 1 이상 200 이하의 정수여야 합니다.");
  }

  if (
    !Number.isInteger(setup.beats) ||
    setup.beats < 1 ||
    setup.beats > 12
  ) {
    errors.push("박자 수는 1 이상 12 이하의 정수여야 합니다.");
  }

  if (![2, 4, 8, 16].includes(setup.beatType)) {
    errors.push("박자표의 분모는 2, 4, 8, 16 중 하나여야 합니다.");
  }

  if (
    !Number.isInteger(setup.fifths) ||
    setup.fifths < -7 ||
    setup.fifths > 7
  ) {
    errors.push("조표의 올림표 또는 내림표 수는 -7 이상 7 이하의 정수여야 합니다.");
  }

  if (
    setup.divisions !== undefined &&
    (!Number.isInteger(setup.divisions) ||
      setup.divisions < 1 ||
      setup.divisions > 1000)
  ) {
    errors.push("분할값은 1 이상 1000 이하의 정수여야 합니다.");
  }

  if (
    setup.tempoBpm !== undefined &&
    (!Number.isInteger(setup.tempoBpm) ||
      setup.tempoBpm < 30 ||
      setup.tempoBpm > 240)
  ) {
    errors.push("템포는 30 이상 240 이하의 정수여야 합니다.");
  }

  return errors;
}

export function measureDurationDivisions(setup: ScoreSetup): number {
  const divisions = setup.divisions ?? 24;
  return setup.beats * divisions * (4 / setup.beatType);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function indent(lines: string[], depth: number, value: string): void {
  lines.push(`${"  ".repeat(depth)}${value}`);
}

function appendClefs(
  lines: string[],
  instrument: InstrumentEntry,
  selectedClef: CatalogClef | undefined,
): void {
  if (instrument.staves === 2) {
    const firstClef = selectedClef ?? instrument.clefs[0];
    const secondClef = instrument.clefs[1] ?? instrument.clefs[0];

    indent(lines, 5, '<clef number="1">');
    indent(lines, 6, `<sign>${firstClef.sign}</sign>`);
    indent(lines, 6, `<line>${firstClef.line}</line>`);
    indent(lines, 5, "</clef>");
    indent(lines, 5, '<clef number="2">');
    indent(lines, 6, `<sign>${secondClef.sign}</sign>`);
    indent(lines, 6, `<line>${secondClef.line}</line>`);
    indent(lines, 5, "</clef>");
    return;
  }

  const partClef = selectedClef ?? instrument.clefs[0];
  indent(lines, 5, "<clef>");
  indent(lines, 6, `<sign>${partClef.sign}</sign>`);
  indent(lines, 6, `<line>${partClef.line}</line>`);
  indent(lines, 5, "</clef>");
}

function appendRest(
  lines: string[],
  duration: number,
  staff: number,
): void {
  indent(lines, 4, "<note>");
  indent(lines, 5, '<rest measure="yes"/>');
  indent(lines, 5, `<duration>${duration}</duration>`);
  indent(lines, 5, "<voice>1</voice>");
  indent(lines, 5, `<staff>${staff}</staff>`);
  indent(lines, 4, "</note>");
}

export function buildNewScoreXml(setup: ScoreSetup): string {
  const errors = validateScoreSetup(setup);
  if (errors.length > 0) {
    throw new Error(errors[0]);
  }

  const divisions = setup.divisions ?? 24;
  const duration = measureDurationDivisions(setup);
  const lines: string[] = [];

  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push('<score-partwise version="4.0">');
  indent(lines, 1, "<work>");
  indent(lines, 2, `<work-title>${escapeXml(setup.title)}</work-title>`);
  indent(lines, 1, "</work>");

  if (setup.composer !== undefined) {
    indent(lines, 1, "<identification>");
    indent(
      lines,
      2,
      `<creator type="composer">${escapeXml(setup.composer)}</creator>`,
    );
    indent(lines, 1, "</identification>");
  }

  indent(lines, 1, "<part-list>");
  setup.parts.forEach((part, index) => {
    const instrument = findInstrument(part.instrumentId) as InstrumentEntry;
    const partName = part.partNameKo ?? instrument.nameKo;
    indent(lines, 2, `<score-part id="P${index + 1}">`);
    indent(lines, 3, `<part-name>${escapeXml(partName)}</part-name>`);
    indent(lines, 2, "</score-part>");
  });
  indent(lines, 1, "</part-list>");

  setup.parts.forEach((part, partIndex) => {
    const instrument = findInstrument(part.instrumentId) as InstrumentEntry;
    indent(lines, 1, `<part id="P${partIndex + 1}">`);

    for (let measureNumber = 1; measureNumber <= setup.measures; measureNumber += 1) {
      indent(lines, 2, `<measure number="${measureNumber}">`);

      if (measureNumber === 1) {
        indent(lines, 3, "<attributes>");
        indent(lines, 4, `<divisions>${divisions}</divisions>`);
        indent(lines, 4, "<key>");
        indent(lines, 5, `<fifths>${setup.fifths}</fifths>`);
        indent(lines, 4, "</key>");
        indent(lines, 4, "<time>");
        indent(lines, 5, `<beats>${setup.beats}</beats>`);
        indent(lines, 5, `<beat-type>${setup.beatType}</beat-type>`);
        indent(lines, 4, "</time>");

        if (instrument.transposeSemitones !== 0) {
          indent(lines, 4, "<transpose>");
          indent(
            lines,
            5,
            `<diatonic>${transposeDiatonic(instrument)}</diatonic>`,
          );
          indent(
            lines,
            5,
            `<chromatic>${instrument.transposeSemitones}</chromatic>`,
          );
          indent(lines, 4, "</transpose>");
        }

        if (instrument.staves === 2) {
          indent(lines, 4, "<staves>2</staves>");
        }

        appendClefs(lines, instrument, part.clef);
        indent(lines, 3, "</attributes>");

        if (partIndex === 0 && setup.tempoBpm !== undefined) {
          indent(lines, 3, "<direction>");
          indent(lines, 4, "<direction-type>");
          indent(lines, 5, "<metronome>");
          indent(lines, 6, "<beat-unit>quarter</beat-unit>");
          indent(lines, 6, `<per-minute>${setup.tempoBpm}</per-minute>`);
          indent(lines, 5, "</metronome>");
          indent(lines, 4, "</direction-type>");
          indent(lines, 4, `<sound tempo="${setup.tempoBpm}"/>`);
          indent(lines, 3, "</direction>");
        }
      }

      appendRest(lines, duration, 1);

      if (instrument.staves === 2) {
        indent(lines, 3, "<backup>");
        indent(lines, 4, `<duration>${duration}</duration>`);
        indent(lines, 3, "</backup>");
        appendRest(lines, duration, 2);
      }

      indent(lines, 2, "</measure>");
    }

    indent(lines, 1, "</part>");
  });

  lines.push("</score-partwise>");
  return `${lines.join("\n")}\n`;
}

export function defaultScoreSetup(): ScoreSetup {
  return {
    title: "제목 없는 악보",
    parts: [{ instrumentId: "piano", partNameKo: "피아노" }],
    measures: 4,
    beats: 4,
    beatType: 4,
    fifths: 0,
    divisions: 24,
  };
}

export function setupFromPreset(presetId: string): ScoreSetup | null {
  if (findPreset(presetId) === null) {
    return null;
  }

  return {
    ...defaultScoreSetup(),
    parts: presetParts(presetId),
  };
}
