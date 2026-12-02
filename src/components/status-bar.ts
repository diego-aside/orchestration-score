export const STATUS_BAR_CLASSES = {
  root: 'ws-statusbar',
  segments: 'ws-statusbar-segments',
  segment: 'ws-statusbar-segment',
  controls: 'ws-statusbar-controls',
  viewPage: 'ws-statusbar-view-page',
  viewPanorama: 'ws-statusbar-view-panorama',
  zoomOut: 'ws-statusbar-zoom-out',
  zoomSlider: 'ws-statusbar-zoom-slider',
  zoomLabel: 'ws-statusbar-zoom-label',
  zoomIn: 'ws-statusbar-zoom-in',
} as const;

export interface StatusBarCallbacks {
  onZoomIn(): void;
  onZoomOut(): void;
  onZoomSet(value: number): void;
  onViewChange(mode: 'page' | 'panorama'): void;
}

export interface StatusBarSegment {
  label: string;
  value: string;
}

export interface StatusBarHandle {
  element: HTMLElement;
  setSegments(segments: StatusBarSegment[]): void;
  setZoom(zoom: number): void;
  setViewMode(mode: 'page' | 'panorama'): void;
  destroy(): void;
}

export function createStatusBar(
  host: HTMLElement,
  callbacks: StatusBarCallbacks,
): StatusBarHandle {
  const element = document.createElement('footer');
  element.className = STATUS_BAR_CLASSES.root;

  const segmentsContainer = document.createElement('div');
  segmentsContainer.className = STATUS_BAR_CLASSES.segments;

  const controlsContainer = document.createElement('div');
  controlsContainer.className = STATUS_BAR_CLASSES.controls;

  const pageButton = document.createElement('button');
  pageButton.className = STATUS_BAR_CLASSES.viewPage;
  pageButton.type = 'button';
  pageButton.textContent = '페이지 보기';
  pageButton.setAttribute('aria-pressed', 'true');

  const panoramaButton = document.createElement('button');
  panoramaButton.className = STATUS_BAR_CLASSES.viewPanorama;
  panoramaButton.type = 'button';
  panoramaButton.textContent = '파노라마';
  panoramaButton.disabled = true;
  panoramaButton.setAttribute('aria-disabled', 'true');
  panoramaButton.setAttribute('aria-pressed', 'false');
  panoramaButton.title = '파노라마 보기는 아직 준비되지 않았습니다';

  const zoomOutButton = document.createElement('button');
  zoomOutButton.className = STATUS_BAR_CLASSES.zoomOut;
  zoomOutButton.type = 'button';
  zoomOutButton.textContent = '축소';

  const zoomSlider = document.createElement('input');
  zoomSlider.className = STATUS_BAR_CLASSES.zoomSlider;
  zoomSlider.type = 'range';
  zoomSlider.min = '0.5';
  zoomSlider.max = '2';
  zoomSlider.step = '0.25';
  zoomSlider.value = '1';
  zoomSlider.setAttribute('aria-label', '확대/축소');

  const zoomLabel = document.createElement('span');
  zoomLabel.className = STATUS_BAR_CLASSES.zoomLabel;
  zoomLabel.textContent = '100%';

  const zoomInButton = document.createElement('button');
  zoomInButton.className = STATUS_BAR_CLASSES.zoomIn;
  zoomInButton.type = 'button';
  zoomInButton.textContent = '확대';

  const handlePageClick = (): void => {
    callbacks.onViewChange('page');
  };
  const handlePanoramaClick = (): void => {
    callbacks.onViewChange('panorama');
  };
  const handleZoomOut = (): void => {
    callbacks.onZoomOut();
  };
  const handleZoomInput = (): void => {
    callbacks.onZoomSet(Number.parseFloat(zoomSlider.value));
  };
  const handleZoomIn = (): void => {
    callbacks.onZoomIn();
  };

  pageButton.addEventListener('click', handlePageClick);
  panoramaButton.addEventListener('click', handlePanoramaClick);
  zoomOutButton.addEventListener('click', handleZoomOut);
  zoomSlider.addEventListener('input', handleZoomInput);
  zoomInButton.addEventListener('click', handleZoomIn);

  controlsContainer.append(
    pageButton,
    panoramaButton,
    zoomOutButton,
    zoomSlider,
    zoomLabel,
    zoomInButton,
  );
  element.append(segmentsContainer, controlsContainer);
  host.append(element);

  let destroyed = false;

  return {
    element,

    setSegments(segments: StatusBarSegment[]): void {
      const renderedSegments = segments.map((segment) => {
        const segmentElement = document.createElement('span');
        segmentElement.className = STATUS_BAR_CLASSES.segment;
        segmentElement.textContent = `${segment.label} ${segment.value}`;
        return segmentElement;
      });

      segmentsContainer.replaceChildren(...renderedSegments);
    },

    setZoom(zoom: number): void {
      const clampedZoom = Math.min(2, Math.max(0.5, zoom));
      zoomSlider.value = String(clampedZoom);
      zoomLabel.textContent = `${Math.round(clampedZoom * 100)}%`;
    },

    setViewMode(mode: 'page' | 'panorama'): void {
      pageButton.setAttribute('aria-pressed', String(mode === 'page'));
      panoramaButton.setAttribute(
        'aria-pressed',
        String(mode === 'panorama'),
      );
    },

    destroy(): void {
      if (destroyed) {
        return;
      }

      destroyed = true;
      pageButton.removeEventListener('click', handlePageClick);
      panoramaButton.removeEventListener('click', handlePanoramaClick);
      zoomOutButton.removeEventListener('click', handleZoomOut);
      zoomSlider.removeEventListener('input', handleZoomInput);
      zoomInButton.removeEventListener('click', handleZoomIn);
      element.remove();
    },
  };
}
