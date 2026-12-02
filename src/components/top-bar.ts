export const TOP_BAR_CLASSES = {
  root: 'ws-topbar',
  product: 'ws-topbar-product',
  title: 'ws-topbar-title',
  dirty: 'ws-topbar-dirty',
  saveStatus: 'ws-topbar-save-status',
  spacer: 'ws-topbar-spacer',
  newFile: 'ws-topbar-new-file',
  history: 'ws-topbar-history',
  comments: 'ws-topbar-comments',
  share: 'ws-topbar-share',
} as const;

export interface TopBarCallbacks {
  onNewFile(): void;
  onVersionHistory(): void;
  onComments(): void;
  onShare(): void;
}

export interface TopBarHandle {
  element: HTMLElement;
  setTitle(title: string): void;
  setDirty(dirty: boolean): void;
  setSaveStatus(status: 'saved' | 'saving' | 'unsaved'): void;
  destroy(): void;
}

export function createTopBar(
  host: HTMLElement,
  callbacks: TopBarCallbacks,
): TopBarHandle {
  const element = document.createElement('header');
  element.className = TOP_BAR_CLASSES.root;

  const product = document.createElement('span');
  product.className = TOP_BAR_CLASSES.product;
  product.textContent = '오케스트레이션 악보 편집기';

  const title = document.createElement('span');
  title.className = TOP_BAR_CLASSES.title;
  title.textContent = '제목 없는 악보';

  const dirty = document.createElement('span');
  dirty.className = TOP_BAR_CLASSES.dirty;
  dirty.textContent = '';

  const saveStatus = document.createElement('span');
  saveStatus.className = TOP_BAR_CLASSES.saveStatus;
  saveStatus.textContent = '저장됨';

  const spacer = document.createElement('span');
  spacer.className = TOP_BAR_CLASSES.spacer;

  const newFileButton = document.createElement('button');
  newFileButton.className = TOP_BAR_CLASSES.newFile;
  newFileButton.type = 'button';
  newFileButton.textContent = '새 악보';

  const historyButton = document.createElement('button');
  historyButton.className = TOP_BAR_CLASSES.history;
  historyButton.type = 'button';
  historyButton.textContent = '기록';
  historyButton.disabled = true;
  historyButton.setAttribute('aria-disabled', 'true');
  historyButton.title = '버전 기록은 아직 준비되지 않았습니다';

  const commentsButton = document.createElement('button');
  commentsButton.className = TOP_BAR_CLASSES.comments;
  commentsButton.type = 'button';
  commentsButton.textContent = '댓글';
  commentsButton.disabled = true;
  commentsButton.setAttribute('aria-disabled', 'true');
  commentsButton.title = '댓글은 아직 준비되지 않았습니다';

  const shareButton = document.createElement('button');
  shareButton.className = TOP_BAR_CLASSES.share;
  shareButton.type = 'button';
  shareButton.textContent = '공유';
  shareButton.disabled = true;
  shareButton.setAttribute('aria-disabled', 'true');
  shareButton.title = '공유는 아직 준비되지 않았습니다';

  const handleNewFile = (): void => {
    callbacks.onNewFile();
  };
  const handleVersionHistory = (): void => {
    callbacks.onVersionHistory();
  };
  const handleComments = (): void => {
    callbacks.onComments();
  };
  const handleShare = (): void => {
    callbacks.onShare();
  };

  newFileButton.addEventListener('click', handleNewFile);
  historyButton.addEventListener('click', handleVersionHistory);
  commentsButton.addEventListener('click', handleComments);
  shareButton.addEventListener('click', handleShare);

  element.append(
    product,
    title,
    dirty,
    saveStatus,
    spacer,
    newFileButton,
    historyButton,
    commentsButton,
    shareButton,
  );
  host.append(element);

  let destroyed = false;

  return {
    element,

    setTitle(nextTitle: string): void {
      title.textContent = nextTitle;
    },

    setDirty(isDirty: boolean): void {
      dirty.textContent = isDirty ? '변경됨' : '';
    },

    setSaveStatus(status: 'saved' | 'saving' | 'unsaved'): void {
      const labels: Record<typeof status, string> = {
        saved: '저장됨',
        saving: '저장 중…',
        unsaved: '저장되지 않음',
      };
      saveStatus.textContent = labels[status];
    },

    destroy(): void {
      if (destroyed) {
        return;
      }

      destroyed = true;
      newFileButton.removeEventListener('click', handleNewFile);
      historyButton.removeEventListener('click', handleVersionHistory);
      commentsButton.removeEventListener('click', handleComments);
      shareButton.removeEventListener('click', handleShare);
      element.remove();
    },
  };
}
