export type ScoreInfoDialogMode = "score-info" | "measure-number";

export type ScoreInfoDialogResult =
  | {
      mode: "score-info";
      title: string;
      movementTitle: string;
      composer: string;
    }
  | { mode: "measure-number"; newNumber: string }
  | { mode: "renumber"; start: number };

export interface ScoreInfoDialogInitial {
  title: string;
  movementTitle: string;
  composer: string;
}

export interface ScoreInfoDialogCallbacks {
  onConfirm(result: ScoreInfoDialogResult): void;
  onCancel(): void;
}

export interface ScoreInfoDialogHandle {
  element: HTMLElement;
  open(mode: ScoreInfoDialogMode, initial?: ScoreInfoDialogInitial): void;
  close(): void;
  destroy(): void;
}

const MODE_HEADINGS: Record<ScoreInfoDialogMode, string> = {
  "score-info": "악보 정보",
  "measure-number": "마디 번호",
};

function textInput(className: string, value: string): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "text";
  input.className = className;
  input.value = value;
  return input;
}

function labeledField(
  labelText: string,
  control: HTMLElement,
): HTMLDivElement {
  const field = document.createElement("div");
  field.className = "si-field";
  const label = document.createElement("label");
  label.textContent = labelText;
  field.append(label, control);
  return field;
}

export function createScoreInfoDialog(
  host: HTMLElement,
  callbacks: ScoreInfoDialogCallbacks,
): ScoreInfoDialogHandle {
  const element = document.createElement("div");
  element.className = "si-dialog";
  element.hidden = true;

  const heading = document.createElement("h2");
  heading.textContent = "악보 정보";

  const form = document.createElement("div");
  form.className = "si-form";

  const errors = document.createElement("div");
  errors.className = "si-errors";

  const secondaryButton = document.createElement("button");
  secondaryButton.type = "button";
  secondaryButton.className = "si-secondary";
  secondaryButton.textContent = "처음부터 다시 매기기";
  secondaryButton.hidden = true;

  const confirmButton = document.createElement("button");
  confirmButton.type = "button";
  confirmButton.className = "si-confirm";
  confirmButton.textContent = "확인";

  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.className = "si-cancel";
  cancelButton.textContent = "취소";

  const actions = document.createElement("div");
  actions.className = "si-actions";
  actions.append(secondaryButton, confirmButton, cancelButton);

  element.append(heading, form, errors, actions);
  host.append(element);

  let destroyed = false;
  let mode: ScoreInfoDialogMode = "score-info";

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

  const handleConfirm = (): void => {
    if (mode === "score-info") {
      const title = readText(".si-title");
      const movementTitle = readText(".si-movement-title");
      const composer = readText(".si-composer");
      if (title.length > 200 || movementTitle.length > 200 || composer.length > 200) {
        showError("제목·부제목·작곡가는 200자 이하여야 합니다.");
        return;
      }
      showError("");
      callbacks.onConfirm({ mode: "score-info", title, movementTitle, composer });
      close();
      return;
    }

    const newNumber = readText(".si-new-number");
    if (newNumber === "" || newNumber.length > 10 || /\s/.test(newNumber)) {
      showError("마디 번호는 공백 없는 1에서 10자 사이의 글자여야 합니다.");
      return;
    }
    showError("");
    callbacks.onConfirm({ mode: "measure-number", newNumber });
    close();
  };

  const handleSecondary = (): void => {
    const raw = readText(".si-renumber-start");
    const start = Number(raw);
    if (!Number.isInteger(start) || start < 0 || start > 1000) {
      showError("다시 매기기 시작 번호는 0에서 1000 사이의 정수여야 합니다.");
      return;
    }
    showError("");
    callbacks.onConfirm({ mode: "renumber", start });
    close();
  };

  const handleCancel = (): void => {
    callbacks.onCancel();
    close();
  };

  confirmButton.addEventListener("click", handleConfirm);
  secondaryButton.addEventListener("click", handleSecondary);
  cancelButton.addEventListener("click", handleCancel);

  return {
    element,

    open(nextMode: ScoreInfoDialogMode, initial?: ScoreInfoDialogInitial): void {
      mode = nextMode;
      heading.textContent = MODE_HEADINGS[nextMode];
      form.replaceChildren();
      showError("");

      if (nextMode === "score-info") {
        secondaryButton.hidden = true;
        confirmButton.textContent = "확인";
        form.append(
          labeledField("제목", textInput("si-title", initial?.title ?? "")),
          labeledField(
            "부제목",
            textInput("si-movement-title", initial?.movementTitle ?? ""),
          ),
          labeledField("작곡가", textInput("si-composer", initial?.composer ?? "")),
        );
      } else {
        secondaryButton.hidden = false;
        confirmButton.textContent = "이 번호로 다시 매기기";
        form.append(
          labeledField("새 마디 번호", textInput("si-new-number", "")),
          labeledField("다시 매기기 시작 번호", textInput("si-renumber-start", "1")),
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
      secondaryButton.removeEventListener("click", handleSecondary);
      cancelButton.removeEventListener("click", handleCancel);
      element.remove();
    },
  };
}
