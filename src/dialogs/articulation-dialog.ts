import type {
  ArticulationKind,
  NoteheadValue,
} from "../articulation-commands.ts";

export type ArticulationDialogMode =
  | "articulation"
  | "tremolo"
  | "notehead";

export type ArticulationDialogResult =
  | { mode: "articulation"; kind: ArticulationKind }
  | { mode: "articulation-remove"; kind: ArticulationKind }
  | { mode: "tremolo"; marks: 1 | 2 | 3 }
  | { mode: "tremolo-remove" }
  | { mode: "notehead"; notehead: NoteheadValue }
  | { mode: "notehead-remove" };

export interface ArticulationDialogCallbacks {
  onConfirm(result: ArticulationDialogResult): void;
  onCancel(): void;
}

export interface ArticulationDialogHandle {
  element: HTMLElement;
  open(mode: ArticulationDialogMode): void;
  close(): void;
  destroy(): void;
}

const MODE_HEADINGS: Record<ArticulationDialogMode, string> = {
  articulation: "아티큘레이션",
  tremolo: "트레몰로",
  notehead: "음표머리",
};

const MODE_REMOVE_LABELS: Record<ArticulationDialogMode, string> = {
  articulation: "아티큘레이션 제거",
  tremolo: "트레몰로 제거",
  notehead: "음표머리 제거",
};

const ARTICULATION_KINDS: Array<{ kind: string; label: string }> = [
  { kind: "staccato", label: "스타카토 (점)" },
  { kind: "tenuto", label: "테누토 (가로선)" },
  { kind: "accent", label: "악센트 (>)" },
  { kind: "strong-accent", label: "강한 악센트 (^)" },
  { kind: "staccatissimo", label: "스타카티시모 (쐐기점)" },
  { kind: "marcato", label: "마르카토 (^)" },
  { kind: "breath-mark", label: "숨표" },
  { kind: "caesura", label: "카에수라 (쉼)" },
];

const TREMOLO_MARKS: Array<{ marks: string; label: string }> = [
  { marks: "1", label: "1줄" },
  { marks: "2", label: "2줄" },
  { marks: "3", label: "3줄" },
];

const NOTEHEAD_VALUES: Array<{ notehead: string; label: string }> = [
  { notehead: "slash", label: "빗금" },
  { notehead: "x", label: "엑스 (x)" },
  { notehead: "diamond", label: "다이아몬드" },
  { notehead: "circle-x", label: "동그라미 엑스" },
  { notehead: "triangle", label: "삼각형" },
  { notehead: "inverted-triangle", label: "역삼각형" },
  { notehead: "square", label: "네모" },
  { notehead: "cross", label: "십자" },
];

const ARTICULATION_KIND_VALUES: readonly string[] = ARTICULATION_KINDS.map(
  (entry) => entry.kind,
);
const NOTEHEAD_VALUE_VALUES: readonly string[] = NOTEHEAD_VALUES.map(
  (entry) => entry.notehead,
);

function selectElement(
  className: string,
  options: Array<{ value: string; label: string }>,
  current: string,
): HTMLSelectElement {
  const select = document.createElement("select");
  select.className = className;
  for (const option of options) {
    const element = document.createElement("option");
    element.value = option.value;
    element.textContent = option.label;
    if (option.value === current) element.selected = true;
    select.append(element);
  }
  return select;
}

function labeledField(
  labelText: string,
  control: HTMLElement,
): HTMLDivElement {
  const field = document.createElement("div");
  field.className = "ad-field";
  const label = document.createElement("label");
  label.textContent = labelText;
  field.append(label, control);
  return field;
}

export function createArticulationDialog(
  host: HTMLElement,
  callbacks: ArticulationDialogCallbacks,
): ArticulationDialogHandle {
  const element = document.createElement("div");
  element.className = "ad-dialog";
  element.hidden = true;

  const heading = document.createElement("h2");
  heading.textContent = "아티큘레이션";

  const form = document.createElement("div");
  form.className = "ad-form";

  const errors = document.createElement("div");
  errors.className = "ad-errors";

  const removeButton = document.createElement("button");
  removeButton.type = "button";
  removeButton.className = "ad-remove";
  removeButton.textContent = "아티큘레이션 제거";

  const confirmButton = document.createElement("button");
  confirmButton.type = "button";
  confirmButton.className = "ad-confirm";
  confirmButton.textContent = "확인";

  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.className = "ad-cancel";
  cancelButton.textContent = "취소";

  const actions = document.createElement("div");
  actions.className = "ad-actions";
  actions.append(removeButton, confirmButton, cancelButton);

  element.append(heading, form, errors, actions);
  host.append(element);

  let destroyed = false;
  let mode: ArticulationDialogMode = "articulation";

  const close = (): void => {
    element.hidden = true;
  };

  const showError = (message: string): void => {
    errors.textContent = message;
  };

  const readSelect = (selector: string): string => {
    const select = form.querySelector<HTMLSelectElement>(selector);
    return select?.value ?? "";
  };

  const handleConfirm = (): void => {
    if (mode === "articulation") {
      const kind = readSelect(".ad-kind");
      if (!ARTICULATION_KIND_VALUES.includes(kind)) {
        showError("아티큘레이션 종류가 올바르지 않습니다.");
        return;
      }
      showError("");
      callbacks.onConfirm({
        mode: "articulation",
        kind: kind as ArticulationKind,
      });
      close();
      return;
    }

    if (mode === "tremolo") {
      const marks = Number(readSelect(".ad-marks"));
      if (marks !== 1 && marks !== 2 && marks !== 3) {
        showError("트레몰로 줄 수는 1에서 3 사이여야 합니다.");
        return;
      }
      showError("");
      callbacks.onConfirm({ mode: "tremolo", marks });
      close();
      return;
    }

    const notehead = readSelect(".ad-notehead");
    if (!NOTEHEAD_VALUE_VALUES.includes(notehead)) {
      showError("음표머리 종류가 올바르지 않습니다.");
      return;
    }
    showError("");
    callbacks.onConfirm({
      mode: "notehead",
      notehead: notehead as NoteheadValue,
    });
    close();
  };

  const handleRemove = (): void => {
    if (mode === "articulation") {
      const kind = readSelect(".ad-kind");
      if (!ARTICULATION_KIND_VALUES.includes(kind)) {
        showError("아티큘레이션 종류가 올바르지 않습니다.");
        return;
      }
      showError("");
      callbacks.onConfirm({
        mode: "articulation-remove",
        kind: kind as ArticulationKind,
      });
      close();
      return;
    }

    if (mode === "tremolo") {
      showError("");
      callbacks.onConfirm({ mode: "tremolo-remove" });
      close();
      return;
    }

    showError("");
    callbacks.onConfirm({ mode: "notehead-remove" });
    close();
  };

  const handleCancel = (): void => {
    callbacks.onCancel();
    close();
  };

  confirmButton.addEventListener("click", handleConfirm);
  removeButton.addEventListener("click", handleRemove);
  cancelButton.addEventListener("click", handleCancel);

  return {
    element,

    open(nextMode: ArticulationDialogMode): void {
      mode = nextMode;
      heading.textContent = MODE_HEADINGS[nextMode];
      removeButton.textContent = MODE_REMOVE_LABELS[nextMode];
      form.replaceChildren();
      showError("");

      if (nextMode === "articulation") {
        form.append(
          labeledField(
            "종류",
            selectElement(
              "ad-kind",
              ARTICULATION_KINDS.map((entry) => ({
                value: entry.kind,
                label: entry.label,
              })),
              "staccato",
            ),
          ),
        );
      } else if (nextMode === "tremolo") {
        form.append(
          labeledField(
            "줄 수",
            selectElement(
              "ad-marks",
              TREMOLO_MARKS.map((entry) => ({
                value: entry.marks,
                label: entry.label,
              })),
              "1",
            ),
          ),
        );
      } else {
        form.append(
          labeledField(
            "음표머리",
            selectElement(
              "ad-notehead",
              NOTEHEAD_VALUES.map((entry) => ({
                value: entry.notehead,
                label: entry.label,
              })),
              "x",
            ),
          ),
        );
      }

      element.hidden = false;
    },

    close(): void {
      close();
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      confirmButton.removeEventListener("click", handleConfirm);
      removeButton.removeEventListener("click", handleRemove);
      cancelButton.removeEventListener("click", handleCancel);
      element.remove();
    },
  };
}
