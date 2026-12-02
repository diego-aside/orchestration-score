import type { MenuAction } from '../menu-model.ts';
import {
  GROUP_GAP_PX,
  ITEM_WIDTH_PX,
  TOOLBAR_PADDING_PX,
  toolbarGroups,
  toolbarItemEnabled,
  toolbarOverflow,
  type ToolbarGroup,
  type ToolbarItem,
} from '../toolbar-model.ts';

export const PILL_TOOLBAR_CLASSES = {
  root: 'ws-pill-toolbar',
  group: 'ws-pill-toolbar-group',
  button: 'ws-pill-toolbar-button',
  more: 'ws-pill-toolbar-more',
  overflow: 'ws-pill-toolbar-overflow',
} as const;

export interface PillToolbarCallbacks {
  onAction(action: MenuAction): void;
}

export interface PillToolbarContext {
  hasSelection: boolean;
  hasCaret: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export interface PillToolbarHandle {
  element: HTMLElement;
  setContext(context: PillToolbarContext): void;
  setToggles(toggles: Record<string, boolean>): void;
  setAvailableWidth(widthPx: number): void;
  destroy(): void;
}

type ToolbarItemRecord = {
  id?: string;
  label?: string;
  title?: string;
  action?: MenuAction;
  kind?: string;
};

type ToolbarGroupRecord = {
  id?: string;
  items?: ToolbarItem[];
};

const DEFAULT_CONTEXT: PillToolbarContext = {
  hasSelection: false,
  hasCaret: false,
  canUndo: false,
  canRedo: false,
};

function itemLabel(item: ToolbarItem): string {
  const value = item as ToolbarItemRecord;
  return value.label ?? value.title ?? value.id ?? '';
}

function itemId(item: ToolbarItem): string {
  const value = item as ToolbarItemRecord;
  return value.id ?? String(value.action ?? value.label ?? '');
}

function itemAction(item: ToolbarItem): MenuAction {
  return (item as ToolbarItemRecord).action ?? ('noop' as MenuAction);
}

function groupItems(group: ToolbarGroup): ToolbarItem[] {
  return (group as ToolbarGroupRecord).items ?? [];
}

export function createPillToolbar(
  host: HTMLElement,
  callbacks: PillToolbarCallbacks,
  options: { availableWidthPx?: number } = {},
): PillToolbarHandle {
  const element = document.createElement('div');
  element.className = PILL_TOOLBAR_CLASSES.root;
  element.setAttribute('role', 'toolbar');
  element.setAttribute('aria-label', '편집 도구');

  const groups = toolbarGroups();
  let context = { ...DEFAULT_CONTEXT };
  let toggles: Record<string, boolean> = {};
  let explicitWidth = options.availableWidthPx;
  let overflowOpen = false;
  let destroyed = false;

  const enabled = (item: ToolbarItem): boolean => {
    if (itemAction(item) === 'noop') {
      return false;
    }

    return (
      toolbarItemEnabled as (
        candidate: ToolbarItem,
        currentContext: PillToolbarContext,
      ) => boolean
    )(item, context);
  };

  const effectiveWidth = (): number | undefined => {
    if (explicitWidth !== undefined) {
      return explicitWidth;
    }

    return host.clientWidth > 0 ? host.clientWidth : undefined;
  };

  const resolveItems = (): {
    visibleGroups: ToolbarGroup[];
    overflowItems: ToolbarItem[];
  } => {
    const width = effectiveWidth();
    if (width === undefined) {
      return { visibleGroups: groups, overflowItems: [] };
    }

    const result = toolbarOverflow(groups, width);

    // toolbarOverflow returns flat visible/overflow item lists; rebuild
    // the groups so the pill keeps its group dividers in priority order.
    const visibleIds = new Set(result.visible.map((item) => itemId(item)));
    const visibleGroups = groups
      .map((group) => ({
        ...group,
        items: groupItems(group).filter((item) =>
          visibleIds.has(itemId(item)),
        ),
      }))
      .filter((group) => group.items.length > 0);

    return {
      visibleGroups,
      overflowItems: result.overflow,
    };
  };

  const createItemButton = (
    item: ToolbarItem,
    closeOverflow: boolean,
  ): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = PILL_TOOLBAR_CLASSES.button;
    button.textContent = itemLabel(item);
    button.title = itemLabel(item);

    if ((item as ToolbarItemRecord).kind === 'toggle') {
      button.setAttribute('aria-pressed', String(toggles[itemId(item)] ?? false));
    }

    const isEnabled = enabled(item);
    button.disabled = !isEnabled;
    button.setAttribute('aria-disabled', String(!isEnabled));

    button.addEventListener('click', () => {
      if (button.disabled || itemAction(item) === 'noop') {
        return;
      }

      callbacks.onAction(itemAction(item));
      if (closeOverflow) {
        overflowOpen = false;
        render();
      }
    });

    return button;
  };

  const render = (): void => {
    element.replaceChildren();
    const { visibleGroups, overflowItems } = resolveItems();

    for (const group of visibleGroups) {
      const groupElement = document.createElement('div');
      groupElement.className = PILL_TOOLBAR_CLASSES.group;
      groupElement.setAttribute('role', 'group');

      for (const item of groupItems(group)) {
        groupElement.append(createItemButton(item, false));
      }

      if (groupElement.childElementCount > 0) {
        element.append(groupElement);
      }
    }

    if (overflowItems.length > 0) {
      const wrapper = document.createElement('div');
      wrapper.className = PILL_TOOLBAR_CLASSES.more;

      const moreButton = document.createElement('button');
      moreButton.type = 'button';
      moreButton.className = PILL_TOOLBAR_CLASSES.button;
      moreButton.textContent = '더보기';
      moreButton.setAttribute('aria-haspopup', 'true');
      moreButton.setAttribute('aria-expanded', String(overflowOpen));
      moreButton.addEventListener('click', () => {
        overflowOpen = !overflowOpen;
        render();
      });
      moreButton.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          overflowOpen = false;
          render();
        }
      });

      wrapper.append(moreButton);

      if (overflowOpen) {
        const menu = document.createElement('ul');
        menu.className = PILL_TOOLBAR_CLASSES.overflow;
        menu.setAttribute('role', 'menu');

        for (const item of overflowItems) {
          const listItem = document.createElement('li');
          listItem.setAttribute('role', 'none');
          const button = createItemButton(item, true);
          button.setAttribute('role', 'menuitem');
          listItem.append(button);
          menu.append(listItem);
        }

        menu.addEventListener('keydown', (event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            overflowOpen = false;
            render();
            element
              .querySelector<HTMLButtonElement>(
                `.${PILL_TOOLBAR_CLASSES.more} > button`,
              )
              ?.focus();
          }
        });
        wrapper.append(menu);
      }

      element.append(wrapper);
    }
  };

  const onResize = (): void => {
    if (explicitWidth === undefined) {
      overflowOpen = false;
      render();
    }
  };

  window.addEventListener('resize', onResize);
  host.append(element);
  render();

  void ITEM_WIDTH_PX;
  void GROUP_GAP_PX;
  void TOOLBAR_PADDING_PX;

  return {
    element,
    setContext(nextContext): void {
      context = { ...nextContext };
      render();
    },
    setToggles(nextToggles): void {
      toggles = { ...nextToggles };
      render();
    },
    setAvailableWidth(widthPx): void {
      explicitWidth = widthPx;
      overflowOpen = false;
      render();
    },
    destroy(): void {
      if (destroyed) {
        return;
      }

      destroyed = true;
      window.removeEventListener('resize', onResize);
      element.remove();
    },
  };
}
