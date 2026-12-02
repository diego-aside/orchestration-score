import type { Score } from "./musicxml.ts";

export type ScoreInfoCommandType =
  | "SetScoreTitle"
  | "SetMovementTitle"
  | "SetComposer"
  | "SetMeasureNumber"
  | "RenumberMeasures";

export interface SetScoreTitleParameters {
  title: string;
}

export interface SetMovementTitleParameters {
  movementTitle: string;
}

export interface SetComposerParameters {
  composer: string;
}

export interface SetMeasureNumberParameters {
  partId: string;
  measureNumber: string;
  newNumber: string;
}

export interface RenumberMeasuresParameters {
  partId: string;
  start: number;
}

export type ScoreInfoCommand =
  | {
      type: "SetScoreTitle";
      parameters: SetScoreTitleParameters;
    }
  | {
      type: "SetMovementTitle";
      parameters: SetMovementTitleParameters;
    }
  | {
      type: "SetComposer";
      parameters: SetComposerParameters;
    }
  | {
      type: "SetMeasureNumber";
      parameters: SetMeasureNumberParameters;
    }
  | {
      type: "RenumberMeasures";
      parameters: RenumberMeasuresParameters;
    };

export type ScoreInfoApplyResult =
  | {
      ok: true;
      score: Score;
      inverse: ScoreInfoCommand;
    }
  | {
      ok: false;
      error: {
        code: string;
        message: string;
      };
    };

export interface NumberingSettings {
  showMeasureNumbers: boolean;
  measureNumberInterval: 1 | 5 | 10;
  firstMeasureNumber: number;
  showPageNumbers: boolean;
}

type ScoreInfoErrorResult = Extract<ScoreInfoApplyResult, { ok: false }>;

function error(code: string, message: string): ScoreInfoErrorResult {
  return {
    ok: false,
    error: {
      code,
      message,
    },
  };
}

function isValidText(value: unknown): value is string {
  return typeof value === "string" && value.length <= 200;
}

function isValidMeasureNumber(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 10 &&
    !/\s/.test(value)
  );
}

function isValidStart(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 1000
  );
}

function sequentialStart(numbers: readonly string[]): number | null {
  if (numbers.length === 0) {
    return null;
  }

  const first = numbers[0];
  if (!/^(?:0|[1-9]\d*)$/.test(first)) {
    return null;
  }

  const start = Number(first);
  if (!Number.isSafeInteger(start)) {
    return null;
  }

  for (let index = 0; index < numbers.length; index += 1) {
    if (numbers[index] !== String(start + index)) {
      return null;
    }
  }

  return start;
}

export function applyScoreInfoCommand(
  score: Score,
  command: ScoreInfoCommand,
): ScoreInfoApplyResult {
  switch (command.type) {
    case "SetScoreTitle": {
      const { title } = command.parameters;
      if (!isValidText(title)) {
        return error(
          "invalid-parameters",
          "악보 제목은 200자 이하의 문자열이어야 합니다.",
        );
      }

      const nextScore = structuredClone(score);
      const previousTitle = nextScore.title;
      nextScore.title = title;

      return {
        ok: true,
        score: nextScore,
        inverse: {
          type: "SetScoreTitle",
          parameters: {
            title: previousTitle,
          },
        },
      };
    }

    case "SetMovementTitle": {
      const { movementTitle } = command.parameters;
      if (!isValidText(movementTitle)) {
        return error(
          "invalid-parameters",
          "악장 제목은 200자 이하의 문자열이어야 합니다.",
        );
      }

      const nextScore = structuredClone(score);
      const previousMovementTitle = nextScore.movementTitle;
      nextScore.movementTitle = movementTitle;

      return {
        ok: true,
        score: nextScore,
        inverse: {
          type: "SetMovementTitle",
          parameters: {
            movementTitle: previousMovementTitle,
          },
        },
      };
    }

    case "SetComposer": {
      const { composer } = command.parameters;
      if (!isValidText(composer)) {
        return error(
          "invalid-parameters",
          "작곡가 이름은 200자 이하의 문자열이어야 합니다.",
        );
      }

      const nextScore = structuredClone(score);
      const previousComposer = nextScore.composer;
      nextScore.composer = composer;

      return {
        ok: true,
        score: nextScore,
        inverse: {
          type: "SetComposer",
          parameters: {
            composer: previousComposer,
          },
        },
      };
    }

    case "SetMeasureNumber": {
      const { partId, measureNumber, newNumber } = command.parameters;
      const part = score.parts.find((candidate) => candidate.id === partId);
      const measure = part?.measures.find(
        (candidate) => candidate.number === measureNumber,
      );

      if (part === undefined || measure === undefined) {
        return error(
          "target-not-found",
          "지정한 파트 또는 마디를 찾을 수 없습니다.",
        );
      }

      if (!isValidMeasureNumber(newNumber)) {
        return error(
          "invalid-parameters",
          "새 마디 번호는 공백이 없는 1자 이상 10자 이하의 문자열이어야 합니다.",
        );
      }

      if (newNumber === measure.number) {
        return error(
          "measure-number-already-set",
          "마디가 이미 지정한 번호를 사용하고 있습니다.",
        );
      }

      const nextScore = structuredClone(score);
      const nextPart = nextScore.parts.find(
        (candidate) => candidate.id === partId,
      );
      const nextMeasure = nextPart?.measures.find(
        (candidate) => candidate.number === measureNumber,
      );

      if (nextMeasure === undefined) {
        return error(
          "target-not-found",
          "지정한 파트 또는 마디를 찾을 수 없습니다.",
        );
      }

      const previousNumber = nextMeasure.number;
      nextMeasure.number = newNumber;

      return {
        ok: true,
        score: nextScore,
        inverse: {
          type: "SetMeasureNumber",
          parameters: {
            partId,
            measureNumber: newNumber,
            newNumber: previousNumber,
          },
        },
      };
    }

    case "RenumberMeasures": {
      const { partId, start } = command.parameters;
      const part = score.parts.find((candidate) => candidate.id === partId);

      if (part === undefined) {
        return error("target-not-found", "지정한 파트를 찾을 수 없습니다.");
      }

      if (!isValidStart(start)) {
        return error(
          "invalid-parameters",
          "시작 마디 번호는 0 이상 1000 이하의 정수여야 합니다.",
        );
      }

      const originalStart = sequentialStart(
        part.measures.map((measure) => measure.number),
      );
      if (originalStart === null) {
        return error(
          "renumber-not-invertible",
          "기존 마디 번호가 연속된 정수가 아니어서 번호 변경을 되돌릴 수 없습니다.",
        );
      }

      const nextScore = structuredClone(score);
      const nextPart = nextScore.parts.find(
        (candidate) => candidate.id === partId,
      );

      if (nextPart === undefined) {
        return error("target-not-found", "지정한 파트를 찾을 수 없습니다.");
      }

      nextPart.measures.forEach((measure, index) => {
        measure.number = String(start + index);
      });

      return {
        ok: true,
        score: nextScore,
        inverse: {
          type: "RenumberMeasures",
          parameters: {
            partId,
            start: originalStart,
          },
        },
      };
    }
  }
}

export function defaultNumberingSettings(): NumberingSettings {
  return {
    showMeasureNumbers: true,
    measureNumberInterval: 5,
    firstMeasureNumber: 1,
    showPageNumbers: true,
  };
}

export function validateNumberingSettings(
  settings: NumberingSettings,
):
  | { ok: true; settings: NumberingSettings }
  | {
      ok: false;
      error: {
        code: string;
        message: string;
      };
    } {
  if (
    !Number.isInteger(settings.firstMeasureNumber) ||
    settings.firstMeasureNumber < 0 ||
    settings.firstMeasureNumber > 1000
  ) {
    return {
      ok: false,
      error: {
        code: "invalid-parameters",
        message: "첫 마디 번호는 0 이상 1000 이하의 정수여야 합니다.",
      },
    };
  }

  if (
    settings.measureNumberInterval !== 1 &&
    settings.measureNumberInterval !== 5 &&
    settings.measureNumberInterval !== 10
  ) {
    return {
      ok: false,
      error: {
        code: "invalid-parameters",
        message: "마디 번호 표시 간격은 1, 5 또는 10이어야 합니다.",
      },
    };
  }

  return {
    ok: true,
    settings: { ...settings },
  };
}
