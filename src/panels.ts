// app/src/panels.ts

export const FLOAT_PANEL_CLASSES = {
  root: "float-panel",
  header: "float-panel-header",
  title: "float-panel-title",
  hideButton: "float-panel-hide",
  body: "float-panel-body",
  hidden: "float-panel-hidden",
  dragging: "float-panel-dragging",
} as const;

export interface FloatingPanelPosition {
  x: number;
  y: number;
}

export interface FloatingPanelOptions {
  id: string;
  title: string;
  content: HTMLElement;
  initialPosition?: FloatingPanelPosition;
  storageKey?: string;
  defaultVisible?: boolean;
  onVisibilityChange?: (visible: boolean) => void;
}

export interface FloatingPanelHandle {
  element: HTMLDivElement;
  show(): void;
  hide(): void;
  toggle(): void;
  isVisible(): boolean;
  destroy(): void;
}

interface StoredPanelState {
  x: number;
  y: number;
  visible: boolean;
}

let zIndexCounter = 30;

/*
 * Live floating panels, so a narrow viewport can show one bottom sheet
 * at a time: opening a panel hides the others (their handles stay
 * consistent — hide() updates their visible flag and stored state).
 */
const liveFloatingPanels = new Set<FloatingPanelHandle>();

function isNarrowViewport(document: Document): boolean {
  return (
    document.defaultView?.matchMedia?.("(max-width: 600px)").matches ??
    false
  );
}

function isStoredPanelState(value: unknown): value is StoredPanelState {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.x === "number" &&
    Number.isFinite(candidate.x) &&
    typeof candidate.y === "number" &&
    Number.isFinite(candidate.y) &&
    typeof candidate.visible === "boolean"
  );
}

function readStoredState(
  document: Document,
  storageKey: string | undefined,
): StoredPanelState | undefined {
  if (!storageKey) {
    return undefined;
  }

  try {
    const storedValue = document.defaultView?.localStorage.getItem(storageKey);
    if (!storedValue) {
      return undefined;
    }

    const parsed: unknown = JSON.parse(storedValue);
    return isStoredPanelState(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function numericStyleValue(value: string, fallback: number): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function createFloatingPanel(
  document: Document,
  options: FloatingPanelOptions,
): FloatingPanelHandle {
  const originalParent = options.content.parentNode;
  const originalNextSibling = options.content.nextSibling;
  const storedState = readStoredState(document, options.storageKey);

  const initialPosition =
    storedState ??
    options.initialPosition ?? {
      x: 16,
      y: 120,
    };
  const initiallyVisible =
    storedState?.visible ?? options.defaultVisible ?? true;

  const panel = document.createElement("div");
  panel.className = FLOAT_PANEL_CLASSES.root;
  panel.dataset.panelId = options.id;
  panel.style.position = "fixed";
  panel.style.left = `${initialPosition.x}px`;
  panel.style.top = `${initialPosition.y}px`;
  panel.style.width = "220px";

  const header = document.createElement("div");
  header.className = FLOAT_PANEL_CLASSES.header;

  const title = document.createElement("span");
  title.className = FLOAT_PANEL_CLASSES.title;
  title.textContent = options.title;

  const hideButton = document.createElement("button");
  hideButton.className = FLOAT_PANEL_CLASSES.hideButton;
  hideButton.type = "button";
  hideButton.textContent = "×";
  hideButton.setAttribute("aria-label", "패널 숨기기");
  hideButton.title = "숨기기";

  const body = document.createElement("div");
  body.className = FLOAT_PANEL_CLASSES.body;
  body.style.maxHeight = "70vh";
  body.style.overflow = "auto";

  header.append(title, hideButton);
  body.append(options.content);
  panel.append(header, body);
  document.body.append(panel);

  if (!initiallyVisible) {
    panel.classList.add(FLOAT_PANEL_CLASSES.hidden);
  }

  let destroyed = false;
  let visible = initiallyVisible;
  let dragging = false;
  let activePointerId: number | undefined;
  let dragStartPointerX = 0;
  let dragStartPointerY = 0;
  let dragStartPanelX = 0;
  let dragStartPanelY = 0;

  const saveState = (): void => {
    if (destroyed || !options.storageKey) {
      return;
    }

    const state: StoredPanelState = {
      x: numericStyleValue(panel.style.left, 16),
      y: numericStyleValue(panel.style.top, 120),
      visible,
    };

    try {
      document.defaultView?.localStorage.setItem(
        options.storageKey,
        JSON.stringify(state),
      );
    } catch {
      // Storage can be unavailable or full. The panel remains usable.
    }
  };

  const raiseToFront = (): void => {
    if (destroyed) {
      return;
    }

    let highestZIndex = zIndexCounter;
    const panels = document.querySelectorAll<HTMLElement>(
      `.${FLOAT_PANEL_CLASSES.root}`,
    );

    for (const otherPanel of panels) {
      const zIndex = Number.parseInt(otherPanel.style.zIndex, 10);
      if (Number.isFinite(zIndex)) {
        highestZIndex = Math.max(highestZIndex, zIndex);
      }
    }

    zIndexCounter = highestZIndex + 1;
    panel.style.zIndex = String(zIndexCounter);
  };

  const setVisible = (nextVisible: boolean): void => {
    if (destroyed || visible === nextVisible) {
      return;
    }

    visible = nextVisible;
    panel.classList.toggle(FLOAT_PANEL_CLASSES.hidden, !visible);
    if (nextVisible && isNarrowViewport(document)) {
      for (const other of liveFloatingPanels) {
        if (other.element !== panel && other.isVisible()) {
          other.hide();
        }
      }
    }
    saveState();
    options.onVisibilityChange?.(visible);
  };

  const handlePanelPointerDown = (): void => {
    raiseToFront();
  };

  const handleHeaderPointerDown = (event: PointerEvent): void => {
    if (destroyed || event.target === hideButton) {
      return;
    }

    dragging = true;
    activePointerId = event.pointerId;
    dragStartPointerX = event.clientX;
    dragStartPointerY = event.clientY;
    dragStartPanelX = numericStyleValue(panel.style.left, 0);
    dragStartPanelY = numericStyleValue(panel.style.top, 0);
    panel.classList.add(FLOAT_PANEL_CLASSES.dragging);

    if (typeof header.setPointerCapture === "function") {
      header.setPointerCapture(event.pointerId);
    }
  };

  const handleDocumentPointerMove = (event: PointerEvent): void => {
    if (
      destroyed ||
      !dragging ||
      activePointerId === undefined ||
      event.pointerId !== activePointerId
    ) {
      return;
    }

    const panelWidth =
      panel.getBoundingClientRect().width || panel.offsetWidth || 220;
    const viewportWidth =
      document.defaultView?.innerWidth ?? document.documentElement.clientWidth;
    const viewportHeight =
      document.defaultView?.innerHeight ??
      document.documentElement.clientHeight;

    const minimumLeft = -(panelWidth - 60);
    const maximumLeft = viewportWidth - 60;
    const maximumTop = Math.max(0, viewportHeight - 40);

    const proposedLeft =
      dragStartPanelX + event.clientX - dragStartPointerX;
    const proposedTop =
      dragStartPanelY + event.clientY - dragStartPointerY;

    const left = Math.max(
      minimumLeft,
      Math.min(maximumLeft, proposedLeft),
    );
    const top = Math.max(0, Math.min(maximumTop, proposedTop));

    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  };

  const finishDrag = (event: PointerEvent): void => {
    if (
      destroyed ||
      !dragging ||
      activePointerId === undefined ||
      event.pointerId !== activePointerId
    ) {
      return;
    }

    const pointerId = activePointerId;
    dragging = false;
    activePointerId = undefined;
    panel.classList.remove(FLOAT_PANEL_CLASSES.dragging);

    if (
      typeof header.releasePointerCapture === "function" &&
      header.hasPointerCapture?.(pointerId)
    ) {
      header.releasePointerCapture(pointerId);
    }

    saveState();
  };

  const handleHideClick = (): void => {
    setVisible(false);
  };

  panel.addEventListener("pointerdown", handlePanelPointerDown);
  header.addEventListener("pointerdown", handleHeaderPointerDown);
  hideButton.addEventListener("click", handleHideClick);
  document.addEventListener("pointermove", handleDocumentPointerMove);
  document.addEventListener("pointerup", finishDrag);
  document.addEventListener("pointercancel", finishDrag);

  raiseToFront();

  if (initiallyVisible && isNarrowViewport(document)) {
    for (const other of liveFloatingPanels) {
      if (other.element !== panel && other.isVisible()) {
        other.hide();
      }
    }
  }

  const handle: FloatingPanelHandle = {
    element: panel,

    show(): void {
      setVisible(true);
    },

    hide(): void {
      setVisible(false);
    },

    toggle(): void {
      if (!destroyed) {
        setVisible(!visible);
      }
    },

    isVisible(): boolean {
      return !destroyed && visible;
    },

    destroy(): void {
      if (destroyed) {
        return;
      }

      liveFloatingPanels.delete(handle);
      panel.removeEventListener("pointerdown", handlePanelPointerDown);
      header.removeEventListener("pointerdown", handleHeaderPointerDown);
      hideButton.removeEventListener("click", handleHideClick);
      document.removeEventListener("pointermove", handleDocumentPointerMove);
      document.removeEventListener("pointerup", finishDrag);
      document.removeEventListener("pointercancel", finishDrag);

      dragging = false;
      activePointerId = undefined;
      panel.classList.remove(FLOAT_PANEL_CLASSES.dragging);

      if (originalParent) {
        if (
          originalNextSibling &&
          originalNextSibling.parentNode === originalParent
        ) {
          originalParent.insertBefore(options.content, originalNextSibling);
        } else {
          originalParent.appendChild(options.content);
        }
      } else {
        options.content.remove();
      }

      panel.remove();
      visible = false;
      destroyed = true;
    },
  };

  liveFloatingPanels.add(handle);
  return handle;
}