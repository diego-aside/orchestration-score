import {
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createInterface } from "node:readline";
import process from "node:process";
import { pathToFileURL } from "node:url";
import {
  DOMParser,
  XMLSerializer,
} from "@xmldom/xmldom";

// Node has no DOMParser/XMLSerializer globals, but the MusicXML layer
// needs them (D1 pattern, same setup as the test files). Set them here so
// the real CLI/MCP processes work without a test harness — module bodies
// run before any fromXML call, and no import in this chain parses XML at
// import time.
Object.assign(globalThis, { DOMParser, XMLSerializer });
import {
  createAgentSession,
  handle,
  type AgentPermission,
  type AgentRequest,
  type AgentResponse,
  type AgentSession,
} from "./agent.ts";
import { DocumentSession } from "./document.ts";

export interface AgentCliOptions {
  file: string;
  permission: AgentPermission;
}

export interface CliAgent {
  agent: AgentSession;
  filePath: string;
}

interface CliAgentState {
  agent: AgentSession;
  filePath: string;
}

interface AgentCliIo {
  stdin?: NodeJS.ReadStream;
  stdout?: NodeJS.WriteStream;
  stderr?: NodeJS.WriteStream;
}

const USAGE =
  "Usage: node src/agent-cli.ts --file <musicxml-path> " +
  "[--permission read|propose|apply]";

const cliAgentStates = new WeakMap<AgentSession, CliAgentState>();

export function parseAgentCliArgs(argv: string[]): AgentCliOptions {
  let file: string | undefined;
  let permission: AgentPermission = "read";

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === "--file") {
      const value = argv[index + 1];

      if (value === undefined || value.startsWith("--")) {
        throw new Error(`Missing value for --file.\n${USAGE}`);
      }

      file = value;
      index += 1;
      continue;
    }

    if (argument === "--permission") {
      const value = argv[index + 1];

      if (value === undefined || value.startsWith("--")) {
        throw new Error(
          `Missing value for --permission.\n${USAGE}`,
        );
      }

      if (
        value !== "read" &&
        value !== "propose" &&
        value !== "apply"
      ) {
        throw new Error(
          `Invalid --permission value: ${value}.\n${USAGE}`,
        );
      }

      permission = value;
      index += 1;
      continue;
    }

    throw new Error(`Unknown flag: ${argument}.\n${USAGE}`);
  }

  if (file === undefined) {
    throw new Error(`Missing required --file option.\n${USAGE}`);
  }

  return {
    file,
    permission,
  };
}

export function createCliAgent(
  file: string,
  permission: AgentPermission,
): CliAgent {
  const xml = readFileSync(file, "utf8");
  const document = DocumentSession.fromXML(xml);
  const agent = createAgentSession(document, { permission });

  cliAgentStates.set(agent, {
    agent,
    filePath: file,
  });

  return {
    agent,
    filePath: file,
  };
}

export function handleAgentAdapterRequest(
  agent: AgentSession,
  filePath: string,
  request: AgentRequest,
): AgentResponse {
  const state = getCliAgentState(agent, filePath);
  const record: Record<string, unknown> = isRecord(request)
    ? request
    : {};
  const id = typeof record.id === "string" ? record.id : "";
  const method =
    typeof record.method === "string" ? record.method : "";

  if (method === "score.open") {
    return handleScoreOpen(state, id, record.params);
  }

  if (method === "score.save") {
    return handleScoreSave(state, id, record.params);
  }

  return handle(state.agent, request);
}

export function handleLine(
  agent: AgentSession,
  filePath: string,
  line: string,
): AgentResponse | null {
  if (line.trim().length === 0) {
    return null;
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(line);
  } catch (error) {
    return adapterFailure(
      "",
      "INVALID_PARAMS",
      `Invalid JSON: ${errorMessage(error)}`,
    );
  }

  return handleAgentAdapterRequest(
    agent,
    filePath,
    parsed as AgentRequest,
  );
}

export async function runAgentCli(
  argv: string[] = process.argv.slice(2),
  io: AgentCliIo = {},
): Promise<number> {
  const stdin = io.stdin ?? process.stdin;
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;

  let cliAgent: CliAgent;

  try {
    const options = parseAgentCliArgs(argv);
    cliAgent = createCliAgent(
      options.file,
      options.permission,
    );
  } catch (error) {
    stderr.write(`${errorMessage(error)}\n`);

    if (!errorMessage(error).includes("Usage:")) {
      stderr.write(`${USAGE}\n`);
    }

    return 2;
  }

  const lines = createInterface({
    input: stdin,
    crlfDelay: Infinity,
  });

  for await (const line of lines) {
    const response = handleLine(
      cliAgent.agent,
      cliAgent.filePath,
      line,
    );

    if (response !== null) {
      stdout.write(`${JSON.stringify(response)}\n`);
    }
  }

  return 0;
}

function handleScoreOpen(
  state: CliAgentState,
  id: string,
  params: unknown,
): AgentResponse {
  if (
    !isRecord(params) ||
    typeof params.path !== "string" ||
    params.path.length === 0
  ) {
    return adapterFailure(
      id,
      "INVALID_PARAMS",
      "score.open requires a non-empty path.",
    );
  }

  try {
    const xml = readFileSync(params.path, "utf8");
    const document = DocumentSession.fromXML(xml);
    const replacement = createAgentSession(document, {
      permission: state.agent.permission,
    });

    state.agent = replacement;
    state.filePath = params.path;

    return {
      id,
      ok: true,
      result: {
        path: state.filePath,
        revision: replacement.document.revision,
      },
    };
  } catch (error) {
    return adapterFailure(
      id,
      "COMMAND_FAILED",
      `Unable to open ${params.path}: ${errorMessage(error)}`,
    );
  }
}

function handleScoreSave(
  state: CliAgentState,
  id: string,
  params: unknown,
): AgentResponse {
  if (
    params !== undefined &&
    (!isRecord(params) ||
      Object.keys(params).some((key) => key !== "path"))
  ) {
    return adapterFailure(
      id,
      "INVALID_PARAMS",
      "score.save accepts only an optional path.",
    );
  }

  const requestedPath =
    isRecord(params) && params.path !== undefined
      ? params.path
      : state.filePath;

  if (
    typeof requestedPath !== "string" ||
    requestedPath.length === 0
  ) {
    return adapterFailure(
      id,
      "INVALID_PARAMS",
      "score.save requires a path when no score path is known.",
    );
  }

  const xml = state.agent.document.serialize();

  try {
    writeFileSync(requestedPath, xml, "utf8");
    state.filePath = requestedPath;

    return {
      id,
      ok: true,
      result: {
        path: requestedPath,
        revision: state.agent.document.revision,
        byteLength: Buffer.byteLength(xml, "utf8"),
      },
    };
  } catch (error) {
    return adapterFailure(
      id,
      "COMMAND_FAILED",
      `Unable to save ${requestedPath}: ${errorMessage(error)}`,
    );
  }
}

function getCliAgentState(
  agent: AgentSession,
  filePath: string,
): CliAgentState {
  let state = cliAgentStates.get(agent);

  if (state === undefined) {
    state = {
      agent,
      filePath,
    };
    cliAgentStates.set(agent, state);
  }

  return state;
}

function adapterFailure(
  id: string,
  code:
    | "INVALID_PARAMS"
    | "COMMAND_FAILED",
  message: string,
): AgentResponse {
  return {
    id,
    ok: false,
    error: {
      code,
      message,
    },
  };
}

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error);
}

function isExecutedDirectly(): boolean {
  const scriptPath = process.argv[1];

  return (
    scriptPath !== undefined &&
    import.meta.url === pathToFileURL(scriptPath).href
  );
}

if (isExecutedDirectly()) {
  runAgentCli()
    .then((exitCode) => {
      process.exitCode = exitCode;
    })
    .catch((error: unknown) => {
      process.stderr.write(`${errorMessage(error)}\n`);
      process.exitCode = 2;
    });
}
