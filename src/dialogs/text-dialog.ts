import type { ChordKind, Syllabic } from "../text-commands.ts";

export type TextDialogMode = "lyric" | "chord" | "rehearsal" | "text";

export type TextDialogResult =
  | { mode: "lyric"; text: string; syllabic: Syllabic; number: number }
  | { mode: "lyric-remove"; number: number }
  | {
      mode: "chord";
      rootStep: string;
      rootAlter?: number;
      kind: ChordKind;
      kindText?: string;
      bassStep?: string;
      bassAlter?: number;
    }
  | { mode: "chord-remove" }
  | { mode: "rehearsal"; text: string }
  | { mode: "rehearsal-remove" }
  | { mode: "text"; text: string; placement: "above" | "below" }
  | { mode: "text-remove"; text: string };

export interface TextDialogCallbacks {
  onConfirm(result: TextDialogResult): void;
  onCancel(): void;
}

export interface TextDialogHandle {
  element: HTMLElement;
  open(mode: TextDialogMode): void;
  close(): void;
  destroy(): void;
}

const MODE_HEADINGS: Record<TextDialogMode, string> = {
  lyric: "가사",
  chord: "코드 기호",
  rehearsal: "리허설 마크",
  text: "텍스트",
};

const MODE_REMOVE_LABELS: Record<TextDialogMode, string> = {
  lyric: "가사 제거",
  chord: "코드 기호 제거",
  rehearsal: "리허설 마크 제거",
  text: "텍스트 제거",
};

const SYLLABIC_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "single", label: "한 음절 (낱말)" },
  { value: "begin", label: "시작" },
  { value: "middle", label: "중간" },
  { value: "end", label: "끝" },
];

const STEP_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "C", label: "C" },
  { value: "D", label: "D" },
  { value: "E", label: "E" },
  { value: "F", label: "F" },
  { value: "G", label: "G" },
  { value: "A", label: "A" },
  { value: "B", label: "B" },
];

const ALTER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "없음" },
  { value: "-2", label: "더블 플랫 (♭♭)" },
  { value: "-1", label: "플랫 (♭)" },
  { value: "1", label: "샾 (♯)" },
  { value: "2", label: "더블 샾 (×)" },
];

const CHORD_KIND_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "major", label: "메이저" },
  { value: "minor", label: "마이너" },
  { value: "dominant", label: "도미넌트" },
  { value: "major-seventh", label: "메이저 세븐스" },
  { value: "minor-seventh", label: "마이너 세븐스" },
  { value: "dominant-seventh", label: "도미넌트 세븐스" },
  { value: "diminished", label: "디미니쉬드" },
  { value: "augmented", label: "어그멘티드" },
  { value: "half-diminished", label: "하프 디미니쉬드" },
  { value: "major-sixth", label: "메이저 식스스" },
];

const PLACEMENT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "above", label: "위" },
  { value: "below", label: "아래" },
];

const CHORD_KIND_VALUES: readonly string[] = CHORD_KIND_OPTIONS.map(
  (entry) => entry.value,
);
const SYLLABIC_VALUES: readonly string[] = SYLLABIC_OPTIONS.map(
  (entry) => entry.value,
);
const STEP_VALUES: readonly string[] = STEP_OPTIONS.map(
  (entry) => entry.value,
);

function textInput(className: string, value: string): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "text";
  input.className = className;
  input.value = value;
  return input;
}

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
  field.className = "td-field";
  const label = document.createElement("label");
  label.textContent = labelText;
  field.append(label, control);
  return field;
}

export function createTextDialog(
  host: HTMLElement,
  callbacks: TextDialogCallbacks,
): TextDialogHandle {
  const element = document.createElement("div");
  element.className = "td-dialog";
  element.hidden = true;

  const heading = document.createElement("h2");
  heading.textContent = "가사";

  const form = document.createElement("div");
  form.className = "td-form";

  const errors = document.createElement("div");
  errors.className = "td-errors";

  const removeButton = document.createElement("button");
  removeButton.type = "button";
  removeButton.className = "td-remove";
  removeButton.textContent = "가사 제거";

  const confirmButton = document.createElement("button");
  confirmButton.type = "button";
  confirmButton.className = "td-confirm";
  confirmButton.textContent = "확인";

  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.className = "td-cancel";
  cancelButton.textContent = "취소";

  const actions = document.createElement("div");
  actions.className = "td-actions";
  actions.append(removeButton, confirmButton, cancelButton);

  element.append(heading, form, errors, actions);
  host.append(element);

  let destroyed = false;
  let mode: TextDialogMode = "lyric";

  const close = (): void => {
    element.hidden = true;
  };

  const showError = (message: string): void => {
    errors.textContent = message;
  };

  const readText = (selector: string): string => {
    const input = form.querySelector<HTMLInputElement>(selector);
    return input?.value.trim() ?? "";
  };

  const readSelect = (selector: string): string => {
    const select = form.querySelector<HTMLSelectElement>(selector);
    return select?.value ?? "";
  };

  const readNumber = (selector: string): number => {
    const raw = readText(selector);
    const parsed = Number(raw);
    return Number.isInteger(parsed) ? parsed : Number.NaN;
  };

  const readOptionalAlter = (selector: string): number | undefined => {
    const raw = readSelect(selector);
    if (raw === "") return undefined;
    const parsed = Number(raw);
    return parsed === -2 || parsed === -1 || parsed === 1 || parsed === 2
      ? parsed
      : undefined;
  };

  const handleConfirm = (): void => {
    if (mode === "lyric") {
      const text = readText(".td-lyric-text");
      if (text === "") {
        showError("가사를 입력하세요.");
        return;
      }
      const syllabic = readSelect(".td-syllabic");
      if (!SYLLABIC_VALUES.includes(syllabic)) {
        showError("음절 위치가 올바르지 않습니다.");
        return;
      }
      const number = readNumber(".td-lyric-number");
      if (!Number.isInteger(number) || number < 1) {
        showError("가사 번호는 1 이상의 정수여야 합니다.");
        return;
      }
      showError("");
      callbacks.onConfirm({
        mode: "lyric",
        text,
        syllabic: syllabic as Syllabic,
        number,
      });
      close();
      return;
    }

    if (mode === "chord") {
      const rootStep = readSelect(".td-root-step");
      if (!STEP_VALUES.includes(rootStep)) {
        showError("루트 음이 올바르지 않습니다.");
        return;
      }
      const kind = readSelect(".td-kind");
      if (!CHORD_KIND_VALUES.includes(kind)) {
        showError("코드 종류가 올바르지 않습니다.");
        return;
      }
      const kindText = readText(".td-kind-text");
      const bassStepRaw = readSelect(".td-bass-step");
      const bassStep = bassStepRaw === "" ? undefined : bassStepRaw;
      if (bassStep !== undefined && !STEP_VALUES.includes(bassStep)) {
        showError("베이스 음이 올바르지 않습니다.");
        return;
      }
      showError("");
      callbacks.onConfirm({
        mode: "chord",
        rootStep,
        rootAlter: readOptionalAlter(".td-root-alter"),
        kind: kind as ChordKind,
        kindText: kindText === "" ? undefined : kindText,
        bassStep,
        bassAlter: readOptionalAlter(".td-bass-alter"),
      });
      close();
      return;
    }

    if (mode === "rehearsal") {
      const text = readText(".td-rehearsal-text");
      if (text === "") {
        showError("리허설 마크를 입력하세요.");
        return;
      }
      showError("");
      callbacks.onConfirm({ mode: "rehearsal", text });
      close();
      return;
    }

    const text = readText(".td-text");
    if (text === "") {
      showError("텍스트를 입력하세요.");
      return;
    }
    const placement = readSelect(".td-placement");
    if (placement !== "above" && placement !== "below") {
      showError("텍스트 위치가 올바르지 않습니다.");
      return;
    }
    showError("");
    callbacks.onConfirm({ mode: "text", text, placement });
    close();
  };

  const handleRemove = (): void => {
    if (mode === "lyric") {
      const number = readNumber(".td-lyric-number");
      if (!Number.isInteger(number) || number < 1) {
        showError("가사 번호는 1 이상의 정수여야 합니다.");
        return;
      }
      showError("");
      callbacks.onConfirm({ mode: "lyric-remove", number });
      close();
      return;
    }

    if (mode === "chord") {
      showError("");
      callbacks.onConfirm({ mode: "chord-remove" });
      close();
      return;
    }

    if (mode === "rehearsal") {
      showError("");
      callbacks.onConfirm({ mode: "rehearsal-remove" });
      close();
      return;
    }

    const text = readText(".td-text");
    if (text === "") {
      showError("지울 텍스트를 입력하세요.");
      return;
    }
    showError("");
    callbacks.onConfirm({ mode: "text-remove", text });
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

    open(nextMode: TextDialogMode): void {
      mode = nextMode;
      heading.textContent = MODE_HEADINGS[nextMode];
      removeButton.textContent = MODE_REMOVE_LABELS[nextMode];
      form.replaceChildren();
      showError("");

      if (nextMode === "lyric") {
        form.append(
          labeledField("가사", textInput("td-lyric-text", "")),
          labeledField(
            "음절 위치",
            selectElement("td-syllabic", SYLLABIC_OPTIONS, "single"),
          ),
          labeledField("번호", textInput("td-lyric-number", "1")),
        );
      } else if (nextMode === "chord") {
        form.append(
          labeledField(
            "루트 음",
            selectElement("td-root-step", STEP_OPTIONS, "C"),
          ),
          labeledField(
            "루트 변화",
            selectElement("td-root-alter", ALTER_OPTIONS, ""),
          ),
          labeledField(
            "코드 종류",
            selectElement("td-kind", CHORD_KIND_OPTIONS, "major"),
          ),
          labeledField("표기 (예: maj7)", textInput("td-kind-text", "")),
          labeledField(
            "베이스 음",
            selectElement(
              "td-bass-step",
              [{ value: "", label: "없음" }, ...STEP_OPTIONS],
              "",
            ),
          ),
          labeledField(
            "베이스 변화",
            selectElement("td-bass-alter", ALTER_OPTIONS, ""),
          ),
        );
      } else if (nextMode === "rehearsal") {
        form.append(
          labeledField("리허설 마크", textInput("td-rehearsal-text", "A")),
        );
      } else {
        form.append(
          labeledField("텍스트", textInput("td-text", "")),
          labeledField(
            "위치",
            selectElement("td-placement", PLACEMENT_OPTIONS, "above"),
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
