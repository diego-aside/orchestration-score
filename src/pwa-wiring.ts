import {
  buildPrecacheList,
  buildVersionRecord,
  cacheNameFor,
  nextLifecycleState,
  type AppVersion,
  type PrecacheListInput,
  type ServiceWorkerEvent,
  type ServiceWorkerState,
} from "./pwa.ts";

export const APP_VERSION = "0.0.1";

export interface PwaWiringHandle {
  readonly state: ServiceWorkerState;
  readonly version: AppVersion | null;
  versionText(): string;
  start(): Promise<void>;
  applyUpdate(): void;
}

export interface PwaWiringOptions {
  onStateChange?: (state: ServiceWorkerState) => void;
}

interface SetupMessage {
  type: "PWA_SETUP";
  cacheName: string;
  precache: string[];
}

const BUNDLE_URL_PATTERN =
  /\/assets\/index-([A-Za-z0-9_-]+)\.js(?:[?#].*)?$/;

export function buildHashFromScriptUrl(url: string): string | null {
  const match = BUNDLE_URL_PATTERN.exec(url);
  return match?.[1] ?? null;
}

export function defaultPrecacheInput(
  scriptUrl: string,
): PrecacheListInput {
  const scriptPath = new URL(
    scriptUrl,
    "https://orchestration-score.invalid/",
  ).pathname;

  return {
    appShell: ["/", scriptPath],
    scores: ["/present-b1-2.musicxml"],
    images: ["/reference-p1.png"],
  };
}

export function createPwaWiring(
  options: PwaWiringOptions = {},
): PwaWiringHandle {
  let state: ServiceWorkerState = "unsupported";
  let version: AppVersion | null = null;
  let registration: ServiceWorkerRegistration | null = null;
  let setupMessage: SetupMessage | null = null;
  let started = false;
  let reloadedForControllerChange = false;
  let updateWorker: ServiceWorker | null = null;

  const banner = document.getElementById("pwa-update-banner");
  const applyButton = document.getElementById(
    "pwa-update-apply",
  ) as HTMLButtonElement | null;

  function notifyStateChange(): void {
    options.onStateChange?.(state);
  }

  function transition(event: ServiceWorkerEvent): void {
    state = nextLifecycleState(state, event);
    notifyStateChange();
  }

  function showUpdateBanner(): void {
    if (banner) {
      banner.hidden = false;
    }
  }

  function hideUpdateBanner(): void {
    if (banner) {
      banner.hidden = true;
    }
  }

  function postSetup(worker: ServiceWorker | null): void {
    if (worker && setupMessage) {
      worker.postMessage(setupMessage);
    }
  }

  function postSetupToRegistration(
    target: ServiceWorkerRegistration,
  ): void {
    postSetup(target.installing);
    postSetup(target.waiting);
    postSetup(target.active);
  }

  function markUpdateAvailable(worker: ServiceWorker): void {
    if (state === "registered" || state === "activated") {
      transition("update-found");
    }

    updateWorker = worker;
    postSetup(worker);
    showUpdateBanner();
  }

  function observeInstallingWorker(
    target: ServiceWorkerRegistration,
    worker: ServiceWorker,
  ): void {
    postSetup(worker);

    worker.addEventListener("statechange", () => {
      postSetup(worker);

      if (
        worker.state === "installed" &&
        navigator.serviceWorker.controller !== null
      ) {
        const waitingWorker = target.waiting ?? worker;
        markUpdateAvailable(waitingWorker);
      }
    });
  }

  async function start(): Promise<void> {
    if (started) {
      return;
    }

    started = true;

    if (!("serviceWorker" in navigator)) {
      notifyStateChange();
      return;
    }

    // True when an older worker already controls this page. A first
    // install (no previous controller) needs no reload after activation.
    const hadController = navigator.serviceWorker.controller !== null;

    const buildHash = buildHashFromScriptUrl(import.meta.url);

    if (buildHash === null) {
      notifyStateChange();
      return;
    }

    version = buildVersionRecord({
      version: APP_VERSION,
      buildHash,
    });

    setupMessage = {
      type: "PWA_SETUP",
      cacheName: cacheNameFor(version),
      precache: buildPrecacheList(
        defaultPrecacheInput(import.meta.url),
      ),
    };

    transition("register");

    try {
      registration = await navigator.serviceWorker.register("/sw.js", {
        scope: "/",
      });

      transition("registered");
      postSetupToRegistration(registration);

      // The browser checks for a worker update on navigation, but at
      // most once every 24 hours — ask explicitly so a new release
      // surfaces its update banner promptly instead of a day later.
      registration.update().catch(() => {
        // Best-effort: an offline start simply keeps the current worker.
      });

      // If the worker already activated and claimed this page before
      // the listener below was attached, mark the state directly (the
      // controllerchange event may already have fired). Only when no
      // newer worker is installing or waiting — otherwise the active
      // worker is still the old one and the update is pending.
      if (
        registration.installing === null &&
        registration.waiting === null &&
        registration.active !== null &&
        navigator.serviceWorker.controller === registration.active
      ) {
        transition("activated");
      }

      navigator.serviceWorker.addEventListener(
        "controllerchange",
        () => {
          if (reloadedForControllerChange) {
            return;
          }

          reloadedForControllerChange = true;
          hideUpdateBanner();
          // "activated" is only a legal transition from "registered" or
          // "activating" (D70). A controller change arriving while an
          // update is merely available (e.g. another tab applied it)
          // must not throw an illegal transition — the reload below
          // still picks the new worker up.
          const wasActivating = state === "activating";
          if (state === "registered" || wasActivating) {
            transition("activated");
          }
          // First install: no previous controller, so the page already
          // runs the new code — no reload needed.
          if (hadController || wasActivating) {
            window.location.reload();
          }
        },
      );

      registration.addEventListener("updatefound", () => {
        const installing = registration?.installing;

        if (installing) {
          // registration was assigned above and never reset to null;
          // TS cannot narrow the captured binding inside the closure.
          observeInstallingWorker(registration!, installing);
        }
      });

      if (registration.installing) {
        observeInstallingWorker(
          registration,
          registration.installing,
        );
      }

      if (registration.waiting) {
        markUpdateAvailable(registration.waiting);
      }
    } catch {
      transition("error");
    }
  }

  function applyUpdate(): void {
    const waitingWorker = registration?.waiting ?? updateWorker;

    if (state !== "update-available" || !waitingWorker) {
      return;
    }

    transition("update-ready");
    hideUpdateBanner();
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
  }

  applyButton?.addEventListener("click", applyUpdate);

  return {
    get state(): ServiceWorkerState {
      return state;
    },

    get version(): AppVersion | null {
      return version;
    },

    versionText(): string {
      if (!version) {
        return "PWA off";
      }

      return `v${version.version} · ${version.buildHash.slice(0, 8)}`;
    },

    start,
    applyUpdate,
  };
}
