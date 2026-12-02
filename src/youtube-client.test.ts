import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SIDECAR_BASE_URL,
  YoutubeClientError,
  checkSidecarHealth,
  createDraftJob,
  fetchDraftMusicXml,
  getDraftJob,
  resolveSidecarBaseUrl,
} from './youtube-client.ts';

function jsonResponse(
  body: unknown,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
    },
  });
}

function errorReason(error: unknown): string | undefined {
  return error instanceof YoutubeClientError
    ? error.reason
    : undefined;
}

const completeStatus = {
  job_id: 'abc123',
  status: 'done' as const,
  stage: 'engrave' as const,
  source_url: 'https://youtu.be/video',
  tempo_bpm: 120,
  tempo_source: 'measured' as const,
  voices_per_hand: 3,
  error: null,
  result: {
    musicxml_path: '/tmp/draft.musicxml',
    note_count: 20,
    measure_count: 4,
    tempo_bpm: 120,
    duration_sec: 8,
  },
  created_at: '2026-11-30T00:00:00Z',
  updated_at: '2026-11-30T00:01:00Z',
};

test('resolveSidecarBaseUrl uses the configured URL as-is', () => {
  assert.equal(
    resolveSidecarBaseUrl({
      VITE_SIDECAR_URL: 'https://sidecar.example.com',
    }),
    'https://sidecar.example.com',
  );
});

test('resolveSidecarBaseUrl trims whitespace and trailing slashes', () => {
  assert.equal(
    resolveSidecarBaseUrl({
      VITE_SIDECAR_URL: '  https://sidecar.example.com///  ',
    }),
    'https://sidecar.example.com',
  );
});

test('resolveSidecarBaseUrl falls back for an empty URL', () => {
  assert.equal(
    resolveSidecarBaseUrl({ VITE_SIDECAR_URL: '   ' }),
    'http://127.0.0.1:8787',
  );
});

test('resolveSidecarBaseUrl falls back for undefined env', () => {
  assert.equal(
    resolveSidecarBaseUrl(undefined),
    'http://127.0.0.1:8787',
  );
});

test('createDraftJob posts the expected URL and body', async () => {
  let receivedUrl = '';
  let receivedInit: RequestInit | undefined;

  const fakeFetch: typeof fetch = async (input, init) => {
    receivedUrl = String(input);
    receivedInit = init;
    return jsonResponse(
      { job_id: 'job-1', status: 'queued' },
      202,
    );
  };

  await createDraftJob(
    ' https://www.youtube.com/watch?v=abc ',
    { tempoBpm: 96, voicesPerHand: 2 },
    fakeFetch,
  );

  assert.equal(receivedUrl, `${SIDECAR_BASE_URL}/jobs`);
  assert.equal(receivedInit?.method, 'POST');
  assert.deepEqual(
    JSON.parse(String(receivedInit?.body)),
    {
      source_url: 'https://www.youtube.com/watch?v=abc',
      tempo_bpm: 96,
      voices_per_hand: 2,
    },
  );
});

test('createDraftJob returns the job id', async () => {
  const fakeFetch: typeof fetch = async () =>
    jsonResponse(
      { job_id: 'created-job', status: 'queued' },
      202,
    );

  assert.deepEqual(
    await createDraftJob(
      'https://youtu.be/abc',
      {},
      fakeFetch,
    ),
    { jobId: 'created-job' },
  );
});

test('invalid URL throws before fetch is called', async () => {
  let calls = 0;
  const fakeFetch: typeof fetch = async () => {
    calls += 1;
    return jsonResponse({});
  };

  await assert.rejects(
    createDraftJob(
      'https://example.com/video',
      {},
      fakeFetch,
    ),
    (error) => errorReason(error) === 'invalid_url',
  );
  assert.equal(calls, 0);
});

test('non-http YouTube URL is rejected before fetch', async () => {
  let calls = 0;
  const fakeFetch: typeof fetch = async () => {
    calls += 1;
    return jsonResponse({});
  };

  await assert.rejects(
    createDraftJob(
      'ftp://youtube.com/video',
      {},
      fakeFetch,
    ),
    (error) => errorReason(error) === 'invalid_url',
  );
  assert.equal(calls, 0);
});

test('music.youtube.com URL is accepted', async () => {
  let calls = 0;
  const fakeFetch: typeof fetch = async () => {
    calls += 1;
    return jsonResponse(
      { job_id: 'music-job', status: 'queued' },
      202,
    );
  };

  await createDraftJob(
    'https://music.youtube.com/watch?v=abc',
    {},
    fakeFetch,
  );
  assert.equal(calls, 1);
});

test('create 422 uses the server reason and message', async () => {
  const fakeFetch: typeof fetch = async () =>
    jsonResponse(
      {
        detail: {
          reason: 'invalid_url',
          message: 'Not a supported YouTube video URL',
        },
      },
      422,
    );

  await assert.rejects(
    createDraftJob(
      'https://youtube.com/watch?v=abc',
      {},
      fakeFetch,
    ),
    (error) =>
      error instanceof YoutubeClientError &&
      error.reason === 'invalid_url' &&
      error.message === 'Not a supported YouTube video URL',
  );
});

test('getDraftJob returns the parsed status', async () => {
  const fakeFetch: typeof fetch = async () =>
    jsonResponse(completeStatus);

  assert.deepEqual(
    await getDraftJob('abc123', fakeFetch),
    completeStatus,
  );
});

test('getDraftJob requests the job endpoint', async () => {
  let receivedUrl = '';
  const fakeFetch: typeof fetch = async (input) => {
    receivedUrl = String(input);
    return jsonResponse(completeStatus);
  };

  await getDraftJob('job/id', fakeFetch);
  assert.equal(
    receivedUrl,
    `${SIDECAR_BASE_URL}/jobs/job%2Fid`,
  );
});

test('fetchDraftMusicXml returns response text', async () => {
  const xml = '<score-partwise version="4.0"/>';
  const fakeFetch: typeof fetch = async () =>
    new Response(xml, {
      status: 200,
      headers: { 'Content-Type': 'application/xml' },
    });

  assert.equal(
    await fetchDraftMusicXml('abc123', fakeFetch),
    xml,
  );
});

test('fetchDraftMusicXml maps 409 to job_not_done', async () => {
  const fakeFetch: typeof fetch = async () =>
    jsonResponse(
      {
        detail: {
          detail: 'job_not_done',
          status: 'running',
        },
      },
      409,
    );

  await assert.rejects(
    fetchDraftMusicXml('abc123', fakeFetch),
    (error) => errorReason(error) === 'job_not_done',
  );
});

test('getDraftJob maps 404 to job_not_found', async () => {
  const fakeFetch: typeof fetch = async () =>
    jsonResponse({ detail: 'job_not_found' }, 404);

  await assert.rejects(
    getDraftJob('missing', fakeFetch),
    (error) => errorReason(error) === 'job_not_found',
  );
});

test('fetchDraftMusicXml maps 404 to job_not_found', async () => {
  const fakeFetch: typeof fetch = async () =>
    jsonResponse({ detail: 'job_not_found' }, 404);

  await assert.rejects(
    fetchDraftMusicXml('missing', fakeFetch),
    (error) => errorReason(error) === 'job_not_found',
  );
});

test('fetch throwing maps to sidecar_unreachable', async () => {
  const fakeFetch: typeof fetch = async () => {
    throw new TypeError('connection refused');
  };

  await assert.rejects(
    getDraftJob('abc123', fakeFetch),
    (error) =>
      error instanceof YoutubeClientError &&
      error.reason === 'sidecar_unreachable' &&
      error.message.includes(
        'venv/bin/python -m youtube_draft.server',
      ),
  );
});

test('sidecar_unreachable message contains the attempted base URL', async () => {
  const fakeFetch: typeof fetch = async () => {
    throw new TypeError('connection refused');
  };

  await assert.rejects(
    getDraftJob('abc123', fakeFetch),
    (error) =>
      error instanceof YoutubeClientError &&
      error.reason === 'sidecar_unreachable' &&
      error.message.includes(SIDECAR_BASE_URL),
  );
});

test('health returns true for an ok response', async () => {
  const fakeFetch: typeof fetch = async () =>
    jsonResponse({ status: 'ok' });

  assert.equal(
    await checkSidecarHealth(fakeFetch),
    true,
  );
});

test('health returns false for a non-ok status body', async () => {
  const fakeFetch: typeof fetch = async () =>
    jsonResponse({ status: 'starting' });

  assert.equal(
    await checkSidecarHealth(fakeFetch),
    false,
  );
});

test('health returns false when fetch throws', async () => {
  const fakeFetch: typeof fetch = async () => {
    throw new TypeError('connection refused');
  };

  assert.equal(
    await checkSidecarHealth(fakeFetch),
    false,
  );
});
