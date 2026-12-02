export type NoteDialogMode = "grace" | "swap-voices" | "transpose";

export interface NoteDialogCurrent {
  fifths: number;
}

export type NoteDialogResult =
  | {
      mode: "grace";
      step: string;
      alter?: number;
      octave: number;
      type: string;
    }
  | { mode: "swap-voices"; voiceA: number; voiceB: number }
  | { mode: "transpose"; semitones: number; fifths?: number };

export interface NoteDialogCallbacks {
  onConfirm(result: NoteDialogResult): void;
  onCancel(): void;
}

export interface NoteDialogHandle {
  element: HTMLElement;
  open(mode: NoteDialogMode, current: NoteDialogCurrent): void;
  close(): void;
  destroy(): void;
}

const MODE_HEADINGS: Record<NoteDialogMode, string> = {
  grace: "꾸밈음 추가",
  "swap-voices": "보이스 바꾸기",
  transpose: "조옮김",
};

const STEPS: Array<{ step: string; label: string }> = [
  { step: "C", label: "도 (C)" },
  { step: "D", label: "레 (D)" },
  { step: "E", label: "미 (E)" },
  { step: "F", label: "파 (F)" },
  { step: "G", label: "솔 (G)" },
  { step: "A", label: "라 (A)" },
  { step: "B", label: "시 (B)" },
];

const ALTERS: Array<{ alter: number; label: string }> = [
  { alter: -2, label: "더블플랫 (𝄫)" },
  { alter: -1, label: "플랫 (♭)" },
  { alter: 0, label: "없음" },
  { alter: 1, label: "샾 (♯)" },
  { alter: 2, label: "더블샾 (𝄪)" },
];

const NOTE_TYPES: Array<{ type: string; label: string }> = [
  { type: "whole", label: "온음표" },
  { type: "half", label: "2분음표" },
  { type: "quarter", label: "4분음표" },
  { type: "eighth", label: "8분음표" },
  { type: "16th", label: "16분음표" },
];

function fifthsLabel(fifths: number): string {
  if (fifths === 0) return "없음 (0)";
  if (fifths > 0) return `샾 ${fifths}개 (+${fifths})`;
  return `플랫 ${-fifths}개 (${fifths})`;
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
  field.className = "nd-field";
  const label = document.createElement("label");
  label.textContent = labelText;
  field.append(label, control);
  return field;
}

export function createNoteDialog(
  host: HTMLElement,
  callbacks: NoteDialogCallbacks,
): NoteDialogHandle {
  const element = document.createElement("div");
  element.className = "nd-dialog";
  element.hidden = true;

  const heading = document.createElement("h2");
  heading.textContent = "꾸밈음 추가";

  const form = document.createElement("div");
  form.className = "nd-form";

  const errors = document.createElement("div");
  errors.className = "nd-errors";

  const confirmButton = document.createElement("button");
  confirmButton.type = "button";
  confirmButton.className = "nd-confirm";
  confirmButton.textContent = "확인";

  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.className = "nd-cancel";
  cancelButton.textContent = "취소";

  const actions = document.createElement("div");
  actions.className = "nd-actions";
  actions.append(confirmButton, cancelButton);

  element.append(heading, form, errors, actions);
  host.append(element);

  let destroyed = false;
  let mode: NoteDialogMode = "grace";
  let current: NoteDialogCurrent | null = null;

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

  const readCheckbox = (selector: string): boolean => {
    const input = form.querySelector<HTMLInputElement>(selector);
    return input?.checked ?? false;
  };

  const handleConfirm = (): void => {
    if (!current) {
      showError("대화상자가 열려 있지 않습니다.");
      return;
    }

    if (mode === "grace") {
      const step = readSelect(".nd-step");
      const alter = Number(readSelect(".nd-alter"));
      const octave = Number(readSelect(".nd-octave"));
      const type = readSelect(".nd-type");
      if (!STEPS.some((entry) => entry.step === step)) {
        showError("음높이가 올바르지 않습니다.");
        return;
      }
      if (!Number.isInteger(alter) || alter < -2 || alter > 2) {
        showError("임시표는 -2에서 2 사이여야 합니다.");
        return;
      }
      if (!Number.isInteger(octave) || octave < 0 || octave > 9) {
        showError("옥타브는 0에서 9 사이여야 합니다.");
        return;
      }
      if (!NOTE_TYPES.some((entry) => entry.type === type)) {
        showError("음표 길이가 올바르지 않습니다.");
        return;
      }
      showError("");
      callbacks.onConfirm({
        mode: "grace",
        step,
        alter: alter === 0 ? undefined : alter,
        octave,
        type,
      });
      close();
      return;
    }

    if (mode === "swap-voices") {
      const voiceA = Number(readSelect(".nd-voice-a"));
      const voiceB = Number(readSelect(".nd-voice-b"));
      if (
        !Number.isInteger(voiceA) ||
        voiceA < 1 ||
        voiceA > 4 ||
        !Number.isInteger(voiceB) ||
        voiceB < 1 ||
        voiceB > 4
      ) {
        showError("보이스는 1에서 4 사이여야 합니다.");
        return;
      }
      if (voiceA === voiceB) {
        showError("서로 다른 보이스를 고르세요.");
        return;
      }
      showError("");
      callbacks.onConfirm({ mode: "swap-voices", voiceA, voiceB });
      close();
      return;
    }

    const semitones = Number(readSelect(".nd-semitones"));
    if (
      !Number.isInteger(semitones) ||
      semitones < -11 ||
      semitones > 11 ||
      semitones === 0
    ) {
      showError("반음 수는 -11에서 11 사이, 0이 아니어야 합니다.");
      return;
    }
    if (readCheckbox(".nd-change-key")) {
      const fifths = Number(readSelect(".nd-fifths"));
      if (!Number.isInteger(fifths) || fifths < -7 || fifths > 7) {
        showError("조표는 -7에서 7 사이여야 합니다.");
        return;
      }
      showError("");
      callbacks.onConfirm({ mode: "transpose", semitones, fifths });
      close();
      return;
    }
    showError("");
    callbacks.onConfirm({ mode: "transpose", semitones });
    close();
  };

  const handleCancel = (): void => {
    callbacks.onCancel();
    close();
  };

  confirmButton.addEventListener("click", handleConfirm);
  cancelButton.addEventListener("click", handleCancel);

  return {
    element,

    open(nextMode: NoteDialogMode, nextCurrent: NoteDialogCurrent): void {
      mode = nextMode;
      current = nextCurrent;
      heading.textContent = MODE_HEADINGS[nextMode];
      form.replaceChildren();
      showError("");

      if (nextMode === "grace") {
        form.append(
          labeledField(
            "음높이",
            selectElement(
              "nd-step",
              STEPS.map((entry) => ({
                value: entry.step,
                label: entry.label,
              })),
              "C",
            ),
          ),
          labeledField(
            "임시표",
            selectElement(
              "nd-alter",
              ALTERS.map((entry) => ({
                value: String(entry.alter),
                label: entry.label,
              })),
              "0",
            ),
          ),
          labeledField(
            "옥타브",
            selectElement(
              "nd-octave",
              Array.from({ length: 10 }, (_, index) => ({
                value: String(index),
                label: `${index}옥타브`,
              })),
              "5",
            ),
          ),
          labeledField(
            "길이",
            selectElement(
              "nd-type",
              NOTE_TYPES.map((entry) => ({
                value: entry.type,
                label: entry.label,
              })),
              "eighth",
            ),
          ),
        );
      } else if (nextMode === "swap-voices") {
        const voiceOptions = [1, 2, 3, 4].map((voice) => ({
          value: String(voice),
          label: `보이스 ${voice}`,
        }));
        form.append(
          labeledField(
            "바꿀 보이스",
            selectElement("nd-voice-a", voiceOptions, "1"),
          ),
          labeledField(
            "바꿀 보이스",
            selectElement("nd-voice-b", voiceOptions, "2"),
          ),
        );
      } else {
        const semitoneOptions = Array.from(
          { length: 23 },
          (_, index) => index - 11,
        )
          .filter((value) => value !== 0)
          .map((value) => ({
            value: String(value),
            label: value > 0 ? `+${value} 반음` : `${value} 반음`,
          }));
        const changeKey = document.createElement("input");
        changeKey.type = "checkbox";
        changeKey.className = "nd-change-key";
        const fifthsOptions = Array.from({ length: 15 }, (_, index) => {
          const fifths = index - 7;
          return { value: String(fifths), label: fifthsLabel(fifths) };
        });
        const fifthsSelect = selectElement(
          "nd-fifths",
          fifthsOptions,
          String(current.fifths),
        );
        fifthsSelect.disabled = true;
        changeKey.addEventListener("change", () => {
          fifthsSelect.disabled = !changeKey.checked;
        });
        form.append(
          labeledField(
            "옮길 반음",
            selectElement("nd-semitones", semitoneOptions, "2"),
          ),
          labeledField("조표도 함께 변경", changeKey),
          labeledField("바꿀 조표", fifthsSelect),
        );
      }

      element.hidden = false;
    },

    close,

    destroy(): void {
      if (destroyed) {
        return;
      }

      destroyed = true;
      confirmButton.removeEventListener("click", handleConfirm);
      cancelButton.removeEventListener("click", handleCancel);
      element.remove();
    },
  };
}
