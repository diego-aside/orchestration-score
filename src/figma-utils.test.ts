import assert from "node:assert/strict";
import test from "node:test";
import {
  blankScoreXml,
  countPdfPages,
  formatTime,
  keyName,
  midiToMusicXml,
  musicXmlToMxl,
  validateMediaLink,
  zipStore,
} from "./figma-utils.ts";

test("미디어 링크 유효성", () => {
  assert.equal(validateMediaLink("https://www.youtube.com/watch?v=abc").ok, true);
  assert.equal(validateMediaLink("https://youtu.be/abc").kind, "youtube");
  assert.equal(validateMediaLink("https://www.instagram.com/reel/xyz/").kind, "instagram");
  assert.equal(validateMediaLink("https://www.tiktok.com/@user/video/123").kind, "tiktok");
  assert.equal(validateMediaLink("https://example.com/video").ok, false);
  assert.equal(validateMediaLink("not a url").ok, false);
});

test("PDF 쪽수 계산", () => {
  const pdf = new TextEncoder().encode(
    "%PDF-1.4 /Type /Pages /Count 2 /Type /Page /Type /Page",
  );
  assert.equal(countPdfPages(pdf.buffer as ArrayBuffer), 2);
  assert.equal(countPdfPages(new ArrayBuffer(4)), 0);
});

test("빈 악보는 제목과 파트명이 공란", () => {
  const xml = blankScoreXml();
  assert.match(xml, /<part-name>\s*<\/part-name>|<part-name\/>/);
  assert.doesNotMatch(xml, /<work-title>[^<]+<\/work-title>/);
});

test("ZIP store와 MXL 컨테이너", () => {
  const zip = zipStore([{ name: "a.txt", data: new TextEncoder().encode("hi") }]);
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);
  const mxl = musicXmlToMxl("<score-partwise/>");
  assert.ok(mxl.length > 100);
});

test("MIDI를 MusicXML로 변환", () => {
  // format 0, 1 track, division 480, C4 quarter note
  const bytes = new Uint8Array([
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0,
    0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, 13,
    0x00, 0x90, 0x3c, 0x64, 0x83, 0x60, 0x80, 0x3c, 0x40, 0x00, 0xff, 0x2f, 0x00,
  ]);
  const xml = midiToMusicXml(bytes.buffer as ArrayBuffer, "test.mid");
  assert.match(xml, /<step>C<\/step>/);
  assert.match(xml, /<octave>4<\/octave>/);
});

test("시간과 조성 이름", () => {
  assert.equal(formatTime(65), "1:05");
  assert.equal(keyName(null), "");
  assert.equal(keyName(0), "C");
  assert.equal(keyName(1), "G");
  assert.equal(keyName(-1), "F");
});
