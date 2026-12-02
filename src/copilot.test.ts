// app/src/copilot.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  DOMParser,
  XMLSerializer,
} from "@xmldom/xmldom";
import {
  applyPatch,
  buildCopilotContext,
  cancelPatch,
  createCopilotSession,
  listPatches,
  proposePatch,
  TOOL_SCHEMAS,
  type CopilotSession,
} from "./copilot.ts";
import { DocumentSession, type DocumentItemLocation } from "./document.ts";
import type { Selection } from "./selection.ts";

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
});

const goldenXml = readFileSync(
  new URL("../public/satb-bars31-57.musicxml", import.meta.url),
  "utf8",
);

function createDocument(): DocumentSession {
  return DocumentSession.fromXML(goldenXml);
}

function locations(session: DocumentSession): DocumentItemLocation[] {
  return [...session.index.itemsById.values()].sort(
    (left, right) =>
      left.partIndex - right.partIndex
      || left.measureIndex - right.measureIndex
      || left.itemIndex - right.itemIndex,
  );
}

function firstPitched(session: DocumentSession): DocumentItemLocation {
  const location = locations(session).find((candidate) => {
    const item = candidate.item;
    return item.kind === "note"
      && item.rest !== true
      && typeof item.step === "string"
      && typeof item.octave === "number";
  });
  assert.ok(location);
  return location;
}

function firstRest(session: DocumentSession): DocumentItemLocation {
  const location = locations(session).find(
    (candidate) =>
      candidate.item.kind === "note"
      && candidate.item.rest === true,
  );
  assert.ok(location);
  return location;
}

function createCopilot(
  permission: "read" | "propose" | "apply" = "apply",
): {
  document: DocumentSession;
  copilot: CopilotSession;
} {
  const document = createDocument();
  return {
    document,
    copilot: createCopilotSession(document, { permission }),
  };
}

function alternativeStep(step: string): string {
  const steps = ["C", "D", "E", "F", "G", "A", "B"];
  return steps.find((candidate) => candidate !== step) ?? "C";
}

function proposePitch(
  document: DocumentSession,
  copilot: CopilotSession,
): ReturnType<typeof proposePatch> {
  const location = firstPitched(document);
  return proposePatch(copilot, {
    tool: "setPitch",
    eventId: location.id,
    step: alternativeStep(location.item.step ?? "C"),
    octave: location.item.octave,
    ...(location.item.alter === undefined
      ? {}
      : { alter: location.item.alter }),
  });
}

test("tool schemas expose all six supported tools", () => {
  assert.deepEqual(Object.keys(TOOL_SCHEMAS).sort(), [
    "deleteEvent",
    "insertNote",
    "setAccidental",
    "setDuration",
    "setPitch",
    "transposeRange",
  ]);
  assert.deepEqual(
    TOOL_SCHEMAS.setPitch.properties.step.enum,
    ["A", "B", "C", "D", "E", "F", "G"],
  );
  assert.equal(TOOL_SCHEMAS.setDuration.properties.duration.minimum, 1);
  assert.equal(
    TOOL_SCHEMAS.transposeRange.properties.semitones.minimum,
    -12,
  );
  assert.equal(
    TOOL_SCHEMAS.transposeRange.properties.semitones.maximum,
    12,
  );
});

test("note-selection context contains exactly one compact row", () => {
  const document = createDocument();
  const location = firstPitched(document);
  const selection: Selection = {
    type: "note",
    target: location.id,
  };

  const context = buildCopilotContext(document, selection);

  assert.equal(context.scope.items.length, 1);
  assert.equal(context.scope.itemIds.length, 1);
  assert.equal(context.scope.items[0].id, location.id);
  assert.equal(context.scope.itemIds[0], location.id);
  assert.equal(context.scope.truncated, false);
  assert.equal("rawXml" in context.scope.items[0], false);

  const encoded = JSON.stringify(context);
  assert.equal(encoded.includes("<score-partwise"), false);
  assert.equal(encoded.includes("<note"), false);
  assert.equal(encoded.includes("rawXml"), false);
});

test("rest-selection context contains exactly the selected rest", () => {
  const document = createDocument();
  const location = firstRest(document);
  const selection: Selection = {
    type: "rest",
    target: location.id,
  };

  const context = buildCopilotContext(document, selection);

  assert.equal(context.scope.items.length, 1);
  assert.equal(context.scope.items[0].id, location.id);
  assert.equal(context.scope.items[0].rest, true);
});

test("measure-selection context contains only items from that measure", () => {
  const document = createDocument();
  const selected = firstPitched(document);
  const selection: Selection = {
    type: "measure",
    partId: selected.idParts.partId,
    measureNumber: selected.idParts.measureNumber,
  };

  const context = buildCopilotContext(document, selection);

  assert.ok(context.scope.items.length > 0);
  for (const id of context.scope.itemIds) {
    const location = document.findItem(id);
    assert.ok(location);
    assert.equal(location.idParts.partId, selection.partId);
    assert.equal(
      location.idParts.measureNumber,
      selection.measureNumber,
    );
  }
});

test("null-selection context has an empty scope", () => {
  const document = createDocument();
  const context = buildCopilotContext(document, null);

  assert.deepEqual(context.scope.itemIds, []);
  assert.deepEqual(context.scope.items, []);
  assert.equal(context.scope.selection, null);
  assert.equal(context.scope.truncated, false);
  assert.equal(context.scope.measureCounts, undefined);
  assert.equal(context.knownViolations.length, 2);
});

test("score context preserves part order and measure counts", () => {
  const document = createDocument();
  const context = buildCopilotContext(document, null);

  assert.deepEqual(
    context.score.parts.map((part) => part.id),
    document.score.parts.map((part) => part.id),
  );
  assert.deepEqual(
    context.score.parts.map((part) => part.measureCount),
    document.score.parts.map((part) => part.measures.length),
  );
});

test("part-selection context obeys the 200-row cap", () => {
  const document = createDocument();
  const part = document.score.parts[0];
  assert.ok(part);

  const context = buildCopilotContext(document, {
    type: "part",
    partId: part.id,
  });

  const expectedCount = locations(document).filter(
    (location) => location.idParts.partId === part.id,
  ).length;

  assert.equal(context.scope.items.length, Math.min(expectedCount, 200));
  assert.equal(
    context.scope.truncated,
    expectedCount > 200,
  );

  if (expectedCount > 200) {
    assert.ok(context.scope.measureCounts);
    assert.equal(
      context.scope.measureCounts.reduce(
        (total, entry) => total + entry.count,
        0,
      ),
      expectedCount,
    );
  } else {
    assert.equal(context.scope.measureCounts, undefined);
  }
});

test("propose setPitch previews the change without touching live state", () => {
  const { document, copilot } = createCopilot("apply");
  const beforeXml = document.serialize();
  const beforeRevision = document.revision;
  const location = firstPitched(document);
  const nextStep = alternativeStep(location.item.step ?? "C");

  const result = proposePatch(copilot, {
    tool: "setPitch",
    eventId: location.id,
    step: nextStep,
    octave: location.item.octave,
    ...(location.item.alter === undefined
      ? {}
      : { alter: location.item.alter }),
  });

  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }

  assert.match(result.patch.summary, new RegExp(nextStep));
  assert.match(result.patch.summary, /->/);
  assert.equal(result.patch.tool, "setPitch");
  assert.equal(result.patch.changeCount, 1);
  assert.equal(result.patch.beforeRevision, beforeRevision);
  assert.ok(result.patch.afterRevision > result.patch.beforeRevision);
  assert.notEqual(result.patch.resultXml, beforeXml);

  assert.equal(document.revision, beforeRevision);
  assert.equal(document.serialize(), beforeXml);
  assert.equal(document.canUndo, false);
  assert.equal(document.canRedo, false);
  assert.deepEqual(listPatches(copilot), [result.patch]);
});

test("approved apply changes the live document and consumes the patch", () => {
  const { document, copilot } = createCopilot("apply");
  const beforeXml = document.serialize();
  const beforeRevision = document.revision;
  const proposed = proposePitch(document, copilot);

  assert.equal(proposed.ok, true);
  if (!proposed.ok) {
    return;
  }

  const applied = applyPatch(copilot, proposed.patch.id, {
    approved: true,
  });

  assert.equal(applied.ok, true);
  if (!applied.ok) {
    return;
  }

  assert.ok(applied.revision > beforeRevision);
  assert.equal(applied.revision, document.revision);
  assert.notEqual(document.serialize(), beforeXml);
  assert.equal(document.canUndo, true);
  assert.deepEqual(listPatches(copilot), []);
});

test("approved transaction is recoverable with one undo", () => {
  const { document, copilot } = createCopilot("apply");
  const beforeXml = document.serialize();
  const proposed = proposePitch(document, copilot);

  assert.equal(proposed.ok, true);
  if (!proposed.ok) {
    return;
  }

  const applied = applyPatch(copilot, proposed.patch.id, {
    approved: true,
  });
  assert.equal(applied.ok, true);

  const undone = document.undo();
  assert.equal(undone.ok, true);
  assert.equal(document.serialize(), beforeXml);
});

test("apply with approved false is rejected and leaves patch pending", () => {
  const { document, copilot } = createCopilot("apply");
  const beforeXml = document.serialize();
  const beforeRevision = document.revision;
  const proposed = proposePitch(document, copilot);

  assert.equal(proposed.ok, true);
  if (!proposed.ok) {
    return;
  }

  const applied = applyPatch(copilot, proposed.patch.id, {
    approved: false,
  });

  assert.equal(applied.ok, false);
  if (applied.ok) {
    return;
  }

  assert.equal(applied.error.code, "APPROVAL_REQUIRED");
  assert.equal(document.serialize(), beforeXml);
  assert.equal(document.revision, beforeRevision);
  assert.deepEqual(listPatches(copilot), [proposed.patch]);
});

test("propose-permission session cannot apply a pending patch", () => {
  const { document, copilot } = createCopilot("propose");
  const beforeXml = document.serialize();
  const beforeRevision = document.revision;
  const proposed = proposePitch(document, copilot);

  assert.equal(proposed.ok, true);
  if (!proposed.ok) {
    return;
  }

  const applied = applyPatch(copilot, proposed.patch.id, {
    approved: true,
  });

  assert.equal(applied.ok, false);
  if (applied.ok) {
    return;
  }

  assert.equal(applied.error.code, "PERMISSION_DENIED");
  assert.equal(document.serialize(), beforeXml);
  assert.equal(document.revision, beforeRevision);
  assert.deepEqual(listPatches(copilot), [proposed.patch]);
});

test("cancel removes a pending patch without changing the document", () => {
  const { document, copilot } = createCopilot("apply");
  const beforeXml = document.serialize();
  const beforeRevision = document.revision;
  const proposed = proposePitch(document, copilot);

  assert.equal(proposed.ok, true);
  if (!proposed.ok) {
    return;
  }

  assert.equal(cancelPatch(copilot, proposed.patch.id), true);
  assert.equal(cancelPatch(copilot, proposed.patch.id), false);
  assert.deepEqual(listPatches(copilot), []);
  assert.equal(document.serialize(), beforeXml);
  assert.equal(document.revision, beforeRevision);
});

test("unknown tools are structural errors", () => {
  const { document, copilot } = createCopilot("propose");
  const beforeXml = document.serialize();

  const result = proposePatch(copilot, {
    tool: "rewriteXml",
    xml: "<score-partwise/>",
  });

  assert.equal(result.ok, false);
  if (result.ok) {
    return;
  }

  assert.equal(result.error.code, "UNKNOWN_TOOL");
  assert.equal(document.serialize(), beforeXml);
  assert.deepEqual(listPatches(copilot), []);
});

test("setPitch rejects an invalid step", () => {
  const { document, copilot } = createCopilot("propose");
  const location = firstPitched(document);
  const beforeXml = document.serialize();

  const result = proposePatch(copilot, {
    tool: "setPitch",
    eventId: location.id,
    step: "H",
    octave: location.item.octave,
  });

  assert.equal(result.ok, false);
  if (result.ok) {
    return;
  }

  assert.equal(result.error.code, "INVALID_VALUE");
  assert.match(result.error.message, /step/);
  assert.equal(document.serialize(), beforeXml);
});

test("missing required fields are structural errors", () => {
  const { copilot } = createCopilot("propose");

  const result = proposePatch(copilot, {
    tool: "setPitch",
    step: "C",
    octave: 4,
  });

  assert.equal(result.ok, false);
  if (result.ok) {
    return;
  }
  assert.equal(result.error.code, "MISSING_FIELD");
  assert.match(result.error.message, /eventId/);
});

test("setDuration proposal introducing a new violation is rejected", () => {
  const { document, copilot } = createCopilot("propose");
  const location = firstPitched(document);
  const duration = location.item.duration;
  assert.equal(typeof duration, "number");

  const beforeXml = document.serialize();
  const beforeRevision = document.revision;
  const result = proposePatch(copilot, {
    tool: "setDuration",
    eventId: location.id,
    duration: duration! + 1,
  });

  assert.equal(result.ok, false);
  if (result.ok) {
    return;
  }

  assert.ok(
    result.error.code === "VALIDATION_FAILED"
      || result.error.code === "PREVIEW_FAILED",
  );
  if (result.error.code === "VALIDATION_FAILED") {
    assert.ok(result.error.violations);
    assert.ok(result.error.violations.length > 0);
  }

  assert.equal(document.serialize(), beforeXml);
  assert.equal(document.revision, beforeRevision);
  assert.deepEqual(listPatches(copilot), []);
});

test("deleteEvent produces a preview without touching live state", () => {
  const { document, copilot } = createCopilot("propose");
  const location = firstPitched(document);
  const beforeXml = document.serialize();
  const beforeRevision = document.revision;

  const result = proposePatch(copilot, {
    tool: "deleteEvent",
    eventId: location.id,
    fillWithRest: true,
  });

  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }

  assert.equal(result.patch.tool, "deleteEvent");
  assert.match(result.patch.summary, /delete/);
  assert.equal(result.patch.changeCount, 1);
  assert.equal(document.serialize(), beforeXml);
  assert.equal(document.revision, beforeRevision);
  assert.equal(listPatches(copilot).length, 1);
});

test("transposeRange produces a preview without touching live state", () => {
  const { document, copilot } = createCopilot("propose");
  const location = firstPitched(document);
  const beforeXml = document.serialize();
  const beforeRevision = document.revision;

  const result = proposePatch(copilot, {
    tool: "transposeRange",
    partId: location.idParts.partId,
    startMeasureNumber: location.idParts.measureNumber,
    endMeasureNumber: location.idParts.measureNumber,
    staff: location.idParts.staff,
    voice: location.idParts.voice,
    semitones: 1,
  });

  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }

  assert.equal(result.patch.tool, "transposeRange");
  assert.match(result.patch.summary, /transpose \+1/);
  assert.equal(document.serialize(), beforeXml);
  assert.equal(document.revision, beforeRevision);
});

test("double apply rejects the already-consumed patch id", () => {
  const { document, copilot } = createCopilot("apply");
  const proposed = proposePitch(document, copilot);

  assert.equal(proposed.ok, true);
  if (!proposed.ok) {
    return;
  }

  const first = applyPatch(copilot, proposed.patch.id, {
    approved: true,
  });
  assert.equal(first.ok, true);

  const xmlAfterFirst = document.serialize();
  const revisionAfterFirst = document.revision;
  const second = applyPatch(copilot, proposed.patch.id, {
    approved: true,
  });

  assert.equal(second.ok, false);
  if (second.ok) {
    return;
  }

  assert.equal(second.error.code, "PATCH_NOT_FOUND");
  assert.equal(document.serialize(), xmlAfterFirst);
  assert.equal(document.revision, revisionAfterFirst);
});

test("read permission cannot propose a patch", () => {
  const { document, copilot } = createCopilot("read");
  const location = firstPitched(document);
  const beforeXml = document.serialize();
  const beforeRevision = document.revision;

  const result = proposePatch(copilot, {
    tool: "setPitch",
    eventId: location.id,
    step: alternativeStep(location.item.step ?? "C"),
    octave: location.item.octave,
  });

  assert.equal(result.ok, false);
  if (result.ok) {
    return;
  }

  assert.equal(result.error.code, "PERMISSION_DENIED");
  assert.equal(document.serialize(), beforeXml);
  assert.equal(document.revision, beforeRevision);
  assert.deepEqual(listPatches(copilot), []);
});

test("insertNote replaces a rest with one command in the preview", () => {
  const { document, copilot } = createCopilot("propose");
  const location = firstRest(document);
  const duration = location.item.duration;
  assert.equal(typeof duration, "number");
  const beforeXml = document.serialize();

  const result = proposePatch(copilot, {
    tool: "insertNote",
    target: {
      type: "event",
      eventId: location.id,
    },
    note: {
      step: "C",
      octave: 4,
      duration,
    },
  });

  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }

  assert.equal(result.patch.changeCount, 1);
  assert.match(result.patch.summary, /rest -> C4/);
  assert.equal(document.serialize(), beforeXml);
});

test("pitched replacement rejects a different duration", () => {
  const { document, copilot } = createCopilot("propose");
  const location = firstPitched(document);
  const duration = location.item.duration;
  assert.equal(typeof duration, "number");
  const beforeXml = document.serialize();

  const result = proposePatch(copilot, {
    tool: "insertNote",
    target: {
      type: "event",
      eventId: location.id,
    },
    note: {
      step: alternativeStep(location.item.step ?? "C"),
      octave: location.item.octave,
      duration: duration! + 1,
    },
  });

  assert.equal(result.ok, false);
  if (result.ok) {
    return;
  }

  assert.equal(result.error.code, "DURATION_MISMATCH");
  assert.equal(document.serialize(), beforeXml);
  assert.deepEqual(listPatches(copilot), []);
});

test("unknown event targets are rejected", () => {
  const { document, copilot } = createCopilot("propose");
  const beforeXml = document.serialize();

  const result = proposePatch(copilot, {
    tool: "deleteEvent",
    eventId: "P404:1:s1:v1:o0:0",
    fillWithRest: true,
  });

  assert.equal(result.ok, false);
  if (result.ok) {
    return;
  }

  assert.equal(result.error.code, "TARGET_NOT_FOUND");
  assert.equal(document.serialize(), beforeXml);
});

test("pending patches preserve proposal order", () => {
  const { document, copilot } = createCopilot("propose");
  const pitched = locations(document).filter(
    (location) =>
      location.item.kind === "note"
      && location.item.rest !== true
      && typeof location.item.step === "string"
      && typeof location.item.octave === "number",
  );
  assert.ok(pitched.length >= 2);

  const first = proposePatch(copilot, {
    tool: "setPitch",
    eventId: pitched[0].id,
    step: alternativeStep(pitched[0].item.step ?? "C"),
    octave: pitched[0].item.octave,
  });
  const second = proposePatch(copilot, {
    tool: "setPitch",
    eventId: pitched[1].id,
    step: alternativeStep(pitched[1].item.step ?? "C"),
    octave: pitched[1].item.octave,
  });

  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  if (!first.ok || !second.ok) {
    return;
  }

  assert.deepEqual(
    listPatches(copilot).map((patch) => patch.id),
    [first.patch.id, second.patch.id],
  );
});

test("pending patch cap rejects the twenty-first proposal", () => {
  const { document, copilot } = createCopilot("propose");
  const location = firstPitched(document);

  for (let index = 0; index < 20; index += 1) {
    const result = proposePatch(copilot, {
      tool: "setPitch",
      eventId: location.id,
      step: alternativeStep(location.item.step ?? "C"),
      octave: location.item.octave,
    });
    assert.equal(result.ok, true);
  }

  const overflow = proposePatch(copilot, {
    tool: "setPitch",
    eventId: location.id,
    step: alternativeStep(location.item.step ?? "C"),
    octave: location.item.octave,
  });

  assert.equal(overflow.ok, false);
  if (overflow.ok) {
    return;
  }

  assert.equal(overflow.error.code, "PENDING_LIMIT");
  assert.equal(listPatches(copilot).length, 20);
});

test("D33: propose and apply still work after the live document moved past revision 0", () => {
  const { document, copilot } = createCopilot("apply");

  // Move the live document to revision 1 by proposing + applying one patch.
  const first = proposePitch(document, copilot);
  assert.equal(first.ok, true);
  if (!first.ok) {
    return;
  }
  const firstApplied = applyPatch(copilot, first.patch.id, {
    approved: true,
  });
  assert.equal(firstApplied.ok, true);
  assert.ok(document.revision > 0);

  // A second proposal is built at the new revision, but its preview runs
  // on a fresh clone at revision 0 — this failed before the D33 re-base
  // ("Expected revision 1, but current revision is 0").
  const second = proposePitch(document, copilot);
  assert.equal(second.ok, true);
  if (!second.ok) {
    return;
  }
  const secondApplied = applyPatch(copilot, second.patch.id, {
    approved: true,
  });
  assert.equal(secondApplied.ok, true);
  assert.equal(secondApplied.revision, document.revision);
});

test("D33: a patch proposed before an unrelated edit still applies after it", () => {
  const { document, copilot } = createCopilot("apply");
  const proposed = proposePitch(document, copilot);
  assert.equal(proposed.ok, true);
  if (!proposed.ok) {
    return;
  }

  // Unrelated edit elsewhere: change the second pitched note, which moves
  // the live revision past the revision the patch was built at.
  const pitched = [...document.index.itemsById.values()].filter(
    (location) => (
      location.item.kind === "note"
      && location.item.rest !== true
      && typeof location.item.step === "string"
    ),
  );
  const other = pitched[1];
  assert.ok(other);
  const intervening = proposePatch(copilot, {
    tool: "setPitch",
    eventId: other.id,
    step: alternativeStep(other.item.step ?? "C"),
    octave: other.item.octave,
  });
  assert.equal(intervening.ok, true);
  if (!intervening.ok) {
    return;
  }
  const interveningApplied = applyPatch(copilot, intervening.patch.id, {
    approved: true,
  });
  assert.equal(interveningApplied.ok, true);
  assert.ok(document.revision > proposed.patch.beforeRevision);

  // The first patch must still apply: its event preconditions still hold.
  const applied = applyPatch(copilot, proposed.patch.id, {
    approved: true,
  });
  assert.equal(applied.ok, true);
  if (!applied.ok) {
    return;
  }
  assert.equal(applied.revision, document.revision);
});
