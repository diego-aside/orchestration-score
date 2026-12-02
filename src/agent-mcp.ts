import process from "node:process";
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import type {
  AgentPermission,
  AgentRequest,
  AgentResponse,
} from "./agent.ts";
import {
  createCliAgent,
  handleAgentAdapterRequest,
  parseAgentCliArgs,
} from "./agent-cli.ts";

type McpToolResult = {
  content: Array<{
    type: "text";
    text: string;
  }>;
  isError?: boolean;
};

type ToolArguments = Record<string, unknown>;

interface ToolDefinition {
  name: string;
  method: string;
  description: string;
  schema: Record<string, z.ZodType>;
}

let requestSequence = 0;

export function buildAgentMcpServer(
  file: string,
  permission: AgentPermission,
): McpServer {
  const cliAgent = createCliAgent(file, permission);
  const server = new McpServer({
    name: "orchestration-score-agent",
    version: "e9-r2",
  });

  const definitions: ToolDefinition[] = [
    {
      name: "ping",
      method: "ping",
      description:
        "Minimum permission: read. Maps to the ping agent method.",
      schema: {},
    },
    {
      name: "score_info",
      method: "score.info",
      description:
        "Minimum permission: read. Maps to the score.info agent method.",
      schema: {},
    },
    {
      name: "score_xml",
      method: "score.xml",
      description:
        "Minimum permission: read. Maps to the score.xml agent method.",
      schema: {},
    },
    {
      name: "score_validate",
      method: "score.validate",
      description:
        "Minimum permission: read. Maps to the score.validate agent method.",
      schema: {},
    },
    {
      name: "selection_get",
      method: "selection.get",
      description:
        "Minimum permission: read. Maps to the selection.get agent method.",
      schema: {},
    },
    {
      name: "selection_set",
      method: "selection.set",
      description:
        "Minimum permission: read. Maps to the selection.set agent method.",
      schema: {
        selection: z.unknown(),
      },
    },
    {
      name: "commands_apply",
      method: "commands.apply",
      description:
        "Minimum permission: apply. Maps to the commands.apply agent method.",
      schema: {
        envelope: z.unknown(),
        expectedRevision: z.number().int().nonnegative().optional(),
      },
    },
    {
      name: "commands_apply_transaction",
      method: "commands.applyTransaction",
      description:
        "Minimum permission: apply. Maps to the commands.applyTransaction agent method.",
      schema: {
        transaction: z.unknown(),
        expectedRevision: z.number().int().nonnegative().optional(),
      },
    },
    {
      name: "commands_undo",
      method: "commands.undo",
      description:
        "Minimum permission: apply. Maps to the commands.undo agent method.",
      schema: {},
    },
    {
      name: "commands_redo",
      method: "commands.redo",
      description:
        "Minimum permission: apply. Maps to the commands.redo agent method.",
      schema: {},
    },
    {
      name: "patch_propose",
      method: "patch.propose",
      description:
        "Minimum permission: propose. Maps to the patch.propose agent method.",
      schema: {
        toolCall: z.unknown(),
      },
    },
    {
      name: "patch_apply",
      method: "patch.apply",
      description:
        "Minimum permission: apply. Maps to the patch.apply agent method.",
      schema: {
        patchId: z.string().min(1),
      },
    },
    {
      name: "patch_cancel",
      method: "patch.cancel",
      description:
        "Minimum permission: propose. Maps to the patch.cancel agent method.",
      schema: {
        patchId: z.string().min(1),
      },
    },
    {
      name: "patch_list",
      method: "patch.list",
      description:
        "Minimum permission: read. Maps to the patch.list agent method.",
      schema: {},
    },
    {
      name: "export_midi",
      method: "export.midi",
      description:
        "Minimum permission: read. Maps to the export.midi agent method.",
      schema: {},
    },
    {
      name: "quality_check",
      method: "quality.check",
      description:
        "Minimum permission: read. Maps to the quality.check agent method.",
      schema: {},
    },
    {
      name: "audit_log",
      method: "audit.log",
      description:
        "Minimum permission: read. Maps to the audit.log agent method.",
      schema: {},
    },
    {
      name: "score_open",
      method: "score.open",
      description:
        "Minimum permission: read. Maps to the score.open adapter method.",
      schema: {
        path: z.string().min(1),
      },
    },
    {
      name: "score_save",
      method: "score.save",
      description:
        "Minimum permission: read. Maps to the score.save adapter method.",
      schema: {
        path: z.string().min(1).optional(),
      },
    },
  ];

  for (const definition of definitions) {
    server.tool(
      definition.name,
      definition.description,
      definition.schema,
      async (
        args: ToolArguments,
      ): Promise<McpToolResult> => {
        const request: AgentRequest = {
          id: nextRequestId(),
          method: definition.method,
          ...(Object.keys(args).length === 0
            ? {}
            : { params: args }),
        };

        const response = handleAgentAdapterRequest(
          cliAgent.agent,
          cliAgent.filePath,
          request,
        );

        return responseToToolResult(response);
      },
    );
  }

  return server;
}

export async function runAgentMcp(
  argv: string[] = process.argv.slice(2),
): Promise<number> {
  let options: ReturnType<typeof parseAgentCliArgs>;
  let server: McpServer;

  try {
    options = parseAgentCliArgs(argv);
    server = buildAgentMcpServer(
      options.file,
      options.permission,
    );
  } catch (error) {
    process.stderr.write(`${errorMessage(error)}\n`);
    return 2;
  }

  const transport = new StdioServerTransport();
  const closed = new Promise<void>((resolve) => {
    transport.onclose = () => {
      resolve();
    };
  });

  transport.onerror = (error: Error) => {
    process.stderr.write(`MCP transport error: ${error.message}\n`);
  };

  await server.connect(transport);
  await closed;
  return 0;
}

function responseToToolResult(
  response: AgentResponse,
): McpToolResult {
  if (!response.ok) {
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(response.error),
        },
      ],
      isError: true,
    };
  }

  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(response.result),
      },
    ],
  };
}

function nextRequestId(): string {
  const id = `mcp-${requestSequence}`;
  requestSequence += 1;
  return id;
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
  runAgentMcp()
    .then((exitCode) => {
      process.exitCode = exitCode;
    })
    .catch((error: unknown) => {
      process.stderr.write(`${errorMessage(error)}\n`);
      process.exitCode = 2;
    });
}

// Retain this type-only use so TypeScript verifies the documented SDK client
// entry point alongside the server entry points used by the adapter tests.
type AgentMcpClient = Client;
void (undefined as unknown as AgentMcpClient);
