import type { RightSheetTab } from '../layout-state.ts';

export const SIDE_SHEET_CLASSES = {
  root: 'ws-side-sheet',
  header: 'ws-side-sheet-header',
  tabs: 'ws-side-sheet-tabs',
  tab: 'ws-side-sheet-tab',
  close: 'ws-side-sheet-close',
  body: 'ws-side-sheet-body',
  panel: 'ws-side-sheet-panel',
} as const;

export interface SideSheetCallbacks {
  onTabChange(tab: RightSheetTab): void;
  onClose(): void;
}

export interface SideSheetHandle {
  element: HTMLElement;
  setTab(tab: RightSheetTab): void;
  setOpen(open: boolean): void;
  setWidth(widthPx: number): void;
  contentHost(tab: RightSheetTab): HTMLElement;
  destroy(): void;
}

const TABS: ReadonlyArray<{
  tab: RightSheetTab;
  label: string;
}> = [
  { tab: 'properties' as RightSheetTab, label: '속성' },
  { tab: 'input' as RightSheetTab, label: '입력' },
  { tab: 'comments' as RightSheetTab, label: '댓글' },
  { tab: 'copilot' as RightSheetTab, label: '코파일럿' },
];

export function createSideSheet(
  host: HTMLElement,
  callbacks: SideSheetCallbacks,
): SideSheetHandle {
  const element = document.createElement('aside');
  element.className = SIDE_SHEET_CLASSES.root;
  element.style.width = '320px';
  element.setAttribute('aria-label', '오른쪽 패널');

  const header = document.createElement('div');
  header.className = SIDE_SHEET_CLASSES.header;

  const tabList = document.createElement('div');
  tabList.className = SIDE_SHEET_CLASSES.tabs;
  tabList.setAttribute('role', 'tablist');
  tabList.setAttribute('aria-label', '패널 종류');

  const body = document.createElement('div');
  body.className = SIDE_SHEET_CLASSES.body;

  const tabButtons = new Map<RightSheetTab, HTMLButtonElement>();
  const panels = new Map<RightSheetTab, HTMLElement>();
  const listeners: Array<() => void> = [];
  let activeTab = TABS[0].tab;
  let destroyed = false;

  const listen = (
    target: EventTarget,
    type: string,
    listener: EventListener,
  ): void => {
    target.addEventListener(type, listener);
    listeners.push(() => target.removeEventListener(type, listener));
  };

  const activate = (tab: RightSheetTab): void => {
    activeTab = tab;

    for (const entry of TABS) {
      const selected = entry.tab === activeTab;
      const button = tabButtons.get(entry.tab);
      const panel = panels.get(entry.tab);

      button?.setAttribute('aria-selected', String(selected));
      button?.setAttribute('tabindex', selected ? '0' : '-1');

      if (panel !== undefined) {
        panel.hidden = !selected;
      }
    }
  };

  for (const entry of TABS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = SIDE_SHEET_CLASSES.tab;
    button.id = `ws-side-sheet-tab-${String(entry.tab)}`;
    button.textContent = entry.label;
    button.setAttribute('role', 'tab');
    button.setAttribute(
      'aria-controls',
      `ws-side-sheet-panel-${String(entry.tab)}`,
    );

    const panel = document.createElement('div');
    panel.className = SIDE_SHEET_CLASSES.panel;
    panel.id = `ws-side-sheet-panel-${String(entry.tab)}`;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', button.id);

    listen(button, 'click', (() => {
      activate(entry.tab);
      callbacks.onTabChange(entry.tab);
    }) as EventListener);

    tabButtons.set(entry.tab, button);
    panels.set(entry.tab, panel);
    tabList.append(button);
    body.append(panel);
  }

  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = SIDE_SHEET_CLASSES.close;
  closeButton.textContent = '닫기';
  closeButton.setAttribute('aria-label', '닫기');
  listen(closeButton, 'click', (() => callbacks.onClose()) as EventListener);

  header.append(tabList, closeButton);
  element.append(header, body);
  host.append(element);
  activate(activeTab);

  return {
    element,
    setTab(tab): void {
      if (!panels.has(tab)) {
        throw new Error(`알 수 없는 사이드 시트 탭: ${String(tab)}`);
      }
      activate(tab);
    },
    setOpen(open): void {
      element.hidden = !open;
    },
    setWidth(widthPx): void {
      element.style.width = `${widthPx}px`;
    },
    contentHost(tab): HTMLElement {
      const panel = panels.get(tab);
      if (panel === undefined) {
        throw new Error(`알 수 없는 사이드 시트 탭: ${String(tab)}`);
      }
      return panel;
    },
    destroy(): void {
      if (destroyed) {
        return;
      }

      destroyed = true;
      for (const removeListener of listeners.splice(0)) {
        removeListener();
      }
      element.remove();
    },
  };
}
