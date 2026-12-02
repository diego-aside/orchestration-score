export type LineDialogMode = "hairpin" | "ending" | "repeat";

export type LineDialogResult =
  | { mode: "hairpin"; kind: "crescendo" | "diminuendo" }
  | { mode: "ending"; number: string; type: "start" | "stop" | "discontinue" }
  | {
      mode: "repeat";
      location: "left" | "right";
      direction: "forward" | "backward";
      times?: number;
    }
  | { mode: "repeat-remove"; location: "left" | "right" };

export interface LineDialogCallbacks {
  onConfirm(result: LineDialogResult): void;
  onCancel(): void;
}

export interface LineDialogHandle {
  element: HTMLElement;
  open(mode: LineDialogMode): void;
  close(): void;
  destroy(): void;
}

const MODE_HEADINGS: Record<LineDialogMode, string> = {
  hairpin: "헤어핀 추가",
  ending: "반복 엔딩 추가",
  repeat: "반복 마디선 추가",
};

const HAIRPIN_KINDS: Array<{ kind: string; label: string }> = [
  { kind: "crescendo", label: "점점 세게 (crescendo)" },
  { kind: "diminuendo", label: "점점 여리게 (diminuendo)" },
];

const ENDING_TYPES: Array<{ type: string; label: string }> = [
  { type: "start", label: "시작" },
  { type: "stop", label: "끝" },
  { type: "discontinue", label: "이어짐 끊기" },
];

const REPEAT_LOCATIONS: Array<{ location: string; label: string }> = [
  { location: "left", label: "왼쪽 (마디 앞)" },
  { location: "right", label: "오른쪽 (마디 뒤)" },
];

const REPEAT_DIRECTIONS: Array<{ direction: string; label: string }> = [
  { direction: "forward", label: "앞으로 반복" },
  { direction: "backward", label: "뒤로 반복" },
];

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

function textElement(className: string, current: string): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "text";
  input.className = className;
  input.value = current;
  return input;
}

function labeledField(
  labelText: string,
  control: HTMLElement,
): HTMLDivElement {
  const field = document.createElement("div");
  field.className = "ld-field";
  const label = document.createElement("label");
  label.textContent = labelText;
  field.append(label, control);
  return field;
}

export function createLineDialog(
  host: HTMLElement,
  callbacks: LineDialogCallbacks,
): LineDialogHandle {
  const element = document.createElement("div");
  element.className = "ld-dialog";
  element.hidden = true;

  const heading = document.createElement("h2");
  heading.textContent = "헤어핀 추가";

  const form = document.createElement("div");
  form.className = "ld-form";

  const errors = document.createElement("div");
  errors.className = "ld-errors";

  const removeButton = document.createElement("button");
  removeButton.type = "button";
  removeButton.className = "ld-remove";
  removeButton.textContent = "반복 마디선 제거";
  removeButton.hidden = true;

  const confirmButton = document.createElement("button");
  confirmButton.type = "button";
  confirmButton.className = "ld-confirm";
  confirmButton.textContent = "확인";

  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.className = "ld-cancel";
  cancelButton.textContent = "취소";

  const actions = document.createElement("div");
  actions.className = "ld-actions";
  actions.append(removeButton, confirmButton, cancelButton);

  element.append(heading, form, errors, actions);
  host.append(element);

  let destroyed = false;
  let mode: LineDialogMode = "hairpin";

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

  const readText = (selector: string): string => {
    const input = form.querySelector<HTMLInputElement>(selector);
    return input?.value ?? "";
  };

  const handleConfirm = (): void => {
    if (mode === "hairpin") {
      const kind = readSelect(".ld-kind");
      if (kind !== "crescendo" && kind !== "diminuendo") {
        showError("헤어핀 종류가 올바르지 않습니다.");
        return;
      }
      showError("");
      callbacks.onConfirm({ mode: "hairpin", kind });
      close();
      return;
    }

    if (mode === "ending") {
      const number = readText(".ld-number").trim();
      const type = readSelect(".ld-type");
      if (number.length === 0 || number.length > 20) {
        showError("엔딩 번호를 입력하세요.");
        return;
      }
      if (
        type !== "start" &&
        type !== "stop" &&
        type !== "discontinue"
      ) {
        showError("엔딩 종류가 올바르지 않습니다.");
        return;
      }
      showError("");
      callbacks.onConfirm({ mode: "ending", number, type });
      close();
      return;
    }

    const location = readSelect(".ld-location");
    const direction = readSelect(".ld-direction");
    const timesText = readText(".ld-times").trim();
    if (location !== "left" && location !== "right") {
      showError("위치가 올바르지 않습니다.");
      return;
    }
    if (direction !== "forward" && direction !== "backward") {
      showError("반복 방향이 올바르지 않습니다.");
      return;
    }
    let times: number | undefined;
    if (timesText.length > 0) {
      times = Number(timesText);
      if (!Number.isInteger(times) || times < 1 || times > 99) {
        showError("반복 횟수는 1에서 99 사이의 정수여야 합니다.");
        return;
      }
    }
    showError("");
    callbacks.onConfirm({
      mode: "repeat",
      location,
      direction,
      ...(times === undefined ? {} : { times }),
    });
    close();
  };

  const handleRemove = (): void => {
    const location = readSelect(".ld-location");
    if (location !== "left" && location !== "right") {
      showError("위치가 올바르지 않습니다.");
      return;
    }
    showError("");
    callbacks.onConfirm({ mode: "repeat-remove", location });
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

    open(nextMode: LineDialogMode): void {
      mode = nextMode;
      heading.textContent = MODE_HEADINGS[nextMode];
      form.replaceChildren();
      showError("");
      removeButton.hidden = nextMode !== "repeat";

      if (nextMode === "hairpin") {
        form.append(
          labeledField(
            "종류",
            selectElement(
              "ld-kind",
              HAIRPIN_KINDS.map((entry) => ({
                value: entry.kind,
                label: entry.label,
              })),
              "crescendo",
            ),
          ),
        );
      } else if (nextMode === "ending") {
        form.append(
          labeledField("엔딩 번호", textElement("ld-number", "1")),
          labeledField(
            "종류",
            selectElement(
              "ld-type",
              ENDING_TYPES.map((entry) => ({
                value: entry.type,
                label: entry.label,
              })),
              "start",
            ),
          ),
        );
      } else {
        form.append(
          labeledField(
            "위치",
            selectElement(
              "ld-location",
              REPEAT_LOCATIONS.map((entry) => ({
                value: entry.location,
                label: entry.label,
              })),
              "right",
            ),
          ),
          labeledField(
            "방향",
            selectElement(
              "ld-direction",
              REPEAT_DIRECTIONS.map((entry) => ({
                value: entry.direction,
                label: entry.label,
              })),
              "forward",
            ),
          ),
          labeledField(
            "반복 횟수 (뒤로 반복일 때만, 비워두면 없음)",
            textElement("ld-times", ""),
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
