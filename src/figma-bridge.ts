// 피그마 화면 셸(figma-shell.ts)과 기존 편집기(main.ts) 사이의 연결 계약.
// 동적 값은 현재 문서에서 읽은 것만 담고, 없으면 null/빈 문자열이다(공란 규칙).

export interface FigmaPartInfo {
  id: string;
  name: string;
}

export interface FigmaScoreInfo {
  title: string;
  movementTitle: string;
  composer: string;
  fileName: string;
  parts: FigmaPartInfo[];
  /** 악보에 템포 표기가 없으면 null (화면 공란) */
  tempo: number | null;
  /** 조성 표기가 없으면 null */
  keyFifths: number | null;
  measures: number;
  divisions: number;
  xml: string;
}

export interface FigmaNoteEvent {
  partIndex: number;
  midi: number;
  /** 곡 시작부터의 박(quarter) 위치 */
  start: number;
  /** 박 단위 길이 */
  dur: number;
}

export interface FigmaBridge {
  info(): FigmaScoreInfo;
  notes(): FigmaNoteEvent[];
  loadXml(xml: string, fileName: string): Promise<void>;
  loadSample(): Promise<void>;
  /** 기존 인쇄 경로로 PDF 저장 대화상자를 연다 */
  exportPdf(): void;
  exportMidi(partIndex: number | null): void;
  /** partIndex가 null이면 총보 */
  musicXmlFor(partIndex: number | null): string;
  transposeAll(semitones: number): Promise<boolean>;
  openCopilot(): void;
  openInstruments(): void;
  openScoreInfo(): void;
  /** 편집 캔버스(#osmd)를 담은 기존 main 요소를 셸 작업 영역으로 옮긴다 */
  mountEditor(host: HTMLElement): void;
  unmountEditor(): void;
  /** 설정 값을 악보 표시에 반영한다(가사·제목·마디 번호 등 가능한 항목) */
  applyDisplaySettings(values: Record<string, string>): void;
}

export function getFigmaBridge(): FigmaBridge | null {
  const w = window as unknown as { __figmaBridge?: FigmaBridge };
  return w.__figmaBridge ?? null;
}
