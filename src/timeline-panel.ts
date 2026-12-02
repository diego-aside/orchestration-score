export const TIMELINE_PANEL_CLASSES = {
  root: 'tl-panel',
  strip: 'tl-strip',
  measure: 'tl-measure',
  active: 'tl-measure-active',
} as const;

export interface TimelinePanelCallbacks {
  onSelectMeasure(measureNumber: string): void;
}

export interface TimelinePanelHandle {
  refresh(measureNumbers: readonly string[]): void;
  setSelected(measureNumber: string | null): void;
  destroy(): void;
}

export function createTimelinePanel(
  container: HTMLElement,
  callbacks: TimelinePanelCallbacks,
): TimelinePanelHandle {
  const root = document.createElement('section');
  root.className = TIMELINE_PANEL_CLASSES.root;

  const strip = document.createElement('div');
  strip.className = TIMELINE_PANEL_CLASSES.strip;
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', '마디 타임라인');

  root.appendChild(strip);
  container.replaceChildren(root);

  let destroyed = false;
  let selected: string | null = null;

  const syncActive = (): void => {
    for (const button of strip.querySelectorAll('button')) {
      const number = button.getAttribute('data-measure-number');
      button.classList.toggle(
        TIMELINE_PANEL_CLASSES.active,
        number !== null && number === selected,
      );
    }
  };

  return {
    refresh(measureNumbers: readonly string[]): void {
      if (destroyed) {
        return;
      }

      strip.replaceChildren();

      for (const measureNumber of measureNumbers) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = TIMELINE_PANEL_CLASSES.measure;
        button.setAttribute('data-measure-number', measureNumber);
        button.setAttribute('aria-label', `마디 ${measureNumber} 선택`);
        button.textContent = measureNumber;

        button.addEventListener('click', () => {
          if (!destroyed) {
            callbacks.onSelectMeasure(measureNumber);
          }
        });

        strip.appendChild(button);
      }

      syncActive();
    },

    setSelected(measureNumber: string | null): void {
      if (destroyed) {
        return;
      }

      selected = measureNumber;
      syncActive();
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
