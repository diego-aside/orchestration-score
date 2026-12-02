import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  buildManifest,
  buildPrecacheList,
  nextLifecycleState,
  serializeManifest,
  type ServiceWorkerState,
} from "./pwa.ts";
import {
  APP_VERSION,
  buildHashFromScriptUrl,
  defaultPrecacheInput,
} from "./pwa-wiring.ts";

const APP_ROOT = new URL("../", import.meta.url);
const PUBLIC_ROOT = new URL("public/", APP_ROOT);

function manifestInput() {
  return {
    name: "AI 오케스트레이션 악보 편집기",
    shortName: "악보 편집기",
    description:
      "시벨리우스형 웹 악보 편집기 — 직접 입력과 AI 코파일럿으로 MusicXML 악보를 편집합니다.",
    startUrl: "/",
    scope: "/",
    display: "standalone" as const,
    themeColor: "#111111",
    backgroundColor: "#ffffff",
    icons: [
      {
        src: "/icon.svg",
        sizes: "192x192",
        type: "image/svg+xml",
      },
      {
        src: "/icon.svg",
        sizes: "512x512",
        type: "image/svg+xml",
      },
    ],
  };
}

test("shipped manifest equals the serialized core manifest", async () => {
  const text = await readFile(
    new URL("manifest.webmanifest", PUBLIC_ROOT),
    "utf8",
  );
  const expected = serializeManifest(buildManifest(manifestInput()));

  assert.equal(text.trimEnd(), expected);
  assert.deepEqual(JSON.parse(text), JSON.parse(expected));
});

test("APP_VERSION equals the package version", async () => {
  const packageText = await readFile(
    new URL("package.json", APP_ROOT),
    "utf8",
  );
  const packageJson = JSON.parse(packageText) as {
    version: string;
  };

  assert.equal(APP_VERSION, packageJson.version);
});

test("buildHashFromScriptUrl extracts a Vite bundle hash", () => {
  assert.equal(
    buildHashFromScriptUrl("/assets/index-DIUIR1QM.js"),
    "DIUIR1QM",
  );
});

test("buildHashFromScriptUrl rejects a development module URL", () => {
  assert.equal(buildHashFromScriptUrl("/src/main.ts"), null);
});

test("buildHashFromScriptUrl rejects an unhashed asset URL", () => {
  assert.equal(buildHashFromScriptUrl("/assets/index.js"), null);
});

test("defaultPrecacheInput returns only the D68 allowlist", () => {
  const input = defaultPrecacheInput(
    "https://example.test/assets/index-ABC123.js",
  );

  assert.deepEqual(input, {
    appShell: ["/", "/assets/index-ABC123.js"],
    scores: ["/present-b1-2.musicxml"],
    images: ["/reference-p1.png"],
  });

  const flattened = [
    ...input.appShell,
    ...input.scores,
    ...input.images,
  ];

  assert.equal(flattened.includes("/satb-bars31-57.musicxml"), false);
  assert.equal(
    flattened.some(
      (path) =>
        path.endsWith(".musicxml") &&
        path !== "/present-b1-2.musicxml",
    ),
    false,
  );
});

test("wiring lifecycle follows the complete update happy path", () => {
  let state: ServiceWorkerState = "unsupported";

  state = nextLifecycleState(state, "register");
  assert.equal(state, "registering");

  state = nextLifecycleState(state, "registered");
  assert.equal(state, "registered");

  state = nextLifecycleState(state, "update-found");
  assert.equal(state, "update-available");

  state = nextLifecycleState(state, "update-ready");
  assert.equal(state, "activating");

  state = nextLifecycleState(state, "activated");
  assert.equal(state, "activated");
});

test("service worker contains lifecycle, messaging, and cleanup wiring", async () => {
  const text = await readFile(new URL("sw.js", PUBLIC_ROOT), "utf8");

  assert.match(text, /addEventListener\(["']install["']/);
  assert.match(text, /addEventListener\(["']activate["']/);
  assert.match(text, /addEventListener\(["']fetch["']/);
  assert.match(text, /PWA_SETUP/);
  assert.match(text, /SKIP_WAITING/);
  assert.match(text, /cacheName\s*!==\s*currentCacheName/);
  assert.match(text, /caches\.delete\(/);
  // W3: the PWA_SETUP state must survive worker restarts, so it is
  // persisted in a meta cache and reloaded by every handler.
  assert.match(text, /META_CACHE_NAME/);
  assert.match(text, /loadSetup\(\)/);
  assert.match(text, /saveSetup\(\)/);
  assert.match(text, /cacheName !== META_CACHE_NAME/);
  // W4: cache.match must ignore Vary — the preview server answers
  // `Vary: Origin`, and a module-script fetch sends Origin while the
  // worker's own precache fetch does not.
  assert.match(text, /ignoreVary: true/);
});

test("service worker carries the current app version (W2)", async () => {
  const text = await readFile(new URL("sw.js", PUBLIC_ROOT), "utf8");
  const match = /SW_APP_VERSION = "([^"]+)"/.exec(text);

  assert.ok(match, "sw.js must define SW_APP_VERSION");
  assert.equal(match[1], APP_VERSION);
});

test("icon is a standalone SVG referenced by both manifest icons", async () => {
  const [iconText, manifestText] = await Promise.all([
    readFile(new URL("icon.svg", PUBLIC_ROOT), "utf8"),
    readFile(new URL("manifest.webmanifest", PUBLIC_ROOT), "utf8"),
  ]);
  const manifest = JSON.parse(manifestText) as {
    icons: Array<{ src: string }>;
  };

  assert.match(iconText.trimStart(), /^<svg\b/);
  assert.match(iconText, /\bviewBox=["']0 0 512 512["']/);
  assert.equal(/<image\b/i.test(iconText), false);
  assert.deepEqual(
    manifest.icons.map((icon) => icon.src),
    ["/icon.svg", "/icon.svg"],
  );
});

test("buildPrecacheList rejects data URLs after the D78 core hunk", () => {
  assert.throws(
    () =>
      buildPrecacheList({
        appShell: ["data:text/plain,score"],
        scores: [],
        images: [],
      }),
    /data:text\/plain,score/,
  );
});

test("buildPrecacheList rejects blob URLs after the D78 core hunk", () => {
  assert.throws(
    () =>
      buildPrecacheList({
        appShell: [],
        scores: ["blob:https://example.test/score"],
        images: [],
      }),
    /blob:https:\/\/example\.test\/score/,
  );
});
