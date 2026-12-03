import type {
  CopilotContext,
  CopilotToolCall,
  PatchPreview,
} from './copilot.ts';
import type {
  DocumentIndex,
  DocumentItemLocation,
} from './document.ts';
import type { Selection } from './selection.ts';

export const COPILOT_PANEL_CLASSES = {
  root: 'cp-root',
  header: 'cp-header',
  title: 'cp-title',
  pending: 'cp-pending',
  notice: 'cp-notice',
  context: 'cp-context',
  messages: 'cp-messages',
  message: 'cp-message',
  userMessage: 'cp-message-user',
  assistantMessage: 'cp-message-assistant',
  systemMessage: 'cp-message-system',
  messageText: 'cp-message-text',
  patch: 'cp-patch',
  patchTitle: 'cp-patch-title',
  patchDetail: 'cp-patch-detail',
  patchActions: 'cp-patch-actions',
  patchApprove: 'cp-patch-approve',
  patchCancel: 'cp-patch-cancel',
  patchStatus: 'cp-patch-status',
  examples: 'cp-examples',
  exampleButton: 'cp-example-button',
  composer: 'cp-composer',
  textarea: 'cp-textarea',
  sendButton: 'cp-send-button',
} as const;

export type CopilotMessage = {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  patch?: PatchPreview;
};

export type CopilotExampleAction = {
  id: 'octave-up' | 'set-d';
  label: string;
  toolCall: CopilotToolCall;
};

export type CopilotPanelCallbacks = {
  onSend(text: string): void;
  onApprove(patchId: string): void;
  onCancel(patchId: string): void;
  onHint(text: string): void;
};

export type CopilotPanelHandle = {
  addMessage(message: CopilotMessage): void;
  updatePatchStatus(
    patchId: string,
    status: 'applied' | 'cancelled',
  ): void;
  setContext(context: CopilotContext): void;
  setPending(pending: boolean): void;
  destroy(): void;
};

export type PatchCardModel = {
  title: string;
  detail: string;
};

export type ParseSendInputResult =
  | { ok: true; value: unknown }
  | { ok: false; error: string };

type PatchStatus = 'applied' | 'cancelled';

type PatchElements = {
  approveButton: HTMLButtonElement;
  cancelButton: HTMLButtonElement;
  statusElement: HTMLElement;
};

function findLocation(
  index: DocumentIndex,
  itemId: string,
): DocumentItemLocation | undefined {
  return index.itemsById.get(itemId);
}

function isPitchedSelection(
  selection: Selection,
): selection is Extract<Selection, { type: 'note' | 'chord' }> {
  return selection.type === 'note' || selection.type === 'chord';
}

export function buildExampleActions(
  selection: Selection | null,
  index: DocumentIndex | null,
): CopilotExampleAction[] {
  if (selection === null || index === null || !isPitchedSelection(selection)) {
    return [];
  }

  const location = findLocation(index, selection.target);
  if (location === undefined) {
    return [];
  }

  const item = location.item;
  if (
    item.rest === true
    || typeof item.step !== 'string'
    || typeof item.octave !== 'number'
  ) {
    return [];
  }

  return exampleActionsForEvent(
    location.id,
    item.step,
    item.octave,
    item.alter,
  );
}

function exampleActionsForEvent(
  eventId: string,
  step: string,
  octave: number,
  alter?: number,
): CopilotExampleAction[] {
  const octaveUpToolCall: CopilotToolCall = {
    tool: 'setPitch',
    eventId,
    step,
    octave: octave + 1,
    ...(typeof alter === 'number' ? { alter } : {}),
  };

  const setDToolCall: CopilotToolCall = {
    tool: 'setPitch',
    eventId,
    step: 'D',
    octave,
    ...(typeof alter === 'number' ? { alter } : {}),
  };

  return [
    {
      id: 'octave-up',
      label: '선택 음 한 옥타브 올리기',
      toolCall: octaveUpToolCall,
    },
    {
      id: 'set-d',
      label: '선택 음을 D로',
      toolCall: setDToolCall,
    },
  ];
}

function exampleActionsFromContext(
  context: CopilotContext,
): CopilotExampleAction[] {
  const selection = context.scope.selection;
  if (selection === null || !isPitchedSelection(selection)) {
    return [];
  }

  // A note selection scopes exactly one row; a chord selection scopes its
  // members in item order, so the first row is the chord head.
  const row = context.scope.items[0];
  if (
    row === undefined
    || row.rest === true
    || typeof row.step !== 'string'
    || typeof row.octave !== 'number'
  ) {
    return [];
  }

  return exampleActionsForEvent(row.id, row.step, row.octave, row.alter);
}

export function formatContextLine(context: CopilotContext): string {
  const partCount = context.score.parts.length;
  const measureCount = context.score.parts.reduce(
    (maximum, part) => Math.max(maximum, part.measureCount),
    0,
  );
  const selectionCount = context.scope.itemIds.length;
  const violationCount = context.knownViolations.length;

  return `${partCount}개 파트 · ${measureCount}마디 · 선택 ${selectionCount}개 항목 · 알려진 문제 ${violationCount}건`;
}

export function formatPatchCard(patch: PatchPreview): PatchCardModel {
  return {
    title: patch.label,
    detail: `${patch.summary} · 변경 ${patch.changeCount}건 · revision ${patch.beforeRevision} → ${patch.afterRevision}`,
  };
}

export function parseSendInput(text: string): ParseSendInputResult {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      error: '도구 호출 JSON을 입력해 주세요.',
    };
  }

  try {
    return {
      ok: true,
      value: JSON.parse(trimmed) as unknown,
    };
  } catch (error: unknown) {
    // 자연어 지시는 아직 지원하지 않는다. JSON처럼 보이지 않는 입력에는
    // 파싱 오류 원문을 그대로 보여주지 않고, 쓸 수 있는 형식을 안내한다.
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
      return {
        ok: false,
        error:
          '자연어 지시는 아직 지원하지 않습니다. {"tool":"setPitch","eventId":"...","step":"D","octave":4} 형식의 명령 JSON을 입력해 주세요.',
      };
    }

    const detail = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: `JSON 형식이 아닙니다: ${detail}`,
    };
  }
}

function createElement<K extends keyof HTMLElementTagNameMap>(
  tagName: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tagName);
  element.className = className;
  return element;
}

function roleClass(role: CopilotMessage['role']): string {
  if (role === 'user') {
    return COPILOT_PANEL_CLASSES.userMessage;
  }
  if (role === 'assistant') {
    return COPILOT_PANEL_CLASSES.assistantMessage;
  }
  return COPILOT_PANEL_CLASSES.systemMessage;
}

function statusText(status: PatchStatus): string {
  return status === 'applied' ? '적용됨' : '취소됨';
}

export function createCopilotPanel(
  host: HTMLElement,
  scoreHost: HTMLElement,
  callbacks: CopilotPanelCallbacks,
): CopilotPanelHandle {
  host.textContent = '';

  const root = createElement('section', COPILOT_PANEL_CLASSES.root);
  const header = createElement('header', COPILOT_PANEL_CLASSES.header);
  const title = createElement('span', COPILOT_PANEL_CLASSES.title);
  const pendingText = createElement('span', COPILOT_PANEL_CLASSES.pending);
  const notice = createElement('div', COPILOT_PANEL_CLASSES.notice);
  const contextLine = createElement('div', COPILOT_PANEL_CLASSES.context);
  const messages = createElement('div', COPILOT_PANEL_CLASSES.messages);
  const examples = createElement('div', COPILOT_PANEL_CLASSES.examples);
  const octaveButton = createElement(
    'button',
    COPILOT_PANEL_CLASSES.exampleButton,
  );
  const setDButton = createElement(
    'button',
    COPILOT_PANEL_CLASSES.exampleButton,
  );
  const composer = createElement('div', COPILOT_PANEL_CLASSES.composer);
  const textarea = createElement('textarea', COPILOT_PANEL_CLASSES.textarea);
  const sendButton = createElement(
    'button',
    COPILOT_PANEL_CLASSES.sendButton,
  );

  title.textContent = 'AI 코파일럿 · 명령 JSON (실험용)';
  pendingText.hidden = true;
  pendingText.textContent = '처리 중…';

  notice.textContent =
    '자연어 지시는 아직 지원하지 않습니다. 음표를 선택한 뒤 아래 JSON 명령을 보내면 미리보기를 확인하고 승인할 수 있습니다.';

  contextLine.textContent = '0개 파트 · 0마디 · 선택 0개 항목 · 알려진 문제 0건';

  messages.setAttribute('aria-live', 'polite');
  messages.setAttribute('aria-label', '코파일럿 대화');

  octaveButton.type = 'button';
  octaveButton.textContent = '선택 음 한 옥타브 올리기';
  octaveButton.disabled = true;
  octaveButton.title = '음표를 먼저 선택하세요.';

  setDButton.type = 'button';
  setDButton.textContent = '선택 음을 D로';
  setDButton.disabled = true;
  setDButton.title = '음표를 먼저 선택하세요.';

  textarea.rows = 4;
  textarea.setAttribute('aria-label', '명령 JSON (실험용)');
  textarea.placeholder =
    '{"tool":"setPitch","eventId":"P1:32:s1:v1:o36:0","step":"D","octave":4}';

  sendButton.type = 'button';
  sendButton.textContent = '보내기';

  header.append(title, pendingText);
  examples.append(octaveButton, setDButton);
  composer.append(textarea, sendButton);
  root.append(header, notice, contextLine, messages, examples, composer);
  host.append(root);

  let destroyed = false;
  let currentActions: CopilotExampleAction[] = [];
  let generatedMessageNumber = 0;

  const patchStatuses = new Map<string, PatchStatus>();
  const patchElements = new Map<string, PatchElements[]>();
  const listenerCleanup: Array<() => void> = [];

  function listen<T extends EventTarget>(
    target: T,
    type: string,
    listener: EventListener,
  ): void {
    target.addEventListener(type, listener);
    listenerCleanup.push(() => {
      target.removeEventListener(type, listener);
    });
  }

  function scrollToNewest(): void {
    messages.scrollTop = messages.scrollHeight;
  }

  function applyStatusToElements(
    elements: PatchElements,
    status: PatchStatus,
  ): void {
    elements.approveButton.disabled = true;
    elements.cancelButton.disabled = true;
    elements.statusElement.hidden = false;
    elements.statusElement.textContent = statusText(status);
  }

  function registerPatchElements(
    patchId: string,
    elements: PatchElements,
  ): void {
    const existing = patchElements.get(patchId);
    if (existing === undefined) {
      patchElements.set(patchId, [elements]);
    } else {
      existing.push(elements);
    }

    const status = patchStatuses.get(patchId);
    if (status !== undefined) {
      applyStatusToElements(elements, status);
    }
  }

  function appendSystemMessage(text: string): void {
    generatedMessageNumber += 1;
    appendMessage({
      id: `copilot-panel-system-${generatedMessageNumber}`,
      role: 'system',
      text,
    });
  }

  function createPatchCard(patch: PatchPreview): HTMLElement {
    const model = formatPatchCard(patch);
    const card = createElement('section', COPILOT_PANEL_CLASSES.patch);
    const cardTitle = createElement(
      'div',
      COPILOT_PANEL_CLASSES.patchTitle,
    );
    const detail = createElement(
      'div',
      COPILOT_PANEL_CLASSES.patchDetail,
    );
    const actions = createElement(
      'div',
      COPILOT_PANEL_CLASSES.patchActions,
    );
    const approveButton = createElement(
      'button',
      COPILOT_PANEL_CLASSES.patchApprove,
    );
    const cancelButton = createElement(
      'button',
      COPILOT_PANEL_CLASSES.patchCancel,
    );
    const statusElement = createElement(
      'span',
      COPILOT_PANEL_CLASSES.patchStatus,
    );

    cardTitle.textContent = model.title;
    detail.textContent = model.detail;

    approveButton.type = 'button';
    approveButton.textContent = '적용';
    approveButton.dataset.patchId = patch.id;

    cancelButton.type = 'button';
    cancelButton.textContent = '취소';
    cancelButton.dataset.patchId = patch.id;

    statusElement.hidden = true;

    const approveListener: EventListener = () => {
      if (patchStatuses.has(patch.id)) {
        return;
      }
      callbacks.onApprove(patch.id);
    };
    const cancelListener: EventListener = () => {
      if (patchStatuses.has(patch.id)) {
        return;
      }
      callbacks.onCancel(patch.id);
    };

    listen(approveButton, 'click', approveListener);
    listen(cancelButton, 'click', cancelListener);

    registerPatchElements(patch.id, {
      approveButton,
      cancelButton,
      statusElement,
    });

    actions.append(approveButton, cancelButton, statusElement);
    card.append(cardTitle, detail, actions);
    return card;
  }

  function appendMessage(message: CopilotMessage): void {
    if (destroyed) {
      return;
    }

    const article = createElement(
      'article',
      `${COPILOT_PANEL_CLASSES.message} ${roleClass(message.role)}`,
    );
    article.dataset.messageId = message.id;
    article.dataset.role = message.role;

    const textElement = createElement(
      'div',
      COPILOT_PANEL_CLASSES.messageText,
    );
    textElement.textContent = message.text;
    article.append(textElement);

    if (message.patch !== undefined) {
      article.append(createPatchCard(message.patch));
    }

    messages.append(article);
    scrollToNewest();
  }

  function sendTextarea(): void {
    const text = textarea.value.trim();
    const parsed = parseSendInput(text);

    if (!parsed.ok) {
      appendSystemMessage(parsed.error);
      return;
    }

    callbacks.onSend(text);
    textarea.value = '';
  }

  function runExampleAction(actionId: CopilotExampleAction['id']): void {
    const action = currentActions.find((candidate) => (
      candidate.id === actionId
    ));

    if (action === undefined) {
      callbacks.onHint('선택한 음표가 없습니다');
      return;
    }

    callbacks.onSend(JSON.stringify(action.toolCall));
  }

  const sendClickListener: EventListener = () => {
    sendTextarea();
  };
  const textareaKeydownListener: EventListener = (event: Event) => {
    const keyboardEvent = event as KeyboardEvent;
    if (keyboardEvent.key !== 'Enter' || keyboardEvent.shiftKey) {
      return;
    }

    keyboardEvent.preventDefault();
    if (!sendButton.disabled) {
      sendTextarea();
    }
  };
  const octaveListener: EventListener = () => {
    runExampleAction('octave-up');
  };
  const setDListener: EventListener = () => {
    runExampleAction('set-d');
  };
  const restoreScoreFocusListener: EventListener = (event: Event) => {
    const target = event.target;
    if (target instanceof Element && target.closest('button') !== null) {
      scoreHost.focus();
    }
  };

  listen(sendButton, 'click', sendClickListener);
  listen(textarea, 'keydown', textareaKeydownListener);
  listen(octaveButton, 'click', octaveListener);
  listen(setDButton, 'click', setDListener);
  listen(root, 'click', restoreScoreFocusListener);

  return {
    addMessage(message: CopilotMessage): void {
      appendMessage(message);
    },

    updatePatchStatus(
      patchId: string,
      status: PatchStatus,
    ): void {
      if (destroyed) {
        return;
      }

      patchStatuses.set(patchId, status);
      const registeredElements = patchElements.get(patchId) ?? [];
      for (const elements of registeredElements) {
        applyStatusToElements(elements, status);
      }
    },

    setContext(context: CopilotContext): void {
      if (destroyed) {
        return;
      }

      contextLine.textContent = formatContextLine(context);
      currentActions = exampleActionsFromContext(context);

      // 선택한 음표가 없으면 프리셋을 누를 수 없게 한다. 눌러도 아무 일도
      // 일어나지 않는 버튼을 활성 상태로 두지 않는다.
      const hasAction = currentActions.length > 0;
      octaveButton.disabled = !hasAction;
      setDButton.disabled = !hasAction;
      octaveButton.title = hasAction ? '' : '음표를 먼저 선택하세요.';
      setDButton.title = hasAction ? '' : '음표를 먼저 선택하세요.';
    },

    setPending(pending: boolean): void {
      if (destroyed) {
        return;
      }

      sendButton.disabled = pending;
      pendingText.hidden = !pending;
    },

    destroy(): void {
      if (destroyed) {
        return;
      }

      destroyed = true;
      for (const cleanup of listenerCleanup.splice(0)) {
        cleanup();
      }

      patchElements.clear();
      patchStatuses.clear();
      currentActions = [];
      host.textContent = '';
    },
  };
}
