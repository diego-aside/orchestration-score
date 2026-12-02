export const NAVIGATOR_PANEL_CLASSES = {
  root: 'nav-panel',
  strip: 'nav-strip',
  measure: 'nav-measure',
  active: 'nav-measure-active',
  label: 'nav-label',
} as const;

export interface NavigatorMeasure {
  measureNumber: string;
  width: number;
  noteCount: number;
}

export interface NavigatorPanelCallbacks {
  onNavigate(measureNumber: string): void;
}

export interface NavigatorPanelHandle {
  refresh(measures: readonly NavigatorMeasure[]): void;
  setSelected(measureNumber: string | null): void;
  destroy(): void;
}

// The strip is 200px wide inside the 220px floating panel; a block is
// at least 4px so a 27-measure score still shows every measure. Widths
// are proportional to the measures, scaled so the strip fills exactly.
const STRIP_WIDTH_PX = 200;
const MIN_BLOCK_WIDTH_PX = 4;
const MAX_BAR_HEIGHT_PX = 48;

export function createNavigatorPanel(
  container: HTMLElement,
  callbacks: NavigatorPanelCallbacks,
): NavigatorPanelHandle {
  const root = document.createElement('section');
  root.className = NAVIGATOR_PANEL_CLASSES.root;

  const strip = document.createElement('div');
  strip.className = NAVIGATOR_PANEL_CLASSES.strip;
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', '악보 전체 보기');

  const label = document.createElement('p');
  label.className = NAVIGATOR_PANEL_CLASSES.label;
  label.setAttribute('aria-live', 'polite');

  root.append(strip, label);
  container.replaceChildren(root);

  let destroyed = false;
  let measures: readonly NavigatorMeasure[] = [];
  let selected: string | null = null;

  const syncLabel = (): void => {
    label.textContent =
      selected === null
        ? '마디 —'
        : `마디 ${selected} / ${measures.length}`;
  };

  const syncActive = (): void => {
    for (const button of strip.querySelectorAll('button')) {
      const number = button.getAttribute('data-measure-number');
      button.classList.toggle(
        NAVIGATOR_PANEL_CLASSES.active,
        number !== null && number === selected,
      );
    }
  };

  return {
    refresh(nextMeasures: readonly NavigatorMeasure[]): void {
      if (destroyed) {
        return;
      }

      measures = nextMeasures;
      strip.replaceChildren();

      const totalWidth = nextMeasures.reduce(
        (sum, measure) => sum + Math.max(0, measure.width),
        0,
      );
      const maxCount = nextMeasures.reduce(
        (max, measure) => Math.max(max, measure.noteCount),
        0,
      );
      const scale =
        totalWidth > 0 ? STRIP_WIDTH_PX / totalWidth : 0;

      for (const measure of nextMeasures) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = NAVIGATOR_PANEL_CLASSES.measure;
        button.setAttribute(
          'data-measure-number',
          measure.measureNumber,
        );
        button.setAttribute(
          'aria-label',
          `마디 ${measure.measureNumber}로 이동`,
        );
        button.style.width = `${Math.max(
          MIN_BLOCK_WIDTH_PX,
          Math.round(measure.width * scale),
        )}px`;

        const bar = document.createElement('span');
        bar.style.height = `${Math.max(
          8,
          Math.round(
            (maxCount > 0 ? measure.noteCount / maxCount : 0) *
              MAX_BAR_HEIGHT_PX,
          ),
        )}px`;
        button.appendChild(bar);

        button.addEventListener('click', () => {
          if (!destroyed) {
            callbacks.onNavigate(measure.measureNumber);
          }
        });

        strip.appendChild(button);
      }

      syncActive();
      syncLabel();
    },

    setSelected(measureNumber: string | null): void {
      if (destroyed) {
        return;
      }

      selected = measureNumber;
      syncActive();
      syncLabel();
    },

    destroy(): void {
      if (destroyed) {
        return;
      }

      destroyed = true;
      container.replaceChildren();
    },
  };
}
