const DEFAULT_SIDECAR_BASE_URL = 'http://127.0.0.1:8787';

export function resolveSidecarBaseUrl(
  env?: Record<string, string | undefined>,
): string {
  const configuredUrl = env?.VITE_SIDECAR_URL?.trim();

  if (!configuredUrl) {
    return DEFAULT_SIDECAR_BASE_URL;
  }

  return configuredUrl.replace(/\/+$/, '');
}

const viteEnv = (
  import.meta as ImportMeta & {
    env?: Record<string, string | undefined>;
  }
)?.env;

export const SIDECAR_BASE_URL = resolveSidecarBaseUrl(viteEnv);

export function sidecarUnreachableMessage(): string {
  if (SIDECAR_BASE_URL === DEFAULT_SIDECAR_BASE_URL) {
    return (
      `YouTube 초안 사이드카에 연결할 수 없습니다. ` +
      `시도한 주소: ${SIDECAR_BASE_URL}. ` +
      '사이드카를 시작하세요: ' +
      'venv/bin/python -m youtube_draft.server'
    );
  }

  return (
    `YouTube 초안 사이드카에 연결할 수 없습니다. ` +
    `시도한 주소: ${SIDECAR_BASE_URL}. ` +
    '사이드카가 실행 중인지 확인하고 ' +
    'VITE_SIDECAR_URL이 해당 주소를 가리키는지 확인하세요.'
  );
}

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'youtu.be',
  'music.youtube.com',
]);

export interface YoutubeJobError {
  reason: string;
  message: string;
}

export interface YoutubeJobResult {
  musicxml_path: string;
  note_count: number;
  measure_count: number;
  tempo_bpm: number;
  duration_sec: number;
}

export interface YoutubeJobStatus {
  job_id: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  stage: 'ingest' | 'transcribe' | 'beat' | 'engrave' | null;
  source_url: string;
  tempo_bpm: number | null;
  tempo_source: 'measured' | 'supplied' | null;
  voices_per_hand: number;
  error: YoutubeJobError | null;
  result: YoutubeJobResult | null;
  created_at: string;
  updated_at: string;
}

export class YoutubeClientError extends Error {
  readonly reason: string;

  constructor(reason: string, message: string) {
    super(message);
    this.name = 'YoutubeClientError';
    this.reason = reason;
  }
}

type CreateDraftOptions = {
  tempoBpm?: number;
  voicesPerHand?: number;
};

type ErrorPayload = {
  detail?: unknown;
  reason?: unknown;
  message?: unknown;
};

export function isSupportedYoutubeUrl(sourceUrl: string): boolean {
  try {
    const url = new URL(sourceUrl.trim());
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      ALLOWED_YOUTUBE_HOSTS.has(url.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

function unreachableError(): YoutubeClientError {
  return new YoutubeClientError(
    'sidecar_unreachable',
    sidecarUnreachableMessage(),
  );
}

async function performFetch(
  fetchFn: typeof fetch,
  input: string,
  init?: RequestInit,
): Promise<Response> {
  try {
    return await fetchFn(input, init);
  } catch {
    throw unreachableError();
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function stringProperty(
  value: unknown,
  property: string,
): string | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const propertyValue = (value as Record<string, unknown>)[property];
  return typeof propertyValue === 'string' ? propertyValue : null;
}

function serverErrorFromPayload(
  payload: unknown,
  fallbackReason: string,
  fallbackMessage: string,
): YoutubeClientError {
  const topLevelReason = stringProperty(payload, 'reason');
  const topLevelMessage = stringProperty(payload, 'message');

  if (typeof payload === 'object' && payload !== null) {
    const detail = (payload as ErrorPayload).detail;

    if (typeof detail === 'object' && detail !== null) {
      const nestedReason =
        stringProperty(detail, 'reason') ??
        stringProperty(detail, 'detail');
      const nestedMessage = stringProperty(detail, 'message');

      return new YoutubeClientError(
        nestedReason ?? topLevelReason ?? fallbackReason,
        nestedMessage ?? topLevelMessage ?? fallbackMessage,
      );
    }

    if (typeof detail === 'string') {
      return new YoutubeClientError(
        detail === 'job_not_found' ? 'job_not_found' : fallbackReason,
        topLevelMessage ?? detail,
      );
    }
  }

  return new YoutubeClientError(
    topLevelReason ?? fallbackReason,
    topLevelMessage ?? fallbackMessage,
  );
}

async function errorForResponse(
  response: Response,
  fallbackReason: string,
  fallbackMessage: string,
): Promise<YoutubeClientError> {
  const payload = await readJson(response);
  return serverErrorFromPayload(
    payload,
    fallbackReason,
    fallbackMessage,
  );
}

export async function createDraftJob(
  sourceUrl: string,
  opts: CreateDraftOptions = {},
  fetchFn: typeof fetch = fetch,
): Promise<{ jobId: string }> {
  const trimmedUrl = sourceUrl.trim();

  if (!isSupportedYoutubeUrl(trimmedUrl)) {
    throw new YoutubeClientError(
      'invalid_url',
      '지원되는 YouTube 링크를 입력하세요.',
    );
  }

  const body: {
    source_url: string;
    tempo_bpm?: number;
    voices_per_hand?: number;
  } = {
    source_url: trimmedUrl,
  };

  if (opts.tempoBpm !== undefined) {
    body.tempo_bpm = opts.tempoBpm;
  }

  if (opts.voicesPerHand !== undefined) {
    body.voices_per_hand = opts.voicesPerHand;
  }

  const response = await performFetch(
    fetchFn,
    `${SIDECAR_BASE_URL}/jobs`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
  );

  if (!response.ok) {
    if (response.status === 422) {
      throw await errorForResponse(
        response,
        'invalid_url',
        'Not a supported YouTube video URL',
      );
    }

    throw await errorForResponse(
      response,
      'request_failed',
      `초안 작업을 만들지 못했습니다. (HTTP ${response.status})`,
    );
  }

  const payload = await readJson(response);
  const jobId = stringProperty(payload, 'job_id');

  if (jobId === null) {
    throw new YoutubeClientError(
      'invalid_response',
      '사이드카가 유효한 job_id를 반환하지 않았습니다.',
    );
  }

  return { jobId };
}

export async function getDraftJob(
  jobId: string,
  fetchFn: typeof fetch = fetch,
): Promise<YoutubeJobStatus> {
  const response = await performFetch(
    fetchFn,
    `${SIDECAR_BASE_URL}/jobs/${encodeURIComponent(jobId)}`,
  );

  if (!response.ok) {
    if (response.status === 404) {
      throw new YoutubeClientError(
        'job_not_found',
        'job_not_found',
      );
    }

    throw await errorForResponse(
      response,
      'request_failed',
      `초안 작업 상태를 가져오지 못했습니다. (HTTP ${response.status})`,
    );
  }

  return (await readJson(response)) as YoutubeJobStatus;
}

export async function fetchDraftMusicXml(
  jobId: string,
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  const response = await performFetch(
    fetchFn,
    `${SIDECAR_BASE_URL}/jobs/${encodeURIComponent(jobId)}/musicxml`,
  );

  if (!response.ok) {
    if (response.status === 404) {
      throw new YoutubeClientError(
        'job_not_found',
        'job_not_found',
      );
    }

    if (response.status === 409) {
      throw new YoutubeClientError(
        'job_not_done',
        'job_not_done',
      );
    }

    throw await errorForResponse(
      response,
      'request_failed',
      `MusicXML을 가져오지 못했습니다. (HTTP ${response.status})`,
    );
  }

  try {
    return await response.text();
  } catch {
    throw unreachableError();
  }
}

export async function checkSidecarHealth(
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const response = await fetchFn(`${SIDECAR_BASE_URL}/health`);
    if (!response.ok) {
      return false;
    }

    const payload = await readJson(response);
    return stringProperty(payload, 'status') === 'ok';
  } catch {
    return false;
  }
}
