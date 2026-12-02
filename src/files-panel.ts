import type {
  RecentFileEntry,
  RecoverySnapshot,
} from './files.ts';

export const FILE_PANEL_CLASSES = {
  recoveryBanner: 'fp-recovery-banner',
  recoveryTitle: 'fp-recovery-title',
  recoveryDetails: 'fp-recovery-details',
  recoveryFileName: 'fp-recovery-file-name',
  recoverySavedAt: 'fp-recovery-saved-at',
  recoveryRevision: 'fp-recovery-revision',
  recoveryActions: 'fp-recovery-actions',
  recoveryRestoreButton: 'fp-recovery-restore-button',
  recoveryDiscardButton: 'fp-recovery-discard-button',
  recentFiles: 'fp-recent-files',
  recentHeader: 'fp-recent-header',
  recentHint: 'fp-recent-hint',
  recentEntries: 'fp-recent-entries',
  recentEntry: 'fp-recent-entry',
  recentEntryButton: 'fp-recent-entry-button',
  recentEmpty: 'fp-recent-empty',
} as const;

export interface RecoveryBannerCallbacks {
  onRestore(snapshot: RecoverySnapshot): void;
  onDiscard(): void;
}

export interface RecoveryBannerHandle {
  show(snapshot: RecoverySnapshot): void;
  hide(): void;
  destroy(): void;
}

export interface RecentFilesCallbacks {
  onSelect(fileName: string): void;
}

export interface RecentFilesHandle {
  setEntries(entries: RecentFileEntry[]): void;
  destroy(): void;
}

type RecentButtonListener = {
  button: HTMLButtonElement;
  listener: () => void;
};

const RECENT_HINT =
  '목록에서 고르면 파일 선택 창이 열립니다. 같은 파일을 다시 고르세요.';

function padDatePart(value: number, length: number = 2): string {
  return String(value).padStart(length, '0');
}

export function formatRecoverySavedAt(savedAt: number): string {
  const date = new Date(savedAt);
  const year = padDatePart(date.getFullYear(), 4);
  const month = padDatePart(date.getMonth() + 1);
  const day = padDatePart(date.getDate());
  const hours = padDatePart(date.getHours());
  const minutes = padDatePart(date.getMinutes());

  return `${year}-${month}-${day} ${hours}:${minutes}`;
}

export function formatRecoveryTitle(
  snapshot: RecoverySnapshot,
): string {
  const fileName = snapshot.fileName ?? '제목 없는 악보';
  const savedAt = formatRecoverySavedAt(snapshot.savedAt);

  return `${fileName} · ${savedAt} · revision ${snapshot.revision}`;
}

export function formatRecentEntry(entry: RecentFileEntry): string {
  return `${entry.fileName} · ${formatRecoverySavedAt(entry.openedAt)}`;
}

export function formatRecentHint(): string {
  return RECENT_HINT;
}

export function createRecoveryBanner(
  host: HTMLElement,
  callbacks: RecoveryBannerCallbacks,
): RecoveryBannerHandle {
  const root = document.createElement('section');
  root.className = FILE_PANEL_CLASSES.recoveryBanner;
  root.hidden = true;

  const title = document.createElement('p');
  title.className = FILE_PANEL_CLASSES.recoveryTitle;

  const details = document.createElement('div');
  details.className = FILE_PANEL_CLASSES.recoveryDetails;

  const fileName = document.createElement('span');
  fileName.className = FILE_PANEL_CLASSES.recoveryFileName;

  const savedAt = document.createElement('span');
  savedAt.className = FILE_PANEL_CLASSES.recoverySavedAt;

  const revision = document.createElement('span');
  revision.className = FILE_PANEL_CLASSES.recoveryRevision;

  details.append(fileName, savedAt, revision);

  const actions = document.createElement('div');
  actions.className = FILE_PANEL_CLASSES.recoveryActions;

  const restoreButton = document.createElement('button');
  restoreButton.type = 'button';
  restoreButton.className = FILE_PANEL_CLASSES.recoveryRestoreButton;
  restoreButton.textContent = '복원하기';

  const discardButton = document.createElement('button');
  discardButton.type = 'button';
  discardButton.className = FILE_PANEL_CLASSES.recoveryDiscardButton;
  discardButton.textContent = '버리기';

  actions.append(restoreButton, discardButton);
  root.append(title, details, actions);
  host.replaceChildren(root);

  let currentSnapshot: RecoverySnapshot | null = null;
  let destroyed = false;

  const hide = (): void => {
    if (destroyed) {
      return;
    }

    currentSnapshot = null;
    root.hidden = true;
  };

  const handleRestore = (): void => {
    if (destroyed || currentSnapshot === null) {
      return;
    }

    const snapshot = currentSnapshot;
    hide();
    callbacks.onRestore(snapshot);
  };

  const handleDiscard = (): void => {
    if (destroyed || currentSnapshot === null) {
      return;
    }

    hide();
    callbacks.onDiscard();
  };

  restoreButton.addEventListener('click', handleRestore);
  discardButton.addEventListener('click', handleDiscard);

  return {
    show(snapshot: RecoverySnapshot): void {
      if (destroyed) {
        return;
      }

      currentSnapshot = snapshot;
      title.textContent = formatRecoveryTitle(snapshot);
      fileName.textContent =
        snapshot.fileName ?? '제목 없는 악보';
      savedAt.textContent = formatRecoverySavedAt(snapshot.savedAt);
      revision.textContent = `revision ${snapshot.revision}`;
      root.hidden = false;
    },

    hide,

    destroy(): void {
      if (destroyed) {
        return;
      }

      destroyed = true;
      currentSnapshot = null;
      restoreButton.removeEventListener('click', handleRestore);
      discardButton.removeEventListener('click', handleDiscard);
      host.replaceChildren();
    },
  };
}

export function createRecentFilesList(
  host: HTMLElement,
  callbacks: RecentFilesCallbacks,
): RecentFilesHandle {
  const root = document.createElement('section');
  root.className = FILE_PANEL_CLASSES.recentFiles;

  const header = document.createElement('h2');
  header.className = FILE_PANEL_CLASSES.recentHeader;
  header.textContent = '최근 파일';

  const hint = document.createElement('p');
  hint.className = FILE_PANEL_CLASSES.recentHint;
  hint.textContent = formatRecentHint();

  const entriesContainer = document.createElement('div');
  entriesContainer.className = FILE_PANEL_CLASSES.recentEntries;

  root.append(header, hint, entriesContainer);
  host.replaceChildren(root);

  let buttonListeners: RecentButtonListener[] = [];
  let destroyed = false;

  const removeButtonListeners = (): void => {
    for (const item of buttonListeners) {
      item.button.removeEventListener('click', item.listener);
    }

    buttonListeners = [];
  };

  const renderEntries = (
    entries: readonly RecentFileEntry[],
  ): void => {
    removeButtonListeners();
    entriesContainer.replaceChildren();

    if (entries.length === 0) {
      const empty = document.createElement('p');
      empty.className = FILE_PANEL_CLASSES.recentEmpty;
      empty.textContent = '최근에 연 파일이 없습니다.';
      entriesContainer.append(empty);
      return;
    }

    const fragment = document.createDocumentFragment();

    for (const entry of entries) {
      const row = document.createElement('div');
      row.className = FILE_PANEL_CLASSES.recentEntry;

      const button = document.createElement('button');
      button.type = 'button';
      button.className = FILE_PANEL_CLASSES.recentEntryButton;
      button.textContent = formatRecentEntry(entry);

      const listener = (): void => {
        callbacks.onSelect(entry.fileName);
      };

      button.addEventListener('click', listener);
      buttonListeners.push({ button, listener });
      row.append(button);
      fragment.append(row);
    }

    entriesContainer.append(fragment);
  };

  renderEntries([]);

  return {
    setEntries(entries: RecentFileEntry[]): void {
      if (destroyed) {
        return;
      }

      renderEntries(entries);
    },

    destroy(): void {
      if (destroyed) {
        return;
      }

      destroyed = true;
      removeButtonListeners();
      host.replaceChildren();
    },
  };
}
