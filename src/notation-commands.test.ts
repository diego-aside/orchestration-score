import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  DOMImplementation,
  DOMParser,
  XMLSerializer,
} from "@xmldom/xmldom";

import { DocumentSession } from "./document.ts";
import type { Note, Score } from "./musicxml.ts";
import { serializeMusicXML } from "./musicxml.ts";
import {
  applyNotationCommand,
  effectiveAttributes,
  type NotationApplyResult,
} from "./notation-commands.ts";
import {
  buildNewScoreXml,
  setupFromPreset,
} from "./score-setup.ts";
import { validateScore } from "./validate.ts";

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
  document: new DOMImplementation().createDocument(null, "score", null),
});

function sessionScore(xml: string): Score {
  const session = DocumentSession.fromXML(xml);
  const value = session as unknown as {
    score?: Score;
    getScore?: () => Score;
  };

  if (value.score) {
    return value.score;
  }
  if (value.getScore) {
    return value.getScore();
  }

  throw new Error("DocumentSession에서 악보를 읽을 수 없습니다.");
}

function presetScore(presetId: "satb" | "piano-solo"): Score {
  const setup = setupFromPreset(presetId);
  assert.ok(setup);
  return sessionScore(buildNewScoreXml(setup));
}

function success(result: NotationApplyResult) {
  assert.equal(result.ok, true);
  return result;
}

function sopranoId(score: Score): string {
  assert.ok(score.parts[0]);
  return score.parts[0].id;
}

function measureXml(
  score: Score,
  partId: string,
  measureNumber: string,
): string {
  const xml = serializeMusicXML(score);
  const parser = new DOMParser();
  const document = parser.parseFromString(xml, "application/xml");
  const part = Array.from(document.getElementsByTagName("part")).find(
    (element) => element.getAttribute("id") === partId,
  );
  assert.ok(part);

  const measure = Array.from(part.getElementsByTagName("measure")).find(
    (element) => element.getAttribute("number") === measureNumber,
  );
  assert.ok(measure);
  return new XMLSerializer().serializeToString(measure);
}

function restDurations(
  score: Score,
  partId: string,
  measureNumber: string,
): number[] {
  const part = score.parts.find((candidate) => candidate.id === partId);
  assert.ok(part);
  const measure = part.measures.find(
    (candidate) => candidate.number === measureNumber,
  );
  assert.ok(measure);

  return measure.items
    .filter(
      (item): item is Note => item.kind === "note" && item.rest,
    )
    .map((item) => item.duration ?? 0);
}

function pitchedCount(score: Score): number {
  return score.parts.reduce(
    (partTotal, part) =>
      partTotal +
      part.measures.reduce(
        (measureTotal, measure) =>
          measureTotal +
          measure.items.filter(
            (item) => item.kind === "note" && !item.rest,
          ).length,
        0,
      ),
    0,
  );
}

test("SATB 소프라노 3마디의 유효 속성을 계산한다", () => {
  const score = presetScore("satb");
  const attributes = effectiveAttributes(
    score,
    sopranoId(score),
    "3",
  );

  assert.deepEqual(attributes, {
    divisions: 24,
    fifths: 0,
    beats: 4,
    beatType: 4,
    staves: 1,
    clefs: [{ sign: "G", line: 2 }],
  });
});

test("SetClef는 새 attributes를 만들고 역명령으로 복원한다", () => {
  const original = presetScore("satb");
  const partId = sopranoId(original);

  const changed = success(
    applyNotationCommand(original, {
      type: "SetClef",
      parameters: {
        partId,
        measureNumber: "2",
        staff: 1,
        sign: "F",
        line: 4,
      },
    }),
  );

  const changedXml = measureXml(changed.score, partId, "2");
  assert.match(changedXml, /<attributes>/);
  assert.match(
    changedXml,
    /<clef><sign>F<\/sign><line>4<\/line><\/clef>/,
  );
  assert.doesNotMatch(changedXml, /<clef><sign>G<\/sign>/);

  const restored = success(
    applyNotationCommand(changed.score, changed.inverse),
  );
  const restoredXml = measureXml(restored.score, partId, "2");
  // The inverse removes the attributes item the forward command created,
  // so the restored measure has no attributes block at all.
  assert.doesNotMatch(restoredXml, /<attributes>/);
  assert.equal(validateScore(restored.score).length, 0);
});

test("피아노 SetClef는 두 번째 음자리표만 변경한다", () => {
  const original = presetScore("piano-solo");
  const partId = original.parts[0].id;
  const before = effectiveAttributes(original, partId, "1");
  assert.ok(before);
  assert.equal(before.staves, 2);

  const changed = success(
    applyNotationCommand(original, {
      type: "SetClef",
      parameters: {
        partId,
        measureNumber: "1",
        staff: 2,
        sign: "G",
        line: 2,
      },
    }),
  );

  const after = effectiveAttributes(changed.score, partId, "1");
  assert.ok(after);
  assert.deepEqual(after.clefs[0], before.clefs[0]);
  assert.deepEqual(after.clefs[1], { sign: "G", line: 2, number: 2 });
});

test("SetClef는 잘못된 보표와 음자리표를 거부한다", () => {
  const score = presetScore("satb");
  const partId = sopranoId(score);

  const invalidStaff = applyNotationCommand(score, {
    type: "SetClef",
    parameters: {
      partId,
      measureNumber: "1",
      staff: 3,
      sign: "G",
      line: 2,
    },
  });
  assert.equal(invalidStaff.ok, false);
  if (!invalidStaff.ok) {
    assert.equal(invalidStaff.error.code, "invalid-staff");
  }

  const invalidClef = applyNotationCommand(score, {
    type: "SetClef",
    parameters: {
      partId,
      measureNumber: "1",
      staff: 1,
      sign: "X" as "G",
      line: 2,
    },
  });
  assert.equal(invalidClef.ok, false);
  if (!invalidClef.ok) {
    assert.equal(invalidClef.error.code, "invalid-clef");
  }
});

test("SetKeySignature는 음표를 옮기지 않고 역명령으로 복원한다", () => {
  const original = presetScore("satb");
  const partId = sopranoId(original);
  const originalPitchedCount = pitchedCount(original);

  const changed = success(
    applyNotationCommand(original, {
      type: "SetKeySignature",
      parameters: {
        partId,
        measureNumber: "3",
        fifths: -1,
      },
    }),
  );

  assert.match(
    measureXml(changed.score, partId, "3"),
    /<fifths>-1<\/fifths>/,
  );
  assert.equal(pitchedCount(changed.score), originalPitchedCount);

  const restored = success(
    applyNotationCommand(changed.score, changed.inverse),
  );
  // The inverse removes the attributes item the forward command created,
  // so the restored measure has no key signature block at all.
  assert.doesNotMatch(measureXml(restored.score, partId, "3"), /<attributes>/);
  assert.equal(validateScore(restored.score).length, 0);
});

test("SetKeySignature는 범위를 벗어난 fifths를 거부한다", () => {
  const score = presetScore("satb");
  const result = applyNotationCommand(score, {
    type: "SetKeySignature",
    parameters: {
      partId: sopranoId(score),
      measureNumber: "1",
      fifths: 8,
    },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, "invalid-fifths");
  }
});

test("SetTimeSignature는 영향받는 마디의 쉼표 길이를 바꾸고 복원한다", () => {
  const original = presetScore("satb");
  const partId = sopranoId(original);

  const changed = success(
    applyNotationCommand(original, {
      type: "SetTimeSignature",
      parameters: {
        partId,
        measureNumber: "2",
        beats: 3,
        beatType: 4,
      },
    }),
  );

  assert.deepEqual(restDurations(changed.score, partId, "1"), [96]);
  assert.deepEqual(restDurations(changed.score, partId, "2"), [72]);
  assert.deepEqual(restDurations(changed.score, partId, "3"), [72]);
  assert.deepEqual(restDurations(changed.score, partId, "4"), [72]);

  const restored = success(
    applyNotationCommand(changed.score, changed.inverse),
  );
  assert.deepEqual(restDurations(restored.score, partId, "2"), [96]);
  assert.deepEqual(restDurations(restored.score, partId, "3"), [96]);
  assert.deepEqual(restDurations(restored.score, partId, "4"), [96]);
  assert.equal(validateScore(restored.score).length, 0);
});

test("SetTimeSignature는 음표가 있는 구간을 거부한다", () => {
  const xml = readFileSync(
    new URL("../public/present-b1-2.musicxml", import.meta.url),
    "utf8",
  );
  const score = sessionScore(xml);
  assert.ok(score.parts[0]);

  const result = applyNotationCommand(score, {
    type: "SetTimeSignature",
    parameters: {
      partId: score.parts[0].id,
      measureNumber: "1",
      beats: 3,
      beatType: 4,
    },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(
      result.error.code,
      "time-change-blocked-by-notes",
    );
  }
});

test("SetTimeSignature는 잘못된 박자표를 거부한다", () => {
  const score = presetScore("satb");
  const result = applyNotationCommand(score, {
    type: "SetTimeSignature",
    parameters: {
      partId: sopranoId(score),
      measureNumber: "1",
      beats: 0,
      beatType: 4,
    },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, "invalid-time-signature");
  }
});

test("SetBarline은 오른쪽 마디선을 추가, 교체, 복원한다", () => {
  const original = presetScore("satb");
  const partId = sopranoId(original);

  const added = success(
    applyNotationCommand(original, {
      type: "SetBarline",
      parameters: {
        partId,
        measureNumber: "2",
        location: "right",
        barStyle: "light-heavy",
      },
    }),
  );

  assert.match(
    measureXml(added.score, partId, "2"),
    /<barline location="right"><bar-style>light-heavy<\/bar-style><\/barline>\s*<\/measure>$/,
  );

  const removed = success(
    applyNotationCommand(added.score, added.inverse),
  );
  assert.doesNotMatch(
    measureXml(removed.score, partId, "2"),
    /<barline location="right">/,
  );

  const addedAgain = success(
    applyNotationCommand(original, {
      type: "SetBarline",
      parameters: {
        partId,
        measureNumber: "2",
        location: "right",
        barStyle: "light-heavy",
      },
    }),
  );
  const replaced = success(
    applyNotationCommand(addedAgain.score, {
      type: "SetBarline",
      parameters: {
        partId,
        measureNumber: "2",
        location: "right",
        barStyle: "light-light",
      },
    }),
  );

  assert.match(
    measureXml(replaced.score, partId, "2"),
    /<bar-style>light-light<\/bar-style>/,
  );

  const replacementUndone = success(
    applyNotationCommand(replaced.score, replaced.inverse),
  );
  assert.match(
    measureXml(replacementUndone.score, partId, "2"),
    /<bar-style>light-heavy<\/bar-style>/,
  );
});

test("RemoveBarline은 없는 마디선을 거부한다", () => {
  const score = presetScore("satb");
  const result = applyNotationCommand(score, {
    type: "RemoveBarline",
    parameters: {
      partId: sopranoId(score),
      measureNumber: "2",
      location: "right",
    },
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, "barline-not-found");
  }
});

test("조표, 음자리표, 마디선 변경은 직렬화와 재파싱 후에도 유효하다", () => {
  const original = presetScore("satb");
  const partId = sopranoId(original);

  const keyed = success(
    applyNotationCommand(original, {
      type: "SetKeySignature",
      parameters: {
        partId,
        measureNumber: "2",
        fifths: 2,
      },
    }),
  );
  const cleffed = success(
    applyNotationCommand(keyed.score, {
      type: "SetClef",
      parameters: {
        partId,
        measureNumber: "2",
        staff: 1,
        sign: "F",
        line: 4,
      },
    }),
  );
  const barred = success(
    applyNotationCommand(cleffed.score, {
      type: "SetBarline",
      parameters: {
        partId,
        measureNumber: "2",
        location: "right",
        barStyle: "light-heavy",
      },
    }),
  );

  const reparsed = sessionScore(serializeMusicXML(barred.score));
  assert.equal(validateScore(reparsed).length, 0);
});

test("역명령은 새로 만든 attributes 항목을 제거해 문서를 정확히 복원한다", () => {
  const score = presetScore("satb");
  const partId = sopranoId(score);
  const before = serializeMusicXML(score);

  const cleffed = success(
    applyNotationCommand(score, {
      type: "SetClef",
      parameters: { partId, measureNumber: "2", staff: 1, sign: "F", line: 4 },
    }),
  );
  assert.equal(
    cleffed.score.parts[0].measures[1].items.some(
      (item) => item.kind === "raw",
    ),
    true,
  );
  const restored = success(
    applyNotationCommand(cleffed.score, cleffed.inverse),
  );
  assert.equal(
    restored.score.parts[0].measures[1].items.some(
      (item) => item.kind === "raw",
    ),
    false,
  );
  assert.equal(serializeMusicXML(restored.score), before);
  assert.equal(validateScore(restored.score).length, 0);
});

test("조표 역명령은 새로 만든 attributes 항목을 제거한다", () => {
  const score = presetScore("satb");
  const partId = sopranoId(score);
  const before = serializeMusicXML(score);

  const keyed = success(
    applyNotationCommand(score, {
      type: "SetKeySignature",
      parameters: { partId, measureNumber: "3", fifths: -1 },
    }),
  );
  const restored = success(
    applyNotationCommand(keyed.score, keyed.inverse),
  );
  assert.equal(
    restored.score.parts[0].measures[2].items.some(
      (item) => item.kind === "raw",
    ),
    false,
  );
  assert.equal(serializeMusicXML(restored.score), before);
  assert.equal(validateScore(restored.score).length, 0);
});

test("박자표 역명령은 쉼표 길이와 attributes 항목을 함께 복원한다", () => {
  const score = presetScore("satb");
  const partId = sopranoId(score);
  const before = serializeMusicXML(score);

  const timed = success(
    applyNotationCommand(score, {
      type: "SetTimeSignature",
      parameters: { partId, measureNumber: "2", beats: 3, beatType: 4 },
    }),
  );
  const rest = timed.score.parts[0].measures[1].items.find(
    (item) => item.kind === "note",
  ) as Note;
  assert.equal(rest.duration, 72);

  const restored = success(
    applyNotationCommand(timed.score, timed.inverse),
  );
  assert.equal(
    restored.score.parts[0].measures[1].items.some(
      (item) => item.kind === "raw",
    ),
    false,
  );
  const restAfter = restored.score.parts[0].measures[1].items.find(
    (item) => item.kind === "note",
  ) as Note;
  assert.equal(restAfter.duration, 96);
  assert.equal(serializeMusicXML(restored.score), before);
  assert.equal(validateScore(restored.score).length, 0);
});
