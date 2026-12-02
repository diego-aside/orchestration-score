import {
  findMenuItem,
  menuItemEnabled,
  menuModel,
  type Menu,
  type MenuAction,
  type MenuItem,
} from '../menu-model.ts';

export const MENU_BAR_CLASSES = {
  root: 'ws-menu-bar',
  topLevel: 'ws-menu-bar-top-level',
  topButton: 'ws-menu-bar-button',
  dropdown: 'ws-menu-bar-dropdown',
  item: 'ws-menu-bar-item',
  submenu: 'ws-menu-bar-submenu',
} as const;

export interface MenuBarCallbacks {
  onAction(action: MenuAction): void;
}

export interface MenuBarContext {
  hasSelection: boolean;
  hasCaret: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export interface MenuBarHandle {
  element: HTMLElement;
  setContext(context: MenuBarContext): void;
  destroy(): void;
}

type MenuRecord = {
  id?: string;
  label?: string;
  title?: string;
  items?: MenuItem[];
};

type MenuItemRecord = {
  id?: string;
  label?: string;
  title?: string;
  action?: MenuAction;
  items?: MenuItem[];
  children?: MenuItem[];
  submenu?: MenuItem[];
};

const DEFAULT_CONTEXT: MenuBarContext = {
  hasSelection: false,
  hasCaret: false,
  canUndo: false,
  canRedo: false,
};

function menuLabel(menu: Menu): string {
  const value = menu as MenuRecord;
  return value.label ?? value.title ?? value.id ?? '';
}

function menuItems(menu: Menu): MenuItem[] {
  return (menu as MenuRecord).items ?? [];
}

function itemLabel(item: MenuItem): string {
  const value = item as MenuItemRecord;
  return value.label ?? value.title ?? value.id ?? '';
}

function itemAction(item: MenuItem): MenuAction {
  return (item as MenuItemRecord).action ?? ('noop' as MenuAction);
}

function childItems(item: MenuItem): MenuItem[] {
  const value = item as MenuItemRecord;
  return value.children ?? value.items ?? value.submenu ?? [];
}

function allMenus(): Menu[] {
  return typeof menuModel === 'function'
    ? (menuModel as () => Menu[])()
    : (menuModel as Menu[]);
}

export function createMenuBar(
  host: HTMLElement,
  callbacks: MenuBarCallbacks,
): MenuBarHandle {
  const element = document.createElement('nav');
  element.className = MENU_BAR_CLASSES.root;
  element.setAttribute('role', 'menubar');
  element.setAttribute('aria-label', '주 메뉴');

  const menus = allMenus();
  const topButtons: HTMLButtonElement[] = [];
  const dropdowns: HTMLElement[] = [];
  const itemButtons = new Map<HTMLButtonElement, MenuItem>();
  const listeners: Array<() => void> = [];

  let context = { ...DEFAULT_CONTEXT };
  let openIndex = -1;
  let destroyed = false;

  const listen = (
    target: EventTarget,
    type: string,
    listener: EventListener,
  ): void => {
    target.addEventListener(type, listener);
    listeners.push(() => target.removeEventListener(type, listener));
  };

  const enabled = (item: MenuItem): boolean => {
    // A parent with children is actionable: clicking it opens the submenu,
    // even when it has no direct action of its own.
    if (childItems(item).length > 0) {
      return true;
    }

    if (itemAction(item) === 'noop') {
      return false;
    }

    return (
      menuItemEnabled as (
        candidate: MenuItem,
        currentContext: MenuBarContext,
      ) => boolean
    )(item, context);
  };

  const refreshDisabledStates = (): void => {
    for (const [button, originalItem] of itemButtons) {
      const record = originalItem as MenuItemRecord;
      const lookupKey = record.id ?? itemAction(originalItem);
      let item = originalItem;

      if (lookupKey !== undefined) {
        const found = (
          findMenuItem as unknown as (
            source: Menu[] | MenuItem[],
            key: string | MenuAction,
          ) => MenuItem | undefined
        )(menus, lookupKey);
        item = found ?? originalItem;
      }

      const isEnabled = enabled(item);
      button.disabled = !isEnabled;
      button.setAttribute('aria-disabled', String(!isEnabled));
    }
  };

  const focusableButtons = (menuIndex: number): HTMLButtonElement[] =>
    Array.from(
      dropdowns[menuIndex]?.querySelectorAll<HTMLButtonElement>(
        ':scope > li > button[role="menuitem"]:not(:disabled)',
      ) ?? [],
    );

  const closeMenu = (restoreFocus = false): void => {
    if (openIndex < 0) {
      return;
    }

    const previousIndex = openIndex;
    dropdowns[previousIndex].hidden = true;
    topButtons[previousIndex].setAttribute('aria-expanded', 'false');
    openIndex = -1;

    if (restoreFocus) {
      topButtons[previousIndex].focus();
    }
  };

  const openMenu = (index: number, focusItem = false): void => {
    if (openIndex >= 0 && openIndex !== index) {
      dropdowns[openIndex].hidden = true;
      topButtons[openIndex].setAttribute('aria-expanded', 'false');
    }

    openIndex = index;
    dropdowns[index].hidden = false;
    topButtons[index].setAttribute('aria-expanded', 'true');

    if (focusItem) {
      focusableButtons(index)[0]?.focus();
    }
  };

  const activateItem = (
    item: MenuItem,
    button: HTMLButtonElement,
  ): void => {
    if (button.disabled || itemAction(item) === 'noop') {
      return;
    }

    callbacks.onAction(itemAction(item));
    closeMenu();
  };

  const renderItemList = (
    items: MenuItem[],
    nested: boolean,
  ): HTMLUListElement => {
    const list = document.createElement('ul');
    list.className = nested
      ? MENU_BAR_CLASSES.submenu
      : MENU_BAR_CLASSES.dropdown;
    list.setAttribute('role', 'menu');

    if (nested) {
      list.hidden = true;
    }

    for (const item of items) {
      const listItem = document.createElement('li');
      listItem.className = MENU_BAR_CLASSES.item;
      listItem.setAttribute('role', 'none');

      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.textContent = itemLabel(item);
      itemButtons.set(button, item);

      const children = childItems(item);
      let submenu: HTMLUListElement | undefined;

      if (children.length > 0) {
        button.setAttribute('aria-haspopup', 'true');
        button.setAttribute('aria-expanded', 'false');
        submenu = renderItemList(children, true);
      }

      listen(button, 'click', (() => {
        if (submenu !== undefined) {
          const shouldOpen = submenu.hidden;
          submenu.hidden = !shouldOpen;
          button.setAttribute('aria-expanded', String(shouldOpen));
          if (shouldOpen) {
            submenu.querySelector<HTMLButtonElement>(
              'button[role="menuitem"]:not(:disabled)',
            )?.focus();
          }
          return;
        }

        activateItem(item, button);
      }) as EventListener);

      listen(button, 'keydown', ((event: KeyboardEvent) => {
        const parentList = button.closest('ul[role="menu"]');
        if (parentList === null) {
          return;
        }

        const siblings = Array.from(
          parentList.querySelectorAll<HTMLButtonElement>(
            ':scope > li > button[role="menuitem"]:not(:disabled)',
          ),
        );
        const index = siblings.indexOf(button);

        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const offset = event.key === 'ArrowDown' ? 1 : -1;
          siblings[
            (index + offset + siblings.length) % siblings.length
          ]?.focus();
        } else if (event.key === 'ArrowRight' && submenu !== undefined) {
          event.preventDefault();
          submenu.hidden = false;
          button.setAttribute('aria-expanded', 'true');
          submenu.querySelector<HTMLButtonElement>(
            'button[role="menuitem"]:not(:disabled)',
          )?.focus();
        } else if (
          (event.key === 'Enter' || event.key === ' ') &&
          submenu === undefined
        ) {
          event.preventDefault();
          activateItem(item, button);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          closeMenu(true);
        }
      }) as EventListener);

      listItem.append(button);
      if (submenu !== undefined) {
        listItem.append(submenu);
      }
      list.append(listItem);
    }

    return list;
  };

  menus.forEach((menu, index) => {
    const wrapper = document.createElement('div');
    wrapper.className = MENU_BAR_CLASSES.topLevel;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = MENU_BAR_CLASSES.topButton;
    button.setAttribute('role', 'menuitem');
    button.setAttribute('aria-haspopup', 'true');
    button.setAttribute('aria-expanded', 'false');
    button.textContent = menuLabel(menu);

    const dropdown = renderItemList(menuItems(menu), false);
    dropdown.hidden = true;

    topButtons.push(button);
    dropdowns.push(dropdown);

    listen(button, 'click', (() => {
      if (openIndex === index) {
        closeMenu();
      } else {
        openMenu(index);
      }
    }) as EventListener);

    listen(button, 'keydown', ((event: KeyboardEvent) => {
      if (
        event.key === 'Enter' ||
        event.key === ' ' ||
        event.key === 'ArrowDown'
      ) {
        event.preventDefault();
        openMenu(index, true);
        return;
      }

      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        const offset = event.key === 'ArrowRight' ? 1 : -1;
        const nextIndex =
          (index + offset + topButtons.length) % topButtons.length;
        topButtons[nextIndex].focus();

        if (openIndex >= 0) {
          openMenu(nextIndex);
        }
      } else if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu(true);
      }
    }) as EventListener);

    wrapper.append(button, dropdown);
    element.append(wrapper);
  });

  listen(document, 'mousedown', ((event: MouseEvent) => {
    if (!element.contains(event.target as Node)) {
      closeMenu();
    }
  }) as EventListener);

  refreshDisabledStates();
  host.append(element);

  return {
    element,
    setContext(nextContext): void {
      context = { ...nextContext };
      refreshDisabledStates();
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
