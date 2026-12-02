// app/src/pwa.ts

export interface AppVersion {
  version: string;
  buildHash: string;
  updatedAt: string;
}

export interface PwaIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

export interface PwaManifestInput {
  name: string;
  shortName: string;
  description?: string;
  startUrl: string;
  scope: string;
  display: "standalone";
  themeColor: string;
  backgroundColor: string;
  icons: PwaIcon[];
}

export interface PwaManifest {
  name: string;
  short_name: string;
  description?: string;
  start_url: string;
  scope: string;
  display: "standalone";
  theme_color: string;
  background_color: string;
  icons: PwaIcon[];
}

export interface VersionRecordInput {
  version: string;
  buildHash: string;
  updatedAt?: string;
}

export interface PrecacheListInput {
  appShell: string[];
  scores: string[];
  images: string[];
}

export type ServiceWorkerState =
  | "unsupported"
  | "registering"
  | "registered"
  | "update-available"
  | "activating"
  | "activated"
  | "failed";

export type ServiceWorkerEvent =
  | "register"
  | "registered"
  | "update-found"
  | "update-ready"
  | "activated"
  | "error";

export type RequestKind = "navigation" | "asset" | "score" | "other";

export type RouteDecision =
  | "network-first"
  | "cache-first"
  | "network-only";

export interface RouteRequestInput {
  url: string;
  kind: RequestKind;
  precached: boolean;
  online: boolean;
}

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const ICON_SIZE_PATTERN = /^\d+x\d+$/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/;
const NUMERIC_VERSION_PATTERN = /^\d+(?:\.\d+)*$/;
const SAFE_CACHE_CHARACTER_PATTERN = /[^A-Za-z0-9._-]/g;

function requireNonEmptyString(value: string, fieldName: string): void {
  if (value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string`);
  }
}

function validateRootRelativePath(value: string, fieldName: string): void {
  if (!value.startsWith("/") || value.startsWith("//")) {
    throw new Error(`${fieldName} must start with a single "/"`);
  }
}

function validateColor(value: string, fieldName: string): void {
  if (!HEX_COLOR_PATTERN.test(value)) {
    throw new Error(`${fieldName} must be a color in #rrggbb format`);
  }
}

function cloneIcon(icon: PwaIcon): PwaIcon {
  const cloned: PwaIcon = {
    src: icon.src,
    sizes: icon.sizes,
    type: icon.type,
  };

  if (icon.purpose !== undefined) {
    cloned.purpose = icon.purpose;
  }

  return cloned;
}

function validateIcon(icon: PwaIcon, index: number): void {
  requireNonEmptyString(icon.src, `icons[${index}].src`);
  requireNonEmptyString(icon.type, `icons[${index}].type`);

  if (!ICON_SIZE_PATTERN.test(icon.sizes)) {
    throw new Error(
      `icons[${index}].sizes must match the "<width>x<height>" format`,
    );
  }

  if (icon.purpose !== undefined) {
    requireNonEmptyString(icon.purpose, `icons[${index}].purpose`);
  }
}

export function buildManifest(input: PwaManifestInput): PwaManifest {
  requireNonEmptyString(input.name, "name");
  requireNonEmptyString(input.shortName, "shortName");
  validateRootRelativePath(input.startUrl, "startUrl");
  validateRootRelativePath(input.scope, "scope");
  validateColor(input.themeColor, "themeColor");
  validateColor(input.backgroundColor, "backgroundColor");

  if (input.display !== "standalone") {
    throw new Error('display must be "standalone"');
  }

  if (input.icons.length === 0) {
    throw new Error("icons must contain at least one icon");
  }

  input.icons.forEach(validateIcon);

  const manifest: PwaManifest = {
    name: input.name,
    short_name: input.shortName,
    start_url: input.startUrl,
    scope: input.scope,
    display: input.display,
    theme_color: input.themeColor,
    background_color: input.backgroundColor,
    icons: input.icons.map(cloneIcon),
  };

  if (input.description !== undefined) {
    manifest.description = input.description;
  }

  return manifest;
}

function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortJsonValue);
  }

  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};

    for (const key of Object.keys(source).sort()) {
      sorted[key] = sortJsonValue(source[key]);
    }

    return sorted;
  }

  return value;
}

export function serializeManifest(manifest: PwaManifest): string {
  return JSON.stringify(sortJsonValue(manifest), null, 2);
}

function isValidIsoDate(value: string): boolean {
  const timestamp = Date.parse(value);

  if (Number.isNaN(timestamp)) {
    return false;
  }

  return new Date(timestamp).toISOString() === value;
}

export function buildVersionRecord(input: VersionRecordInput): AppVersion {
  if (!SEMVER_PATTERN.test(input.version)) {
    throw new Error(
      `version must use numeric major.minor.patch format; received "${input.version}"`,
    );
  }

  requireNonEmptyString(input.buildHash, "buildHash");

  const updatedAt = input.updatedAt ?? new Date().toISOString();

  if (!isValidIsoDate(updatedAt)) {
    throw new Error("updatedAt must be a valid ISO date string");
  }

  return {
    version: input.version,
    buildHash: input.buildHash,
    updatedAt,
  };
}

function parseNumericVersion(value: string): number[] {
  if (!NUMERIC_VERSION_PATTERN.test(value)) {
    throw new Error(
      `version must contain only dot-separated numeric segments; received "${value}"`,
    );
  }

  return value.split(".").map((segment) => Number(segment));
}

export function compareVersions(a: string, b: string): -1 | 0 | 1 {
  const aSegments = parseNumericVersion(a);
  const bSegments = parseNumericVersion(b);
  const segmentCount = Math.max(aSegments.length, bSegments.length);

  for (let index = 0; index < segmentCount; index += 1) {
    const aSegment = aSegments[index] ?? 0;
    const bSegment = bSegments[index] ?? 0;

    if (aSegment < bSegment) {
      return -1;
    }

    if (aSegment > bSegment) {
      return 1;
    }
  }

  return 0;
}

export function isUpdateAvailable(
  installed: AppVersion,
  available: AppVersion,
): boolean {
  return (
    compareVersions(installed.version, available.version) !== 0 ||
    installed.buildHash !== available.buildHash
  );
}

export function cacheNameFor(version: AppVersion): string {
  const hashPrefix = version.buildHash
    .slice(0, 8)
    .replace(SAFE_CACHE_CHARACTER_PATTERN, "-");

  return `orchestration-score-v${version.version}-${hashPrefix}`;
}

function normalizePrecachePath(value: string): string {
  requireNonEmptyString(value, "precache path");

  if (/^https?:\/\//i.test(value)) {
    throw new Error(
      `precache path must not be an absolute HTTP(S) URL: "${value}"`,
    );
  }

  if (value.startsWith("//")) {
    throw new Error(
      `precache path must not be a protocol-relative URL: "${value}"`,
    );
  }

  // D78: reject any other "<scheme>:" prefix (data:, blob:, ftp:, ...).
  // This check runs AFTER the http(s) and protocol-relative checks so
  // their specific error messages are preserved.
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
    throw new Error(
      `precache path must not use a URL scheme: "${value}"`,
    );
  }

  const pathWithoutQueryOrFragment = value.split(/[?#]/, 1)[0];
  const segments = pathWithoutQueryOrFragment.split("/");

  if (segments.includes("..")) {
    throw new Error(
      `precache path must not contain a ".." segment: "${value}"`,
    );
  }

  return value.startsWith("/") ? value : `/${value}`;
}

export function buildPrecacheList(input: PrecacheListInput): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const candidates = [
    ...input.appShell,
    ...input.scores,
    ...input.images,
  ];

  for (const candidate of candidates) {
    const normalized = normalizePrecachePath(candidate);

    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }

  return result;
}

const LIFECYCLE_TRANSITIONS: Readonly<
  Partial<Record<ServiceWorkerState, Partial<Record<ServiceWorkerEvent, ServiceWorkerState>>>>
> = {
  unsupported: {
    register: "registering",
  },
  registering: {
    registered: "registered",
    error: "failed",
  },
  registered: {
    "update-found": "update-available",
    activated: "activated",
    error: "failed",
  },
  "update-available": {
    "update-ready": "activating",
    error: "failed",
  },
  activating: {
    activated: "activated",
    error: "failed",
  },
  activated: {
    "update-found": "update-available",
    error: "failed",
  },
  failed: {
    register: "registering",
  },
};

export function nextLifecycleState(
  current: ServiceWorkerState,
  event: ServiceWorkerEvent,
): ServiceWorkerState {
  const next = LIFECYCLE_TRANSITIONS[current]?.[event];

  if (next === undefined) {
    throw new Error(
      `illegal service-worker lifecycle transition: state "${current}", event "${event}"`,
    );
  }

  return next;
}

export function routeRequest(input: RouteRequestInput): RouteDecision {
  if (input.kind === "navigation") {
    return "network-first";
  }

  if (
    input.precached &&
    (input.kind === "asset" || input.kind === "score")
  ) {
    return "cache-first";
  }

  return "network-only";
}
