import assert from "node:assert/strict";
import test from "node:test";

import {
  WORKSPACE_THEME,
  cssVarName,
  themeCssVariables,
} from "./theme.ts";

test("모든 색상 토큰은 #rrggbb 형식이다", () => {
  const hexColor = /^#[0-9a-f]{6}$/i;

  for (const [name, value] of Object.entries(WORKSPACE_THEME.colors)) {
    assert.match(value, hexColor, `${name} 색상이 올바른 6자리 16진수여야 합니다`);
  }
});

test("높이, 반경, 간격 토큰은 양수이다", () => {
  const groups = [
    WORKSPACE_THEME.heights,
    WORKSPACE_THEME.radii,
    WORKSPACE_THEME.spacing,
  ];

  for (const group of groups) {
    for (const [name, value] of Object.entries(group)) {
      assert.equal(typeof value, "number", `${name} 토큰은 숫자여야 합니다`);
      assert.ok(value > 0, `${name} 토큰은 양수여야 합니다`);
    }
  }
});

test("cssVarName은 토큰 경로를 CSS 변수 이름으로 바꾼다", () => {
  assert.equal(cssVarName("colors.primary"), "--ws-colors-primary");
  assert.equal(cssVarName("heights.topBar"), "--ws-heights-topBar");
});

test("cssVarName은 빈 부분과 알 수 없는 최상위 키를 거부한다", () => {
  assert.throws(() => cssVarName(""));
  assert.throws(() => cssVarName("colors..primary"));
  assert.throws(() => cssVarName("nope.x"));
});

test("themeCssVariables는 색상과 픽셀 단위 토큰을 포함한다", () => {
  const css = themeCssVariables();

  assert.ok(css.startsWith(":root {"));
  assert.ok(css.endsWith("}"));
  assert.match(css, /--ws-colors-primary: #1565c0;/);
  assert.match(css, /--ws-heights-topBar: 64px;/);
});
