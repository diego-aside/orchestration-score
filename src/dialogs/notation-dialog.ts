import type { CatalogClef } from "../instrument-catalog.ts";
import type { BarStyle } from "../notation-commands.ts";

export type NotationDialogMode = "clef" | "key" | "time" | "barline";

export interface NotationDialogCurrent {
  staves: number;
  clef: CatalogClef;
  fifths: number;
  beats: number;
  beatType: number;
  barStyle: BarStyle | null;
}

export type NotationDialogResult =
  | { mode: "clef"; staff: number; sign: "G" | "F" | "C"; line: number }
  | { mode: "key"; fifths: number }
  | { mode: "time"; beats: number; beatType: number }
  | { mode: "barline"; location: "left" | "right"; barStyle: BarStyle }
  | { mode: "barline-remove"; location: "left" | "right" };

export interface NotationDialogCallbacks {
  onConfirm(result: NotationDialogResult): void;
  onCancel(): void;
}

export interface NotationDialogHandle {
  element: HTMLElement;
  open(mode: NotationDialogMode, current: NotationDialogCurrent): void;
  close(): void;
  destroy(): void;
}

const MODE_HEADINGS: Record<NotationDialogMode, string> = {
  clef: "음자리표 변경",
  key: "조표 변경",
  time: "박자표 변경",
  barline: "마디선 변경",
};

const CLEF_SIGNS: Array<{ sign: "G" | "F" | "C"; label: string }> = [
  { sign: "G", label: "높은음자리표 (G)" },
  { sign: "F", label: "낮은음자리표 (F)" },
  { sign: "C", label: "가운데음자리표 (C)" },
];

const BAR_STYLES: Array<{ style: BarStyle; label: string }> = [
  { style: "regular", label: "일반" },
  { style: "light-light", label: "가는선 두 개" },
  { style: "light-heavy", label: "가는선 + 굵은선 (마침)" },
  { style: "heavy-light", label: "굵은선 + 가는선" },
  { style: "heavy-heavy", label: "굵은선 두 개" },
  { style: "dashed", label: "긴 점선" },
  { style: "dotted", label: "점선" },
  { style: "short", label: "짧은 선" },
  { style: "tick", label: "작은 표시" },
  { style: "none", label: "없음" },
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
  field.className = "nt-field";
  const label = document.createElement("label");
  label.textContent = labelText;
  field.append(label, control);
  return field;
}

export function createNotationDialog(
  host: HTMLElement,
  callbacks: NotationDialogCallbacks,
): NotationDialogHandle {
  const element = document.createElement("div");
  element.className = "nt-dialog";
  element.hidden = true;

  const heading = document.createElement("h2");
  heading.textContent = "음자리표 변경";

  const form = document.createElement("div");
  form.className = "nt-form";

  const errors = document.createElement("div");
  errors.className = "nt-errors";

  const confirmButton = document.createElement("button");
  confirmButton.type = "button";
  confirmButton.className = "nt-confirm";
  confirmButton.textContent = "확인";

  const removeButton = document.createElement("button");
  removeButton.type = "button";
  removeButton.className = "nt-remove";
  removeButton.textContent = "마디선 제거";

  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.className = "nt-cancel";
  cancelButton.textContent = "취소";

  const actions = document.createElement("div");
  actions.className = "nt-actions";
  actions.append(removeButton, confirmButton, cancelButton);

  element.append(heading, form, errors, actions);
  host.append(element);

  let destroyed = false;
  let mode: NotationDialogMode = "clef";
  let current: NotationDialogCurrent | null = null;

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
    if (!current) {
      showError("대화상자가 열려 있지 않습니다.");
      return;
    }

    if (mode === "clef") {
      const staff = Number(readSelect(".nt-staff"));
      const sign = readSelect(".nt-sign") as "G" | "F" | "C";
      const line = Number(readSelect(".nt-line"));
      if (!Number.isInteger(staff) || staff < 1 || staff > current.staves) {
        showError("보표 번호가 올바르지 않습니다.");
        return;
      }
      if (sign !== "G" && sign !== "F" && sign !== "C") {
        showError("음자리표가 올바르지 않습니다.");
        return;
      }
      if (!Number.isInteger(line) || line < 1 || line > 5) {
        showError("음자리표 줄 번호는 1에서 5 사이여야 합니다.");
        return;
      }
      showError("");
      callbacks.onConfirm({ mode: "clef", staff, sign, line });
      close();
      return;
    }

    if (mode === "key") {
      const fifths = Number(readSelect(".nt-fifths"));
      if (!Number.isInteger(fifths) || fifths < -7 || fifths > 7) {
        showError("조표는 -7에서 7 사이여야 합니다.");
        return;
      }
      showError("");
      callbacks.onConfirm({ mode: "key", fifths });
      close();
      return;
    }

    if (mode === "time") {
      const beats = Number(readSelect(".nt-beats"));
      const beatType = Number(readSelect(".nt-beat-type"));
      if (!Number.isInteger(beats) || beats < 1 || beats > 12) {
        showError("박자는 1에서 12 사이여야 합니다.");
        return;
      }
      if (![2, 4, 8, 16].includes(beatType)) {
        showError("박자 단위는 2, 4, 8, 16 중 하나여야 합니다.");
        return;
      }
      showError("");
      callbacks.onConfirm({ mode: "time", beats, beatType });
      close();
      return;
    }

    const location = readSelect(".nt-location") as "left" | "right";
    if (location !== "left" && location !== "right") {
      showError("마디선 위치가 올바르지 않습니다.");
      return;
    }
    const barStyle = readSelect(".nt-bar-style") as BarStyle;
    if (!BAR_STYLES.some((entry) => entry.style === barStyle)) {
      showError("마디선 모양이 올바르지 않습니다.");
      return;
    }
    showError("");
    callbacks.onConfirm({ mode: "barline", location, barStyle });
    close();
  };

  const handleRemove = (): void => {
    if (!current) {
      showError("대화상자가 열려 있지 않습니다.");
      return;
    }
    const location = readSelect(".nt-location") as "left" | "right";
    if (location !== "left" && location !== "right") {
      showError("마디선 위치가 올바르지 않습니다.");
      return;
    }
    showError("");
    callbacks.onConfirm({ mode: "barline-remove", location });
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

    open(nextMode: NotationDialogMode, nextCurrent: NotationDialogCurrent): void {
      mode = nextMode;
      current = nextCurrent;
      heading.textContent = MODE_HEADINGS[nextMode];
      form.replaceChildren();
      removeButton.hidden = nextMode !== "barline";
      showError("");

      if (nextMode === "clef") {
        const staffOptions = Array.from(
          { length: Math.max(1, nextCurrent.staves) },
          (_, index) => ({
            value: String(index + 1),
            label: `${index + 1}번 보표`,
          }),
        );
        form.append(
          labeledField(
            "보표",
            selectElement("nt-staff", staffOptions, "1"),
          ),
          labeledField(
            "음자리표",
            selectElement(
              "nt-sign",
              CLEF_SIGNS.map((entry) => ({
                value: entry.sign,
                label: entry.label,
              })),
              nextCurrent.clef.sign,
            ),
          ),
          labeledField(
            "줄",
            selectElement(
              "nt-line",
              [1, 2, 3, 4, 5].map((line) => ({
                value: String(line),
                label: `${line}번째 줄`,
              })),
              String(nextCurrent.clef.line),
            ),
          ),
        );
      } else if (nextMode === "key") {
        const fifthsOptions = Array.from({ length: 15 }, (_, index) => {
          const fifths = index - 7;
          return { value: String(fifths), label: fifthsLabel(fifths) };
        });
        form.append(
          labeledField(
            "조표",
            selectElement("nt-fifths", fifthsOptions, String(nextCurrent.fifths)),
          ),
        );
      } else if (nextMode === "time") {
        form.append(
          labeledField(
            "박자",
            selectElement(
              "nt-beats",
              Array.from({ length: 12 }, (_, index) => ({
                value: String(index + 1),
                label: `${index + 1}박`,
              })),
              String(nextCurrent.beats),
            ),
          ),
          labeledField(
            "박자 단위",
            selectElement(
              "nt-beat-type",
              [2, 4, 8, 16].map((beatType) => ({
                value: String(beatType),
                label: `${beatType}분음표`,
              })),
              String(nextCurrent.beatType),
            ),
          ),
        );
      } else {
        form.append(
          labeledField(
            "위치",
            selectElement(
              "nt-location",
              [
                { value: "right", label: "오른쪽" },
                { value: "left", label: "왼쪽" },
              ],
              "right",
            ),
          ),
          labeledField(
            "모양",
            selectElement(
              "nt-bar-style",
              BAR_STYLES.map((entry) => ({
                value: entry.style,
                label: entry.label,
              })),
              nextCurrent.barStyle ?? "regular",
            ),
          ),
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
      removeButton.removeEventListener("click", handleRemove);
      cancelButton.removeEventListener("click", handleCancel);
      element.remove();
    },
  };
}
