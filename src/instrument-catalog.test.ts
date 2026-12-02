import assert from "node:assert/strict";
import test from "node:test";

import {
  INSTRUMENT_CATALOG,
  SCORE_PRESETS,
  findInstrument,
  instrumentsByFamily,
  pitchToMidi,
  presetParts,
  transposeDiatonic,
} from "./instrument-catalog.ts";

test("악기 카탈로그는 순서가 정해진 18개 항목을 가진다", () => {
  assert.equal(INSTRUMENT_CATALOG.length, 18);
  assert.equal(
    new Set(INSTRUMENT_CATALOG.map((entry) => entry.id)).size,
    INSTRUMENT_CATALOG.length,
  );
});

test("모든 악기의 기보 음역은 낮은 음부터 높은 음 순서이다", () => {
  for (const entry of INSTRUMENT_CATALOG) {
    assert.ok(
      pitchToMidi(entry.writtenLow) <= pitchToMidi(entry.writtenHigh),
      `${entry.id}의 기보 음역 순서가 잘못되었습니다.`,
    );
  }
});

test("실음 음역은 악기의 반음 전조값과 일치한다", () => {
  for (const entry of INSTRUMENT_CATALOG) {
    assert.equal(
      pitchToMidi(entry.soundingLow) - pitchToMidi(entry.writtenLow),
      entry.transposeSemitones,
      `${entry.id}의 최저음 전조가 잘못되었습니다.`,
    );
    assert.equal(
      pitchToMidi(entry.soundingHigh) - pitchToMidi(entry.writtenHigh),
      entry.transposeSemitones,
      `${entry.id}의 최고음 전조가 잘못되었습니다.`,
    );
  }
});

test("findInstrument는 알 수 없는 ID에 null을 반환한다", () => {
  assert.equal(findInstrument("nope"), null);
});

test("현악기 목록은 카탈로그 순서를 유지한다", () => {
  assert.deepEqual(
    instrumentsByFamily("strings").map((entry) => entry.id),
    ["violin", "viola", "cello", "double-bass"],
  );
});

test("프리셋 목록과 주요 프리셋의 파트 수가 올바르다", () => {
  assert.deepEqual(
    SCORE_PRESETS.map((preset) => preset.id),
    ["satb", "string-quartet", "orchestra-14", "piano-solo"],
  );
  assert.equal(presetParts("satb").length, 4);
  assert.equal(presetParts("orchestra-14").length, 19);
});

test("presetParts는 프리셋 파트의 복사본을 반환한다", () => {
  const first = presetParts("satb");
  first.push({ instrumentId: "flute" });
  first[0].partNameKo = "변경됨";

  const second = presetParts("satb");
  assert.equal(second.length, 4);
  assert.equal(second[0].partNameKo, "소프라노");
  assert.deepEqual(presetParts("nope"), []);
});

test("MusicXML 온음계 전조값을 반환한다", () => {
  const expected: Array<[string, number]> = [
    ["clarinet-bb", -1],
    ["horn-f", -4],
    ["glockenspiel", 14],
    ["double-bass", -7],
    ["tenor", -7],
    ["flute", 0],
  ];

  for (const [id, diatonic] of expected) {
    const entry = findInstrument(id);
    assert.notEqual(entry, null);
    assert.equal(transposeDiatonic(entry!), diatonic);
  }
});
