export const WORKSPACE_THEME = {
  colors: {
    surface: "#ffffff",
    surfaceContainer: "#f0f4f9",
    surfaceContainerLow: "#f8fafd",
    surfaceContainerHighest: "#e8eaed",
    outlineVariant: "#c4c7c5",
    onSurface: "#1f1f1f",
    onSurfaceVariant: "#444746",
    primary: "#1565c0",
    onPrimary: "#ffffff",
    primaryContainer: "#d3e3fd",
    onPrimaryContainer: "#041e49",
    secondaryContainer: "#c2e7ff",
    onSecondaryContainer: "#001d35",
    error: "#b3261e",
  },
  heights: {
    topBar: 64,
    menuBar: 32,
    toolbar: 48,
    statusBar: 32,
    iconButton: 40,
    touchTarget: 48,
    textField: 56,
    menuItem: 40,
  },
  radii: {
    pillToolbar: 24,
    shareButton: 20,
    menuPopup: 8,
    dialog: 28,
    commentCard: 12,
    snackbarMin: 4,
    snackbarMax: 8,
  },
  fontSizes: {
    title: 18,
    titleLineHeight: 24,
    status: 12,
    statusLineHeight: 16,
    menu: 14,
    menuLineHeight: 20,
    dialogTitle: 24,
    dialogTitleLineHeight: 32,
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 16,
    lg: 24,
  },
} as const;

export type ThemeTokens = typeof WORKSPACE_THEME;

const THEME_SECTIONS = [
  "colors",
  "heights",
  "radii",
  "fontSizes",
  "spacing",
] as const satisfies readonly (keyof ThemeTokens)[];

const THEME_SECTION_NAMES = new Set<string>(THEME_SECTIONS);

export function cssVarName(path: string): string {
  const parts = path.split(".");

  if (parts.some((part) => part.length === 0)) {
    throw new Error(`테마 토큰 경로에 빈 부분이 있습니다: "${path}"`);
  }

  const topLevelKey = parts[0];
  if (topLevelKey === undefined || !THEME_SECTION_NAMES.has(topLevelKey)) {
    throw new Error(`알 수 없는 최상위 테마 토큰 키입니다: "${topLevelKey ?? ""}"`);
  }

  return `--ws-${parts.join("-")}`;
}

export function themeCssVariables(): string {
  const lines: string[] = [":root {"];

  for (const section of THEME_SECTIONS) {
    const tokens = WORKSPACE_THEME[section] as Readonly<Record<string, string | number>>;
    const suffix = section === "colors" ? "" : "px";

    for (const [name, value] of Object.entries(tokens)) {
      lines.push(`  ${cssVarName(`${section}.${name}`)}: ${String(value)}${suffix};`);
    }
  }

  lines.push("}");
  return lines.join("\n");
}
