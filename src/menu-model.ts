export type NoteType =
  | "whole"
  | "half"
  | "quarter"
  | "eighth"
  | "16th"
  | "32nd";

type RibbonAction =
  | "undo"
  | "redo"
  | `inputDuration:${NoteType}`
  | "inputDot"
  | "inputDoubleDot"
  | "inputSharp"
  | "inputFlat"
  | "inputNatural"
  | "inputRest"
  | "selectMeasure"
  | "zoomIn"
  | "zoomOut"
  | "printPdf"
  | "switchScore";

export type MenuAction =
  | RibbonAction
  | "openFile"
  | "saveFile"
  | "saveFileAs"
  | "newFile"
  | "openRecent"
  | "exportMidi"
  | "exportPng"
  | "exportPdf"
  | "exportSvg"
  | "exportMusicXml"
  | "exportAudio"
  | "scoreInfo"
  | "versionHistory"
  | "togglePanel:keypad"
  | "togglePanel:inspector"
  | "togglePanel:copilot"
  | "togglePanel:youtube"
  | "togglePanel:navigator"
  | "togglePanel:timeline"
  | "togglePanel:keyboard"
  | "scoreOnly"
  | "showAllPanels"
  | "commandSearch"
  | "keyboardShortcuts"
  | "about"
  | "addPart"
  | "removePart"
  | "movePartUp"
  | "movePartDown"
  | "changeInstrument"
  | "splitMeasure"
  | "mergeMeasures"
  | "togglePickup"
  | "setClef"
  | "setKeySignature"
  | "setTimeSignature"
  | "setBarline"
  | "addTie"
  | "removeTie"
  | "addGraceNote"
  | "removeGraceNote"
  | "swapVoices"
  | "transposePart"
  | "addSlur"
  | "removeSlur"
  | "addHairpin"
  | "removeHairpin"
  | "addEnding"
  | "removeEnding"
  | "addRepeat"
  | "removeRepeat"
  | "addArticulation"
  | "removeArticulation"
  | "setTremolo"
  | "removeTremolo"
  | "setNotehead"
  | "removeNotehead"
  | "addLyric"
  | "removeLyric"
  | "addChordSymbol"
  | "removeChordSymbol"
  | "addRehearsalMark"
  | "removeRehearsalMark"
  | "addText"
  | "removeText"
  | "setMeasureNumber"
  | "renumberMeasures"
  | "noop";

export type MenuEnabledWhen =
  | "always"
  | "hasSelection"
  | "hasCaret"
  | "canUndo"
  | "canRedo";

export interface MenuItem {
  id: string;
  label: string;
  action: MenuAction;
  enabledWhen: MenuEnabledWhen;
  shortcut?: string;
  children?: MenuItem[];
}

export interface Menu {
  id: string;
  label: string;
  items: MenuItem[];
}

export interface MenuEnablementContext {
  hasSelection: boolean;
  hasCaret: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export const MENU_IDS = [
  "file",
  "edit",
  "view",
  "insert",
  "format",
  "tools",
  "play",
  "parts",
  "review",
  "help",
] as const;

export function menuModel(): Menu[] {
  return [
    {
      id: "file",
      label: "파일",
      items: [
        {
          id: "file-new-score",
          label: "새 악보",
          action: "newFile",
          enabledWhen: "always",
          shortcut: "Ctrl+N",
        },
        {
          id: "file-new-from-template",
          label: "템플릿에서 새로 만들기",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "file-open",
          label: "열기",
          action: "openFile",
          enabledWhen: "always",
          shortcut: "Ctrl+O",
        },
        {
          id: "file-open-recent",
          label: "최근 파일 열기",
          action: "openRecent",
          enabledWhen: "always",
        },
        {
          id: "file-import",
          label: "가져오기",
          action: "noop",
          enabledWhen: "always",
          children: [
            {
              id: "file-import-musicxml",
              label: "MusicXML",
              action: "noop",
              enabledWhen: "always",
            },
            {
              id: "file-import-midi",
              label: "MIDI",
              action: "noop",
              enabledWhen: "always",
            },
            {
              id: "file-import-score-fragment",
              label: "악보 조각",
              action: "noop",
              enabledWhen: "always",
            },
          ],
        },
        {
          id: "file-save",
          label: "저장",
          action: "saveFile",
          enabledWhen: "always",
          shortcut: "Ctrl+S",
        },
        {
          id: "file-save-as",
          label: "다른 이름으로 저장",
          action: "saveFileAs",
          enabledWhen: "always",
          shortcut: "Ctrl+Shift+S",
        },
        {
          id: "file-score-info",
          label: "악보 정보",
          action: "scoreInfo",
          enabledWhen: "always",
        },
        {
          id: "file-version-history",
          label: "버전 기록",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "file-print",
          label: "인쇄",
          action: "printPdf",
          enabledWhen: "always",
          shortcut: "Ctrl+P",
        },
        {
          id: "file-export",
          label: "내보내기",
          action: "noop",
          enabledWhen: "always",
          children: [
            {
              id: "file-export-pdf",
              label: "PDF",
              action: "exportPdf",
              enabledWhen: "always",
            },
            {
              id: "file-export-png",
              label: "PNG",
              action: "exportPng",
              enabledWhen: "always",
            },
            {
              id: "file-export-svg",
              label: "SVG",
              action: "exportSvg",
              enabledWhen: "always",
            },
            {
              id: "file-export-musicxml",
              label: "MusicXML",
              action: "exportMusicXml",
              enabledWhen: "always",
            },
            {
              id: "file-export-midi",
              label: "MIDI",
              action: "exportMidi",
              enabledWhen: "always",
            },
            {
              id: "file-export-audio",
              label: "오디오",
              action: "noop",
              enabledWhen: "always",
            },
          ],
        },
        {
          id: "file-preferences",
          label: "환경설정",
          action: "noop",
          enabledWhen: "always",
        },
      ],
    },
    {
      id: "edit",
      label: "편집",
      items: [
        {
          id: "edit-undo",
          label: "실행 취소",
          action: "undo",
          enabledWhen: "canUndo",
          shortcut: "Ctrl+Z",
        },
        {
          id: "edit-redo",
          label: "다시 실행",
          action: "redo",
          enabledWhen: "canRedo",
          shortcut: "Ctrl+Shift+Z",
        },
        {
          id: "edit-cut",
          label: "잘라내기",
          action: "noop",
          enabledWhen: "always",
          shortcut: "Ctrl+X",
        },
        {
          id: "edit-copy",
          label: "복사",
          action: "noop",
          enabledWhen: "always",
          shortcut: "Ctrl+C",
        },
        {
          id: "edit-paste",
          label: "붙여넣기",
          action: "noop",
          enabledWhen: "always",
          shortcut: "Ctrl+V",
        },
        {
          id: "edit-paste-as-cue",
          label: "큐로 붙여넣기",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "edit-repeat-selection",
          label: "선택 영역 반복",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "edit-select-all",
          label: "모두 선택",
          action: "noop",
          enabledWhen: "always",
          shortcut: "Ctrl+A",
        },
        {
          id: "edit-filter",
          label: "필터",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "edit-find",
          label: "찾기",
          action: "noop",
          enabledWhen: "always",
          shortcut: "Ctrl+F",
        },
        {
          id: "edit-delete",
          label: "삭제",
          action: "noop",
          enabledWhen: "always",
          shortcut: "Delete",
        },
        {
          id: "edit-split-measure",
          label: "마디 나누기",
          action: "splitMeasure",
          enabledWhen: "hasSelection",
        },
        {
          id: "edit-merge-measures",
          label: "마디 합치기",
          action: "mergeMeasures",
          enabledWhen: "hasSelection",
        },
        {
          id: "edit-toggle-pickup",
          label: "못갖춘마디",
          action: "togglePickup",
          enabledWhen: "hasSelection",
        },
        {
          id: "edit-inspector",
          label: "속성 관리자",
          action: "togglePanel:inspector",
          enabledWhen: "always",
        },
      ],
    },
    {
      id: "view",
      label: "보기",
      items: [
        {
          id: "view-page-view",
          label: "페이지 보기",
          action: "scoreOnly",
          enabledWhen: "always",
        },
        {
          id: "view-panorama",
          label: "파노라마",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "view-navigator",
          label: "탐색기",
          action: "togglePanel:navigator",
          enabledWhen: "always",
        },
        {
          id: "view-timeline",
          label: "타임라인",
          action: "togglePanel:timeline",
          enabledWhen: "always",
        },
        {
          id: "view-keypad",
          label: "키패드",
          action: "togglePanel:keypad",
          enabledWhen: "always",
        },
        {
          id: "view-copilot",
          label: "코파일럿",
          action: "togglePanel:copilot",
          enabledWhen: "always",
        },
        {
          id: "view-youtube",
          label: "유튜브 초안",
          action: "togglePanel:youtube",
          enabledWhen: "always",
        },
        {
          id: "view-keyboard",
          label: "키보드",
          action: "togglePanel:keyboard",
          enabledWhen: "always",
        },
        {
          id: "view-mixer",
          label: "믹서",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "view-invisibles",
          label: "숨은 기호",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "view-rulers",
          label: "눈금자",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "view-zoom",
          label: "확대/축소",
          action: "noop",
          enabledWhen: "always",
          children: [
            {
              id: "view-zoom-in",
              label: "확대",
              action: "zoomIn",
              enabledWhen: "always",
              shortcut: "Ctrl++",
            },
            {
              id: "view-zoom-out",
              label: "축소",
              action: "zoomOut",
              enabledWhen: "always",
              shortcut: "Ctrl+-",
            },
          ],
        },
        {
          id: "view-full-screen",
          label: "전체 화면",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "view-show-all-panels",
          label: "모든 패널 표시",
          action: "showAllPanels",
          enabledWhen: "always",
        },
      ],
    },
    {
      id: "insert",
      label: "삽입",
      items: [
        {
          id: "insert-note-or-rest",
          label: "음표 또는 쉼표",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "insert-bar",
          label: "마디",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "insert-instrument",
          label: "악기",
          action: "addPart",
          enabledWhen: "always",
        },
        {
          id: "insert-staff",
          label: "보표",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "insert-clef",
          label: "음자리표",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "insert-key-signature",
          label: "조표",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "insert-time-signature",
          label: "박자표",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "insert-barline",
          label: "세로줄",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "insert-tuplet",
          label: "잇단음표",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "insert-line",
          label: "선",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "insert-symbol",
          label: "기호",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "insert-text",
          label: "텍스트",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "insert-lyrics",
          label: "가사",
          action: "addLyric",
          enabledWhen: "hasSelection",
        },
        {
          id: "insert-chord-symbol",
          label: "코드 기호",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "insert-rehearsal-mark",
          label: "연습 기호",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "insert-graphic",
          label: "그래픽",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "insert-page-break",
          label: "페이지 나누기",
          action: "noop",
          enabledWhen: "always",
        },
      ],
    },
    {
      id: "format",
      label: "서식",
      items: [
        {
          id: "format-set-clef",
          label: "음자리표 변경",
          action: "setClef",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-set-key-signature",
          label: "조표 변경",
          action: "setKeySignature",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-set-time-signature",
          label: "박자표 변경",
          action: "setTimeSignature",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-set-barline",
          label: "마디선 변경",
          action: "setBarline",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-add-tie",
          label: "이음표 추가",
          action: "addTie",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-remove-tie",
          label: "이음표 제거",
          action: "removeTie",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-add-grace-note",
          label: "꾸밈음 추가",
          action: "addGraceNote",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-remove-grace-note",
          label: "꾸밈음 제거",
          action: "removeGraceNote",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-swap-voices",
          label: "보이스 바꾸기",
          action: "swapVoices",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-add-slur",
          label: "슬러 추가",
          action: "addSlur",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-remove-slur",
          label: "슬러 제거",
          action: "removeSlur",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-add-hairpin",
          label: "헤어핀 추가",
          action: "addHairpin",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-remove-hairpin",
          label: "헤어핀 제거",
          action: "removeHairpin",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-add-ending",
          label: "반복 엔딩 추가",
          action: "addEnding",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-remove-ending",
          label: "반복 엔딩 제거",
          action: "removeEnding",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-add-repeat",
          label: "반복 마디선 추가",
          action: "addRepeat",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-remove-repeat",
          label: "반복 마디선 제거",
          action: "removeRepeat",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-add-articulation",
          label: "아티큘레이션 추가",
          action: "addArticulation",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-remove-articulation",
          label: "아티큘레이션 제거",
          action: "removeArticulation",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-set-tremolo",
          label: "트레몰로 추가",
          action: "setTremolo",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-remove-tremolo",
          label: "트레몰로 제거",
          action: "removeTremolo",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-set-notehead",
          label: "음표머리 변경",
          action: "setNotehead",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-remove-notehead",
          label: "음표머리 제거",
          action: "removeNotehead",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-add-lyric",
          label: "가사 추가",
          action: "addLyric",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-remove-lyric",
          label: "가사 제거",
          action: "removeLyric",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-add-chord-symbol",
          label: "코드 기호 추가",
          action: "addChordSymbol",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-remove-chord-symbol",
          label: "코드 기호 제거",
          action: "removeChordSymbol",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-add-rehearsal-mark",
          label: "리허설 마크 추가",
          action: "addRehearsalMark",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-remove-rehearsal-mark",
          label: "리허설 마크 제거",
          action: "removeRehearsalMark",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-add-text",
          label: "텍스트 추가",
          action: "addText",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-remove-text",
          label: "텍스트 제거",
          action: "removeText",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-set-measure-number",
          label: "마디 번호 변경",
          action: "setMeasureNumber",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-renumber-measures",
          label: "마디 다시 매기기",
          action: "renumberMeasures",
          enabledWhen: "hasSelection",
        },
        {
          id: "format-document-setup",
          label: "문서 설정",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "format-staff-spacing",
          label: "보표 간격",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "format-magnetic-layout",
          label: "자동 배치",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "format-breaks",
          label: "나누기",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "format-multirests",
          label: "여러 마디 쉼표",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "format-note-spacing",
          label: "음표 간격",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "format-engraving-rules",
          label: "조판 규칙",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "format-house-style",
          label: "문서 스타일",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "format-text-styles",
          label: "텍스트 스타일",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "format-reset-position",
          label: "위치 초기화",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "format-reset-design",
          label: "디자인 초기화",
          action: "noop",
          enabledWhen: "always",
        },
      ],
    },
    {
      id: "tools",
      label: "도구",
      items: [
        {
          id: "tools-transpose",
          label: "조옮김",
          action: "transposePart",
          enabledWhen: "hasSelection",
        },
        {
          id: "tools-arrange",
          label: "편곡",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "tools-transformations",
          label: "변환",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "tools-explode",
          label: "성부 펼치기",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "tools-reduce",
          label: "성부 합치기",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "tools-filters",
          label: "필터",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "tools-validation",
          label: "검사",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "tools-plug-ins",
          label: "플러그인",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "tools-keyboard-shortcuts",
          label: "키보드 단축키",
          action: "keyboardShortcuts",
          enabledWhen: "always",
        },
      ],
    },
    {
      id: "play",
      label: "재생",
      items: [
        {
          id: "play-play-or-pause",
          label: "재생 또는 일시정지",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "play-stop",
          label: "정지",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "play-loop",
          label: "반복 재생",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "play-playback-line",
          label: "재생 위치선",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "play-mixer",
          label: "믹서",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "play-playback-devices",
          label: "재생 장치",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "play-performance",
          label: "연주 설정",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "play-repeats",
          label: "반복 기호 적용",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "play-live-tempo",
          label: "라이브 템포",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "play-video-and-timecode",
          label: "비디오 및 타임코드",
          action: "noop",
          enabledWhen: "always",
        },
      ],
    },
    {
      id: "parts",
      label: "파트",
      items: [
        {
          id: "parts-full-score",
          label: "전체 악보",
          action: "switchScore",
          enabledWhen: "always",
        },
        {
          id: "parts-open-part",
          label: "파트 열기",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "parts-new-part",
          label: "새 파트",
          action: "addPart",
          enabledWhen: "always",
        },
        {
          id: "parts-remove-part",
          label: "파트 삭제",
          action: "removePart",
          enabledWhen: "hasSelection",
        },
        {
          id: "parts-move-part-up",
          label: "파트 위로",
          action: "movePartUp",
          enabledWhen: "hasSelection",
        },
        {
          id: "parts-move-part-down",
          label: "파트 아래로",
          action: "movePartDown",
          enabledWhen: "hasSelection",
        },
        {
          id: "parts-change-instrument",
          label: "악기 변경",
          action: "changeInstrument",
          enabledWhen: "hasSelection",
        },
        {
          id: "parts-edit-part-staves",
          label: "파트 보표 편집",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "parts-part-appearance",
          label: "파트 모양",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "parts-copy-part-layout",
          label: "파트 레이아웃 복사",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "parts-score-subsets",
          label: "악보 하위 집합",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "parts-extract-parts",
          label: "파트 추출",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "parts-print-parts",
          label: "파트 인쇄",
          action: "noop",
          enabledWhen: "always",
        },
      ],
    },
    {
      id: "review",
      label: "검토",
      items: [
        {
          id: "review-add-comment",
          label: "댓글 추가",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "review-add-annotation",
          label: "주석 추가",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "review-highlight",
          label: "강조 표시",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "review-review-mode",
          label: "검토 모드",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "review-save-version",
          label: "버전 저장",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "review-compare-versions",
          label: "버전 비교",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "review-proof-read",
          label: "교정",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "review-analysis",
          label: "분석",
          action: "noop",
          enabledWhen: "always",
        },
      ],
    },
    {
      id: "help",
      label: "도움말",
      items: [
        {
          id: "help-command-search",
          label: "명령 검색",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "help-keyboard-shortcuts",
          label: "키보드 단축키",
          action: "keyboardShortcuts",
          enabledWhen: "always",
        },
        {
          id: "help-accessibility",
          label: "접근성",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "help-reference",
          label: "참조 안내",
          action: "noop",
          enabledWhen: "always",
        },
        {
          id: "help-about",
          label: "정보",
          action: "noop",
          enabledWhen: "always",
        },
      ],
    },
  ];
}

export function menuItemEnabled(
  item: MenuItem,
  context: MenuEnablementContext,
): boolean {
  if (item.action === "noop") {
    return false;
  }

  switch (item.enabledWhen) {
    case "always":
      return true;
    case "hasSelection":
      return context.hasSelection;
    case "hasCaret":
      return context.hasCaret;
    case "canUndo":
      return context.canUndo;
    case "canRedo":
      return context.canRedo;
  }
}

export function findMenuItem(menus: Menu[], id: string): MenuItem | null {
  const visit = (items: MenuItem[]): MenuItem | null => {
    for (const item of items) {
      if (item.id === id) {
        return item;
      }

      if (item.children !== undefined) {
        const found = visit(item.children);
        if (found !== null) {
          return found;
        }
      }
    }

    return null;
  };

  for (const menu of menus) {
    const found = visit(menu.items);
    if (found !== null) {
      return found;
    }
  }

  return null;
}

export function flattenMenuItems(menus: Menu[]): MenuItem[] {
  const flattened: MenuItem[] = [];

  const append = (items: MenuItem[]): void => {
    for (const item of items) {
      flattened.push(item);
      if (item.children !== undefined) {
        append(item.children);
      }
    }
  };

  for (const menu of menus) {
    append(menu.items);
  }

  return flattened;
}
