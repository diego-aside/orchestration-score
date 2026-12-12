import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const source = readFileSync(
  fileURLToPath(new URL("./figma-shell.ts", import.meta.url)),
  "utf8",
);

test("figma shell hides legacy floating panels on every route", () => {
  assert.match(source, /body\.figma-mode > \.float-panel\{display:none!important\}/);
});

test("editor rail labels keep icon above a single-line label", () => {
  assert.match(source, /\.fx-rail button\{white-space:pre;[^}]*font-size:12px/);
  assert.doesNotMatch(source, /\.fx-rail button\{white-space:pre-line/);
});

test("open piano roll keeps score visible and keys inside the viewport", () => {
  assert.match(source, /\.fx-editor\{height:100dvh;display:flex;flex-direction:column;overflow:hidden\}/);
  assert.match(source, /\.fx-score-wrap\{display:flex;flex:1 1 auto;min-height:120px/);
  assert.match(source, /\.fx-roll\{display:flex;flex:0 1 auto;flex-direction:column;max-height:45vh/);
  assert.match(source, /\.fx-note-area\{flex:1 1 auto;min-height:0/);
  assert.match(source, /\.fx-keys\{display:flex;flex:0 0 58px;height:58px/);
});

test("piano roll still starts collapsed behind an open button", () => {
  assert.match(source, /rollOpen: false/);
  assert.match(source, /피아노롤 열기/);
});

test("editor canvas is preserved before shell HTML is replaced", () => {
  assert.match(
    source,
    /function cleanup\(\): void \{[\s\S]*?stopPlayback\(false\);\s*bridge\(\)\?\.unmountEditor\(\);\s*\}/,
  );
  assert.match(
    source,
    /function render\(\): void \{\s*cleanup\(\);\s*S\.route = routeFromHash\(\);\s*root\.innerHTML\s*=/,
  );
  assert.doesNotMatch(
    source,
    /if\s*\(\s*S\.route\s*!==\s*["']editor["']\s*\)\s*bridge\(\)\?\.unmountEditor\(\)/,
  );
});
