export type ExportFormat = "pdf" | "png" | "svg";

export function isSupportedExportFormat(
  format: string,
): format is ExportFormat {
  return format === "pdf" || format === "png" || format === "svg";
}

export function exportFileName(
  title: string,
  format: ExportFormat,
): string {
  const trimmedTitle = title.trim();
  const source = trimmedTitle.length > 0 ? trimmedTitle : "score";

  let baseName = source
    .replace(/[^A-Za-z0-9가-힣\-_. ]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");

  if (baseName.length === 0) {
    baseName = "score";
  }

  baseName = baseName.slice(0, 100);

  return `${baseName}.${format}`;
}

export interface PageRange {
  from: number;
  to: number;
}

export interface PrintSettings {
  copies: number;
  duplex: boolean;
  twoUp: boolean;
  pageRange: PageRange | null;
}

export type PrintSettingsValidationResult =
  | {
      ok: true;
      settings: PrintSettings;
    }
  | {
      ok: false;
      error: {
        code: string;
        message: string;
      };
    };

export function defaultPrintSettings(): PrintSettings {
  return {
    copies: 1,
    duplex: false,
    twoUp: false,
    pageRange: null,
  };
}

export function validatePrintSettings(
  settings: PrintSettings,
  totalPages: number,
): PrintSettingsValidationResult {
  if (
    !Number.isInteger(settings.copies) ||
    settings.copies < 1 ||
    settings.copies > 99
  ) {
    return invalidParameters("인쇄 매수는 1에서 99 사이의 정수여야 합니다.");
  }

  if (!Number.isInteger(totalPages) || totalPages < 1) {
    return invalidParameters("전체 페이지 수는 1 이상의 정수여야 합니다.");
  }

  if (settings.pageRange !== null) {
    const { from, to } = settings.pageRange;

    if (
      !Number.isInteger(from) ||
      !Number.isInteger(to) ||
      from < 1 ||
      from > to ||
      to > totalPages
    ) {
      return invalidParameters("인쇄 페이지 범위가 올바르지 않습니다.");
    }
  }

  return {
    ok: true,
    settings,
  };
}

export function buildStandaloneSvg(
  svgMarkup: string,
  title: string,
): string {
  const svgMatch = findSvgOpeningTag(svgMarkup);
  const openingTag = svgMatch[0];

  const openingTagWithNamespace = /\sxmlns\s*=/i.test(openingTag)
    ? openingTag
    : openingTag.replace(
        /<svg\b/i,
        '<svg xmlns="http://www.w3.org/2000/svg"',
      );

  const titleElement = `<title>${escapeMarkupText(title)}</title>`;
  const standaloneMarkup =
    svgMarkup.slice(0, svgMatch.index) +
    openingTagWithNamespace +
    titleElement +
    svgMarkup.slice(svgMatch.index + openingTag.length);

  return `<?xml version="1.0" encoding="UTF-8"?>${standaloneMarkup}`;
}

export function buildPrintHtml(
  svgMarkup: string,
  title: string,
): string {
  findSvgOpeningTag(svgMarkup);

  const escapedTitle = escapeMarkupText(title);

  return (
    '<!doctype html><html lang="ko"><head><meta charset="utf-8">' +
    `<title>${escapedTitle}</title>` +
    "<style>" +
    "@page { size: A4; margin: 12mm; }" +
    "body { margin: 0; }" +
    "svg { width: 100%; height: auto; }" +
    "</style></head>" +
    `<body>${svgMarkup}</body></html>`
  );
}

function invalidParameters(message: string): PrintSettingsValidationResult {
  return {
    ok: false,
    error: {
      code: "invalid-parameters",
      message,
    },
  };
}

function findSvgOpeningTag(
  svgMarkup: string,
): RegExpExecArray & { index: number } {
  if (svgMarkup.trim().length === 0) {
    throw new Error("SVG 마크업이 비어 있습니다.");
  }

  const match = /<svg\b[^>]*>/i.exec(svgMarkup);

  if (match === null) {
    throw new Error("SVG 마크업이 비어 있습니다.");
  }

  return match;
}

function escapeMarkupText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
