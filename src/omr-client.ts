// app/src/omr-client.ts
import { SIDECAR_BASE_URL } from "./youtube-client.ts";

export type OmrJobStatus =
  | "queued"
  | "preparing"
  | "recognizing"
  | "validating"
  | "ready"
  | "needs_review"
  | "failed";

export interface OmrJob {
  job_id: string;
  status: OmrJobStatus;
  stage: string | null;
  filename: string;
  page_count: number;
  pages: {
    page: number;
    status: string;
    error: string | null;
  }[];
  error: {
    reason: string;
    message: string;
    page: number | null;
    retryable: boolean;
  } | null;
  result: {
    part_count: number;
    measure_count: number;
    note_count: number;
    pages_recognized: number;
    pages_failed: number;
    issues?: OmrIssue[];
    fixes?: OmrFix[];
  } | null;
  created_at: string;
  updated_at: string;
}

export interface OmrIssue { kind: string; severity: string; part_index: number; measure: string | number | null; voice: string | number | null; message: string; candidates?: { midi: number; label: string }[] }
export interface OmrFix { kind: string; part_index: number; measure: string | number | null; before: string; after: string; message: string }
export class OmrClientError extends Error {
  readonly reason: string;

  constructor(reason: string, message: string) {
    super(message);
    this.name = "OmrClientError";
    this.reason = reason;
  }
}

type FetchLike = typeof fetch;

const JOB_STATUSES: ReadonlySet<string> = new Set<OmrJobStatus>([
  "queued",
  "preparing",
  "recognizing",
  "validating",
  "ready",
  "needs_review",
  "failed",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function isOmrPage(value: unknown): value is OmrJob["pages"][number] {
  return (
    isRecord(value) &&
    typeof value.page === "number" &&
    Number.isInteger(value.page) &&
    value.page >= 1 &&
    typeof value.status === "string" &&
    isNullableString(value.error)
  );
}

function isOmrError(value: unknown): value is NonNullable<OmrJob["error"]> {
  return (
    isRecord(value) &&
    typeof value.reason === "string" &&
    typeof value.message === "string" &&
    isNullableNumber(value.page) &&
    typeof value.retryable === "boolean"
  );
}

function isOmrResult(value: unknown): value is NonNullable<OmrJob["result"]> {
  return (
    isRecord(value) &&
    typeof value.part_count === "number" &&
    Number.isInteger(value.part_count) &&
    value.part_count >= 0 &&
    typeof value.measure_count === "number" &&
    Number.isInteger(value.measure_count) &&
    value.measure_count >= 0 &&
    typeof value.note_count === "number" &&
    Number.isInteger(value.note_count) &&
    value.note_count >= 0 &&
    typeof value.pages_recognized === "number" &&
    Number.isInteger(value.pages_recognized) &&
    value.pages_recognized >= 0 &&
    typeof value.pages_failed === "number" &&
    Number.isInteger(value.pages_failed) &&
    value.pages_failed >= 0
  );
}

export function isOmrJob(value: unknown): value is OmrJob {
  return (
    isRecord(value) &&
    typeof value.job_id === "string" &&
    typeof value.status === "string" &&
    JOB_STATUSES.has(value.status) &&
    isNullableString(value.stage) &&
    typeof value.filename === "string" &&
    typeof value.page_count === "number" &&
    Number.isInteger(value.page_count) &&
    value.page_count >= 0 &&
    Array.isArray(value.pages) &&
    value.pages.every(isOmrPage) &&
    (value.error === null || isOmrError(value.error)) &&
    (value.result === null || isOmrResult(value.result)) &&
    typeof value.created_at === "string" &&
    typeof value.updated_at === "string"
  );
}

function endpoint(path: string): string {
  return `${SIDECAR_BASE_URL.replace(/\/+$/, "")}${path}`;
}

function errorMessage(value: unknown, fallback: string): string {
  if (!isRecord(value)) {
    return fallback;
  }
  if (typeof value.message === "string") {
    return value.message;
  }
  if (isRecord(value.error) && typeof value.error.message === "string") {
    return value.error.message;
  }
  if (typeof value.detail === "string") {
    return value.detail;
  }
  return fallback;
}

function errorReason(value: unknown, fallback: string): string {
  if (!isRecord(value)) {
    return fallback;
  }
  if (typeof value.reason === "string") {
    return value.reason;
  }
  if (isRecord(value.error) && typeof value.error.reason === "string") {
    return value.error.reason;
  }
  return fallback;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new OmrClientError(
      "bad_response",
      "OMR sidecar returned a non-JSON response.",
    );
  }
}

async function readJobResponse(response: Response): Promise<OmrJob> {
  const body = await readJson(response);

  if (!response.ok) {
    throw new OmrClientError(
      errorReason(body, `http_${response.status}`),
      errorMessage(body, `OMR request failed with HTTP ${response.status}.`),
    );
  }

  if (!isOmrJob(body)) {
    throw new OmrClientError(
      "bad_response",
      "OMR sidecar returned an invalid job response.",
    );
  }

  return body;
}

async function execute(
  fetchFn: FetchLike,
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  try {
    return await fetchFn(input, init);
  } catch (error) {
    if (error instanceof OmrClientError) {
      throw error;
    }
    const detail = error instanceof Error ? ` ${error.message}` : "";
    throw new OmrClientError(
      "sidecar_unreachable",
      `Could not reach the OMR sidecar.${detail}`,
    );
  }
}

export async function createOmrJob(
  file: File,
  pages: { page: number; rotation: number }[],
  fetchFn: FetchLike = fetch,
): Promise<OmrJob> {
  const form = new FormData();
  form.append("file", file);
  form.append("pages", JSON.stringify(pages));

  const response = await execute(fetchFn, endpoint("/omr/jobs"), {
    method: "POST",
    body: form,
  });
  return readJobResponse(response);
}

export async function getOmrJob(
  jobId: string,
  fetchFn: FetchLike = fetch,
): Promise<OmrJob> {
  const response = await execute(
    fetchFn,
    endpoint(`/omr/jobs/${encodeURIComponent(jobId)}`),
    { method: "GET" },
  );
  return readJobResponse(response);
}

export async function retryOmrJob(
  jobId: string,
  fetchFn: FetchLike = fetch,
): Promise<OmrJob> {
  const response = await execute(
    fetchFn,
    endpoint(`/omr/jobs/${encodeURIComponent(jobId)}/retry`),
    { method: "POST" },
  );
  return readJobResponse(response);
}

export async function fetchOmrMusicXml(
  jobId: string,
  fetchFn: FetchLike = fetch,
): Promise<string> {
  const response = await execute(
    fetchFn,
    endpoint(`/omr/jobs/${encodeURIComponent(jobId)}/musicxml`),
    { method: "GET" },
  );

  if (!response.ok) {
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const body = await readJson(response);
      throw new OmrClientError(
        errorReason(body, `http_${response.status}`),
        errorMessage(
          body,
          `MusicXML request failed with HTTP ${response.status}.`,
        ),
      );
    }

    throw new OmrClientError(
      `http_${response.status}`,
      `MusicXML request failed with HTTP ${response.status}.`,
    );
  }

  try {
    return await response.text();
  } catch {
    throw new OmrClientError(
      "bad_response",
      "OMR sidecar returned an unreadable MusicXML response.",
    );
  }
}

export function omrStageIndex(status: OmrJobStatus): number {
  switch (status) {
    case "queued":
    case "preparing":
      return 0;
    case "recognizing":
      return 1;
    case "validating":
      return 2;
    case "ready":
    case "needs_review":
      return 4;
    case "failed":
      return -1;
  }
}
