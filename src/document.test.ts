import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  DOMImplementation,
  DOMParser,
  XMLSerializer,
} from "@xmldom/xmldom";
import {
  listEventIds,
  type EditorCommandEnvelope,
  type PublicCommand,
  type SetPitchCommand,
} from "./commands.ts";
import {
  buildDocumentIndex,
  DocumentSession,
} from "./document.ts";
import {
  parseMusicXML,
  type Note,
} from "./musicxml.ts";
import { selectNote } from "./selection.ts";

Object.assign(globalThis, {
  DOMImplementation,
  DOMParser,
  XMLSerializer,
});

const goldenXml = readFileSync(
  new URL("../public/satb-bars31-57.musicxml", import.meta.url),
  "utf8",
);
const presentXml = readFileSync(
  new URL("../public/present-b1-2.musicxml", import.meta.url),
  "utf8",
);

test(
  "buildDocumentIndex indexes the full golden sample in under 5000ms",
  () => {
    const score = parseMusicXML(goldenXml);
    const startedAt = performance.now();
    const index = buildDocumentIndex(score);
    const elapsed = performance.now() - startedAt;

    assert.equal(index.itemIds.length, 360);
    // Shared-CPU CI is load-sensitive (4,371ms observed under a parallel
    // full-suite run); this still catches gross regressions.
    assert.ok(
      elapsed < 5000,
      `buildDocumentIndex took ${elapsed.toFixed(1)}ms`,
    );
  },
);

test(
  "the golden index contains every item and backup",
  () => {
    const index = buildDocumentIndex(
      parseMusicXML(goldenXml),
    );

    assert.equal(index.itemIds.length, 360);
    assert.equal(index.itemsById.size, 360);
    assert.equal(index.backupIds.length, 2);
    assert.equal(index.backupsById.size, 2);
  },
);

test(
  "golden index endpoint ids match command event enumeration",
  () => {
    const score = parseMusicXML(goldenXml);
    const commandIds = listEventIds(score);
    const index = buildDocumentIndex(score);

    assert.equal(commandIds.length, 360);
    assert.equal(index.itemIds[0], commandIds[0]);
    assert.equal(
      index.itemIds[index.itemIds.length - 1],
      commandIds[commandIds.length - 1],
    );

    const first = index.itemsById.get(commandIds[0]);
    const last = index.itemsById.get(
      commandIds[commandIds.length - 1],
    );

    assert.ok(first);
    assert.ok(last);
    assert.deepEqual(
      [
        first.partIndex,
        first.measureIndex,
        first.itemIndex,
      ],
      firstScoreNoteSlot(score),
    );
    assert.deepEqual(
      [
        last.partIndex,
        last.measureIndex,
        last.itemIndex,
      ],
      lastScoreNoteSlot(score),
    );
  },
);

test(
  "present-b1-2 index ids match command event enumeration",
  () => {
    const score = parseMusicXML(presentXml);
    const commandIds = listEventIds(score);
    const index = buildDocumentIndex(score);

    assert.equal(index.itemIds.length, 30);
    assert.equal(index.itemsById.size, 30);
    assert.deepEqual(index.itemIds, commandIds);
  },
);

test(
  "DocumentSession SetPitch apply and undo restore the golden score in under 5000ms",
  () => {
    const session = DocumentSession.fromXML(goldenXml);
    const original = session.serialize();
    const target = findPitchedNote(session);
    const originalPitch = {
      step: target.item.step as string,
      alter: target.item.alter,
      octave: target.item.octave as number,
    };
    const steps = ["C", "D", "E", "F", "G", "A", "B"];
    const nextStep = steps[(steps.indexOf(originalPitch.step) + 1) % steps.length];
    const command: SetPitchCommand = {
      type: "SetPitch",
      target: { type: "event", eventId: target.id },
      parameters: {
        step: nextStep,
        octave:
          nextStep === "C" && originalPitch.step === "B"
            ? originalPitch.octave + 1
            : originalPitch.octave,
        alter: originalPitch.alter,
      },
      preconditions: {
        eventExists: true,
        expectedPitch: originalPitch,
      },
      metadata: { source: "user", label: "Document performance SetPitch" },
    };
    const envelope: EditorCommandEnvelope<PublicCommand> = {
      id: "document-performance-set-pitch",
      baseRevision: session.revision,
      command,
      selection: selectNote(target.id, target.item),
    };

    const startedAt = performance.now();
    const applied = session.applyCommand(envelope);

    if (!applied.ok) {
      assert.fail(applied.error.message);
    }

    const undone = session.undo();
    const elapsed = performance.now() - startedAt;

    if (!undone.ok) {
      assert.fail(undone.error.message);
    }
    assert.equal(session.serialize(), original);
    // Shared-CPU CI is load-sensitive (4,371ms observed under a parallel
    // full-suite run); this still catches gross regressions.
    assert.ok(
      elapsed < 5000,
      `SetPitch apply plus undo took ${elapsed.toFixed(1)}ms`,
    );
  },
);

function findPitchedNote(
  session: DocumentSession,
): NonNullable<ReturnType<DocumentSession["findItem"]>> {
  for (const id of session.listItemIds()) {
    const location = session.findItem(id);

    if (
      location !== undefined &&
      !location.item.rest &&
      !location.item.chord &&
      !location.item.grace &&
      location.item.step !== undefined &&
      location.item.octave !== undefined &&
      (location.item.ties?.length ?? 0) === 0
    ) {
      return location;
    }
  }

  throw new Error("Golden sample does not contain a pitched note.");
}

function firstScoreNoteSlot(
  score: ReturnType<typeof parseMusicXML>,
): [number, number, number] {
  for (
    let partIndex = 0;
    partIndex < score.parts.length;
    partIndex += 1
  ) {
    const part = score.parts[partIndex];

    for (
      let measureIndex = 0;
      measureIndex < part.measures.length;
      measureIndex += 1
    ) {
      const measure = part.measures[measureIndex];

      for (
        let itemIndex = 0;
        itemIndex < measure.items.length;
        itemIndex += 1
      ) {
        const item = measure.items[itemIndex];

        if (item.kind !== "backup" && item.kind !== "raw") {
          return [partIndex, measureIndex, itemIndex];
        }
      }
    }
  }

  throw new Error("Score does not contain a note.");
}

function lastScoreNoteSlot(
  score: ReturnType<typeof parseMusicXML>,
): [number, number, number] {
  for (
    let partIndex = score.parts.length - 1;
    partIndex >= 0;
    partIndex -= 1
  ) {
    const part = score.parts[partIndex];

    for (
      let measureIndex = part.measures.length - 1;
      measureIndex >= 0;
      measureIndex -= 1
    ) {
      const measure = part.measures[measureIndex];

      for (
        let itemIndex = measure.items.length - 1;
        itemIndex >= 0;
        itemIndex -= 1
      ) {
        const item = measure.items[itemIndex];

        if (item.kind !== "backup" && item.kind !== "raw") {
          return [partIndex, measureIndex, itemIndex];
        }
      }
    }
  }

  throw new Error("Score does not contain a note.");
}
