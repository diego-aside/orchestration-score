import {
  INSTRUMENT_CATALOG,
  SCORE_PRESETS,
  findInstrument,
  instrumentsByFamily,
  presetParts,
  type InstrumentFamily,
} from "../instrument-catalog.ts";
import {
  defaultScoreSetup,
  validateScoreSetup,
  type ScoreSetup,
  type SetupPart,
} from "../score-setup.ts";

export interface PartListEditorHandle {
  element: HTMLElement;
  parts(): SetupPart[];
  setParts(parts: SetupPart[]): void;
  destroy(): void;
}

export interface ScoreSetupDialogCallbacks {
  onConfirm(setup: ScoreSetup): void;
  onCancel(): void;
}

export interface ScoreSetupDialogHandle {
  element: HTMLElement;
  open(setup?: ScoreSetup): void;
  close(): void;
  destroy(): void;
}

const FAMILY_LABELS: ReadonlyArray<{
  family: InstrumentFamily;
  label: string;
}> = [
  { family: "woodwind", label: "목관악기" },
  { family: "brass", label: "금관악기" },
  { family: "percussion", label: "타악기" },
  { family: "strings", label: "현악기" },
  { family: "vocal", label: "성악" },
  { family: "keyboard", label: "건반" },
];

const FIFTH_LABELS = new Map<number, string>([
  [-7, "Cb major / Ab minor"],
  [-6, "Gb major / F# minor"],
  [-5, "Db major / Bb minor"],
  [-4, "Ab major / F minor"],
  [-3, "Eb major / C minor"],
  [-2, "Bb major / G minor"],
  [-1, "F major / D minor"],
  [0, "C major / A minor"],
  [1, "G major / E minor"],
  [2, "D major / B minor"],
  [3, "A major / F# minor"],
  [4, "E major / C# minor"],
  [5, "B major / G# minor"],
  [6, "F# major / D# minor"],
  [7, "C# major / A# minor"],
]);

function createTextElement<K extends keyof HTMLElementTagNameMap>(
  tagName: K,
  text: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tagName);
  element.textContent = text;
  return element;
}

function createLabeledControl(
  labelText: string,
  control: HTMLElement,
): HTMLLabelElement {
  const label = document.createElement("label");
  const caption = document.createElement("span");
  caption.textContent = labelText;
  label.append(caption, control);
  return label;
}

function createInstrumentSelect(instrumentId: string): HTMLSelectElement {
  const select = document.createElement("select");
  select.className = "ssd-part-instrument";

  for (const { family, label } of FAMILY_LABELS) {
    const group = document.createElement("optgroup");
    group.label = label;

    for (const instrument of instrumentsByFamily(family)) {
      const option = document.createElement("option");
      option.value = instrument.id;
      option.textContent = instrument.nameKo;
      group.append(option);
    }

    select.append(group);
  }

  select.value = instrumentId;
  return select;
}

type EditorPart = SetupPart & { nameManuallyEdited?: boolean };

export function createPartListEditor(
  container: HTMLElement,
  initialParts: SetupPart[],
): PartListEditorHandle {
  const element = document.createElement("div");
  element.className = "ssd-part-list";

  const rows = document.createElement("div");
  const addButton = createTextElement("button", "악기 추가");
  addButton.type = "button";
  addButton.className = "ssd-part-add";

  const summary = document.createElement("div");
  summary.className = "ssd-part-summary";

  element.append(rows, addButton, summary);
  container.append(element);

  let currentParts: EditorPart[] = initialParts.map((part) => ({
    ...part,
  }));
  let destroyed = false;

  const readRows = (): EditorPart[] => {
    const result: EditorPart[] = [];

    for (const row of rows.querySelectorAll<HTMLElement>(".ssd-part-row")) {
      const select =
        row.querySelector<HTMLSelectElement>(".ssd-part-instrument");
      const input = row.querySelector<HTMLInputElement>(".ssd-part-name");

      if (select === null || input === null) {
        continue;
      }

      const partNameKo = input.value.trim();
      result.push({
        instrumentId: select.value,
        ...(partNameKo === "" ? {} : { partNameKo }),
        ...(input.dataset.manual === "true"
          ? { nameManuallyEdited: true }
          : {}),
      });
    }

    return result;
  };

  // 표시 이름이 악기 이름과 다른 행이 있으면 알려준다. 이름 칸을 직접
  // 고친 경우에만 나타나며, 악기를 바꿨는데 이름이 그대로인 실수를 막는다.
  const updateSummary = (): void => {
    const notes: string[] = [];

    for (const row of rows.querySelectorAll<HTMLElement>(".ssd-part-row")) {
      const select =
        row.querySelector<HTMLSelectElement>(".ssd-part-instrument");
      const input = row.querySelector<HTMLInputElement>(".ssd-part-name");

      if (select === null || input === null) {
        continue;
      }

      const instrumentName = findInstrument(select.value)?.nameKo;
      const displayName = input.value.trim();

      if (
        instrumentName !== undefined &&
        displayName !== "" &&
        displayName !== instrumentName
      ) {
        notes.push(
          `${instrumentName} 파트의 표시 이름은 '${displayName}'입니다.`,
        );
      }
    }

    summary.replaceChildren();
    if (notes.length > 0) {
      summary.textContent = notes.join(" ");
    }
  };

  const render = (): void => {
    rows.replaceChildren();

    currentParts.forEach((part, index) => {
      const row = document.createElement("div");
      row.className = "ssd-part-row";

      const select = createInstrumentSelect(part.instrumentId);
      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.className = "ssd-part-name";
      nameInput.value = part.partNameKo ?? "";
      nameInput.placeholder =
        findInstrument(part.instrumentId)?.nameKo ?? "";
      nameInput.dataset.manual =
        part.nameManuallyEdited === true ? "true" : "false";

      const upButton = createTextElement("button", "위로");
      upButton.type = "button";
      upButton.className = "ssd-part-up";
      upButton.disabled = index === 0;

      const downButton = createTextElement("button", "아래로");
      downButton.type = "button";
      downButton.className = "ssd-part-down";
      downButton.disabled = index === currentParts.length - 1;

      const removeButton = createTextElement("button", "삭제");
      removeButton.type = "button";
      removeButton.className = "ssd-part-remove";

      nameInput.addEventListener("input", () => {
        nameInput.dataset.manual = "true";
        updateSummary();
      });

      select.addEventListener("change", () => {
        const instrumentName = findInstrument(select.value)?.nameKo ?? "";
        nameInput.placeholder = instrumentName;

        // 이름 칸을 직접 고치지 않았으면 악기를 바꿀 때 이름도 함께 바꾼다.
        // 직접 적은 별칭은 유지한다. 이름 칸이 비어 있어도 함께 채운다.
        if (
          nameInput.dataset.manual !== "true" ||
          nameInput.value.trim() === ""
        ) {
          nameInput.value = instrumentName;
          nameInput.dataset.manual = "false";
        }

        updateSummary();
      });

      upButton.addEventListener("click", () => {
        currentParts = readRows();
        if (index > 0) {
          [currentParts[index - 1], currentParts[index]] = [
            currentParts[index],
            currentParts[index - 1],
          ];
          render();
        }
      });

      downButton.addEventListener("click", () => {
        currentParts = readRows();
        if (index < currentParts.length - 1) {
          [currentParts[index], currentParts[index + 1]] = [
            currentParts[index + 1],
            currentParts[index],
          ];
          render();
        }
      });

      removeButton.addEventListener("click", () => {
        currentParts = readRows();
        currentParts.splice(index, 1);
        render();
      });

      row.append(
        select,
        nameInput,
        upButton,
        downButton,
        removeButton,
      );
      rows.append(row);
    });

    updateSummary();
  };

  const handleAdd = (): void => {
    currentParts = readRows();
    const firstFlute = instrumentsByFamily("woodwind")[0];

    if (firstFlute === undefined) {
      return;
    }

    currentParts.push({ instrumentId: firstFlute.id });
    render();
  };

  addButton.addEventListener("click", handleAdd);
  render();

  return {
    element,

    parts(): SetupPart[] {
      // nameManuallyEdited는 에디터 내부 상태라 밖으로 내보내지 않는다.
      return readRows().map(({ nameManuallyEdited: _ignored, ...part }) => ({
        ...part,
      }));
    },

    setParts(parts: SetupPart[]): void {
      currentParts = parts.map((part) => ({ ...part }));
      render();
    },

    destroy(): void {
      if (destroyed) {
        return;
      }

      destroyed = true;
      addButton.removeEventListener("click", handleAdd);
      element.remove();
    },
  };
}

export function createScoreSetupDialog(
  host: HTMLElement,
  callbacks: ScoreSetupDialogCallbacks,
): ScoreSetupDialogHandle {
  const element = document.createElement("div");
  element.className = "ssd-dialog";
  element.hidden = true;

  const heading = createTextElement("h2", "새 악보 만들기");

  const titleInput = document.createElement("input");
  titleInput.type = "text";
  titleInput.className = "ssd-title";

  const composerInput = document.createElement("input");
  composerInput.type = "text";
  composerInput.className = "ssd-composer";

  const presetSelect = document.createElement("select");
  presetSelect.className = "ssd-preset";

  const customOption = document.createElement("option");
  customOption.value = "";
  customOption.textContent = "직접 구성";
  presetSelect.append(customOption);

  for (const preset of SCORE_PRESETS) {
    const option = document.createElement("option");
    option.value = preset.id;
    option.textContent = preset.nameKo;
    presetSelect.append(option);
  }

  const partsSection = document.createElement("div");
  partsSection.className = "ssd-parts";
  const partsLabel = createTextElement("div", "악기");
  partsSection.append(partsLabel);

  const partEditor = createPartListEditor(partsSection, []);

  const measuresInput = document.createElement("input");
  measuresInput.type = "number";
  measuresInput.className = "ssd-measures";
  measuresInput.min = "1";
  measuresInput.max = "200";

  const tempoInput = document.createElement("input");
  tempoInput.type = "number";
  tempoInput.className = "ssd-tempo";
  tempoInput.min = "30";
  tempoInput.max = "240";

  const beatsSelect = document.createElement("select");
  beatsSelect.className = "ssd-beats";
  for (let beats = 1; beats <= 12; beats += 1) {
    const option = document.createElement("option");
    option.value = String(beats);
    option.textContent = String(beats);
    beatsSelect.append(option);
  }

  const beatTypeSelect = document.createElement("select");
  beatTypeSelect.className = "ssd-beat-type";
  for (const beatType of [2, 4, 8, 16]) {
    const option = document.createElement("option");
    option.value = String(beatType);
    option.textContent = String(beatType);
    beatTypeSelect.append(option);
  }

  const fifthsSelect = document.createElement("select");
  fifthsSelect.className = "ssd-fifths";
  for (let fifths = -7; fifths <= 7; fifths += 1) {
    const option = document.createElement("option");
    option.value = String(fifths);
    option.textContent = FIFTH_LABELS.get(fifths) ?? String(fifths);
    fifthsSelect.append(option);
  }

  const errors = document.createElement("div");
  errors.className = "ssd-errors";

  const confirmButton = createTextElement("button", "만들기");
  confirmButton.type = "button";
  confirmButton.className = "ssd-confirm";

  const cancelButton = createTextElement("button", "취소");
  cancelButton.type = "button";
  cancelButton.className = "ssd-cancel";

  const actions = document.createElement("div");
  actions.className = "ssd-actions";
  actions.append(confirmButton, cancelButton);

  element.append(
    heading,
    createLabeledControl("제목", titleInput),
    createLabeledControl("작곡가", composerInput),
    createLabeledControl("구성", presetSelect),
    partsSection,
    createLabeledControl("마디 수", measuresInput),
    createLabeledControl("빠르기 (BPM, 비우면 없음)", tempoInput),
    createLabeledControl("박자", beatsSelect),
    createLabeledControl("박자표 분모", beatTypeSelect),
    createLabeledControl("조표", fifthsSelect),
    errors,
    actions,
  );
  host.append(element);

  let divisions: number | undefined;
  let destroyed = false;

  const close = (): void => {
    element.hidden = true;
  };

  const showErrors = (messages: string[]): void => {
    errors.replaceChildren();

    if (messages.length === 0) {
      return;
    }

    const list = document.createElement("ul");
    for (const message of messages) {
      const item = createTextElement("li", message);
      list.append(item);
    }
    errors.append(list);
  };

  const handlePresetChange = (): void => {
    if (presetSelect.value === "") {
      return;
    }

    partEditor.setParts(
      presetParts(presetSelect.value).map((part) => ({ ...part })),
    );
  };

  const handleConfirm = (): void => {
    const composer = composerInput.value.trim();
    const tempoValue = tempoInput.value.trim();

    const setup: ScoreSetup = {
      title: titleInput.value.trim(),
      ...(composer === "" ? {} : { composer }),
      parts: partEditor.parts(),
      measures: Number.parseInt(measuresInput.value, 10),
      beats: Number.parseInt(beatsSelect.value, 10),
      beatType: Number.parseInt(beatTypeSelect.value, 10),
      fifths: Number.parseInt(fifthsSelect.value, 10),
      ...(divisions === undefined ? {} : { divisions }),
      ...(tempoValue === ""
        ? {}
        : { tempoBpm: Number.parseInt(tempoValue, 10) }),
    };

    const validationErrors = validateScoreSetup(setup);
    showErrors(validationErrors);

    if (validationErrors.length > 0) {
      return;
    }

    callbacks.onConfirm(setup);
    close();
  };

  const handleCancel = (): void => {
    callbacks.onCancel();
    close();
  };

  presetSelect.addEventListener("change", handlePresetChange);
  confirmButton.addEventListener("click", handleConfirm);
  cancelButton.addEventListener("click", handleCancel);

  return {
    element,

    open(setup?: ScoreSetup): void {
      const value = setup ?? defaultScoreSetup();

      titleInput.value = value.title;
      composerInput.value = value.composer ?? "";
      presetSelect.value = "";
      partEditor.setParts(value.parts.map((part) => ({ ...part })));
      measuresInput.value = String(value.measures);
      beatsSelect.value = String(value.beats);
      beatTypeSelect.value = String(value.beatType);
      fifthsSelect.value = String(value.fifths);
      tempoInput.value =
        value.tempoBpm === undefined ? "" : String(value.tempoBpm);
      divisions = value.divisions;
      showErrors([]);
      element.hidden = false;
    },

    close,

    destroy(): void {
      if (destroyed) {
        return;
      }

      destroyed = true;
      presetSelect.removeEventListener("change", handlePresetChange);
      confirmButton.removeEventListener("click", handleConfirm);
      cancelButton.removeEventListener("click", handleCancel);
      partEditor.destroy();
      element.remove();
    },
  };
}
