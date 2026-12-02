import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { JSDOM } from 'jsdom';

import {
  YOUTUBE_PANEL_CLASSES,
  createYoutubePanel,
  type YoutubePanelClient,
} from './youtube-panel.ts';
import {
  YoutubeClientError,
  type YoutubeJobStatus,
} from './youtube-client.ts';

let dom: JSDOM;
let host: HTMLElement;

beforeEach(() => {
  dom = new JSDOM(
    '<!doctype html><html><body><div id="host"></div></body></html>',
    { url: 'http://127.0.0.1:4173/' },
  );

  globalThis.window =
    dom.window as unknown as Window & typeof globalThis;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement =
    dom.window.HTMLElement as unknown as typeof HTMLElement;
  globalThis.HTMLInputElement =
    dom.window.HTMLInputElement as unknown as typeof HTMLInputElement;
  globalThis.HTMLButtonElement =
    dom.window.HTMLButtonElement as unknown as typeof HTMLButtonElement;
  globalThis.Event =
    dom.window.Event as unknown as typeof Event;

  host = document.getElementById('host')!;
});

afterEach(() => {
  dom.window.close();
});

function wait(milliseconds = 15): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

async function waitFor(
  condition: () => boolean,
  timeoutMs = 2000,
): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out waiting for condition');
    }
    await wait(5);
  }
}

function status(
  overrides: Partial<YoutubeJobStatus> = {},
): YoutubeJobStatus {
  return {
    job_id: 'job-123',
    status: 'queued',
    stage: null,
    source_url: 'https://youtu.be/abc',
    tempo_bpm: null,
    tempo_source: null,
    voices_per_hand: 3,
    error: null,
    result: null,
    created_at: '2026-11-30T00:00:00Z',
    updated_at: '2026-11-30T00:00:00Z',
    ...overrides,
  };
}

function fakeClient(
  overrides: Partial<YoutubePanelClient> = {},
): YoutubePanelClient {
  return {
    createDraftJob: async () => ({ jobId: 'job-123' }),
    getDraftJob: async () => status(),
    fetchDraftMusicXml: async () => '<score-partwise/>',
    ...overrides,
  };
}

function urlInput(): HTMLInputElement {
  return host.querySelector(
    `.${YOUTUBE_PANEL_CLASSES.urlInput}`,
  )!;
}

function tempoInput(): HTMLInputElement {
  return host.querySelector(
    `.${YOUTUBE_PANEL_CLASSES.tempoInput}`,
  )!;
}

function createButton(): HTMLButtonElement {
  return host.querySelector(
    `.${YOUTUBE_PANEL_CLASSES.createButton}`,
  )!;
}

function statusLine(): HTMLElement {
  return host.querySelector(
    `.${YOUTUBE_PANEL_CLASSES.status}`,
  )!;
}

function clickCreate(): void {
  createButton().dispatchEvent(
    new dom.window.MouseEvent('click', { bubbles: true }),
  );
}

test('initial render contains the URL input', () => {
  createYoutubePanel(
    host,
    { onDraftReady() {}, onLog() {} },
    { client: fakeClient() },
  );

  assert.equal(
    urlInput().placeholder,
    'YouTube 링크 붙여넣기',
  );
});

test('initial render contains the optional tempo input', () => {
  createYoutubePanel(
    host,
    { onDraftReady() {}, onLog() {} },
    { client: fakeClient() },
  );

  assert.equal(tempoInput().type, 'number');
  assert.equal(
    tempoInput().placeholder,
    '템포 (비워두면 자동 측정)',
  );
});

test('initial render has an enabled button and empty status', () => {
  createYoutubePanel(
    host,
    { onDraftReady() {}, onLog() {} },
    { client: fakeClient() },
  );

  assert.equal(createButton().textContent, '초안 만들기');
  assert.equal(createButton().disabled, false);
  assert.equal(statusLine().textContent, '');
});

test('empty URL shows the invalid URL message without creating a job', async () => {
  let createCalls = 0;

  createYoutubePanel(
    host,
    { onDraftReady() {}, onLog() {} },
    {
      client: fakeClient({
        createDraftJob: async () => {
          createCalls += 1;
          return { jobId: 'job-123' };
        },
      }),
    },
  );

  clickCreate();
  await wait(0);

  assert.equal(createCalls, 0);
  assert.match(
    statusLine().textContent ?? '',
    /YouTube 링크/,
  );
});

test('valid URL creates a job and disables the button', async () => {
  let receivedUrl = '';

  const handle = createYoutubePanel(
    host,
    { onDraftReady() {}, onLog() {} },
    {
      pollIntervalMs: 1000,
      client: fakeClient({
        createDraftJob: async (sourceUrl) => {
          receivedUrl = sourceUrl;
          return { jobId: 'job-123' };
        },
      }),
    },
  );

  urlInput().value = 'https://youtu.be/abc';
  clickCreate();
  await wait(0);

  assert.equal(receivedUrl, 'https://youtu.be/abc');
  assert.equal(createButton().disabled, true);
  assert.equal(statusLine().textContent, '대기 중 — job-123');
  handle.destroy();
});

test('tempo value is passed as an override', async () => {
  let receivedTempo: number | undefined;

  const handle = createYoutubePanel(
    host,
    { onDraftReady() {}, onLog() {} },
    {
      pollIntervalMs: 1000,
      client: fakeClient({
        createDraftJob: async (_sourceUrl, options) => {
          receivedTempo = options?.tempoBpm;
          return { jobId: 'job-123' };
        },
      }),
    },
  );

  urlInput().value = 'https://youtube.com/watch?v=abc';
  tempoInput().value = '108';
  clickCreate();
  await wait(0);

  assert.equal(receivedTempo, 108);
  handle.destroy();
});

test('polling updates the status for each server stage', async () => {
  const responses = [
    status({ status: 'queued', stage: null }),
    status({ status: 'running', stage: 'ingest' }),
    status({ status: 'running', stage: 'transcribe' }),
    status({ status: 'running', stage: 'beat' }),
    status({ status: 'running', stage: 'engrave' }),
  ];
  const seen: string[] = [];

  const handle = createYoutubePanel(
    host,
    {
      onDraftReady() {},
      onLog() {},
    },
    {
      pollIntervalMs: 3,
      client: fakeClient({
        getDraftJob: async () =>
          responses.shift() ??
          status({ status: 'running', stage: 'engrave' }),
      }),
    },
  );

  const observer = new dom.window.MutationObserver(() => {
    seen.push(statusLine().textContent ?? '');
  });
  try {
    observer.observe(statusLine(), {
      childList: true,
      subtree: true,
      characterData: true,
    });

    urlInput().value = 'https://youtu.be/abc';
    clickCreate();
    // Fixed 35ms was too tight under full-suite load: timers slip and the
    // observer lags, so wait for all five stages instead of a fixed time.
    await waitFor(() =>
      ['대기 중', '다운로드 중', '전사 중', '템포 분석 중', '악보 만드는 중'].every(
        (stage) => seen.some((value) => value.includes(stage)),
      ),
    );

    assert.ok(seen.some((value) => value.includes('대기 중')));
    assert.ok(seen.some((value) => value.includes('다운로드 중')));
    assert.ok(seen.some((value) => value.includes('전사 중')));
    assert.ok(seen.some((value) => value.includes('템포 분석 중')));
    assert.ok(
      seen.some((value) => value.includes('악보 만드는 중')),
    );
  } finally {
    // The mock never returns a terminal status, so the poll loop only
    // stops here. destroy() must run even when an assertion above throws,
    // or the live timer keeps the test process alive forever.
    observer.disconnect();
    handle.destroy();
  }
});

test('done job opens the exact MusicXML once with the job id filename', async () => {
  const ready: Array<{ xml: string; fileName: string }> = [];
  const xml = '<score-partwise><part-list/></score-partwise>';

  createYoutubePanel(
    host,
    {
      onDraftReady(receivedXml, fileName) {
        ready.push({ xml: receivedXml, fileName });
      },
      onLog() {},
    },
    {
      pollIntervalMs: 2,
      client: fakeClient({
        getDraftJob: async () =>
          status({
            status: 'done',
            stage: 'engrave',
            result: {
              musicxml_path: '/tmp/result.musicxml',
              note_count: 42,
              measure_count: 8,
              tempo_bpm: 120,
              duration_sec: 16,
            },
          }),
        fetchDraftMusicXml: async () => xml,
      }),
    },
  );

  urlInput().value = 'https://youtu.be/abc';
  clickCreate();
  await wait(15);

  assert.deepEqual(ready, [
    {
      xml,
      fileName: 'youtube-draft-job-123.musicxml',
    },
  ]);
  assert.equal(
    statusLine().textContent,
    '초안 완성 — 42음 · 8마디',
  );
});

test('failed job displays the server reason and message verbatim', async () => {
  createYoutubePanel(
    host,
    { onDraftReady() {}, onLog() {} },
    {
      pollIntervalMs: 2,
      client: fakeClient({
        getDraftJob: async () =>
          status({
            status: 'failed',
            stage: 'transcribe',
            error: {
              reason: 'transcription_failed',
              message: 'GPU exploded exactly as reported',
            },
          }),
      }),
    },
  );

  urlInput().value = 'https://youtu.be/abc';
  clickCreate();
  await wait(15);

  assert.equal(
    statusLine().textContent,
    '실패 — transcription_failed: GPU exploded exactly as reported',
  );
  assert.equal(createButton().disabled, false);
});

test('sidecar unreachable error shows the start command', async () => {
  createYoutubePanel(
    host,
    { onDraftReady() {}, onLog() {} },
    {
      client: fakeClient({
        createDraftJob: async () => {
          throw new YoutubeClientError(
            'sidecar_unreachable',
            'YouTube 초안 사이드카를 시작하세요: ' +
              'venv/bin/python -m youtube_draft.server',
          );
        },
      }),
    },
  );

  urlInput().value = 'https://youtu.be/abc';
  clickCreate();
  await wait(0);

  assert.match(
    statusLine().textContent ?? '',
    /venv\/bin\/python -m youtube_draft\.server/,
  );
  assert.equal(createButton().disabled, false);
});

test('setSidecarAvailable controls availability and status', () => {
  const handle = createYoutubePanel(
    host,
    { onDraftReady() {}, onLog() {} },
    { client: fakeClient() },
  );

  handle.setSidecarAvailable(false);
  assert.equal(createButton().disabled, true);
  assert.match(
    statusLine().textContent ?? '',
    /venv\/bin\/python -m youtube_draft\.server/,
  );

  handle.setSidecarAvailable(true);
  assert.equal(createButton().disabled, false);
  assert.equal(statusLine().textContent, '');
});

test('destroy stops polling and removes the panel', async () => {
  let polls = 0;

  const handle = createYoutubePanel(
    host,
    { onDraftReady() {}, onLog() {} },
    {
      pollIntervalMs: 3,
      client: fakeClient({
        getDraftJob: async () => {
          polls += 1;
          return status({
            status: 'running',
            stage: 'ingest',
          });
        },
      }),
    },
  );

  urlInput().value = 'https://youtu.be/abc';
  clickCreate();
  await wait(12);

  handle.destroy();
  const pollsAtDestroy = polls;
  await wait(20);

  assert.equal(polls, pollsAtDestroy);
  assert.equal(host.childElementCount, 0);
});