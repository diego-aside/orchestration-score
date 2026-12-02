import type {
  CopilotPermission as AgentPermission,
  CopilotSession,
  CopilotToolCall,
  PatchPreview,
} from "./copilot.ts";
import {
  applyPatch,
  cancelPatch,
  createCopilotSession,
  listPatches,
  proposePatch,
} from "./copilot.ts";
import type {
  PublicCommandEnvelope,
  Transaction,
} from "./commands.ts";
import { DocumentSession } from "./document.ts";
import { scoreToMidi } from "./midi.ts";
import type { QualityGateReport } from "./quality.ts";
import { runQualityGate } from "./quality.ts";
import type { Selection } from "./selection.ts";
import type { Violation } from "./validate.ts";

export type { AgentPermission };

export type AgentErrorCode =
  | "UNKNOWN_METHOD"
  | "INVALID_PARAMS"
  | "PERMISSION_DENIED"
  | "STALE_REVISION"
  | "COMMAND_FAILED"
  | "PATCH_FAILED"
  | "NOT_FOUND"
  | "NOTHING_TO_UNDO"
  | "NOTHING_TO_REDO";

export interface AgentError {
  code: AgentErrorCode;
  message: string;
}

export interface AgentRequest {
  id: string;
  method: string;
  params?: unknown;
}

export interface AgentResponse {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: AgentError;
}

export interface AuditEntry {
  seq: number;
  requestId: string;
  method: string;
  ok: boolean;
  errorCode?: AgentErrorCode;
  revisionBefore: number;
  revisionAfter: number;
  at: string;
}

export interface AgentSession {
  document: DocumentSession;
  permission: AgentPermission;
  selection: Selection | null;
  audit: AuditEntry[];
}

export interface PingResult {
  version: "e9-r1";
  revision: number;
}

export interface AgentScorePartInfo {
  id: string;
  name: string;
  measureCount: number;
  measureNumbers: string[];
}

export interface ScoreInfoResult {
  title: string;
  movementTitle: string;
  composer: string;
  parts: AgentScorePartInfo[];
  revision: number;
  canUndo: boolean;
  canRedo: boolean;
  knownViolationCount: number;
}

export interface ScoreXmlResult {
  xml: string;
}

export interface ScoreValidateResult {
  valid: boolean;
  violations: Violation[];
}

export interface SelectionResult {
  selection: Selection | null;
}

export interface CommandApplyResult {
  revision: number;
  appliedId: string;
  violations: Violation[];
}

export interface CommandApplyTransactionResult {
  revision: number;
  appliedIds: string[];
  violations: Violation[];
}

export interface HistoryResult {
  revision: number;
  canUndo: boolean;
  canRedo: boolean;
}

export interface PatchApplyResult {
  revision: number;
  appliedPatchId: string;
  changeCount: number;
}

export interface PatchCancelResult {
  cancelled: boolean;
}

export interface PatchListResult {
  patches: PatchPreview[];
}

export interface MidiExportResult {
  base64: string;
  byteLength: number;
  tempoBpm: number;
  divisions: number;
}

export interface AuditLogResult {
  entries: AuditEntry[];
}

const VERSION = "e9-r1" as const;

const PUBLIC_COMMAND_TYPES = new Set([
  "InsertNote",
  "DeleteEvent",
  "SetPitch",
  "SetDuration",
  "SetAccidental",
  "InsertMeasure",
  "DeleteMeasure",
  "MoveToVoice",
  "TransposeRange",
]);

const PERMISSION_RANK: Readonly<Record<AgentPermission, number>> = {
  read: 0,
  propose: 1,
  apply: 2,
};

const METHOD_PERMISSIONS: Readonly<Record<string, AgentPermission>> = {
  ping: "read",
  "score.info": "read",
  "score.xml": "read",
  "score.validate": "read",
  "selection.get": "read",
  "selection.set": "read",
  "commands.apply": "apply",
  "commands.applyTransaction": "apply",
  "commands.undo": "apply",
  "commands.redo": "apply",
  "patch.propose": "propose",
  "patch.apply": "apply",
  "patch.cancel": "propose",
  "patch.list": "read",
  "export.midi": "read",
  "quality.check": "read",
  "audit.log": "read",
};

const copilotSessions = new WeakMap<AgentSession, CopilotSession>();

export function createAgentSession(
  document: DocumentSession,
  options: { permission?: AgentPermission } = {},
): AgentSession {
  const permission = options.permission ?? "read";
  assertPermission(permission);

  const session: AgentSession = {
    document,
    permission,
    selection: null,
    audit: [],
  };

  copilotSessions.set(
    session,
    createCopilotSession(document, { permission }),
  );

  return session;
}

export function setPermission(
  session: AgentSession,
  level: AgentPermission,
): void {
  assertPermission(level);
  session.permission = level;

  const copilot = getCopilotSession(session);
  (
    copilot as CopilotSession & {
      permission: AgentPermission;
    }
  ).permission = level;
}

export function handle(
  session: AgentSession,
  request: AgentRequest,
): AgentResponse {
  const unknownRequest: unknown = request;
  const requestRecord = isRecord(unknownRequest)
    ? unknownRequest
    : {};
  const id =
    typeof requestRecord.id === "string"
      ? requestRecord.id
      : "";
  const method =
    typeof requestRecord.method === "string"
      ? requestRecord.method
      : "";
  const revisionBefore = session.document.revision;
  let response: AgentResponse;

  try {
    if (id.length === 0 || method.length === 0) {
      response = failure(
        id,
        "INVALID_PARAMS",
        "Request id and method must be non-empty strings.",
      );
    } else {
      const minimumPermission = METHOD_PERMISSIONS[method];

      if (minimumPermission === undefined) {
        response = failure(
          id,
          "UNKNOWN_METHOD",
          `Unknown agent method: ${method}`,
        );
      } else if (
        PERMISSION_RANK[session.permission] <
        PERMISSION_RANK[minimumPermission]
      ) {
        response = failure(
          id,
          "PERMISSION_DENIED",
          `${method} requires ${minimumPermission} permission.`,
        );
      } else {
        response = dispatch(
          session,
          id,
          method,
          requestRecord.params,
        );
      }
    }
  } catch (error) {
    const code: AgentErrorCode = method.startsWith("patch.")
      ? "PATCH_FAILED"
      : "COMMAND_FAILED";
    response = failure(id, code, errorMessage(error));
  }

  session.audit.push({
    seq: session.audit.length,
    requestId: id,
    method,
    ok: response.ok,
    ...(response.error === undefined
      ? {}
      : { errorCode: response.error.code }),
    revisionBefore,
    revisionAfter: session.document.revision,
    at: new Date().toISOString(),
  });

  return response;
}

function dispatch(
  session: AgentSession,
  id: string,
  method: string,
  params: unknown,
): AgentResponse {
  switch (method) {
    case "ping":
      return handlePing(session, id, params);
    case "score.info":
      return handleScoreInfo(session, id, params);
    case "score.xml":
      return handleScoreXml(session, id, params);
    case "score.validate":
      return handleScoreValidate(session, id, params);
    case "selection.get":
      return handleSelectionGet(session, id, params);
    case "selection.set":
      return handleSelectionSet(session, id, params);
    case "commands.apply":
      return handleCommandApply(session, id, params);
    case "commands.applyTransaction":
      return handleTransactionApply(session, id, params);
    case "commands.undo":
      return handleUndo(session, id, params);
    case "commands.redo":
      return handleRedo(session, id, params);
    case "patch.propose":
      return handlePatchPropose(session, id, params);
    case "patch.apply":
      return handlePatchApply(session, id, params);
    case "patch.cancel":
      return handlePatchCancel(session, id, params);
    case "patch.list":
      return handlePatchList(session, id, params);
    case "export.midi":
      return handleMidiExport(session, id, params);
    case "quality.check":
      return handleQualityCheck(session, id, params);
    case "audit.log":
      return handleAuditLog(session, id, params);
    default:
      return failure(
        id,
        "UNKNOWN_METHOD",
        `Unknown agent method: ${method}`,
      );
  }
}

function handlePing(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (!hasNoParams(params)) {
    return invalidParams(id, "ping does not accept parameters.");
  }

  const result: PingResult = {
    version: VERSION,
    revision: session.document.revision,
  };
  return success(id, result);
}

function handleScoreInfo(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (!hasNoParams(params)) {
    return invalidParams(id, "score.info does not accept parameters.");
  }

  const score = session.document.score;
  const result: ScoreInfoResult = {
    title: score.title,
    movementTitle: score.movementTitle,
    composer: score.composer,
    parts: score.parts.map((part) => ({
      id: part.id,
      name: part.name,
      measureCount: part.measures.length,
      measureNumbers: part.measures.map((measure) => measure.number),
    })),
    revision: session.document.revision,
    canUndo: session.document.canUndo,
    canRedo: session.document.canRedo,
    knownViolationCount: session.document.validate().length,
  };

  return success(id, result);
}

function handleScoreXml(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (!hasNoParams(params)) {
    return invalidParams(id, "score.xml does not accept parameters.");
  }

  const result: ScoreXmlResult = {
    xml: session.document.serialize(),
  };
  return success(id, result);
}

function handleScoreValidate(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (!hasNoParams(params)) {
    return invalidParams(id, "score.validate does not accept parameters.");
  }

  const violations = session.document.validate();
  const result: ScoreValidateResult = {
    valid: violations.length === 0,
    violations,
  };
  return success(id, result);
}

function handleSelectionGet(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (!hasNoParams(params)) {
    return invalidParams(id, "selection.get does not accept parameters.");
  }

  const result: SelectionResult = {
    selection: session.selection,
  };
  return success(id, result);
}

function handleSelectionSet(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (!isRecord(params) || !("selection" in params)) {
    return invalidParams(
      id,
      "selection.set requires a selection field.",
    );
  }

  const selection = params.selection;

  if (
    selection !== null &&
    (!isRecord(selection) ||
      typeof selection.type !== "string")
  ) {
    return invalidParams(
      id,
      "selection must be null or an object with a string type field.",
    );
  }

  session.selection = selection as Selection | null;
  const result: SelectionResult = {
    selection: session.selection,
  };
  return success(id, result);
}

function handleCommandApply(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (!isRecord(params)) {
    return invalidParams(
      id,
      "commands.apply requires an envelope.",
    );
  }

  const revisionError = checkExpectedRevision(
    session,
    id,
    params.expectedRevision,
  );
  if (revisionError !== undefined) {
    return revisionError;
  }

  if (!isPublicEnvelope(params.envelope)) {
    return invalidParams(
      id,
      "envelope must be a valid public command envelope.",
    );
  }

  const envelope = params.envelope;
  const result = session.document.applyCommand(envelope);

  if (!result.ok) {
    return failure(id, "COMMAND_FAILED", result.error.message);
  }

  const responseResult: CommandApplyResult = {
    revision: session.document.revision,
    appliedId: envelope.id,
    violations: session.document.validate(),
  };
  return success(id, responseResult);
}

function handleTransactionApply(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (!isRecord(params)) {
    return invalidParams(
      id,
      "commands.applyTransaction requires a transaction.",
    );
  }

  const revisionError = checkExpectedRevision(
    session,
    id,
    params.expectedRevision,
  );
  if (revisionError !== undefined) {
    return revisionError;
  }

  if (!isPublicTransaction(params.transaction)) {
    return invalidParams(
      id,
      "transaction must contain at least one public command envelope.",
    );
  }

  const transaction = params.transaction;
  const result = session.document.applyTransaction(transaction);

  if (!result.ok) {
    return failure(id, "COMMAND_FAILED", result.error.message);
  }

  const responseResult: CommandApplyTransactionResult = {
    revision: session.document.revision,
    appliedIds: transaction.commands.map((envelope) => envelope.id),
    violations: session.document.validate(),
  };
  return success(id, responseResult);
}

function handleUndo(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (!hasNoParams(params)) {
    return invalidParams(id, "commands.undo does not accept parameters.");
  }

  if (!session.document.canUndo) {
    return failure(
      id,
      "NOTHING_TO_UNDO",
      "There is no transaction to undo.",
    );
  }

  const result = session.document.undo();
  if (!result.ok) {
    return failure(id, "COMMAND_FAILED", result.error.message);
  }

  return success(id, historyResult(session));
}

function handleRedo(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (!hasNoParams(params)) {
    return invalidParams(id, "commands.redo does not accept parameters.");
  }

  if (!session.document.canRedo) {
    return failure(
      id,
      "NOTHING_TO_REDO",
      "There is no transaction to redo.",
    );
  }

  const result = session.document.redo();
  if (!result.ok) {
    return failure(id, "COMMAND_FAILED", result.error.message);
  }

  return success(id, historyResult(session));
}

function handlePatchPropose(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (
    !isRecord(params) ||
    !isRecord(params.toolCall) ||
    typeof params.toolCall.tool !== "string"
  ) {
    return invalidParams(
      id,
      "patch.propose requires a toolCall object with a string tool field.",
    );
  }

  const result = proposePatch(
    getCopilotSession(session),
    params.toolCall as unknown as CopilotToolCall,
  );

  if (!result.ok) {
    return failure(id, "PATCH_FAILED", result.error.message);
  }

  return success(id, result.patch);
}

function handlePatchApply(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (
    !isRecord(params) ||
    !isNonEmptyString(params.patchId)
  ) {
    return invalidParams(
      id,
      "patch.apply requires a non-empty patchId.",
    );
  }

  const copilot = getCopilotSession(session);
  const preview = listPatches(copilot).find(
    (patch) => patch.id === params.patchId,
  );

  if (preview === undefined) {
    return failure(
      id,
      "NOT_FOUND",
      `Patch not found: ${params.patchId}`,
    );
  }

  const result = applyPatch(copilot, params.patchId, {
    approved: true,
  });

  if (!result.ok) {
    return failure(id, "PATCH_FAILED", result.error.message);
  }

  const responseResult: PatchApplyResult = {
    revision: result.revision,
    appliedPatchId: result.patchId,
    changeCount: preview.changeCount,
  };
  return success(id, responseResult);
}

function handlePatchCancel(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (
    !isRecord(params) ||
    !isNonEmptyString(params.patchId)
  ) {
    return invalidParams(
      id,
      "patch.cancel requires a non-empty patchId.",
    );
  }

  const result: PatchCancelResult = {
    cancelled: cancelPatch(
      getCopilotSession(session),
      params.patchId,
    ),
  };
  return success(id, result);
}

function handlePatchList(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (!hasNoParams(params)) {
    return invalidParams(id, "patch.list does not accept parameters.");
  }

  const result: PatchListResult = {
    patches: listPatches(getCopilotSession(session)),
  };
  return success(id, result);
}

function handleMidiExport(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (!hasNoParams(params)) {
    return invalidParams(id, "export.midi does not accept parameters.");
  }

  const xml = session.document.serialize();
  const divisions = musicXmlDivisions(xml);
  const tempoBpm = scoreTempoBpm(xml);
  const bytes = scoreToMidi(session.document.score, {
    divisions,
    tempoBpm,
  });

  const result: MidiExportResult = {
    base64: encodeBase64(bytes),
    byteLength: bytes.length,
    tempoBpm,
    divisions,
  };
  return success(id, result);
}

function handleQualityCheck(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (!hasNoParams(params)) {
    return invalidParams(id, "quality.check does not accept parameters.");
  }

  const xml = session.document.serialize();
  const result: QualityGateReport = runQualityGate({
    xml,
    divisions: musicXmlDivisions(xml),
  });
  return success(id, result);
}

function handleAuditLog(
  session: AgentSession,
  id: string,
  params: unknown,
): AgentResponse {
  if (!hasNoParams(params)) {
    return invalidParams(id, "audit.log does not accept parameters.");
  }

  const result: AuditLogResult = {
    entries: session.audit.map((entry) => ({ ...entry })),
  };
  return success(id, result);
}

function getCopilotSession(
  session: AgentSession,
): CopilotSession {
  let copilot = copilotSessions.get(session);

  if (copilot === undefined) {
    copilot = createCopilotSession(session.document, {
      permission: session.permission,
    });
    copilotSessions.set(session, copilot);
  }

  return copilot;
}

function checkExpectedRevision(
  session: AgentSession,
  id: string,
  value: unknown,
): AgentResponse | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (!Number.isInteger(value) || (value as number) < 0) {
    return invalidParams(
      id,
      "expectedRevision must be a non-negative integer.",
    );
  }

  if (value !== session.document.revision) {
    return failure(
      id,
      "STALE_REVISION",
      `Expected revision ${String(value)}, but the current revision is ${session.document.revision}.`,
    );
  }

  return undefined;
}

function isPublicTransaction(
  value: unknown,
): value is Transaction {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    Number.isInteger(value.baseRevision) &&
    (value.baseRevision as number) >= 0 &&
    Array.isArray(value.commands) &&
    value.commands.length > 0 &&
    value.commands.every(isPublicEnvelope)
  );
}

function isPublicEnvelope(
  value: unknown,
): value is PublicCommandEnvelope {
  if (
    !isRecord(value) ||
    !isNonEmptyString(value.id) ||
    !Number.isInteger(value.baseRevision) ||
    (value.baseRevision as number) < 0 ||
    !isRecord(value.command)
  ) {
    return false;
  }

  return (
    typeof value.command.type === "string" &&
    PUBLIC_COMMAND_TYPES.has(value.command.type)
  );
}

function historyResult(
  session: AgentSession,
): HistoryResult {
  return {
    revision: session.document.revision,
    canUndo: session.document.canUndo,
    canRedo: session.document.canRedo,
  };
}

function success(
  id: string,
  result: unknown,
): AgentResponse {
  return {
    id,
    ok: true,
    result,
  };
}

function failure(
  id: string,
  code: AgentErrorCode,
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

function invalidParams(
  id: string,
  message: string,
): AgentResponse {
  return failure(id, "INVALID_PARAMS", message);
}

function assertPermission(
  value: unknown,
): asserts value is AgentPermission {
  if (
    value !== "read" &&
    value !== "propose" &&
    value !== "apply"
  ) {
    throw new Error(`Invalid agent permission: ${String(value)}`);
  }
}

function hasNoParams(value: unknown): boolean {
  return (
    value === undefined ||
    (isRecord(value) && Object.keys(value).length === 0)
  );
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

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error);
}

function musicXmlDivisions(xml: string): number {
  const match = xml.match(
    /<(?:[\w.-]+:)?divisions\b[^>]*>\s*(\d+)\s*<\/(?:[\w.-]+:)?divisions\s*>/i,
  );
  const value = match ? Number(match[1]) : 1;
  return Number.isSafeInteger(value) && value > 0 ? value : 1;
}

function scoreTempoBpm(xml: string): number {
  const match = xml.match(
    /<(?:[\w.-]+:)?per-minute\b[^>]*>\s*(\d+)\s*<\/(?:[\w.-]+:)?per-minute\s*>/i,
  );
  const value = match ? Number(match[1]) : 120;
  return Number.isSafeInteger(value) && value > 0 && value <= 1000
    ? value
    : 120;
}

function encodeBase64(bytes: Uint8Array): string {
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let encoded = "";

  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const hasSecond = index + 1 < bytes.length;
    const hasThird = index + 2 < bytes.length;
    const second = hasSecond ? bytes[index + 1] : 0;
    const third = hasThird ? bytes[index + 2] : 0;
    const combined = (first << 16) | (second << 8) | third;

    encoded += alphabet[(combined >>> 18) & 63];
    encoded += alphabet[(combined >>> 12) & 63];
    encoded += hasSecond
      ? alphabet[(combined >>> 6) & 63]
      : "=";
    encoded += hasThird
      ? alphabet[combined & 63]
      : "=";
  }

  return encoded;
}
