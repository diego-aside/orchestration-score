import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  DOMParser,
  XMLSerializer,
} from "@xmldom/xmldom";

import {
  createAgentSession,
  handle,
  setPermission,
} from "./agent.ts";
import type {
  AgentRequest,
  AgentResponse,
} from "./agent.ts";
import type {
  PublicCommandEnvelope,
  Transaction,
} from "./commands.ts";
import { DocumentSession } from "./document.ts";
import type { Note } from "./musicxml.ts";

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

function request(
  id: string,
  method: string,
  params?: unknown,
): AgentRequest {
  return params === undefined
    ? { id, method }
    : { id, method, params };
}

function expectSuccess<T>(response: AgentResponse): T {
  assert.equal(
    response.ok,
    true,
    response.ok ? undefined : response.error?.message,
  );
  return response.result as T;
}

function expectError(
  response: AgentResponse,
  code: string,
): void {
  assert.equal(response.ok, false);
  assert.equal(response.error?.code, code);
  assert.equal(typeof response.error?.message, "string");
  assert.notEqual(response.error?.message.length, 0);
}

function firstPitchedEvent(
  document: DocumentSession,
): {
  id: string;
  note: Note;
} {
  for (const id of document.listItemIds()) {
    const location = document.findItem(id);
    const item = location?.item;

    if (
      item?.kind === "note" &&
      !item.rest &&
      item.step !== undefined &&
      item.octave !== undefined
    ) {
      return {
        id,
        note: item,
      };
    }
  }

  throw new Error("Golden score has no pitched event.");
}

function pitchedEvents(
  document: DocumentSession,
  count: number,
): Array<{
  id: string;
  note: Note;
}> {
  const events: Array<{
    id: string;
    note: Note;
  }> = [];

  for (const id of document.listItemIds()) {
    const location = document.findItem(id);
    const item = location?.item;

    if (
      item?.kind === "note" &&
      !item.rest &&
      item.step !== undefined &&
      item.octave !== undefined
    ) {
      events.push({
        id,
        note: item,
      });

      if (events.length === count) {
        return events;
      }
    }
  }

  throw new Error(`Golden score has fewer than ${count} pitched events.`);
}

function alternateStep(step: string): string {
  return step === "C" ? "D" : "C";
}

function setPitchEnvelope(
  id: string,
  baseRevision: number,
  eventId: string,
  note: Note,
  step = alternateStep(note.step ?? "C"),
): PublicCommandEnvelope {
  return {
    id,
    baseRevision,
    command: {
      type: "SetPitch",
      target: {
        type: "event",
        eventId,
      },
      parameters: {
        step,
        octave: note.octave ?? 4,
        ...(note.alter === undefined
          ? {}
          : { alter: note.alter }),
      },
      preconditions: {},
      metadata: {
        source: "copilot",
      },
    },
  };
}

function pitchFor(
  document: DocumentSession,
  id: string,
): {
  step: string | undefined;
  octave: number | undefined;
  alter: number | undefined;
} {
  const item = document.findItem(id)?.item;
  assert.equal(item?.kind, "note");

  const note = item as Note;
  return {
    step: note.step,
    octave: note.octave,
    alter: note.alter,
  };
}

function countPitchedNotes(document: DocumentSession): number {
  let count = 0;

  for (const part of document.score.parts) {
    for (const measure of part.measures) {
      for (const item of measure.items) {
        if (item.kind === "note" && !item.rest) {
          count += 1;
        }
      }
    }
  }

  return count;
}

test("ping returns the protocol version and revision", () => {
  const session = createAgentSession(createDocument());
  const result = expectSuccess<{
    version: string;
    revision: number;
  }>(handle(session, request("ping-1", "ping", {})));

  assert.deepEqual(result, {
    version: "e9-r1",
    revision: 0,
  });
});

test("score.info describes the real golden score", () => {
  const session = createAgentSession(createDocument());
  const result = expectSuccess<{
    parts: Array<{
      id: string;
      name: string;
      measureCount: number;
      measureNumbers: string[];
    }>;
    revision: number;
    canUndo: boolean;
    knownViolationCount: number;
  }>(handle(session, request("info-1", "score.info")));

  assert.deepEqual(
    result.parts.map((part) => part.id),
    ["P3", "P1", "P2"],
  );
  assert.deepEqual(
    result.parts.map((part) => part.name),
    ["SOLO", "Soprano/Alto", "Tenor/Bass"],
  );

  for (const part of result.parts) {
    assert.equal(part.measureCount, 27);
    assert.deepEqual(
      part.measureNumbers,
      Array.from(
        { length: 27 },
        (_, index) => String(index + 31),
      ),
    );
  }

  assert.equal(result.revision, 0);
  assert.equal(result.canUndo, false);
  assert.equal(result.knownViolationCount, 2);
});

test("score.xml returns MusicXML which re-parses to 310 pitched notes", () => {
  const session = createAgentSession(createDocument());
  const result = expectSuccess<{ xml: string }>(
    handle(session, request("xml-1", "score.xml")),
  );

  assert.equal(typeof result.xml, "string");
  assert.equal(
    countPitchedNotes(DocumentSession.fromXML(result.xml)),
    310,
  );
});

test("score.validate returns the two golden validation failures", () => {
  const document = createDocument();
  const expected = document.validate().map((violation) => ({
    code: violation.code,
    message: violation.message,
  }));
  const session = createAgentSession(document);
  const result = expectSuccess<{
    valid: boolean;
    violations: Array<{
      code: string;
      message: string;
    }>;
  }>(handle(session, request("validate-1", "score.validate")));

  assert.equal(result.valid, false);
  assert.equal(result.violations.length, 2);
  assert.deepEqual(
    result.violations.map((violation) => ({
      code: violation.code,
      message: violation.message,
    })),
    expected,
  );
  assert.deepEqual(
    result.violations.map((violation) => violation.code),
    [
      "voice-duration-mismatch",
      "voice-duration-mismatch",
    ],
  );
  assert.match(
    result.violations.map((violation) => violation.message).join("\n"),
    /24/,
  );
  assert.match(
    result.violations.map((violation) => violation.message).join("\n"),
    /72/,
  );
});

test("unknown methods fail and are audited once", () => {
  const session = createAgentSession(createDocument());
  const response = handle(
    session,
    request("unknown-1", "score.noSuchMethod"),
  );

  expectError(response, "UNKNOWN_METHOD");
  assert.equal(session.audit.length, 1);
  assert.equal(session.audit[0].requestId, "unknown-1");
  assert.equal(session.audit[0].method, "score.noSuchMethod");
  assert.equal(session.audit[0].errorCode, "UNKNOWN_METHOD");
});

test("read permission denies commands.apply without changing the score", () => {
  const document = createDocument();
  const event = firstPitchedEvent(document);
  const envelope = setPitchEnvelope(
    "denied-command",
    0,
    event.id,
    event.note,
  );
  const session = createAgentSession(document);
  const beforeXml = document.serialize();

  const response = handle(
    session,
    request("denied-1", "commands.apply", {
      envelope,
    }),
  );

  expectError(response, "PERMISSION_DENIED");
  assert.equal(document.revision, 0);
  assert.equal(document.serialize(), beforeXml);
});

test("propose permission permits patch proposals but denies direct apply", () => {
  const document = createDocument();
  const event = firstPitchedEvent(document);
  const session = createAgentSession(document, {
    permission: "propose",
  });

  const proposed = handle(
    session,
    request("propose-1", "patch.propose", {
      toolCall: {
        tool: "setPitch",
        eventId: event.id,
        step: alternateStep(event.note.step ?? "C"),
        octave: event.note.octave,
      },
    }),
  );
  assert.equal(proposed.ok, true);

  const beforeXml = document.serialize();
  const denied = handle(
    session,
    request("propose-2", "commands.apply", {
      envelope: setPitchEnvelope(
        "propose-direct",
        0,
        event.id,
        event.note,
      ),
    }),
  );

  expectError(denied, "PERMISSION_DENIED");
  assert.equal(document.revision, 0);
  assert.equal(document.serialize(), beforeXml);
});

test("commands.apply changes pitch and commands.undo restores it", () => {
  const document = createDocument();
  const event = firstPitchedEvent(document);
  const originalPitch = pitchFor(document, event.id);
  const newStep = alternateStep(event.note.step ?? "C");
  const session = createAgentSession(document, {
    permission: "apply",
  });

  const applied = expectSuccess<{
    revision: number;
    appliedId: string;
  }>(
    handle(
      session,
      request("apply-1", "commands.apply", {
        envelope: setPitchEnvelope(
          "pitch-change",
          0,
          event.id,
          event.note,
          newStep,
        ),
      }),
    ),
  );

  assert.equal(applied.revision, 1);
  assert.equal(applied.appliedId, "pitch-change");
  assert.equal(pitchFor(document, event.id).step, newStep);

  const undone = expectSuccess<{
    revision: number;
    canRedo: boolean;
  }>(handle(session, request("undo-1", "commands.undo")));

  // Revision is monotonic (apply 0 -> 1, undo 1 -> 2); content is restored.
  assert.equal(undone.revision, 2);
  assert.equal(undone.canRedo, true);
  assert.deepEqual(pitchFor(document, event.id), originalPitch);
});

test("expectedRevision rejects stale commands and accepts current ones", () => {
  const document = createDocument();
  const event = firstPitchedEvent(document);
  const session = createAgentSession(document, {
    permission: "apply",
  });
  const envelope = setPitchEnvelope(
    "guarded-command",
    0,
    event.id,
    event.note,
  );
  const beforeXml = document.serialize();

  const stale = handle(
    session,
    request("stale-1", "commands.apply", {
      envelope,
      expectedRevision: 7,
    }),
  );

  expectError(stale, "STALE_REVISION");
  assert.equal(document.revision, 0);
  assert.equal(document.serialize(), beforeXml);

  const applied = handle(
    session,
    request("stale-2", "commands.apply", {
      envelope,
      expectedRevision: 0,
    }),
  );

  assert.equal(applied.ok, true);
  assert.equal(document.revision, 1);
  assert.notEqual(document.serialize(), beforeXml);
});

test("commands.applyTransaction applies two commands as one history step", () => {
  const document = createDocument();
  const [first, second] = pitchedEvents(document, 2);
  const firstPitch = pitchFor(document, first.id);
  const secondPitch = pitchFor(document, second.id);
  const session = createAgentSession(document, {
    permission: "apply",
  });
  const transaction: Transaction = {
    id: "two-pitches",
    baseRevision: 0,
    commands: [
      setPitchEnvelope(
        "pitch-1",
        0,
        first.id,
        first.note,
      ),
      setPitchEnvelope(
        "pitch-2",
        0,
        second.id,
        second.note,
      ),
    ],
  };

  const applied = expectSuccess<{
    revision: number;
    appliedIds: string[];
  }>(
    handle(
      session,
      request("transaction-1", "commands.applyTransaction", {
        transaction,
        expectedRevision: 0,
      }),
    ),
  );

  // Revision advances once per command inside the transaction
  // (applyTransaction applies the envelopes sequentially), but the
  // transaction is still ONE history entry: a single undo restores both.
  assert.equal(applied.revision, 2);
  assert.deepEqual(applied.appliedIds, ["pitch-1", "pitch-2"]);

  const undone = handle(
    session,
    request("transaction-undo", "commands.undo"),
  );
  assert.equal(undone.ok, true);
  // Apply 0 -> 2, undo applies the two inverse commands 2 -> 4.
  assert.equal(document.revision, 4);
  assert.deepEqual(pitchFor(document, first.id), firstPitch);
  assert.deepEqual(pitchFor(document, second.id), secondPitch);
});

test("undo and redo report empty histories and redo restores state", () => {
  const fresh = createAgentSession(createDocument(), {
    permission: "apply",
  });

  expectError(
    handle(fresh, request("empty-undo", "commands.undo")),
    "NOTHING_TO_UNDO",
  );
  expectError(
    handle(fresh, request("empty-redo", "commands.redo")),
    "NOTHING_TO_REDO",
  );

  const document = createDocument();
  const event = firstPitchedEvent(document);
  const newStep = alternateStep(event.note.step ?? "C");
  const session = createAgentSession(document, {
    permission: "apply",
  });

  assert.equal(
    handle(
      session,
      request("redo-apply", "commands.apply", {
        envelope: setPitchEnvelope(
          "redo-command",
          0,
          event.id,
          event.note,
          newStep,
        ),
      }),
    ).ok,
    true,
  );
  assert.equal(
    handle(session, request("redo-undo", "commands.undo")).ok,
    true,
  );

  const redone = expectSuccess<{
    revision: number;
    canUndo: boolean;
    canRedo: boolean;
  }>(handle(session, request("redo-redo", "commands.redo")));

  // Revision is monotonic: apply 0 -> 1, undo 1 -> 2, redo 2 -> 3.
  assert.equal(redone.revision, 3);
  assert.equal(redone.canUndo, true);
  assert.equal(redone.canRedo, false);
  assert.equal(pitchFor(document, event.id).step, newStep);
});

test("internal RestoreEvent and empty envelope ids are rejected", () => {
  const document = createDocument();
  const event = firstPitchedEvent(document);
  const session = createAgentSession(document, {
    permission: "apply",
  });
  const beforeXml = document.serialize();

  const restore = handle(
    session,
    request("restore-1", "commands.apply", {
      envelope: {
        id: "internal",
        baseRevision: 0,
        command: {
          type: "RestoreEvent",
          target: {
            type: "event",
            eventId: event.id,
          },
          parameters: {},
          preconditions: {},
          metadata: {},
          internal: true,
        },
      },
    }),
  );
  expectError(restore, "INVALID_PARAMS");

  const emptyIdEnvelope = setPitchEnvelope(
    "",
    0,
    event.id,
    event.note,
  );
  const emptyId = handle(
    session,
    request("empty-envelope-1", "commands.apply", {
      envelope: emptyIdEnvelope,
    }),
  );
  expectError(emptyId, "INVALID_PARAMS");

  assert.equal(document.revision, 0);
  assert.equal(document.serialize(), beforeXml);
});

test("patch.propose previews one change without mutating live state", () => {
  const document = createDocument();
  const event = firstPitchedEvent(document);
  const session = createAgentSession(document, {
    permission: "propose",
  });
  const beforeXml = document.serialize();

  const patch = expectSuccess<{
    id: string;
    changeCount: number;
    beforeRevision: number;
    afterRevision: number;
  }>(
    handle(
      session,
      request("patch-preview-1", "patch.propose", {
        toolCall: {
          tool: "setPitch",
          eventId: event.id,
          step: alternateStep(event.note.step ?? "C"),
          octave: event.note.octave,
        },
      }),
    ),
  );

  assert.equal(patch.changeCount, 1);
  assert.equal(patch.beforeRevision, 0);
  assert.equal(patch.afterRevision, 1);
  assert.equal(document.revision, 0);
  assert.equal(document.serialize(), beforeXml);
});

test("patch.apply denial preserves pending patch, then apply consumes it", () => {
  const document = createDocument();
  const event = firstPitchedEvent(document);
  const session = createAgentSession(document, {
    permission: "apply",
  });

  const patch = expectSuccess<{
    id: string;
  }>(
    handle(
      session,
      request("patch-create-1", "patch.propose", {
        toolCall: {
          tool: "setPitch",
          eventId: event.id,
          step: alternateStep(event.note.step ?? "C"),
          octave: event.note.octave,
        },
      }),
    ),
  );

  setPermission(session, "read");
  const beforeXml = document.serialize();
  const denied = handle(
    session,
    request("patch-denied-1", "patch.apply", {
      patchId: patch.id,
    }),
  );

  expectError(denied, "PERMISSION_DENIED");
  assert.equal(document.revision, 0);
  assert.equal(document.serialize(), beforeXml);

  const pending = expectSuccess<{
    patches: Array<{ id: string }>;
  }>(handle(session, request("patch-list-1", "patch.list")));
  assert.deepEqual(
    pending.patches.map((item) => item.id),
    [patch.id],
  );

  setPermission(session, "apply");
  const applied = expectSuccess<{
    revision: number;
    appliedPatchId: string;
    changeCount: number;
  }>(
    handle(
      session,
      request("patch-apply-1", "patch.apply", {
        patchId: patch.id,
      }),
    ),
  );

  assert.equal(applied.revision, 1);
  assert.equal(applied.appliedPatchId, patch.id);
  assert.equal(applied.changeCount, 1);

  const after = expectSuccess<{
    patches: unknown[];
  }>(handle(session, request("patch-list-2", "patch.list")));
  assert.deepEqual(after.patches, []);
});

test("patch.apply returns NOT_FOUND for an unknown patch", () => {
  const session = createAgentSession(createDocument(), {
    permission: "apply",
  });

  const response = handle(
    session,
    request("missing-patch-1", "patch.apply", {
      patchId: "missing",
    }),
  );

  expectError(response, "NOT_FOUND");
  assert.equal(session.document.revision, 0);
});

test("patch.cancel removes known patches and tolerates unknown ids", () => {
  const document = createDocument();
  const event = firstPitchedEvent(document);
  const session = createAgentSession(document, {
    permission: "propose",
  });

  const patch = expectSuccess<{ id: string }>(
    handle(
      session,
      request("cancel-create-1", "patch.propose", {
        toolCall: {
          tool: "setPitch",
          eventId: event.id,
          step: alternateStep(event.note.step ?? "C"),
          octave: event.note.octave,
        },
      }),
    ),
  );

  const cancelled = expectSuccess<{ cancelled: boolean }>(
    handle(
      session,
      request("cancel-1", "patch.cancel", {
        patchId: patch.id,
      }),
    ),
  );
  assert.equal(cancelled.cancelled, true);

  const unknown = expectSuccess<{ cancelled: boolean }>(
    handle(
      session,
      request("cancel-2", "patch.cancel", {
        patchId: "unknown",
      }),
    ),
  );
  assert.equal(unknown.cancelled, false);

  const listed = expectSuccess<{ patches: unknown[] }>(
    handle(session, request("cancel-list", "patch.list")),
  );
  assert.deepEqual(listed.patches, []);
});

test("export.midi returns deterministic golden MIDI as base64", () => {
  const session = createAgentSession(createDocument());
  const result = expectSuccess<{
    base64: string;
    byteLength: number;
    tempoBpm: number;
    divisions: number;
  }>(handle(session, request("midi-1", "export.midi")));

  assert.equal(result.byteLength, 2801);
  assert.equal(result.tempoBpm, 75);
  assert.equal(result.divisions, 24);
  assert.equal(
    Buffer.from(result.base64, "base64")
      .subarray(0, 4)
      .toString("ascii"),
    "MThd",
  );
});

test("quality.check passes the golden sample", () => {
  const session = createAgentSession(createDocument());
  const result = expectSuccess<{
    passed: boolean;
    failures: string[];
  }>(handle(session, request("quality-1", "quality.check")));

  assert.equal(result.passed, true);
  assert.deepEqual(result.failures, []);
});

test("audit.log is ordered, records denial, and excludes itself", () => {
  const document = createDocument();
  const event = firstPitchedEvent(document);
  const session = createAgentSession(document);

  handle(session, request("audit-ping", "ping"));
  handle(
    session,
    request("audit-denied", "commands.apply", {
      envelope: setPitchEnvelope(
        "audit-command",
        0,
        event.id,
        event.note,
      ),
    }),
  );

  const result = expectSuccess<{
    entries: Array<{
      seq: number;
      requestId: string;
      ok: boolean;
      errorCode?: string;
      revisionBefore: number;
      revisionAfter: number;
    }>;
  }>(handle(session, request("audit-read", "audit.log")));

  assert.deepEqual(
    result.entries.map((entry) => entry.seq),
    [0, 1],
  );
  assert.deepEqual(
    result.entries.map((entry) => entry.requestId),
    ["audit-ping", "audit-denied"],
  );
  assert.equal(
    result.entries.some((entry) => entry.requestId === "audit-read"),
    false,
  );

  const denied = result.entries[1];
  assert.equal(denied.ok, false);
  assert.equal(denied.errorCode, "PERMISSION_DENIED");
  assert.equal(denied.revisionBefore, denied.revisionAfter);
  assert.equal(session.audit.length, 3);
});

test("selection.set and selection.get round-trip protocol-owned state", () => {
  const document = createDocument();
  const event = firstPitchedEvent(document);
  const session = createAgentSession(document);
  const selection = {
    type: "note" as const,
    target: event.id,
  };

  const set = expectSuccess<{ selection: unknown }>(
    handle(
      session,
      request("selection-set", "selection.set", {
        selection,
      }),
    ),
  );
  assert.deepEqual(set.selection, selection);

  const get = expectSuccess<{ selection: unknown }>(
    handle(session, request("selection-get", "selection.get")),
  );
  assert.deepEqual(get.selection, selection);

  const invalid = handle(
    session,
    request("selection-invalid", "selection.set", {
      selection: "not-an-object",
    }),
  );
  expectError(invalid, "INVALID_PARAMS");
  assert.deepEqual(session.selection, selection);
});

test("protocol and direct DocumentSession application serialize identically", () => {
  const protocolDocument = createDocument();
  const directDocument = createDocument();
  const event = firstPitchedEvent(protocolDocument);
  const envelope = setPitchEnvelope(
    "equivalent-command",
    0,
    event.id,
    event.note,
  );
  const session = createAgentSession(protocolDocument, {
    permission: "apply",
  });

  const protocolResult = handle(
    session,
    request("equivalence-1", "commands.apply", {
      envelope,
    }),
  );
  assert.equal(protocolResult.ok, true);

  const directResult = directDocument.applyCommand(envelope);
  assert.equal(directResult.ok, true);

  assert.equal(
    protocolDocument.serialize(),
    directDocument.serialize(),
  );
});

test("handle never throws for a garbage request", () => {
  const session = createAgentSession(createDocument());
  let response: AgentResponse | undefined;

  assert.doesNotThrow(() => {
    response = handle(
      session,
      {
        id: "",
        method: 42,
        params: null,
      } as unknown as AgentRequest,
    );
  });

  assert.notEqual(response, undefined);
  expectError(response as AgentResponse, "INVALID_PARAMS");
  assert.equal((response as AgentResponse).id, "");
  assert.equal(session.audit.length, 1);
});

test("patch.propose rejects malformed tool calls", () => {
  const session = createAgentSession(createDocument(), {
    permission: "propose",
  });

  expectError(
    handle(
      session,
      request("bad-tool-1", "patch.propose", {
        toolCall: "setPitch",
      }),
    ),
    "INVALID_PARAMS",
  );
});

test("commands.applyTransaction rejects empty command arrays", () => {
  const session = createAgentSession(createDocument(), {
    permission: "apply",
  });
  const beforeXml = session.document.serialize();

  const response = handle(
    session,
    request("empty-transaction-1", "commands.applyTransaction", {
      transaction: {
        id: "empty",
        baseRevision: 0,
        commands: [],
      },
    }),
  );

  expectError(response, "INVALID_PARAMS");
  assert.equal(session.document.revision, 0);
  assert.equal(session.document.serialize(), beforeXml);
});

test("setPermission rejects invalid programmer input", () => {
  const session = createAgentSession(createDocument());

  assert.throws(
    () => {
      setPermission(
        session,
        "owner" as unknown as "read",
      );
    },
    /Invalid agent permission/,
  );
  assert.equal(session.permission, "read");
});
