import { DocumentSession } from './document.ts';
import { validateScore } from './validate.ts';

export type FileWorkflowState = {
  fileName: string | null;
  savedRevision: number;
  savedXml: string | null;
  lastSavedAt: number | null;
};

export type RecoverySnapshot = {
  xml: string;
  fileName: string | null;
  revision: number;
  savedAt: number;
};

export type RecentFileEntry = {
  fileName: string;
  openedAt: number;
};

export type OpenedFileResult =
  | {
      ok: true;
      session: DocumentSession;
    }
  | {
      ok: false;
      error: string;
    };

const MAX_OPENED_FILE_LENGTH = 5_000_000;
const MAX_RECENT_FILES = 5;

const NEW_SCORE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1">
      <part-name>Music</part-name>
    </score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>24</divisions>
        <key>
          <fifths>0</fifths>
        </key>
        <time>
          <beats>4</beats>
          <beat-type>4</beat-type>
        </time>
        <clef>
          <sign>G</sign>
          <line>2</line>
        </clef>
      </attributes>
      <note>
        <rest/>
        <duration>96</duration>
        <voice>1</voice>
        <type>whole</type>
      </note>
    </measure>
  </part>
</score-partwise>`;

function timestamp(now: number | undefined): number {
  return now ?? Date.now();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidRevision(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function isValidTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function buildRecoverySnapshot(
  session: DocumentSession,
  fileName: string | null,
  now?: number,
): RecoverySnapshot {
  return {
    xml: session.serialize(),
    fileName,
    revision: session.revision,
    savedAt: timestamp(now),
  };
}

export function parseRecoverySnapshot(
  value: unknown,
): RecoverySnapshot | null {
  if (!isRecord(value)) {
    return null;
  }

  if (typeof value.xml !== 'string') {
    return null;
  }

  if (value.fileName !== null && typeof value.fileName !== 'string') {
    return null;
  }

  if (!isValidRevision(value.revision)) {
    return null;
  }

  if (!isValidTimestamp(value.savedAt)) {
    return null;
  }

  return {
    xml: value.xml,
    fileName: value.fileName,
    revision: value.revision,
    savedAt: value.savedAt,
  };
}

export function isRecoveryNewer(
  snapshot: RecoverySnapshot,
  savedRevision: number,
): boolean {
  return snapshot.revision > savedRevision;
}

export function initialFileState(
  fileName: string | null,
  session: DocumentSession,
  xml: string,
  now?: number,
): FileWorkflowState {
  return {
    fileName,
    savedRevision: session.revision,
    savedXml: xml,
    lastSavedAt: timestamp(now),
  };
}

export function isDirty(
  state: FileWorkflowState,
  session: DocumentSession,
): boolean {
  return session.revision !== state.savedRevision;
}

export function markSaved(
  state: FileWorkflowState,
  session: DocumentSession,
  xml: string,
  now?: number,
): FileWorkflowState {
  return {
    ...state,
    savedRevision: session.revision,
    savedXml: xml,
    lastSavedAt: timestamp(now),
  };
}

export function markSavedAs(
  state: FileWorkflowState,
  session: DocumentSession,
  xml: string,
  fileName: string,
  now?: number,
): FileWorkflowState {
  return {
    ...state,
    fileName,
    savedRevision: session.revision,
    savedXml: xml,
    lastSavedAt: timestamp(now),
  };
}

export function openDecision(
  state: FileWorkflowState,
  session: DocumentSession,
): 'proceed' | 'confirm-discard' {
  return isDirty(state, session) ? 'confirm-discard' : 'proceed';
}

export function parseOpenedFile(text: string): OpenedFileResult {
  if (text.length > MAX_OPENED_FILE_LENGTH) {
    return {
      ok: false,
      error: '파일이 너무 큽니다 (5MB 이하의 MusicXML만 열 수 있습니다).',
    };
  }

  let session: DocumentSession;

  try {
    session = DocumentSession.fromXML(text);
  } catch {
    return {
      ok: false,
      error:
        'MusicXML을 읽을 수 없습니다: XML 형식이 올바르지 않습니다.',
    };
  }

  const firstPart = session.score.parts[0];

  if (firstPart === undefined || firstPart.measures.length === 0) {
    return {
      ok: false,
      error: '악보에 파트나 마디가 없습니다.',
    };
  }

  /*
   * Existing validation violations do not prevent opening a parseable score.
   * Calling the validator here keeps parsing and score validation as distinct
   * steps while preserving the D13 edit philosophy.
   */
  validateScore(session.score);

  return {
    ok: true,
    session,
  };
}

export function newScoreXml(): string {
  return NEW_SCORE_XML;
}

export function pushRecent(
  list: RecentFileEntry[],
  fileName: string,
  now?: number,
): RecentFileEntry[] {
  const entry: RecentFileEntry = {
    fileName,
    openedAt: timestamp(now),
  };

  return [
    entry,
    ...list.filter((candidate: RecentFileEntry) => {
      return candidate.fileName !== fileName;
    }),
  ].slice(0, MAX_RECENT_FILES);
}

export function sanitizeFileName(name: string): string {
  const sanitized = name
    .trim()
    .replace(/[\/\\:*?"<>|\u0000-\u001f\u007f]/g, '_')
    .replace(/_+/g, '_');

  if (sanitized === '' || sanitized === '.' || sanitized === '..') {
    return 'untitled';
  }

  return sanitized;
}

export function suggestFileName(
  baseName: string | null,
  now?: number,
): string {
  /*
   * `now` is reserved for a possible future timestamped naming scheme.
   * Current suggestions are intentionally stable and do not use it.
   */
  void now;

  if (baseName === null || baseName.trim() === '') {
    return 'untitled.musicxml';
  }

  const sanitized = sanitizeFileName(baseName);

  if (/\.musicxml$/i.test(sanitized)) {
    return sanitized;
  }

  return `${sanitized}.musicxml`;
}
