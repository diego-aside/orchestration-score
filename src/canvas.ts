/*
 * Canvas interaction core.
 *
 * Selection behavior:
 * - A single click on a note selects that note.
 * - Clicking any notehead belonging to a chord selects the whole chord. The
 *   ChordSelection target is the first stable item ID in that chord.
 * - A single click on a rest selects that rest.
 * - Clicking empty staff space or a barline selects that measure.
 * - Double-clicking anywhere inside a measure selects that measure.
 * - Clicking outside every indexed item and measure clears the selection.
 * - Shift-click extends from the current item/range anchor to the clicked item.
 *   Both endpoints must have the same part, staff, and voice. The result spans
 *   complete measures from the earlier endpoint through the later endpoint.
 * - A drag starts in a measure and selects complete measures through the measure
 *   under the final pointer. The start measure supplies part/staff/voice.
 * - ArrowLeft/ArrowRight follow document reading order:
 *   part -> measure -> staff -> voice -> onset -> ordinal.
 * - ArrowUp/ArrowDown select the nearest item at the same onset in the
 *   previous/next staff-or-voice lane.
 * - Home/End select the first/last item in the current measure.
 * - Escape clears the selection.
 *
 * OSMD runtime probe checklist (VERIFIED 2026-11-29 against OSMD 1.9.0,
 * golden sample satb-bars31-57.musicxml, probe
 * loop/runs/probe-e2-osmd-2026-11-29.json):
 * [x] osmd.GraphicSheet.MusicPages[*].MusicSystems[*] is an array of
 *     systems in visual order (1 page, 3 systems for the golden sample).
 * [x] ...MusicSystems[*].graphicalMeasures is an array of per-measure
 *     GROUPS, one group per measure number; each group is an array with one
 *     graphical measure per staff (3 staves here). NOT `Measures` (undefined).
 * [x] ...graphical measure .PositionAndShape.AbsolutePosition.{x,y} are
 *     finite OSMD drawing-unit coordinates.
 * [x] ...graphical measure .PositionAndShape.{BorderLeft,BorderRight,
 *     BorderTop,BorderBottom} are finite offsets from AbsolutePosition.
 * [x] ...graphical measure .parentSourceMeasure.MeasureNumberXML is the
 *     MusicXML measure number (31 for the first measure). The plain
 *     .measureNumber is the SEQUENTIAL 1-based index (1, 2, 3, ...), not
 *     the XML number — never use it for D4 identity.
 * [x] ...graphical measure .parentStaff.parentInstrument.id is the 0-based
 *     instrument index in score part-list order (0=SOLO/P3, 1=S/A/P1,
 *     2=T/B/P2 for the golden sample). There is NO ParentMusicPart link on
 *     the source measure. The caller supplies the part ids in part-list
 *     order; instrument index i maps to partIds[i].
 * [x] ...graphical measure .staffEntries is an array containing every
 *     graphical staff entry in the measure.
 * [x] ...staffEntries[*].graphicalVoiceEntries is an array containing every
 *     graphical voice entry at that staff entry.
 * [x] ...graphicalVoiceEntries[*].notes is an array containing the graphical
 *     note/rest objects rendered for that voice entry.
 * [x] ...notes[*].PositionAndShape.AbsolutePosition.{x,y} are finite OSMD
 *     drawing-unit coordinates (the notehead point).
 * [ ] ...notes[*].PositionAndShape.{BorderLeft,BorderRight,BorderTop,
 *     BorderBottom} are all ZERO for notes and rests in this OSMD version,
 *     so they carry no hit size. The adapter therefore centers an
 *     8-CSS-px minimum box (MIN_ITEM_HIT_SIZE) on the AbsolutePosition
 *     point. Whether that point is the notehead center is checked against
 *     the rendered SVG in the integration round.
 * [x] ...notes[*].sourceNote.ParentStaffEntry.ParentStaff.Id is the
 *     one-based MusicXML staff number (getter; the own field
 *     parentStaffEntry.parentStaff.id agrees).
 * [x] ...notes[*].sourceNote.ParentVoiceEntry.ParentVoice.VoiceId is the
 *     one-based MusicXML voice number.
 * [x] ...notes[*].sourceNote.ParentStaffEntry.Timestamp.RealValue is the
 *     onset as a FRACTION of a whole note (0, 0.25, 0.375, 0.5, 0.75, ...),
 *     NOT divisions. Conversion: onset = round(RealValue * 4 * divisions).
 *     Verified: 0.25 -> 24, 0.375 -> 36, 0.5 -> 48, 0.75 -> 72 at
 *     divisions=24. The caller supplies divisions.
 * [x] osmd.zoom is the scale used by GraphicSheet coordinates and
 *     10 * osmd.zoom converts one OSMD drawing unit to rendered SVG CSS
 *     pixels (zoom=1 for the golden sample).
 * [x] Total graphical notes (360) equals total DocumentIndex items (360)
 *     for the golden sample: OSMD emits one graphical note per MusicXML
 *     item, chord members included.
 *
 * All access to the properties above is confined to adaptOSMDGraphicSheet().
 * It validates every value and skips records whose identity cannot be mapped
 * exactly to DocumentIndex. It never guesses an item from visual order.
 */

import type {
  DocumentIndex,
  DocumentItemLocation,
} from "./document.ts";
import type { Selection } from "./selection.ts";

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface CanvasRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface GraphicItemLike {
  partId: string;
  measureNumber: string;
  staff: number;
  voice: number;
  onset: number;
  ordinal?: number;
  rect: CanvasRect;
}

export interface GraphicMeasureLike {
  partId: string;
  measureNumber: string;
  rect: CanvasRect;
  staff?: number;
  voice?: number;
}

export interface GraphicSheetLike {
  items: readonly GraphicItemLike[];
  measures: readonly GraphicMeasureLike[];
}

export interface HitTestItem {
  id: string;
  partId: string;
  measureNumber: string;
  staff: number;
  voice: number;
  onset: number;
  ordinal: number;
  rect: CanvasRect;
  kind: "note" | "chord" | "rest";
  chordIds: readonly string[];
}

export interface HitTestMeasure {
  partId: string;
  measureNumber: string;
  rect: CanvasRect;
  staff: number;
  voice: number;
}

export interface HitTestIndex {
  items: readonly HitTestItem[];
  measures: readonly HitTestMeasure[];
  itemById: ReadonlyMap<string, HitTestItem>;
  documentOrder: readonly string[];
}

export interface HitResult {
  type: "item" | "measure";
  itemId?: string;
  partId: string;
  measureNumber: string;
  staff: number;
  voice: number;
}

export interface OverlayHandle {
  rebuild(selection: Selection | null): void;
  destroy(): void;
}

type RecordValue = Record<string, unknown>;

interface ItemKeyParts {
  partId: string;
  measureNumber: string;
  staff: number;
  voice: number;
  onset: number;
  ordinal: number;
}

const MIN_ITEM_HIT_SIZE = 8;

export interface CanvasAdapterOptions {
  /**
   * MusicXML part ids in score part-list order. The OSMD instrument index
   * (graphical measure parentStaff.parentInstrument.id) maps to partIds[i].
   * For the golden sample: ["P3", "P1", "P2"] (SOLO, Soprano/Alto,
   * Tenor/Bass). The caller reads this order from the parsed score.
   */
  partIds: readonly string[];
  /**
   * MusicXML divisions (units per quarter note) used to convert OSMD
   * Timestamp.RealValue (fraction of a whole note) to a DocumentIndex
   * onset: onset = round(RealValue * 4 * divisions). Golden sample: 24.
   */
  divisions: number;
}

export function adaptOSMDGraphicSheet(
  osmd: unknown,
  options: CanvasAdapterOptions,
): GraphicSheetLike {
  const root = asRecord(osmd);
  const graphicSheet = asRecord(root?.GraphicSheet);
  const pages = asArray(graphicSheet?.MusicPages);
  const scale = finiteNumber(root?.zoom);
  const partIds = asArray(options?.partIds);
  const divisions = positiveInteger(options?.divisions);

  if (!pages || scale === null || !partIds || divisions === null) {
    return { items: [], measures: [] };
  }

  const unit = 10 * scale;
  const items: GraphicItemLike[] = [];
  const measures: GraphicMeasureLike[] = [];

  for (const pageValue of pages) {
    const page = asRecord(pageValue);
    const systems = asArray(page?.MusicSystems);
    if (!systems) continue;

    for (const systemValue of systems) {
      const system = asRecord(systemValue);
      const measureGroups = asArray(system?.graphicalMeasures);
      if (!measureGroups) continue;

      for (const groupValue of measureGroups) {
        // Each group is one measure number with one graphical measure per
        // staff. Accept a bare measure too, defensively.
        const groupMembers = asArray(groupValue);
        const groupMeasures = groupMembers ?? [groupValue];

        for (const measureValue of groupMeasures) {
          const measure = asRecord(measureValue);
          if (!measure) continue;
          const sourceMeasure = asRecord(measure?.parentSourceMeasure);
          // MeasureNumberXML is the MusicXML measure number ("31").
          // The plain measureNumber is the sequential 1-based index.
          const measureNumber = stringValue(
            sourceMeasure?.MeasureNumberXML,
          );
          const parentStaff = asRecord(measure?.parentStaff);
          const instrument = asRecord(parentStaff?.parentInstrument);
          const instrumentId = nonNegativeInteger(instrument?.id);
          const partId =
            instrumentId !== null &&
            instrumentId < partIds.length &&
            typeof partIds[instrumentId] === "string" &&
            (partIds[instrumentId] as string).length > 0
              ? (partIds[instrumentId] as string)
              : null;
          const measureRect = osmdRect(measure, unit);

          if (partId && measureNumber && measureRect) {
            measures.push({
              partId,
              measureNumber,
              rect: measureRect,
            });
          }

          if (!partId || !measureNumber) continue;

          const staffEntries = asArray(measure?.staffEntries);
          if (!staffEntries) continue;

          for (const staffEntryValue of staffEntries) {
            const staffEntry = asRecord(staffEntryValue);
            const graphicalVoiceEntries = asArray(
              staffEntry?.graphicalVoiceEntries,
            );
            if (!graphicalVoiceEntries) continue;

            for (const voiceEntryValue of graphicalVoiceEntries) {
              const voiceEntry = asRecord(voiceEntryValue);
              const notes = asArray(voiceEntry?.notes);
              if (!notes) continue;

              for (const graphicalNoteValue of notes) {
                const graphicalNote = asRecord(graphicalNoteValue);
                const sourceNote = asRecord(graphicalNote?.sourceNote);
                const sourceStaffEntry = asRecord(
                  sourceNote?.ParentStaffEntry,
                );
                const sourceStaff = asRecord(
                  sourceStaffEntry?.ParentStaff,
                );
                const sourceVoiceEntry = asRecord(
                  sourceNote?.ParentVoiceEntry,
                );
                const sourceVoice = asRecord(
                  sourceVoiceEntry?.ParentVoice,
                );
                const timestamp = asRecord(sourceStaffEntry?.Timestamp);
                // RealValue is a fraction of a whole note, not divisions.
                const realValue = finiteNumber(timestamp?.RealValue);
                const onset =
                  realValue === null
                    ? null
                    : Math.round(realValue * 4 * divisions);

                const staff = positiveInteger(sourceStaff?.Id);
                const voice = positiveInteger(sourceVoice?.VoiceId);
                const rect = osmdRect(graphicalNote, unit);

                if (
                  staff === null ||
                  voice === null ||
                  onset === null ||
                  onset < 0 ||
                  !rect
                ) {
                  continue;
                }

                items.push({
                  partId,
                  measureNumber,
                  staff,
                  voice,
                  onset,
                  rect: ensureMinimumSize(rect, MIN_ITEM_HIT_SIZE),
                });
              }
            }
          }
        }
      }
    }
  }

  return { items, measures };
}

export function buildHitTestIndex(
  graphicSheet: GraphicSheetLike,
  documentIndex: DocumentIndex,
): HitTestIndex {
  const locations = Array.from(documentIndex.itemsById.values());
  const locationsBySlot = new Map<string, DocumentItemLocation[]>();

  for (const location of locations) {
    const key = slotKey(location.idParts);
    const existing = locationsBySlot.get(key);

    if (existing) {
      existing.push(location);
    } else {
      locationsBySlot.set(key, [location]);
    }
  }

  for (const group of locationsBySlot.values()) {
    group.sort(
      (left, right) =>
        left.idParts.ordinal - right.idParts.ordinal,
    );
  }

  const claimed = new Set<string>();
  const provisional: Array<{
    location: DocumentItemLocation;
    rect: CanvasRect;
  }> = [];

  for (const graphicItem of graphicSheet.items) {
    const candidates = locationsBySlot.get(slotKey(graphicItem));
    if (!candidates) continue;

    let location: DocumentItemLocation | undefined;

    if (graphicItem.ordinal !== undefined) {
      location = candidates.find(
        (candidate) =>
          candidate.idParts.ordinal === graphicItem.ordinal &&
          !claimed.has(candidate.id),
      );
    } else {
      location = candidates.find(
        (candidate) => !claimed.has(candidate.id),
      );
    }

    if (!location) continue;

    claimed.add(location.id);
    provisional.push({
      location,
      rect: normalizeRect(graphicItem.rect),
    });
  }

  const chordGroups = new Map<string, DocumentItemLocation[]>();

  for (const entry of provisional) {
    if (entry.location.item.rest) continue;

    const key = slotKey(entry.location.idParts);
    const group = chordGroups.get(key);

    if (group) {
      group.push(entry.location);
    } else {
      chordGroups.set(key, [entry.location]);
    }
  }

  const items: HitTestItem[] = provisional.map((entry) => {
    const location = entry.location;
    const group = chordGroups.get(slotKey(location.idParts)) ?? [];
    const chordIds = group
      .slice()
      .sort(
        (left, right) =>
          left.idParts.ordinal - right.idParts.ordinal,
      )
      .map((member) => member.id);
    const isChord =
      !location.item.rest &&
      (location.item.chord === true || chordIds.length > 1);

    return {
      id: location.id,
      ...location.idParts,
      rect: entry.rect,
      kind: location.item.rest
        ? "rest"
        : isChord
          ? "chord"
          : "note",
      chordIds: isChord ? chordIds : [location.id],
    };
  });

  items.sort(compareItems);

  const itemById = new Map<string, HitTestItem>(
    items.map((item) => [item.id, item]),
  );

  const measures = graphicSheet.measures
    .map((measure): HitTestMeasure | null => {
      const members = items.filter(
        (item) =>
          item.partId === measure.partId &&
          item.measureNumber === measure.measureNumber,
      );
      const first = members[0];

      return {
        partId: measure.partId,
        measureNumber: measure.measureNumber,
        rect: normalizeRect(measure.rect),
        staff: measure.staff ?? first?.staff ?? 1,
        voice: measure.voice ?? first?.voice ?? 1,
      };
    })
    .filter((measure): measure is HitTestMeasure => measure !== null);

  return {
    items,
    measures,
    itemById,
    documentOrder: items.map((item) => item.id),
  };
}

export function hitTest(
  index: HitTestIndex,
  point: CanvasPoint,
): HitResult | null {
  const item = smallestContainingRect(index.items, point);

  if (item) {
    return {
      type: "item",
      itemId: item.id,
      partId: item.partId,
      measureNumber: item.measureNumber,
      staff: item.staff,
      voice: item.voice,
    };
  }

  const measure = smallestContainingRect(index.measures, point);

  if (!measure) return null;

  return {
    type: "measure",
    partId: measure.partId,
    measureNumber: measure.measureNumber,
    staff: measure.staff,
    voice: measure.voice,
  };
}

export function itemIdAtPoint(
  index: HitTestIndex,
  point: CanvasPoint,
): string | null {
  const hit = hitTest(index, point);
  return hit?.type === "item" ? hit.itemId ?? null : null;
}

export function selectionForClick(
  index: HitTestIndex,
  point: CanvasPoint,
  current: Selection | null,
  shiftKey = false,
  clickCount = 1,
): Selection | null {
  const hit = hitTest(index, point);

  if (!hit) return null;

  if (clickCount >= 2 || hit.type === "measure") {
    return measureSelection(hit.partId, hit.measureNumber);
  }

  const item = hit.itemId
    ? index.itemById.get(hit.itemId)
    : undefined;

  if (!item) return null;

  if (shiftKey) {
    const anchor = selectionAnchor(index, current);
    if (anchor) {
      const range = rangeBetweenItems(index, anchor, item);
      if (range) return range;
    }
  }

  return selectionForItem(item);
}

export function selectionForMeasureDrag(
  index: HitTestIndex,
  start: CanvasPoint,
  end: CanvasPoint,
): Selection | null {
  const startMeasure = measureAtPoint(index, start);
  const endMeasure = measureAtPoint(index, end);

  if (
    !startMeasure ||
    !endMeasure ||
    startMeasure.partId !== endMeasure.partId
  ) {
    return null;
  }

  const partMeasures = index.measures.filter(
    (measure) => measure.partId === startMeasure.partId,
  );
  const startPosition = partMeasures.indexOf(startMeasure);
  const endPosition = partMeasures.indexOf(endMeasure);

  if (startPosition < 0 || endPosition < 0) return null;

  const first =
    startPosition <= endPosition ? startMeasure : endMeasure;
  const last =
    startPosition <= endPosition ? endMeasure : startMeasure;

  return {
    type: "range",
    partId: startMeasure.partId,
    startMeasureNumber: first.measureNumber,
    endMeasureNumber: last.measureNumber,
    staff: startMeasure.staff,
    voice: startMeasure.voice,
  };
}

export function navigateSelection(
  index: HitTestIndex,
  selection: Selection | null,
  key:
    | "ArrowLeft"
    | "ArrowRight"
    | "ArrowUp"
    | "ArrowDown"
    | "Home"
    | "End"
    | "Escape",
): Selection | null {
  if (key === "Escape") return null;
  if (index.items.length === 0) return null;

  const current = selectionAnchor(index, selection);

  if (!current) {
    return selectionForItem(
      key === "ArrowLeft" || key === "End"
        ? index.items[index.items.length - 1]
        : index.items[0],
    );
  }

  if (key === "ArrowLeft" || key === "ArrowRight") {
    const delta = key === "ArrowLeft" ? -1 : 1;
    let nextPosition = clamp(
      index.documentOrder.indexOf(current.id) + delta,
      0,
      index.documentOrder.length - 1,
    );
    let next = index.itemById.get(index.documentOrder[nextPosition]);

    // Every member of a chord group maps to the same chord selection,
    // so one step at a time never leaves the group: the anchor stays
    // the group head and the next step lands on a member again. Keep
    // walking until the selection actually changes (or the end).
    while (next && sameSelection(selectionForItem(next), selection)) {
      if (
        nextPosition === 0 ||
        nextPosition === index.documentOrder.length - 1
      ) {
        break;
      }
      nextPosition = clamp(
        nextPosition + delta,
        0,
        index.documentOrder.length - 1,
      );
      next = index.itemById.get(index.documentOrder[nextPosition]);
    }

    return next ? selectionForItem(next) : selection;
  }

  if (key === "Home" || key === "End") {
    const measureItems = index.items.filter(
      (item) =>
        item.partId === current.partId &&
        item.measureNumber === current.measureNumber,
    );
    const next =
      key === "Home"
        ? measureItems[0]
        : measureItems[measureItems.length - 1];
    return next ? selectionForItem(next) : selection;
  }

  const sameOnset = index.items.filter(
    (item) =>
      item.partId === current.partId &&
      item.measureNumber === current.measureNumber &&
      item.onset === current.onset &&
      item.id !== current.id,
  );

  const currentLane = laneKey(current);
  const lanes = Array.from(
    new Map(
      [current, ...sameOnset].map((item) => [
        laneKey(item),
        { staff: item.staff, voice: item.voice },
      ]),
    ).values(),
  ).sort(
    (left, right) =>
      left.staff - right.staff || left.voice - right.voice,
  );

  const lanePosition = lanes.findIndex(
    (lane) =>
      `${lane.staff}:${lane.voice}` === currentLane,
  );
  const delta = key === "ArrowUp" ? -1 : 1;
  const targetLane = lanes[lanePosition + delta];

  if (!targetLane) return selection;

  const candidates = sameOnset
    .filter(
      (item) =>
        item.staff === targetLane.staff &&
        item.voice === targetLane.voice,
    )
    .sort(
      (left, right) =>
        Math.abs(left.ordinal - current.ordinal) -
          Math.abs(right.ordinal - current.ordinal) ||
        left.ordinal - right.ordinal,
    );

  return candidates[0]
    ? selectionForItem(candidates[0])
    : selection;
}

export function rectsForSelection(
  index: HitTestIndex,
  selection: Selection | null,
): readonly CanvasRect[] {
  if (!selection) return [];

  switch (selection.type) {
    case "note":
    case "rest": {
      const item = index.itemById.get(selection.target);
      return item ? [item.rect] : [];
    }

    case "chord": {
      const item = index.itemById.get(selection.target);
      if (!item) return [];

      return item.chordIds
        .map((id) => index.itemById.get(id)?.rect)
        .filter((rect): rect is CanvasRect => rect !== undefined);
    }

    case "measure":
      return index.measures
        .filter(
          (measure) =>
            measure.partId === selection.partId &&
            measure.measureNumber === selection.measureNumber,
        )
        .map((measure) => measure.rect);

    case "range": {
      const measureNumbers = measureRange(
        index,
        selection.partId,
        selection.startMeasureNumber,
        selection.endMeasureNumber,
      );

      return index.items
        .filter(
          (item) =>
            item.partId === selection.partId &&
            item.staff === selection.staff &&
            item.voice === selection.voice &&
            measureNumbers.has(item.measureNumber),
        )
        .map((item) => item.rect);
    }

    case "part":
      return index.measures
        .filter((measure) => measure.partId === selection.partId)
        .map((measure) => measure.rect);
  }
}

export function createSelectionOverlay(
  container: HTMLElement,
  index: HitTestIndex,
): OverlayHandle {
  const ownerDocument = container.ownerDocument;
  const overlay = ownerDocument.createElement("div");
  const previousPosition = container.style.position;
  const computedPosition =
    ownerDocument.defaultView?.getComputedStyle(container).position;

  if (!computedPosition || computedPosition === "static") {
    container.style.position = "relative";
  }

  overlay.dataset.canvasSelectionOverlay = "true";
  overlay.setAttribute("aria-hidden", "true");
  Object.assign(overlay.style, {
    position: "absolute",
    inset: "0",
    pointerEvents: "none",
    zIndex: "10",
  });

  container.appendChild(overlay);

  return {
    rebuild(selection: Selection | null): void {
      overlay.replaceChildren();
      const containerRect = container.getBoundingClientRect();

      for (const rect of rectsForSelection(index, selection)) {
        const highlight = ownerDocument.createElement("div");
        highlight.dataset.canvasSelectionHighlight = "true";
        Object.assign(highlight.style, {
          position: "absolute",
          left: `${rect.left - containerRect.left + container.scrollLeft}px`,
          top: `${rect.top - containerRect.top + container.scrollTop}px`,
          width: `${Math.max(1, rect.right - rect.left)}px`,
          height: `${Math.max(1, rect.bottom - rect.top)}px`,
          boxSizing: "border-box",
          border: "2px solid rgba(40, 105, 220, 0.95)",
          background: "rgba(70, 135, 255, 0.2)",
          borderRadius: "3px",
        });
        overlay.appendChild(highlight);
      }
    },

    destroy(): void {
      overlay.remove();
      container.style.position = previousPosition;
    },
  };
}

function selectionForItem(item: HitTestItem): Selection {
  if (item.kind === "rest") {
    return { type: "rest", target: item.id };
  }

  if (item.kind === "chord") {
    return {
      type: "chord",
      target: item.chordIds[0] ?? item.id,
    };
  }

  return { type: "note", target: item.id };
}

function sameSelection(
  left: Selection | null,
  right: Selection | null,
): boolean {
  if (left === right) return true;
  if (!left || !right || left.type !== right.type) return false;

  if (
    left.type === "note" ||
    left.type === "chord" ||
    left.type === "rest"
  ) {
    return (
      left.target ===
      (right as { target: string }).target
    );
  }

  if (left.type === "measure") {
    return (
      left.partId === (right as { partId: string }).partId &&
      left.measureNumber ===
        (right as { measureNumber: string }).measureNumber
    );
  }

  if (left.type === "range") {
    const other = right as {
      partId: string;
      startMeasureNumber: string;
      endMeasureNumber: string;
      staff: number;
      voice: number;
    };
    return (
      left.partId === other.partId &&
      left.startMeasureNumber === other.startMeasureNumber &&
      left.endMeasureNumber === other.endMeasureNumber &&
      left.staff === other.staff &&
      left.voice === other.voice
    );
  }

  return false;
}

function measureSelection(
  partId: string,
  measureNumber: string,
): Selection {
  return {
    type: "measure",
    partId,
    measureNumber,
  };
}

function selectionAnchor(
  index: HitTestIndex,
  selection: Selection | null,
): HitTestItem | null {
  if (!selection) return null;

  if (
    selection.type === "note" ||
    selection.type === "chord" ||
    selection.type === "rest"
  ) {
    return index.itemById.get(selection.target) ?? null;
  }

  if (selection.type === "measure") {
    return (
      index.items.find(
        (item) =>
          item.partId === selection.partId &&
          item.measureNumber === selection.measureNumber,
      ) ?? null
    );
  }

  if (selection.type === "range") {
    return (
      index.items.find(
        (item) =>
          item.partId === selection.partId &&
          item.measureNumber === selection.startMeasureNumber &&
          item.staff === selection.staff &&
          item.voice === selection.voice,
      ) ?? null
    );
  }

  return (
    index.items.find((item) => item.partId === selection.partId) ??
    null
  );
}

function rangeBetweenItems(
  index: HitTestIndex,
  anchor: HitTestItem,
  target: HitTestItem,
): Selection | null {
  if (
    anchor.partId !== target.partId ||
    anchor.staff !== target.staff ||
    anchor.voice !== target.voice
  ) {
    return null;
  }

  const measures = index.measures.filter(
    (measure) => measure.partId === anchor.partId,
  );
  const anchorPosition = measures.findIndex(
    (measure) => measure.measureNumber === anchor.measureNumber,
  );
  const targetPosition = measures.findIndex(
    (measure) => measure.measureNumber === target.measureNumber,
  );

  if (anchorPosition < 0 || targetPosition < 0) return null;

  return {
    type: "range",
    partId: anchor.partId,
    startMeasureNumber:
      anchorPosition <= targetPosition
        ? anchor.measureNumber
        : target.measureNumber,
    endMeasureNumber:
      anchorPosition <= targetPosition
        ? target.measureNumber
        : anchor.measureNumber,
    staff: anchor.staff,
    voice: anchor.voice,
  };
}

function measureAtPoint(
  index: HitTestIndex,
  point: CanvasPoint,
): HitTestMeasure | null {
  const direct = smallestContainingRect(index.measures, point);
  if (direct) return direct;

  const item = smallestContainingRect(index.items, point);
  if (!item) return null;

  return (
    index.measures.find(
      (measure) =>
        measure.partId === item.partId &&
        measure.measureNumber === item.measureNumber,
    ) ?? null
  );
}

function measureRange(
  index: HitTestIndex,
  partId: string,
  start: string,
  end: string,
): ReadonlySet<string> {
  const numbers = Array.from(
    new Set(
      index.measures
        .filter((measure) => measure.partId === partId)
        .map((measure) => measure.measureNumber),
    ),
  );
  const startPosition = numbers.indexOf(start);
  const endPosition = numbers.indexOf(end);

  if (startPosition < 0 || endPosition < 0) {
    return new Set<string>();
  }

  const low = Math.min(startPosition, endPosition);
  const high = Math.max(startPosition, endPosition);
  return new Set(numbers.slice(low, high + 1));
}

function smallestContainingRect<T extends { rect: CanvasRect }>(
  entries: readonly T[],
  point: CanvasPoint,
): T | null {
  let best: T | null = null;
  let bestArea = Number.POSITIVE_INFINITY;

  for (const entry of entries) {
    if (!contains(entry.rect, point)) continue;

    const area =
      (entry.rect.right - entry.rect.left) *
      (entry.rect.bottom - entry.rect.top);

    if (area < bestArea) {
      best = entry;
      bestArea = area;
    }
  }

  return best;
}

function contains(rect: CanvasRect, point: CanvasPoint): boolean {
  return (
    point.x >= rect.left &&
    point.x <= rect.right &&
    point.y >= rect.top &&
    point.y <= rect.bottom
  );
}

function compareItems(
  left: HitTestItem,
  right: HitTestItem,
): number {
  return (
    compareText(left.partId, right.partId) ||
    compareMeasureOrder(left, right) ||
    left.staff - right.staff ||
    left.voice - right.voice ||
    left.onset - right.onset ||
    left.ordinal - right.ordinal
  );
}

function compareMeasureOrder(
  left: HitTestItem,
  right: HitTestItem,
): number {
  const leftNumber = Number(left.measureNumber);
  const rightNumber = Number(right.measureNumber);

  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
    return leftNumber - rightNumber;
  }

  return compareText(left.measureNumber, right.measureNumber);
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function slotKey(
  value: Pick<
    ItemKeyParts,
    "partId" | "measureNumber" | "staff" | "voice" | "onset"
  >,
): string {
  return JSON.stringify([
    value.partId,
    value.measureNumber,
    value.staff,
    value.voice,
    value.onset,
  ]);
}

function laneKey(
  value: Pick<ItemKeyParts, "staff" | "voice">,
): string {
  return `${value.staff}:${value.voice}`;
}

function osmdRect(
  value: RecordValue | null,
  unit: number,
): CanvasRect | null {
  if (value === null) return null;
  const positionAndShape = asRecord(value.PositionAndShape);
  const position = asRecord(positionAndShape?.AbsolutePosition);
  const x = finiteNumber(position?.x);
  const y = finiteNumber(position?.y);
  const left = finiteNumber(positionAndShape?.BorderLeft);
  const right = finiteNumber(positionAndShape?.BorderRight);
  const top = finiteNumber(positionAndShape?.BorderTop);
  const bottom = finiteNumber(positionAndShape?.BorderBottom);

  if (
    x === null ||
    y === null ||
    left === null ||
    right === null ||
    top === null ||
    bottom === null
  ) {
    return null;
  }

  return normalizeRect({
    left: (x + left) * unit,
    right: (x + right) * unit,
    top: (y + top) * unit,
    bottom: (y + bottom) * unit,
  });
}

function normalizeRect(rect: CanvasRect): CanvasRect {
  return {
    left: Math.min(rect.left, rect.right),
    top: Math.min(rect.top, rect.bottom),
    right: Math.max(rect.left, rect.right),
    bottom: Math.max(rect.top, rect.bottom),
  };
}

function ensureMinimumSize(
  rect: CanvasRect,
  minimum: number,
): CanvasRect {
  const normalized = normalizeRect(rect);
  const width = normalized.right - normalized.left;
  const height = normalized.bottom - normalized.top;
  const horizontal = Math.max(0, minimum - width) / 2;
  const vertical = Math.max(0, minimum - height) / 2;

  return {
    left: normalized.left - horizontal,
    right: normalized.right + horizontal,
    top: normalized.top - vertical,
    bottom: normalized.bottom + vertical,
  };
}

function asRecord(value: unknown): RecordValue | null {
  return typeof value === "object" && value !== null
    ? value as RecordValue
    : null;
}

function asArray(value: unknown): readonly unknown[] | null {
  return Array.isArray(value) ? value : null;
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0
    ? value
    : null;
}

function stringValue(value: unknown): string | null {
  if (typeof value === "string" && value.length > 0) return value;
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : null;
}

function positiveInteger(value: unknown): number | null {
  const number = finiteNumber(value);
  return number !== null &&
    Number.isInteger(number) &&
    number > 0
    ? number
    : null;
}

function nonNegativeInteger(value: unknown): number | null {
  const number = finiteNumber(value);
  return number !== null &&
    Number.isInteger(number) &&
    number >= 0
    ? number
    : null;
}

function clamp(
  value: number,
  minimum: number,
  maximum: number,
): number {
  return Math.max(minimum, Math.min(maximum, value));
}
