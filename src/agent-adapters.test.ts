import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import {
  DOMImplementation,
  DOMParser,
  XMLSerializer,
} from "@xmldom/xmldom";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type {
  PublicCommandEnvelope,
  SetPitchCommand,
} from "./commands.ts";
import { DocumentSession } from "./document.ts";
import {
  parseAgentCliArgs,
  runAgentCli,
} from "./agent-cli.ts";
import { buildAgentMcpServer } from "./agent-mcp.ts";

Object.assign(globalThis, {
  DOMImplementation,
  DOMParser,
  XMLSerializer,
});

const goldenUrl = new URL(
  "../public/satb-bars31-57.musicxml",
  import.meta.url,
);
const presentUrl = new URL(
  "../public/present-b1-2.musicxml",
  import.meta.url,
);

interface CapturedRun {
  exitCode: number;
  stdout: string;
  stderr: string;
}

interface NoteLike {
  step: string;
  alter?: number;
  octave: number;
}

interface McpHarness {
  client: Client;
  close: () => Promise<void>;
}

test("parseAgentCliArgs parses file and apply permission", () => {
  assert.deepEqual(
    parseAgentCliArgs([
      "--file",
      "/tmp/score.musicxml",
      "--permission",
      "apply",
    ]),
    {
      file: "/tmp/score.musicxml",
      permission: "apply",
    },
  );
});

test("parseAgentCliArgs defaults permission to read", () => {
  assert.deepEqual(
    parseAgentCliArgs([
      "--file",
      "/tmp/score.musicxml",
    ]),
    {
      file: "/tmp/score.musicxml",
      permission: "read",
    },
  );
});

test("parseAgentCliArgs rejects a missing file", () => {
  assert.throws(
    () => parseAgentCliArgs([]),
    /Missing required --file/,
  );
});

test("parseAgentCliArgs rejects and names a bad permission", () => {
  assert.throws(
    () =>
      parseAgentCliArgs([
        "--file",
        "/tmp/score.musicxml",
        "--permission",
        "bogus",
      ]),
    /bogus/,
  );
});

test("parseAgentCliArgs rejects an unknown flag", () => {
  assert.throws(
    () =>
      parseAgentCliArgs([
        "--file",
        "/tmp/score.musicxml",
        "--wat",
      ]),
    /--wat/,
  );
});

test("CLI ping, blank lines, and invalid JSON use NDJSON correctly", async () => {
  const file = copyFixture(goldenUrl, "ping.musicxml");
  const run = await runCli(
    file,
    "read",
    [
      JSON.stringify({
        id: "ping-1",
        method: "ping",
      }),
      "",
      "{not-json",
    ],
  );

  assert.equal(run.exitCode, 0);
  assert.equal(run.stderr, "");

  const responses = parseNdjson(run.stdout);
  assert.equal(responses.length, 2);
  assert.deepEqual(responses[0], {
    id: "ping-1",
    ok: true,
    result: {
      version: "e9-r1",
      revision: 0,
    },
  });
  assert.equal(responses[1].id, "");
  assert.equal(responses[1].ok, false);
  assert.equal(
    responses[1].error.code,
    "INVALID_PARAMS",
  );
});

test("CLI applies SetPitch, advances revision, and explicitly saves", async () => {
  const file = copyFixture(goldenUrl, "apply.musicxml");
  const original = DocumentSession.fromXML(
    readFileSync(file, "utf8"),
  );
  const { envelope, targetId, nextPitch } =
    makeSetPitchEnvelope(original, "cli-apply");

  const run = await runCli(
    file,
    "apply",
    [
      JSON.stringify({
        id: "info",
        method: "score.info",
      }),
      JSON.stringify({
        id: "apply",
        method: "commands.apply",
        params: {
          envelope,
          expectedRevision: 0,
        },
      }),
      JSON.stringify({
        id: "save",
        method: "score.save",
      }),
    ],
  );

  assert.equal(run.exitCode, 0);
  assert.equal(run.stderr, "");

  const responses = parseNdjson(run.stdout);
  assert.equal(responses.length, 3);
  assert.equal(responses[0].result.parts.length, 3);
  assert.equal(responses[0].result.revision, 0);
  assert.equal(responses[1].ok, true);
  assert.equal(responses[1].result.revision, 1);
  assert.equal(responses[2].ok, true);
  assert.equal(responses[2].result.revision, 1);

  const saved = DocumentSession.fromXML(
    readFileSync(file, "utf8"),
  );
  assert.deepEqual(notePitch(saved, targetId), nextPitch);
});

test("CLI read permission denies mutation and score.save preserves content", async () => {
  const file = copyFixture(goldenUrl, "denied.musicxml");
  const beforeBytes = readFileSync(file);
  const original = DocumentSession.fromXML(
    beforeBytes.toString("utf8"),
  );
  const { envelope } = makeSetPitchEnvelope(
    original,
    "cli-denied",
  );

  const run = await runCli(
    file,
    "read",
    [
      JSON.stringify({
        id: "denied",
        method: "commands.apply",
        params: {
          envelope,
          expectedRevision: 0,
        },
      }),
      JSON.stringify({
        id: "xml",
        method: "score.xml",
      }),
      JSON.stringify({
        id: "save",
        method: "score.save",
      }),
    ],
  );

  const responses = parseNdjson(run.stdout);
  assert.equal(responses[0].ok, false);
  assert.equal(
    responses[0].error.code,
    "PERMISSION_DENIED",
  );
  assert.equal(
    responses[1].result.xml,
    original.serialize(),
  );
  assert.equal(responses[2].result.revision, 0);
  // score.save writes session.serialize(), which normalizes the source
  // file's formatting — byte equality with the source file is not a
  // property of the round-trip. The content must re-parse identically.
  assert.equal(
    DocumentSession.fromXML(
      readFileSync(file, "utf8"),
    ).serialize(),
    original.serialize(),
  );
});

test("CLI stale revision changes neither revision nor serialized XML", async () => {
  const file = copyFixture(goldenUrl, "stale.musicxml");
  const original = DocumentSession.fromXML(
    readFileSync(file, "utf8"),
  );
  const { envelope } = makeSetPitchEnvelope(
    original,
    "cli-stale",
  );

  const run = await runCli(
    file,
    "apply",
    [
      JSON.stringify({
        id: "stale",
        method: "commands.apply",
        params: {
          envelope,
          expectedRevision: 7,
        },
      }),
      JSON.stringify({
        id: "info",
        method: "score.info",
      }),
      JSON.stringify({
        id: "xml",
        method: "score.xml",
      }),
    ],
  );

  const responses = parseNdjson(run.stdout);
  assert.equal(responses[0].ok, false);
  assert.equal(
    responses[0].error.code,
    "STALE_REVISION",
  );
  assert.equal(responses[1].result.revision, 0);
  assert.equal(
    responses[2].result.xml,
    original.serialize(),
  );
});

test("CLI score.open replaces the document and resets revision", async () => {
  const goldenFile = copyFixture(
    goldenUrl,
    "open-golden.musicxml",
  );
  const presentFile = copyFixture(
    presentUrl,
    "open-present.musicxml",
  );
  const expected = DocumentSession.fromXML(
    readFileSync(presentFile, "utf8"),
  );

  const run = await runCli(
    goldenFile,
    "apply",
    [
      JSON.stringify({
        id: "open",
        method: "score.open",
        params: {
          path: presentFile,
        },
      }),
      JSON.stringify({
        id: "info",
        method: "score.info",
      }),
      JSON.stringify({
        id: "selection",
        method: "selection.get",
      }),
      JSON.stringify({
        id: "audit",
        method: "audit.log",
      }),
    ],
  );

  const responses = parseNdjson(run.stdout);
  assert.equal(responses[0].ok, true);
  assert.equal(responses[0].result.path, presentFile);
  assert.equal(responses[0].result.revision, 0);
  assert.equal(
    responses[1].result.parts.length,
    expected.score.parts.length,
  );
  assert.equal(responses[1].result.revision, 0);
  assert.equal(responses[2].result.selection, null);

  const auditEntries = responses[3].result.entries;
  // D58: every handle() call appends one entry, and audit.log returns the
  // entries as they were before its own call. score.open resets the audit
  // (new session), so only the score.info and selection.get calls that ran
  // after the open are listed.
  assert.equal(auditEntries.length, 2);
  assert.deepEqual(
    auditEntries.map((entry: { method: string }) => entry.method),
    ["score.info", "selection.get"],
  );
  assert.deepEqual(
    auditEntries.map((entry: { seq: number }) => entry.seq),
    [0, 1],
  );
});

test("CLI startup failure returns 2 and leaves stdout pure", async () => {
  const missing = join(
    mkdtempSync(join(tmpdir(), "agent-missing-")),
    "missing.musicxml",
  );
  const run = await runCli(
    missing,
    "read",
    [],
  );

  assert.equal(run.exitCode, 2);
  assert.equal(run.stdout, "");
  assert.match(run.stderr, /missing\.musicxml/);
});

test("CLI bad XML startup failure returns 2 without protocol output", async () => {
  const directory = mkdtempSync(
    join(tmpdir(), "agent-bad-xml-"),
  );
  const file = join(directory, "bad.musicxml");
  writeFileSync(file, "<not-musicxml>", "utf8");

  const run = await runCli(file, "read", []);

  assert.equal(run.exitCode, 2);
  assert.equal(run.stdout, "");
  assert.notEqual(run.stderr.length, 0);
});

test("MCP lists exactly the nineteen agent tools", async () => {
  const file = copyFixture(goldenUrl, "mcp-tools.musicxml");
  const harness = await createMcpHarness(file, "read");

  try {
    const listed = await harness.client.listTools();
    const names = listed.tools
      .map((tool) => tool.name)
      .sort();

    assert.equal(names.length, 19);
    assert.deepEqual(names, [
      "audit_log",
      "commands_apply",
      "commands_apply_transaction",
      "commands_redo",
      "commands_undo",
      "export_midi",
      "patch_apply",
      "patch_cancel",
      "patch_list",
      "patch_propose",
      "ping",
      "quality_check",
      "score_info",
      "score_open",
      "score_save",
      "score_validate",
      "score_xml",
      "selection_get",
      "selection_set",
    ]);
  } finally {
    await harness.close();
  }
});

test("MCP ping maps to the protocol ping result", async () => {
  const file = copyFixture(goldenUrl, "mcp-ping.musicxml");
  const harness = await createMcpHarness(file, "read");

  try {
    const result = await callMcp(
      harness.client,
      "ping",
      {},
    );

    assert.equal(result.isError, false);
    assert.deepEqual(result.value, {
      version: "e9-r1",
      revision: 0,
    });
  } finally {
    await harness.close();
  }
});

test("MCP and direct core SetPitch produce byte-identical XML", async () => {
  const file = copyFixture(
    goldenUrl,
    "mcp-equivalence.musicxml",
  );
  const xml = readFileSync(file, "utf8");
  const direct = DocumentSession.fromXML(xml);
  const { envelope } = makeSetPitchEnvelope(
    direct,
    "equivalent-pitch",
  );
  const directResult = direct.applyCommand(envelope);

  if (!directResult.ok) {
    assert.fail(directResult.error.message);
  }

  const harness = await createMcpHarness(file, "apply");

  try {
    const applied = await callMcp(
      harness.client,
      "commands_apply",
      {
        envelope,
        expectedRevision: 0,
      },
    );
    assert.equal(applied.isError, false);
    assert.equal(applied.value.revision, 1);

    const scoreXml = await callMcp(
      harness.client,
      "score_xml",
      {},
    );

    assert.equal(scoreXml.isError, false);
    assert.equal(
      scoreXml.value.xml,
      direct.serialize(),
    );
  } finally {
    await harness.close();
  }
});

test("MCP permission errors are isError and preserve revision and XML", async () => {
  const file = copyFixture(
    goldenUrl,
    "mcp-denied.musicxml",
  );
  const original = DocumentSession.fromXML(
    readFileSync(file, "utf8"),
  );
  const { envelope } = makeSetPitchEnvelope(
    original,
    "mcp-denied",
  );
  const harness = await createMcpHarness(file, "read");

  try {
    const denied = await callMcp(
      harness.client,
      "commands_apply",
      {
        envelope,
        expectedRevision: 0,
      },
    );

    assert.equal(denied.isError, true);
    assert.match(
      JSON.stringify(denied.value),
      /PERMISSION_DENIED/,
    );

    const info = await callMcp(
      harness.client,
      "score_info",
      {},
    );
    const xml = await callMcp(
      harness.client,
      "score_xml",
      {},
    );

    assert.equal(info.value.revision, 0);
    assert.equal(xml.value.xml, original.serialize());
  } finally {
    await harness.close();
  }
});

test("MCP stale calls are isError and leave the document unchanged", async () => {
  const file = copyFixture(
    goldenUrl,
    "mcp-stale.musicxml",
  );
  const original = DocumentSession.fromXML(
    readFileSync(file, "utf8"),
  );
  const { envelope } = makeSetPitchEnvelope(
    original,
    "mcp-stale",
  );
  const harness = await createMcpHarness(file, "apply");

  try {
    const stale = await callMcp(
      harness.client,
      "commands_apply",
      {
        envelope,
        expectedRevision: 5,
      },
    );

    assert.equal(stale.isError, true);
    assert.match(
      JSON.stringify(stale.value),
      /STALE_REVISION/,
    );

    const info = await callMcp(
      harness.client,
      "score_info",
      {},
    );
    const scoreXml = await callMcp(
      harness.client,
      "score_xml",
      {},
    );

    assert.equal(info.value.revision, 0);
    assert.equal(
      scoreXml.value.xml,
      original.serialize(),
    );
  } finally {
    await harness.close();
  }
});

test("MCP score_save round-trips an applied pitch", async () => {
  const source = copyFixture(
    goldenUrl,
    "mcp-save-source.musicxml",
  );
  const outputDirectory = mkdtempSync(
    join(tmpdir(), "agent-mcp-save-"),
  );
  const output = join(outputDirectory, "saved.musicxml");
  const sourceDocument = DocumentSession.fromXML(
    readFileSync(source, "utf8"),
  );
  const { envelope, targetId, nextPitch } =
    makeSetPitchEnvelope(
      sourceDocument,
      "mcp-save",
    );
  const harness = await createMcpHarness(source, "apply");

  try {
    const applied = await callMcp(
      harness.client,
      "commands_apply",
      {
        envelope,
        expectedRevision: 0,
      },
    );
    assert.equal(applied.isError, false);

    const saved = await callMcp(
      harness.client,
      "score_save",
      {
        path: output,
      },
    );
    assert.equal(saved.isError, false);
    assert.equal(saved.value.path, output);
    assert.equal(saved.value.revision, 1);

    const roundTrip = DocumentSession.fromXML(
      readFileSync(output, "utf8"),
    );
    assert.deepEqual(
      notePitch(roundTrip, targetId),
      nextPitch,
    );
  } finally {
    await harness.close();
  }
});

function copyFixture(
  source: URL,
  name: string,
): string {
  const directory = mkdtempSync(
    join(tmpdir(), "agent-adapter-"),
  );
  const destination = join(directory, name);
  copyFileSync(source, destination);
  return destination;
}

async function runCli(
  file: string,
  permission: "read" | "propose" | "apply",
  lines: string[],
): Promise<CapturedRun> {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let stdoutText = "";
  let stderrText = "";

  stdout.setEncoding("utf8");
  stderr.setEncoding("utf8");
  stdout.on("data", (chunk: string) => {
    stdoutText += chunk;
  });
  stderr.on("data", (chunk: string) => {
    stderrText += chunk;
  });

  const running = runAgentCli(
    [
      "--file",
      file,
      "--permission",
      permission,
    ],
    {
      stdin: stdin as unknown as NodeJS.ReadStream,
      stdout: stdout as unknown as NodeJS.WriteStream,
      stderr: stderr as unknown as NodeJS.WriteStream,
    },
  );

  stdin.end(
    lines.length === 0
      ? ""
      : `${lines.join("\n")}\n`,
  );

  const exitCode = await running;

  return {
    exitCode,
    stdout: stdoutText,
    stderr: stderrText,
  };
}

function parseNdjson(
  output: string,
): Array<Record<string, any>> {
  if (output.length === 0) {
    return [];
  }

  return output
    .trimEnd()
    .split("\n")
    .map(
      (line) =>
        JSON.parse(line) as Record<string, any>,
    );
}

function makeSetPitchEnvelope(
  session: DocumentSession,
  id: string,
): {
  envelope: PublicCommandEnvelope;
  targetId: string;
  nextPitch: NoteLike;
} {
  const target = findPitchedNote(session);
  const steps = ["C", "D", "E", "F", "G", "A", "B"];
  const stepIndex = steps.indexOf(target.pitch.step);
  const nextStep = steps[(stepIndex + 1) % steps.length];
  const nextPitch: NoteLike = {
    step: nextStep,
    octave:
      target.pitch.step === "B" && nextStep === "C"
        ? target.pitch.octave + 1
        : target.pitch.octave,
    ...(target.pitch.alter === undefined
      ? {}
      : { alter: target.pitch.alter }),
  };

  const command: SetPitchCommand = {
    type: "SetPitch",
    target: {
      type: "event",
      eventId: target.id,
    },
    parameters: nextPitch,
    preconditions: {
      eventExists: true,
      expectedPitch: target.pitch,
    },
    metadata: {
      source: "copilot",
      label: "Adapter SetPitch equivalence",
    },
  };

  return {
    envelope: {
      id,
      baseRevision: session.revision,
      command,
    },
    targetId: target.id,
    nextPitch,
  };
}

function findPitchedNote(
  session: DocumentSession,
): {
  id: string;
  pitch: NoteLike;
} {
  for (const id of session.listItemIds()) {
    const location = session.findItem(id);

    if (location === undefined) {
      continue;
    }

    const item = location.item as unknown as {
      step?: unknown;
      alter?: unknown;
      octave?: unknown;
    };

    if (
      typeof item.step === "string" &&
      typeof item.octave === "number"
    ) {
      return {
        id,
        pitch: {
          step: item.step,
          octave: item.octave,
          ...(typeof item.alter === "number"
            ? { alter: item.alter }
            : {}),
        },
      };
    }
  }

  throw new Error("No pitched note found in fixture.");
}

function notePitch(
  session: DocumentSession,
  id: string,
): NoteLike {
  const location = session.findItem(id);

  if (location === undefined) {
    throw new Error(`Note not found: ${id}`);
  }

  const item = location.item as unknown as {
    step?: unknown;
    alter?: unknown;
    octave?: unknown;
  };

  if (
    typeof item.step !== "string" ||
    typeof item.octave !== "number"
  ) {
    throw new Error(`Item is not pitched: ${id}`);
  }

  return {
    step: item.step,
    octave: item.octave,
    ...(typeof item.alter === "number"
      ? { alter: item.alter }
      : {}),
  };
}

async function createMcpHarness(
  file: string,
  permission: "read" | "propose" | "apply",
): Promise<McpHarness> {
  const server = buildAgentMcpServer(file, permission);
  const client = new Client({
    name: "agent-adapters-test",
    version: "1.0.0",
  });
  const [
    clientTransport,
    serverTransport,
  ] = InMemoryTransport.createLinkedPair();

  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);

  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

async function callMcp(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<{
  isError: boolean;
  value: any;
}> {
  const result = await client.callTool({
    name,
    arguments: args,
  });
  const content = result.content;

  assert.ok(Array.isArray(content));
  assert.equal(content.length, 1);

  const block = content[0];

  assert.equal(block.type, "text");

  if (block.type !== "text") {
    assert.fail("Expected MCP text content.");
  }

  return {
    isError: result.isError === true,
    value: JSON.parse(block.text),
  };
}
