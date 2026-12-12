import test from "node:test";
import assert from "node:assert/strict";

import {
  BANKS,
  SampleEngine,
  bankForGmProgram,
  defaultBankForPartName,
  pickVariant,
  pickZone,
  type SampleManifest,
  type SampleVariant,
} from "./sample-engine.ts";

test("BANKS는 128개이고 GM 프로그램 번호를 올바르게 매핑한다", () => {
  assert.equal(BANKS.length, 128);

  assert.equal(
    bankForGmProgram(0)?.id,
    "splendid-grand-piano",
  );
  assert.equal(
    bankForGmProgram(1)?.id,
    "splendid-grand-piano",
  );
  assert.equal(
    bankForGmProgram(2)?.id,
    "gm/electric_grand_piano",
  );
  assert.equal(
    bankForGmProgram(127)?.id,
    "gm/gunshot",
  );

  assert.equal(bankForGmProgram(-1), null);
  assert.equal(bankForGmProgram(128), null);
  assert.equal(bankForGmProgram(2.5), null);
});

test("pickVariant는 재생 가능한 OGG를 우선한다", () => {
  const variants: SampleVariant[] = [
    {
      url: "sample.m4a",
      contentType: "audio/mp4",
    },
    {
      url: "sample.ogg",
      contentType: "audio/ogg; codecs=vorbis",
    },
  ];

  const selected = pickVariant(variants, () => true);
  assert.equal(selected?.url, "sample.ogg");
});

test("pickVariant는 OGG 미지원 시 M4A를 선택한다", () => {
  const variants: SampleVariant[] = [
    {
      url: "sample.ogg",
      contentType: "audio/ogg; codecs=opus",
    },
    {
      url: "sample.m4a",
      contentType: "audio/mp4",
    },
  ];

  const selected = pickVariant(
    variants,
    (contentType) => contentType.includes("mp4"),
  );

  assert.equal(selected?.url, "sample.m4a");
});

test("pickVariant는 재생 가능한 변형이 없으면 null을 반환한다", () => {
  const variants: SampleVariant[] = [
    {
      url: "sample.ogg",
      contentType: "audio/ogg; codecs=vorbis",
    },
    {
      url: "sample.m4a",
      contentType: "audio/mp4",
    },
  ];

  assert.equal(pickVariant(variants, () => false), null);
});

test("pickZone은 가장 가까운 root를 선택한다", () => {
  const manifest: SampleManifest = {
    formatVersion: 2,
    id: "nearest-root",
    samples: [
      {
        root: 48,
        variants: [{ url: "48.ogg", contentType: "audio/ogg" }],
      },
      {
        root: 60,
        variants: [{ url: "60.ogg", contentType: "audio/ogg" }],
      },
      {
        root: 72,
        variants: [{ url: "72.ogg", contentType: "audio/ogg" }],
      },
    ],
  };

  assert.equal(pickZone(manifest, 69)?.root, 72);
  assert.equal(pickZone(manifest, 62)?.root, 60);
});

test("pickZone은 피아노형 velocity 레이어를 선택한다", () => {
  const manifest: SampleManifest = {
    formatVersion: 2,
    id: "layered-piano",
    samples: [
      {
        root: 60,
        velocityRange: [1, 67],
        variants: [{ url: "soft.ogg", contentType: "audio/ogg" }],
      },
      {
        root: 60,
        velocityRange: [68, 84],
        variants: [{ url: "medium.ogg", contentType: "audio/ogg" }],
      },
      {
        root: 60,
        velocityRange: [85, 100],
        variants: [{ url: "loud.ogg", contentType: "audio/ogg" }],
      },
      {
        root: 60,
        velocityRange: [101, 127],
        variants: [{ url: "forte.ogg", contentType: "audio/ogg" }],
      },
    ],
  };

  assert.equal(
    pickZone(manifest, 60, 40)?.variants[0]?.url,
    "soft.ogg",
  );
  assert.equal(
    pickZone(manifest, 60, 75)?.variants[0]?.url,
    "medium.ogg",
  );
  assert.equal(
    pickZone(manifest, 60, 96)?.variants[0]?.url,
    "loud.ogg",
  );
  assert.equal(
    pickZone(manifest, 60, 120)?.variants[0]?.url,
    "forte.ogg",
  );
});

test("pickZone은 root 거리가 같으면 낮은 root를 선택한다", () => {
  const manifest: SampleManifest = {
    formatVersion: 2,
    id: "tie",
    samples: [
      {
        root: 64,
        variants: [{ url: "64.ogg", contentType: "audio/ogg" }],
      },
      {
        root: 60,
        variants: [{ url: "60.ogg", contentType: "audio/ogg" }],
      },
    ],
  };

  assert.equal(pickZone(manifest, 62)?.root, 60);
});

test("defaultBankForPartName은 주요 파트명을 추정한다", () => {
  assert.equal(
    defaultBankForPartName("혼성 합창"),
    "gm/choir_aahs",
  );
  assert.equal(
    defaultBankForPartName("Piano"),
    "splendid-grand-piano",
  );
  assert.equal(
    defaultBankForPartName("첼로"),
    "gm/cello",
  );
  assert.equal(
    defaultBankForPartName("알 수 없는 파트"),
    "splendid-grand-piano",
  );
});

test("베이스 단독 파트는 합창으로, 콘트라베이스는 현악기로 추정한다", () => {
  assert.equal(
    defaultBankForPartName("Bass"),
    "gm/choir_aahs",
  );
  assert.equal(
    defaultBankForPartName("Contrabass"),
    "gm/contrabass",
  );
});

test("loadManifest는 HTTP 실패 시 null을 반환한다", async () => {
  let calls = 0;

  const fetchFn: typeof fetch = async () => {
    calls += 1;
    return new Response("not found", { status: 404 });
  };

  const engine = new SampleEngine({
    baseUrl: "/test-samples",
    fetchFn,
  });

  assert.equal(await engine.loadManifest("gm/violin"), null);
  assert.equal(await engine.loadManifest("gm/violin"), null);
  assert.equal(calls, 1);
});

test("loadManifest는 성공한 manifest를 캐시한다", async () => {
  let calls = 0;
  const manifest: SampleManifest = {
    formatVersion: 2,
    id: "gm/violin",
    setVersion: "test",
    envelope: "sustained",
    samples: [
      {
        root: 60,
        variants: [
          {
            url: "60.ogg",
            contentType: "audio/ogg; codecs=vorbis",
          },
        ],
      },
    ],
  };

  const fetchFn: typeof fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify(manifest), {
      status: 200,
      headers: {
        "content-type": "application/json",
      },
    });
  };

  const engine = new SampleEngine({
    baseUrl: "/test-samples",
    fetchFn,
  });

  const first = await engine.loadManifest("gm/violin");
  const second = await engine.loadManifest("gm/violin");

  assert.deepEqual(first, manifest);
  assert.strictEqual(second, first);
  assert.equal(calls, 1);
});

test("playNote는 manifest 로드 실패 시 오디오 노드를 만들지 않고 false를 반환한다", async () => {
  const fetchFn: typeof fetch = async () =>
    new Response("not found", { status: 404 });

  const engine = new SampleEngine({
    baseUrl: "/test-samples",
    fetchFn,
  });

  let createBufferSourceCalls = 0;
  let createGainCalls = 0;

  const fakeContext = {
    currentTime: 10,
    createBufferSource(): never {
      createBufferSourceCalls += 1;
      throw new Error("createBufferSource should not be called");
    },
    createGain(): never {
      createGainCalls += 1;
      throw new Error("createGain should not be called");
    },
    decodeAudioData(): never {
      throw new Error("decodeAudioData should not be called");
    },
  } as unknown as BaseAudioContext;

  const fakeDestination = {} as AudioNode;

  const played = await engine.playNote(fakeContext, fakeDestination, {
    bankId: "gm/violin",
    midi: 60,
    when: 10,
    duration: 1,
  });

  assert.equal(played, false);
  assert.equal(createBufferSourceCalls, 0);
  assert.equal(createGainCalls, 0);
});

import { PERCUSSION_NOTE_MAP, pickPercussionZone } from "./sample-engine.ts";

test("타악기 노트 매핑으로 존을 고른다", () => {
  assert.equal(PERCUSSION_NOTE_MAP[36], "kick");
  const manifest = {
    formatVersion: 2, id: "perc/lm2", envelope: "oneShot",
    samples: [
      { root: "kick", variants: [{ url: "kick.ogg", contentType: "audio/ogg; codecs=opus" }] },
      { root: "snare-m", variants: [{ url: "snare-m.ogg", contentType: "audio/ogg; codecs=opus" }] },
    ],
  };
  assert.equal(pickPercussionZone(manifest, 36)?.root, "kick");
  assert.equal(pickPercussionZone(manifest, 38)?.root, "snare-m");
  assert.equal(pickPercussionZone(manifest, 20), null);
});
