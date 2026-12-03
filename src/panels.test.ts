// app/src/panels.test.ts

import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import {
  createFloatingPanel,
  FLOAT_PANEL_CLASSES,
  type FloatingPanelHandle,
} from "./panels.ts";

interface TestEnvironment {
  dom: JSDOM;
  document: Document;
  host: HTMLElement;
}

function createEnvironment(): TestEnvironment {
  const dom = new JSDOM(
    '<!doctype html><html><body><div id="host"></div></body></html>',
    { url: "http://127.0.0.1:4173/" },
  );

  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Event: dom.window.Event,
    PointerEvent: dom.window.PointerEvent,
  });

  const host = dom.window.document.getElementById("host");
  assert.ok(host);

  return {
    dom,
    document: dom.window.document,
    host,
  };
}

function dispatchPointer(
  environment: TestEnvironment,
  target: EventTarget,
  type: string,
  options: PointerEventInit,
): void {
  target.dispatchEvent(
    new environment.dom.window.PointerEvent(type, {
      bubbles: true,
      pointerId: 1,
      ...options,
    }),
  );
}

function destroyHandles(...handles: FloatingPanelHandle[]): void {
  for (const handle of handles) {
    handle.destroy();
  }
}

test("create moves content into the panel body and sets the title", () => {
  const environment = createEnvironment();
  const content = environment.document.createElement("div");
  content.textContent = "Panel content";
  environment.host.append(content);

  const handle = createFloatingPanel(environment.document, {
    id: "keypad",
    title: "Keypad",
    content,
  });

  const panel = environment.document.querySelector<HTMLElement>(
    `.${FLOAT_PANEL_CLASSES.root}`,
  );
  const body = panel?.querySelector<HTMLElement>(
    `.${FLOAT_PANEL_CLASSES.body}`,
  );
  const title = panel?.querySelector<HTMLElement>(
    `.${FLOAT_PANEL_CLASSES.title}`,
  );

  assert.equal(panel, handle.element);
  assert.equal(panel?.dataset.panelId, "keypad");
  assert.equal(title?.textContent, "Keypad");
  assert.equal(content.parentElement, body);
  assert.equal(environment.host.contains(content), false);

  handle.destroy();
  environment.dom.window.close();
});

test("hide button hides the panel and show restores it", () => {
  const environment = createEnvironment();
  const content = environment.document.createElement("div");
  environment.host.append(content);

  const visibilityChanges: boolean[] = [];
  const handle = createFloatingPanel(environment.document, {
    id: "inspector",
    title: "Inspector",
    content,
    onVisibilityChange(visible) {
      visibilityChanges.push(visible);
    },
  });

  const hideButton = handle.element.querySelector<HTMLButtonElement>(
    `.${FLOAT_PANEL_CLASSES.hideButton}`,
  );
  assert.ok(hideButton);

  hideButton.click();

  assert.equal(
    handle.element.classList.contains(FLOAT_PANEL_CLASSES.hidden),
    true,
  );
  assert.equal(handle.isVisible(), false);
  assert.deepEqual(visibilityChanges, [false]);

  handle.show();

  assert.equal(
    handle.element.classList.contains(FLOAT_PANEL_CLASSES.hidden),
    false,
  );
  assert.equal(handle.isVisible(), true);
  assert.deepEqual(visibilityChanges, [false, true]);

  handle.show();
  assert.deepEqual(visibilityChanges, [false, true]);

  handle.destroy();
  environment.dom.window.close();
});

test("dragging the header changes the panel position by the pointer delta", () => {
  const environment = createEnvironment();
  const content = environment.document.createElement("div");
  environment.host.append(content);

  const handle = createFloatingPanel(environment.document, {
    id: "copilot",
    title: "Copilot",
    content,
    initialPosition: { x: 20, y: 120 },
  });

  const header = handle.element.querySelector<HTMLElement>(
    `.${FLOAT_PANEL_CLASSES.header}`,
  );
  assert.ok(header);

  dispatchPointer(environment, header, "pointerdown", {
    clientX: 100,
    clientY: 100,
  });
  dispatchPointer(environment, environment.document, "pointermove", {
    clientX: 150,
    clientY: 130,
  });
  dispatchPointer(environment, environment.document, "pointerup", {
    clientX: 150,
    clientY: 130,
  });

  assert.equal(handle.element.style.left, "70px");
  assert.equal(handle.element.style.top, "150px");
  assert.equal(
    handle.element.classList.contains(FLOAT_PANEL_CLASSES.dragging),
    false,
  );

  handle.destroy();
  environment.dom.window.close();
});

test("dragging clamps the panel so its header remains reachable", () => {
  const environment = createEnvironment();
  const content = environment.document.createElement("div");
  environment.host.append(content);

  const handle = createFloatingPanel(environment.document, {
    id: "youtube",
    title: "YouTube",
    content,
    initialPosition: { x: 16, y: 120 },
  });

  const header = handle.element.querySelector<HTMLElement>(
    `.${FLOAT_PANEL_CLASSES.header}`,
  );
  assert.ok(header);

  dispatchPointer(environment, header, "pointerdown", {
    clientX: 100,
    clientY: 100,
  });
  dispatchPointer(environment, environment.document, "pointermove", {
    clientX: -10_000,
    clientY: -10_000,
  });
  dispatchPointer(environment, environment.document, "pointerup", {
    clientX: -10_000,
    clientY: -10_000,
  });

  const left = Number.parseFloat(handle.element.style.left);
  const top = Number.parseFloat(handle.element.style.top);
  const panelWidth =
    handle.element.getBoundingClientRect().width ||
    handle.element.offsetWidth ||
    220;

  assert.ok(left >= -(panelWidth - 60));
  assert.ok(top >= 0);

  handle.destroy();
  environment.dom.window.close();
});

test("pointerdown brings a panel in front of other floating panels", () => {
  const environment = createEnvironment();
  const firstContent = environment.document.createElement("div");
  const secondContent = environment.document.createElement("div");
  environment.host.append(firstContent, secondContent);

  const first = createFloatingPanel(environment.document, {
    id: "first",
    title: "First",
    content: firstContent,
  });
  const second = createFloatingPanel(environment.document, {
    id: "second",
    title: "Second",
    content: secondContent,
  });

  dispatchPointer(environment, first.element, "pointerdown", {
    clientX: 10,
    clientY: 10,
  });
  const firstRaisedZIndex = Number.parseInt(first.element.style.zIndex, 10);

  dispatchPointer(environment, second.element, "pointerdown", {
    clientX: 10,
    clientY: 10,
  });
  const secondRaisedZIndex = Number.parseInt(second.element.style.zIndex, 10);

  assert.ok(secondRaisedZIndex > firstRaisedZIndex);

  destroyHandles(first, second);
  environment.dom.window.close();
});

test("position and visibility persist through localStorage", () => {
  const environment = createEnvironment();
  const firstContent = environment.document.createElement("div");
  environment.host.append(firstContent);

  const storageKey = "floating-panel-persistence-test";
  const first = createFloatingPanel(environment.document, {
    id: "persistent-first",
    title: "Persistent",
    content: firstContent,
    initialPosition: { x: 25, y: 125 },
    storageKey,
  });

  const firstHeader = first.element.querySelector<HTMLElement>(
    `.${FLOAT_PANEL_CLASSES.header}`,
  );
  assert.ok(firstHeader);

  dispatchPointer(environment, firstHeader, "pointerdown", {
    clientX: 100,
    clientY: 100,
  });
  dispatchPointer(environment, environment.document, "pointermove", {
    clientX: 160,
    clientY: 140,
  });
  dispatchPointer(environment, environment.document, "pointerup", {
    clientX: 160,
    clientY: 140,
  });
  first.hide();

  assert.equal(first.element.style.left, "85px");
  assert.equal(first.element.style.top, "165px");

  const secondContent = environment.document.createElement("div");
  environment.host.append(secondContent);

  const second = createFloatingPanel(environment.document, {
    id: "persistent-second",
    title: "Restored",
    content: secondContent,
    initialPosition: { x: 500, y: 500 },
    defaultVisible: true,
    storageKey,
  });

  assert.equal(second.element.style.left, "85px");
  assert.equal(second.element.style.top, "165px");
  assert.equal(second.isVisible(), false);
  assert.equal(
    second.element.classList.contains(FLOAT_PANEL_CLASSES.hidden),
    true,
  );

  destroyHandles(first, second);
  environment.dom.window.close();
});

test("destroy restores content at its original position and removes the panel", () => {
  const environment = createEnvironment();
  const before = environment.document.createElement("div");
  const content = environment.document.createElement("div");
  const after = environment.document.createElement("div");

  before.id = "before";
  content.id = "content";
  after.id = "after";
  environment.host.append(before, content, after);

  const handle = createFloatingPanel(environment.document, {
    id: "destroyable",
    title: "Destroyable",
    content,
  });
  const panel = handle.element;

  handle.destroy();

  assert.equal(panel.isConnected, false);
  assert.equal(content.parentElement, environment.host);
  assert.deepEqual(
    Array.from(environment.host.children, (element) => element.id),
    ["before", "content", "after"],
  );
  assert.equal(handle.isVisible(), false);

  handle.show();
  handle.hide();
  handle.toggle();
  handle.destroy();

  assert.equal(panel.isConnected, false);
  assert.equal(content.parentElement, environment.host);

  environment.dom.window.close();
});
function stubViewport(environment: TestEnvironment, narrow: boolean): void {
  const view = environment.dom.window as unknown as {
    matchMedia: (query: string) => { matches: boolean; media: string };
  };
  view.matchMedia = (query: string) => ({ matches: narrow, media: query });
}

function makePanel(
  environment: TestEnvironment,
  id: string,
): FloatingPanelHandle {
  const content = environment.document.createElement("div");
  content.id = `${id}-content`;
  environment.host.append(content);
  return createFloatingPanel(environment.document, {
    id,
    title: id,
    content,
    defaultVisible: false,
  });
}

test("narrow viewport shows one floating panel at a time", () => {
  const environment = createEnvironment();
  stubViewport(environment, true);
  const first = makePanel(environment, "first");
  const second = makePanel(environment, "second");

  first.show();
  assert.equal(first.isVisible(), true);
  second.show();
  assert.equal(second.isVisible(), true);
  assert.equal(first.isVisible(), false);
  assert.equal(
    first.element.classList.contains(FLOAT_PANEL_CLASSES.hidden),
    true,
  );

  destroyHandles(first, second);
  environment.dom.window.close();
});

test("wide viewport keeps several floating panels visible", () => {
  const environment = createEnvironment();
  stubViewport(environment, false);
  const first = makePanel(environment, "first");
  const second = makePanel(environment, "second");

  first.show();
  second.show();
  assert.equal(first.isVisible(), true);
  assert.equal(second.isVisible(), true);

  destroyHandles(first, second);
  environment.dom.window.close();
});
