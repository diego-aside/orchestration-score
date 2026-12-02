import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPrintHtml,
  buildStandaloneSvg,
  defaultPrintSettings,
  exportFileName,
  isSupportedExportFormat,
  validatePrintSettings,
} from "./print-export.ts";

test("한국어 제목으로 SVG 파일 이름을 만든다", () => {
  assert.equal(
    exportFileName("그가 주신 선물", "svg"),
    "그가 주신 선물.svg",
  );
});

test("빈 제목에는 기본 파일 이름을 사용한다", () => {
  assert.equal(exportFileName("  ", "pdf"), "score.pdf");
});

test("파일 이름에 허용되지 않는 문자를 하이픈으로 바꾼다", () => {
  assert.equal(exportFileName("A/B:C", "png"), "A-B-C.png");
});

test("파일 이름의 기본 이름을 100자로 제한한다", () => {
  const fileName = exportFileName("a".repeat(150), "svg");
  const baseName = fileName.slice(0, -".svg".length);

  assert.equal(baseName.length, 100);
  assert.equal(fileName, `${"a".repeat(100)}.svg`);
});

test("지원되는 내보내기 형식을 판별한다", () => {
  assert.equal(isSupportedExportFormat("pdf"), true);
  assert.equal(isSupportedExportFormat("png"), true);
  assert.equal(isSupportedExportFormat("svg"), true);
  assert.equal(isSupportedExportFormat("tiff"), false);
  assert.equal(isSupportedExportFormat("mp3"), false);
});

test("기본 인쇄 설정을 반환한다", () => {
  assert.deepEqual(defaultPrintSettings(), {
    copies: 1,
    duplex: false,
    twoUp: false,
    pageRange: null,
  });
});

test("기본 인쇄 설정과 유효한 페이지 범위를 허용한다", () => {
  const defaults = defaultPrintSettings();
  const defaultResult = validatePrintSettings(defaults, 4);

  assert.deepEqual(defaultResult, {
    ok: true,
    settings: defaults,
  });

  const rangedSettings = {
    copies: 2,
    duplex: true,
    twoUp: false,
    pageRange: {
      from: 2,
      to: 3,
    },
  };
  const rangedResult = validatePrintSettings(rangedSettings, 4);

  assert.deepEqual(rangedResult, {
    ok: true,
    settings: rangedSettings,
  });
});

test("잘못된 인쇄 매수와 역전된 페이지 범위를 거부한다", () => {
  const invalidCopies = validatePrintSettings(
    {
      copies: 0,
      duplex: false,
      twoUp: false,
      pageRange: null,
    },
    4,
  );

  assert.equal(invalidCopies.ok, false);
  if (!invalidCopies.ok) {
    assert.equal(invalidCopies.error.code, "invalid-parameters");
  }

  const invalidRange = validatePrintSettings(
    {
      copies: 1,
      duplex: false,
      twoUp: false,
      pageRange: {
        from: 3,
        to: 2,
      },
    },
    4,
  );

  assert.equal(invalidRange.ok, false);
  if (!invalidRange.ok) {
    assert.equal(invalidRange.error.code, "invalid-parameters");
  }
});

test("독립 실행형 SVG 파일 마크업을 만든다", () => {
  const svgMarkup = '<svg width="800" height="600"><g></g></svg>';
  const result = buildStandaloneSvg(svgMarkup, "테스트 & 제목");

  assert.equal(
    result.startsWith('<?xml version="1.0" encoding="UTF-8"?>'),
    true,
  );
  assert.equal(
    result.includes('xmlns="http://www.w3.org/2000/svg"'),
    true,
  );
  assert.equal(
    result.includes("<title>테스트 &amp; 제목</title>"),
    true,
  );
  assert.equal(result.includes('width="800"'), true);
  assert.equal(result.includes('height="600"'), true);
  assert.equal(result.includes("<g></g>"), true);
});

test("빈 SVG 마크업을 독립 실행형 SVG로 만들 수 없다", () => {
  assert.throws(
    () => buildStandaloneSvg("", "제목"),
    (error: unknown) => {
      assert.equal(error instanceof Error, true);
      assert.match((error as Error).message, /SVG 마크업이 비어 있습니다\./);
      return true;
    },
  );
});

test("인쇄용 HTML 페이지를 만든다", () => {
  const svgMarkup = '<svg width="800" height="600"><g></g></svg>';
  const result = buildPrintHtml(svgMarkup, "테스트 & 제목");

  assert.equal(result.includes("<!doctype html>"), true);
  assert.equal(result.includes("@page"), true);
  assert.equal(result.includes("size: A4"), true);
  assert.equal(
    result.includes("<title>테스트 &amp; 제목</title>"),
    true,
  );
  assert.equal(result.includes(svgMarkup), true);
});
