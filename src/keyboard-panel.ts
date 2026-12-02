export const KEYBOARD_PANEL_CLASSES = {
  root: 'kb-panel',
  octaveRow: 'kb-octave-row',
  octaveDown: 'kb-octave-down',
  octaveUp: 'kb-octave-up',
  rangeLabel: 'kb-range-label',
  keyboard: 'kb-keyboard',
  white: 'kb-white',
  black: 'kb-black',
} as const;

export interface KeyboardPitch {
  step: string;
  octave: number;
  alter: number;
}

export interface KeyboardPanelCallbacks {
  onKeyPress(pitch: KeyboardPitch): void;
}

export interface KeyboardPanelHandle {
  destroy(): void;
}

const WHITE_STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
// Black key after white index (within one octave): C#, D#, F#, G#, A#.
const BLACK_AFTER: Record<number, string> = {
  0: 'C',
  1: 'D',
  3: 'F',
  4: 'G',
  5: 'A',
};

const OCTAVES_SHOWN = 2;
const MIN_BASE_OCTAVE = 2;
const MAX_BASE_OCTAVE = 5;
const DEFAULT_BASE_OCTAVE = 4;

const WHITE_KEY_WIDTH_PERCENT = 100 / (WHITE_STEPS.length * OCTAVES_SHOWN);
const BLACK_KEY_WIDTH_PERCENT = 4.6;

function pitchLabel(pitch: KeyboardPitch): string {
  return `${pitch.step}${pitch.alter === 1 ? '#' : pitch.alter === -1 ? 'b' : ''}${pitch.octave}`;
}

export function createKeyboardPanel(
  container: HTMLElement,
  callbacks: KeyboardPanelCallbacks,
): KeyboardPanelHandle {
  const root = document.createElement('section');
  root.className = KEYBOARD_PANEL_CLASSES.root;

  const octaveRow = document.createElement('div');
  octaveRow.className = KEYBOARD_PANEL_CLASSES.octaveRow;

  const octaveDown = document.createElement('button');
  octaveDown.type = 'button';
  octaveDown.className = KEYBOARD_PANEL_CLASSES.octaveDown;
  octaveDown.textContent = '−1 옥타브';

  const octaveUp = document.createElement('button');
  octaveUp.type = 'button';
  octaveUp.className = KEYBOARD_PANEL_CLASSES.octaveUp;
  octaveUp.textContent = '+1 옥타브';

  const rangeLabel = document.createElement('p');
  rangeLabel.className = KEYBOARD_PANEL_CLASSES.rangeLabel;

  const keyboard = document.createElement('div');
  keyboard.className = KEYBOARD_PANEL_CLASSES.keyboard;
  keyboard.setAttribute('role', 'group');
  keyboard.setAttribute('aria-label', '온스크린 키보드');

  octaveRow.append(octaveDown, octaveUp, rangeLabel);
  root.append(octaveRow, keyboard);
  container.replaceChildren(root);

  let destroyed = false;
  let baseOctave = DEFAULT_BASE_OCTAVE;

  const renderKeys = (): void => {
    keyboard.replaceChildren();

    for (let octave = baseOctave; octave < baseOctave + OCTAVES_SHOWN; octave += 1) {
      for (const step of WHITE_STEPS) {
        const pitch: KeyboardPitch = { step, octave, alter: 0 };
        const key = document.createElement('button');
        key.type = 'button';
        key.className = KEYBOARD_PANEL_CLASSES.white;
        key.setAttribute('data-step', step);
        key.setAttribute('data-octave', String(octave));
        key.setAttribute('aria-label', pitchLabel(pitch));
        key.textContent = step;
        key.addEventListener('click', () => {
          if (!destroyed) {
            callbacks.onKeyPress(pitch);
          }
        });
        keyboard.appendChild(key);
      }
    }

    const whiteCount = WHITE_STEPS.length * OCTAVES_SHOWN;
    for (let index = 0; index < whiteCount; index += 1) {
      const stepInOctave = index % WHITE_STEPS.length;
      const step = BLACK_AFTER[stepInOctave];
      if (!step) continue;

      const octave = baseOctave + Math.floor(index / WHITE_STEPS.length);
      const pitch: KeyboardPitch = { step, octave, alter: 1 };
      const key = document.createElement('button');
      key.type = 'button';
      key.className = KEYBOARD_PANEL_CLASSES.black;
      key.setAttribute('data-step', step);
      key.setAttribute('data-octave', String(octave));
      key.setAttribute('aria-label', pitchLabel(pitch));
      key.textContent = `${step}#`;
      key.style.left = `${
        (index + 1) * WHITE_KEY_WIDTH_PERCENT -
        BLACK_KEY_WIDTH_PERCENT / 2
      }%`;
      key.style.width = `${BLACK_KEY_WIDTH_PERCENT}%`;
      key.addEventListener('click', () => {
        if (!destroyed) {
          callbacks.onKeyPress(pitch);
        }
      });
      keyboard.appendChild(key);
    }

    rangeLabel.textContent =
      `C${baseOctave}–B${baseOctave + OCTAVES_SHOWN - 1}`;
    octaveDown.disabled = baseOctave <= MIN_BASE_OCTAVE;
    octaveUp.disabled = baseOctave >= MAX_BASE_OCTAVE;
  };

  octaveDown.addEventListener('click', () => {
    if (destroyed || baseOctave <= MIN_BASE_OCTAVE) return;
    baseOctave -= 1;
    renderKeys();
  });

  octaveUp.addEventListener('click', () => {
    if (destroyed || baseOctave >= MAX_BASE_OCTAVE) return;
    baseOctave += 1;
    renderKeys();
  });

  renderKeys();

  return {
    destroy(): void {
      if (destroyed) {
        return;
      }

      destroyed = true;
      container.replaceChildren();
    },
  };
}
