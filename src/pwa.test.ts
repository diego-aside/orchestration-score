// app/src/pwa.test.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildManifest,
  buildPrecacheList,
  buildVersionRecord,
  cacheNameFor,
  compareVersions,
  isUpdateAvailable,
  nextLifecycleState,
  routeRequest,
  serializeManifest,
  type AppVersion,
  type PwaManifestInput,
  type ServiceWorkerEvent,
} from "./pwa.ts";

function validManifestInput(): PwaManifestInput {
  return {
    name: "Orchestration Score",
    shortName: "Score",
    description: "Offline orchestration score editor",
    startUrl: "/",
    scope: "/",
    display: "standalone",
    themeColor: "#112233",
    backgroundColor: "#ffffff",
    icons: [
      {
        src: "/icons/app-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/app-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}

function version(
  versionValue = "1.2.3",
  buildHash = "abcdef123456",
): AppVersion {
  return {
    version: versionValue,
    buildHash,
    updatedAt: "2026-01-02T03:04:05.000Z",
  };
}

describe("buildManifest", () => {
  it("builds a JSON-serializable manifest from valid input", () => {
    const manifest = buildManifest(validManifestInput());

    assert.deepEqual(manifest, {
      name: "Orchestration Score",
      short_name: "Score",
      description: "Offline orchestration score editor",
      start_url: "/",
      scope: "/",
      display: "standalone",
      theme_color: "#112233",
      background_color: "#ffffff",
      icons: [
        {
          src: "/icons/app-192.png",
          sizes: "192x192",
          type: "image/png",
          purpose: "any",
        },
        {
          src: "/icons/app-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable",
        },
      ],
    });

    assert.deepEqual(JSON.parse(JSON.stringify(manifest)), manifest);
  });

  it("rejects an empty name", () => {
    const input = validManifestInput();
    input.name = "   ";

    assert.throws(
      () => buildManifest(input),
      /name must be a non-empty string/,
    );
  });

  it("rejects an empty short name", () => {
    const input = validManifestInput();
    input.shortName = "";

    assert.throws(
      () => buildManifest(input),
      /shortName must be a non-empty string/,
    );
  });

  it("rejects a theme color outside #rrggbb format", () => {
    const input = validManifestInput();
    input.themeColor = "#123";

    assert.throws(
      () => buildManifest(input),
      /themeColor must be a color in #rrggbb format/,
    );
  });

  it("rejects an invalid background color", () => {
    const input = validManifestInput();
    input.backgroundColor = "white";

    assert.throws(
      () => buildManifest(input),
      /backgroundColor must be a color in #rrggbb format/,
    );
  });

  it("rejects an empty icon list", () => {
    const input = validManifestInput();
    input.icons = [];

    assert.throws(
      () => buildManifest(input),
      /icons must contain at least one icon/,
    );
  });

  it("rejects an icon with invalid dimensions", () => {
    const input = validManifestInput();
    input.icons[0] = {
      ...input.icons[0],
      sizes: "192",
    };

    assert.throws(
      () => buildManifest(input),
      /icons\[0\]\.sizes must match/,
    );
  });

  it("rejects a relative start URL", () => {
    const input = validManifestInput();
    input.startUrl = "index.html";

    assert.throws(
      () => buildManifest(input),
      /startUrl must start with a single "\/"/,
    );
  });

  it("rejects a protocol-relative scope", () => {
    const input = validManifestInput();
    input.scope = "//example.test/app/";

    assert.throws(
      () => buildManifest(input),
      /scope must start with a single "\/"/,
    );
  });
});

describe("serializeManifest", () => {
  it("round-trips through JSON.parse", () => {
    const manifest = buildManifest(validManifestInput());
    const serialized = serializeManifest(manifest);

    assert.deepEqual(JSON.parse(serialized), manifest);
  });

  it("sorts object keys and uses two-space indentation", () => {
    const serialized = serializeManifest(
      buildManifest(validManifestInput()),
    );

    const topLevelKeys = Object.keys(JSON.parse(serialized));
    assert.deepEqual(topLevelKeys, [
      "background_color",
      "description",
      "display",
      "icons",
      "name",
      "scope",
      "short_name",
      "start_url",
      "theme_color",
    ]);
    assert.match(serialized, /\n  "background_color"/);
  });
});

describe("buildVersionRecord", () => {
  it("preserves a supplied valid ISO timestamp", () => {
    const record = buildVersionRecord({
      version: "1.2.3",
      buildHash: "abc123",
      updatedAt: "2026-01-02T03:04:05.000Z",
    });

    assert.deepEqual(record, {
      version: "1.2.3",
      buildHash: "abc123",
      updatedAt: "2026-01-02T03:04:05.000Z",
    });
  });

  it("rejects a non-major.minor.patch version", () => {
    assert.throws(
      () =>
        buildVersionRecord({
          version: "1.2",
          buildHash: "abc123",
        }),
      /major\.minor\.patch/,
    );
  });

  it("rejects an empty build hash", () => {
    assert.throws(
      () =>
        buildVersionRecord({
          version: "1.2.3",
          buildHash: " ",
        }),
      /buildHash must be a non-empty string/,
    );
  });

  it("defaults updatedAt to a valid current ISO date", () => {
    const before = Date.now();
    const record = buildVersionRecord({
      version: "1.2.3",
      buildHash: "abc123",
    });
    const after = Date.now();
    const timestamp = Date.parse(record.updatedAt);

    assert.equal(new Date(timestamp).toISOString(), record.updatedAt);
    assert.ok(timestamp >= before);
    assert.ok(timestamp <= after);
  });

  it("rejects an invalid supplied updatedAt value", () => {
    assert.throws(
      () =>
        buildVersionRecord({
          version: "1.2.3",
          buildHash: "abc123",
          updatedAt: "not-a-date",
        }),
      /updatedAt must be a valid ISO date string/,
    );
  });
});

describe("compareVersions", () => {
  it("returns zero for equal versions", () => {
    assert.equal(compareVersions("1.2.3", "1.2.3"), 0);
  });

  it("returns one when the first version is greater", () => {
    assert.equal(compareVersions("2.0.0", "1.9.9"), 1);
  });

  it("returns minus one when the first version is lesser", () => {
    assert.equal(compareVersions("1.2.2", "1.2.3"), -1);
  });

  it("compares segments numerically rather than lexically", () => {
    assert.equal(compareVersions("1.10.0", "1.9.0"), 1);
  });

  it("treats missing segments as zero", () => {
    assert.equal(compareVersions("1.2", "1.2.0"), 0);
    assert.equal(compareVersions("1.2", "1.2.1"), -1);
    assert.equal(compareVersions("1.2.1", "1.2"), 1);
  });
});

describe("isUpdateAvailable", () => {
  it("returns false for identical version records", () => {
    assert.equal(
      isUpdateAvailable(version(), version()),
      false,
    );
  });

  it("returns true for a version bump", () => {
    assert.equal(
      isUpdateAvailable(version("1.2.3"), version("1.2.4")),
      true,
    );
  });

  it("returns true for a same-version rebuild with a different hash", () => {
    assert.equal(
      isUpdateAvailable(
        version("1.2.3", "aaaaaaaa"),
        version("1.2.3", "bbbbbbbb"),
      ),
      true,
    );
  });

  it("returns true for different versions with the same hash", () => {
    assert.equal(
      isUpdateAvailable(
        version("1.2.3", "aaaaaaaa"),
        version("2.0.0", "aaaaaaaa"),
      ),
      true,
    );
  });
});

describe("cacheNameFor", () => {
  it("contains the version and the first eight hash characters", () => {
    assert.equal(
      cacheNameFor(version("1.2.3", "abcdef1234567890")),
      "orchestration-score-v1.2.3-abcdef12",
    );
  });

  it("sanitizes illegal characters in the hash prefix", () => {
    const name = cacheNameFor(version("1.2.3", "ab$c/d:e-more"));

    assert.equal(name, "orchestration-score-v1.2.3-ab-c-d-e");
    assert.match(name, /^[A-Za-z0-9._-]+$/);
  });
});

describe("buildPrecacheList", () => {
  it("preserves app-shell, score, and image order", () => {
    assert.deepEqual(
      buildPrecacheList({
        appShell: ["/index.html", "/assets/index-hash.js"],
        scores: ["/present-b1-2.musicxml"],
        images: ["/reference-p1.png"],
      }),
      [
        "/index.html",
        "/assets/index-hash.js",
        "/present-b1-2.musicxml",
        "/reference-p1.png",
      ],
    );
  });

  it("deduplicates paths while preserving their first occurrence", () => {
    assert.deepEqual(
      buildPrecacheList({
        appShell: ["/index.html", "/shared.dat"],
        scores: ["/shared.dat", "/score.musicxml"],
        images: ["/index.html", "/image.png"],
      }),
      [
        "/index.html",
        "/shared.dat",
        "/score.musicxml",
        "/image.png",
      ],
    );
  });

  it("normalizes paths that lack a leading slash", () => {
    assert.deepEqual(
      buildPrecacheList({
        appShell: ["index.html", "assets/index-hash.js"],
        scores: ["present-b1-2.musicxml"],
        images: ["reference-p1.png"],
      }),
      [
        "/index.html",
        "/assets/index-hash.js",
        "/present-b1-2.musicxml",
        "/reference-p1.png",
      ],
    );
  });

  it("rejects absolute HTTPS URLs", () => {
    assert.throws(
      () =>
        buildPrecacheList({
          appShell: ["https://example.test/index.html"],
          scores: [],
          images: [],
        }),
      /must not be an absolute HTTP\(S\) URL/,
    );
  });

  it("rejects protocol-relative URLs", () => {
    assert.throws(
      () =>
        buildPrecacheList({
          appShell: ["//example.test/index.html"],
          scores: [],
          images: [],
        }),
      /must not be a protocol-relative URL/,
    );
  });

  it("rejects parent-directory segments", () => {
    assert.throws(
      () =>
        buildPrecacheList({
          appShell: ["/assets/../index.html"],
          scores: [],
          images: [],
        }),
      /must not contain a "\.\." segment/,
    );
  });

  it("rejects a data URL", () => {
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

  it("rejects a blob URL", () => {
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
});

describe("nextLifecycleState", () => {
  it("supports the complete registration and update happy path", () => {
    const events: ServiceWorkerEvent[] = [
      "register",
      "registered",
      "update-found",
      "update-ready",
      "activated",
    ];

    const states = ["unsupported"];
    let state = states[0] as Parameters<typeof nextLifecycleState>[0];

    for (const event of events) {
      state = nextLifecycleState(state, event);
      states.push(state);
    }

    assert.deepEqual(states, [
      "unsupported",
      "registering",
      "registered",
      "update-available",
      "activating",
      "activated",
    ]);
  });

  it("moves registration errors into the failed state", () => {
    assert.equal(
      nextLifecycleState("registering", "error"),
      "failed",
    );
  });

  it("allows retrying registration after failure", () => {
    assert.equal(
      nextLifecycleState("failed", "register"),
      "registering",
    );
  });

  it("rejects register after activation", () => {
    assert.throws(
      () => nextLifecycleState("activated", "register"),
      /illegal service-worker lifecycle transition/,
    );
  });

  it("rejects update discovery before registration", () => {
    assert.throws(
      () => nextLifecycleState("unsupported", "update-found"),
      /illegal service-worker lifecycle transition/,
    );
  });
});

describe("routeRequest", () => {
  it("routes navigation requests network-first", () => {
    assert.equal(
      routeRequest({
        url: "/editor",
        kind: "navigation",
        precached: false,
        online: false,
      }),
      "network-first",
    );
  });

  it("routes a precached asset cache-first", () => {
    assert.equal(
      routeRequest({
        url: "/assets/index-hash.js",
        kind: "asset",
        precached: true,
        online: true,
      }),
      "cache-first",
    );
  });

  it("routes a precached score cache-first", () => {
    assert.equal(
      routeRequest({
        url: "/present-b1-2.musicxml",
        kind: "score",
        precached: true,
        online: false,
      }),
      "cache-first",
    );
  });

  it("routes a non-precached other request network-only when online", () => {
    assert.equal(
      routeRequest({
        url: "/future-resource",
        kind: "other",
        precached: false,
        online: true,
      }),
      "network-only",
    );
  });

  it("does not claim offline support for a non-precached request", () => {
    assert.equal(
      routeRequest({
        url: "/future-resource",
        kind: "other",
        precached: false,
        online: false,
      }),
      "network-only",
    );
  });

  it("routes a non-precached score network-only", () => {
    assert.equal(
      routeRequest({
        url: "/unverified-score.musicxml",
        kind: "score",
        precached: false,
        online: true,
      }),
      "network-only",
    );
  });
});
