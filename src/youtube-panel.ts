import {
  createDraftJob,
  fetchDraftMusicXml,
  getDraftJob,
  YoutubeClientError,
  type YoutubeJobStatus,
} from './youtube-client.ts';

export const YOUTUBE_PANEL_CLASSES = {
  root: 'yt-panel',
  controls: 'yt-controls',
  urlInput: 'yt-url-input',
  tempoInput: 'yt-tempo-input',
  createButton: 'yt-create-button',
  status: 'yt-status',
} as const;

export interface YoutubePanelCallbacks {
  onDraftReady(xml: string, fileName: string): void;
  onLog(message: string): void;
}

export interface YoutubePanelHandle {
  setSidecarAvailable(available: boolean): void;
  destroy(): void;
}

export interface YoutubePanelClient {
  createDraftJob: typeof createDraftJob;
  getDraftJob: typeof getDraftJob;
  fetchDraftMusicXml: typeof fetchDraftMusicXml;
}

export interface YoutubePanelDependencies {
  client?: YoutubePanelClient;
  pollIntervalMs?: number;
}

const DEFAULT_CLIENT: YoutubePanelClient = {
  createDraftJob,
  getDraftJob,
  fetchDraftMusicXml,
};

const STAGE_LABELS: Record<string, string> = {
  queued: '대기 중',
  ingest: '다운로드 중',
  transcribe: '전사 중',
  beat: '템포 분석 중',
  engrave: '악보 만드는 중',
};

function formatError(error: unknown): string {
  if (error instanceof YoutubeClientError) {
    return error.message;
  }

  return error instanceof Error ? error.message : String(error);
}

function statusForJob(job: YoutubeJobStatus): string {
  const stage =
    job.status === 'queued'
      ? STAGE_LABELS.queued
      : STAGE_LABELS[job.stage ?? ''] ?? '대기 중';

  return `${stage} — ${job.job_id}`;
}

export function createYoutubePanel(
  container: HTMLElement,
  callbacks: YoutubePanelCallbacks,
  deps: YoutubePanelDependencies = {},
): YoutubePanelHandle {
  const client = deps.client ?? DEFAULT_CLIENT;
  const pollIntervalMs = deps.pollIntervalMs ?? 2000;

  const root = document.createElement('section');
  root.className = YOUTUBE_PANEL_CLASSES.root;

  const controls = document.createElement('div');
  controls.className = YOUTUBE_PANEL_CLASSES.controls;

  const urlInput = document.createElement('input');
  urlInput.type = 'url';
  urlInput.className = YOUTUBE_PANEL_CLASSES.urlInput;
  urlInput.placeholder = 'YouTube 링크 붙여넣기';
  urlInput.setAttribute('aria-label', 'YouTube 링크');

  const tempoInput = document.createElement('input');
  tempoInput.type = 'number';
  tempoInput.className = YOUTUBE_PANEL_CLASSES.tempoInput;
  tempoInput.placeholder = '템포 (비워두면 자동 측정)';
  tempoInput.min = '0';
  tempoInput.step = 'any';
  tempoInput.setAttribute('aria-label', '템포');

  const createButton = document.createElement('button');
  createButton.type = 'button';
  createButton.className = YOUTUBE_PANEL_CLASSES.createButton;
  createButton.textContent = '초안 만들기';

  const status = document.createElement('p');
  status.className = YOUTUBE_PANEL_CLASSES.status;
  status.setAttribute('aria-live', 'polite');

  controls.append(urlInput, tempoInput, createButton);
  root.append(controls, status);
  container.replaceChildren(root);

  let destroyed = false;
  let running = false;
  let sidecarAvailable = true;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;

  const syncButton = (): void => {
    createButton.disabled =
      destroyed || running || !sidecarAvailable;
  };

  const clearPollTimer = (): void => {
    if (pollTimer !== undefined) {
      clearTimeout(pollTimer);
      pollTimer = undefined;
    }
  };

  const finishRun = (): void => {
    running = false;
    clearPollTimer();
    syncButton();
  };

  const showClientError = (error: unknown): void => {
    const message = formatError(error);
    status.textContent = message;
    callbacks.onLog(message);
  };

  const poll = async (jobId: string): Promise<void> => {
    if (destroyed || !running) {
      return;
    }

    try {
      const job = await client.getDraftJob(jobId);

      if (destroyed || !running) {
        return;
      }

      if (job.status === 'failed') {
        const reason = job.error?.reason ?? 'unknown_error';
        const message = job.error?.message ?? 'Unknown error';
        status.textContent = `실패 — ${reason}: ${message}`;
        callbacks.onLog(status.textContent);
        finishRun();
        return;
      }

      if (job.status === 'done') {
        const xml = await client.fetchDraftMusicXml(jobId);

        if (destroyed || !running) {
          return;
        }

        const fileName = `youtube-draft-${jobId}.musicxml`;
        callbacks.onDraftReady(xml, fileName);

        const noteCount = job.result?.note_count ?? 0;
        const measureCount = job.result?.measure_count ?? 0;
        status.textContent =
          `초안 완성 — ${noteCount}음 · ${measureCount}마디`;
        callbacks.onLog(status.textContent);
        finishRun();
        return;
      }

      status.textContent = statusForJob(job);
      pollTimer = setTimeout(() => {
        void poll(jobId);
      }, pollIntervalMs);
    } catch (error) {
      if (destroyed) {
        return;
      }

      showClientError(error);
      finishRun();
    }
  };

  const handleCreate = async (): Promise<void> => {
    if (destroyed || running || !sidecarAvailable) {
      return;
    }

    const sourceUrl = urlInput.value.trim();
    if (sourceUrl === '') {
      status.textContent = '지원되는 YouTube 링크를 입력하세요.';
      callbacks.onLog(status.textContent);
      return;
    }

    const tempoText = tempoInput.value.trim();
    const tempoBpm =
      tempoText === '' ? undefined : Number(tempoText);

    if (
      tempoBpm !== undefined &&
      (!Number.isFinite(tempoBpm) || tempoBpm <= 0)
    ) {
      status.textContent = '템포는 0보다 큰 숫자여야 합니다.';
      callbacks.onLog(status.textContent);
      return;
    }

    running = true;
    syncButton();
    status.textContent = '대기 중';

    try {
      const created = await client.createDraftJob(
        sourceUrl,
        tempoBpm === undefined ? {} : { tempoBpm },
      );

      if (destroyed || !running) {
        return;
      }

      status.textContent = `대기 중 — ${created.jobId}`;
      pollTimer = setTimeout(() => {
        void poll(created.jobId);
      }, pollIntervalMs);
    } catch (error) {
      if (destroyed) {
        return;
      }

      showClientError(error);
      finishRun();
    }
  };

  createButton.addEventListener('click', handleCreate);
  syncButton();

  return {
    setSidecarAvailable(available: boolean): void {
      if (destroyed) {
        return;
      }

      sidecarAvailable = available;
      syncButton();

      if (!available && !running) {
        status.textContent =
          'YouTube 초안 사이드카를 시작하세요: ' +
          'venv/bin/python -m youtube_draft.server';
      } else if (
        available &&
        !running &&
        status.textContent?.includes(
          'venv/bin/python -m youtube_draft.server',
        )
      ) {
        status.textContent = '';
      }
    },

    destroy(): void {
      if (destroyed) {
        return;
      }

      destroyed = true;
      running = false;
      clearPollTimer();
      createButton.removeEventListener('click', handleCreate);
      container.replaceChildren();
    },
  };
}