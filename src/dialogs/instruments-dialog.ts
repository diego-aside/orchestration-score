import { findInstrument } from "../instrument-catalog.ts";
import type { SetupPart } from "../score-setup.ts";
import { createPartListEditor } from "./score-setup-dialog.ts";

export interface InstrumentsDialogCallbacks {
  onConfirm(parts: SetupPart[]): void;
  onCancel(): void;
}

export interface InstrumentsDialogHandle {
  element: HTMLElement;
  open(parts: SetupPart[]): void;
  close(): void;
  destroy(): void;
}

export function createInstrumentsDialog(
  host: HTMLElement,
  callbacks: InstrumentsDialogCallbacks,
): InstrumentsDialogHandle {
  const element = document.createElement("div");
  element.className = "isd-dialog";
  element.hidden = true;

  const heading = document.createElement("h2");
  heading.textContent = "악기 편집";

  const partsContainer = document.createElement("div");
  partsContainer.className = "isd-parts";
  const partEditor = createPartListEditor(partsContainer, []);

  const errors = document.createElement("div");
  errors.className = "isd-errors";

  const confirmButton = document.createElement("button");
  confirmButton.type = "button";
  confirmButton.className = "isd-confirm";
  confirmButton.textContent = "확인";

  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.className = "isd-cancel";
  cancelButton.textContent = "취소";

  const actions = document.createElement("div");
  actions.className = "isd-actions";
  actions.append(confirmButton, cancelButton);

  element.append(heading, partsContainer, errors, actions);
  host.append(element);

  let destroyed = false;

  const close = (): void => {
    element.hidden = true;
  };

  const showError = (message: string): void => {
    errors.textContent = message;
  };

  const handleConfirm = (): void => {
    const parts = partEditor.parts();

    if (parts.length === 0) {
      showError("악기를 하나 이상 추가하세요.");
      return;
    }

    if (parts.some((part) => findInstrument(part.instrumentId) === null)) {
      showError("알 수 없는 악기가 있습니다.");
      return;
    }

    showError("");
    callbacks.onConfirm(parts);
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

    open(parts: SetupPart[]): void {
      partEditor.setParts(parts.map((part) => ({ ...part })));
      showError("");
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
      partEditor.destroy();
      element.remove();
    },
  };
}
