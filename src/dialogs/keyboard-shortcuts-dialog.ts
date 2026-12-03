/**
 * 키보드 단축키 안내 대화상자.
 *
 * 메뉴에 적힌 단축키 중 실제로 키보드로 동작하는 것만 적는다. 파일 메뉴의
 * Ctrl+N·Ctrl+O·Ctrl+S·Ctrl+P는 메뉴 클릭으로만 동작하고 전역 키보드
 * 단축키로는 연결되어 있지 않으므로, 안내창 하단에 그 사실을 적는다.
 */

export interface KeyboardShortcutsDialogHandle {
  element: HTMLElement;
  open(): void;
  close(): void;
  destroy(): void;
}

interface ShortcutRow {
  keys: string;
  description: string;
}

interface ShortcutSection {
  heading: string;
  rows: ShortcutRow[];
}

function modifierKey(): string {
  if (
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/.test(navigator.platform ?? "")
  ) {
    return "⌘";
  }

  return "Ctrl";
}

function shortcutSections(modifier: string): ShortcutSection[] {
  return [
    {
      heading: "편집",
      rows: [
        { keys: `${modifier}+Z`, description: "실행 취소" },
        {
          keys: `${modifier}+Shift+Z 또는 ${modifier}+Y`,
          description: "다시 실행",
        },
      ],
    },
    {
      heading: "음표 입력 (악보에 포커스가 있을 때)",
      rows: [
        { keys: "A–G", description: "음높이 입력" },
        { keys: "6", description: "온음표" },
        { keys: "5", description: "2분음표" },
        { keys: "4", description: "4분음표" },
        { keys: "3", description: "8분음표" },
        { keys: "2", description: "16분음표" },
        { keys: "1", description: "32분음표" },
        { keys: ".", description: "점" },
        { keys: ":", description: "겹점" },
        { keys: "#", description: "샾" },
        { keys: "-", description: "플랫" },
        { keys: "N", description: "제자리표" },
        { keys: "Space", description: "쉼표" },
      ],
    },
    {
      heading: "이동·선택",
      rows: [
        { keys: "← → ↑ ↓", description: "선택 또는 입력 커서 이동" },
        { keys: "Home / End", description: "처음 / 마지막으로 이동" },
        { keys: "Esc", description: "입력 커서 해제" },
        { keys: "마디 더블클릭", description: "마디 선택" },
      ],
    },
  ];
}

export function createKeyboardShortcutsDialog(
  host: HTMLElement,
): KeyboardShortcutsDialogHandle {
  const element = document.createElement("div");
  element.className = "ks-dialog";
  element.hidden = true;
  element.setAttribute("role", "dialog");
  element.setAttribute("aria-label", "키보드 단축키");

  const heading = document.createElement("h2");
  heading.textContent = "키보드 단축키";

  const modifier = modifierKey();
  for (const section of shortcutSections(modifier)) {
    const sectionHeading = document.createElement("h3");
    sectionHeading.textContent = section.heading;
    element.append(sectionHeading);

    const list = document.createElement("dl");
    for (const row of section.rows) {
      const keys = document.createElement("dt");
      keys.textContent = row.keys;
      const description = document.createElement("dd");
      description.textContent = row.description;
      list.append(keys, description);
    }
    element.append(list);
  }

  const note = document.createElement("p");
  note.textContent =
    "파일 메뉴의 Ctrl+N·Ctrl+O·Ctrl+S·Ctrl+P는 메뉴에서만 동작합니다. 키보드 단축키로는 아직 연결되어 있지 않습니다.";
  element.append(note);

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "ks-close";
  closeButton.textContent = "닫기";
  element.append(closeButton);

  host.append(element);

  let destroyed = false;

  const close = (): void => {
    element.hidden = true;
  };

  closeButton.addEventListener("click", close);

  return {
    element,

    open(): void {
      element.hidden = false;
      closeButton.focus();
    },

    close,

    destroy(): void {
      if (destroyed) {
        return;
      }

      destroyed = true;
      closeButton.removeEventListener("click", close);
      element.remove();
    },
  };
}
