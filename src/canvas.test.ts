import test from "node:test";
import assert from "node:assert/strict";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { parseMusicXML } from "./musicxml.ts";
import { buildDocumentIndex } from "./document.ts";
import type { DocumentIndex } from "./document.ts";
import {
  buildHitTestIndex,
  hitTest,
  itemIdAtPoint,
  navigateSelection,
  rectsForSelection,
  selectionForClick,
  selectionForMeasureDrag,
  type CanvasRect,
  type GraphicSheetLike,
  type HitTestIndex,
} from "./canvas.ts";

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
});

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Test</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <staves>2</staves>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <voice>1</voice><staff>1</staff>
      </note>
      <note>
        <chord/>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>4</duration>
        <voice>1</voice><staff>1</staff>
      </note>
      <note>
        <rest/>
        <duration>4</duration>
        <voice>1</voice><staff>1</staff>
      </note>
      <backup><duration>8</duration></backup>
      <note>
        <pitch><step>G</step><octave>3</octave></pitch>
        <duration>4</duration>
        <voice>2</voice><staff>2</staff>
      </note>
    </measure>
    <measure number="2">
      <note>
        <pitch><step>D</step><octave>4</octave></pitch>
        <duration>4</duration>
        <voice>1</voice><staff>1</staff>
      </note>
      <note>
        <rest/>
        <duration>4</duration>
        <voice>1</voice><staff>1</staff>
      </note>
      <backup><duration>8</duration></backup>
      <note>
        <pitch><step>A</step><octave>3</octave></pitch>
        <duration>4</duration>
        <voice>2</voice><staff>2</staff>
      </note>
    </measure>
  </part>
</score-partwise>`;

const rect = (
  left: number,
  top: number,
  right = left + 8,
  bottom = top + 8,
): CanvasRect => ({ left, top, right, bottom });

function documentIndex(): DocumentIndex {
  return buildDocumentIndex(parseMusicXML(XML));
}

function fixture(): {
  document: DocumentIndex;
  graphics: GraphicSheetLike;
  index: HitTestIndex;
} {
  const document = documentIndex();
  const items = Array.from(document.itemsById.values()).map(
    (location) => {
      const { measureNumber, staff, voice, onset, ordinal } =
        location.idParts;
      const measureOffset =
        measureNumber === "1" ? 0 : 100;
      const laneOffset = staff === 1 ? 0 : 30;

      return {
        partId: location.idParts.partId,
        measureNumber,
        staff,
        voice,
        onset,
        ordinal,
        rect: rect(
          10 + measureOffset + onset * 3,
          10 + laneOffset + ordinal * 10,
        ),
      };
    },
  );

  const graphics: GraphicSheetLike = {
    items,
    measures: [
      {
        partId: "P1",
        measureNumber: "1",
        staff: 1,
        voice: 1,
        rect: rect(0, 0, 90, 70),
      },
      {
        partId: "P1",
        measureNumber: "2",
        staff: 1,
        voice: 1,
        rect: rect(100, 0, 190, 70),
      },
    ],
  };

  return {
    document,
    graphics,
    index: buildHitTestIndex(graphics, document),
  };
}

function item(
  index: HitTestIndex,
  predicate: (candidate: HitTestIndex["items"][number]) => boolean,
) {
  const found = index.items.find(predicate);
  assert.ok(found);
  return found;
}

function center(value: CanvasRect) {
  return {
    x: (value.left + value.right) / 2,
    y: (value.top + value.bottom) / 2,
  };
}

test("buildHitTestIndex maps every fixture graphic item", () => {
  const { document, index } = fixture();
  assert.equal(index.items.length, document.itemsById.size);
  assert.equal(index.itemById.size, document.itemsById.size);
  assert.deepEqual(
    index.documentOrder,
    index.items.map((candidate) => candidate.id),
  );
});

test("buildHitTestIndex groups chord members", () => {
  const { index } = fixture();
  const chordMembers = index.items.filter(
    (candidate) =>
      candidate.measureNumber === "1" &&
      candidate.staff === 1 &&
      candidate.voice === 1 &&
      candidate.onset === 0,
  );

  assert.equal(chordMembers.length, 2);
  assert.ok(
    chordMembers.every(
      (candidate) =>
        candidate.kind === "chord" &&
        candidate.chordIds.length === 2,
    ),
  );
});

test("hitTest returns an item inside its rectangle", () => {
  const { index } = fixture();
  const target = index.items[0];
  const result = hitTest(index, center(target.rect));

  assert.equal(result?.type, "item");
  assert.equal(result?.itemId, target.id);
});

test("itemIdAtPoint returns null outside the score", () => {
  const { index } = fixture();
  assert.equal(itemIdAtPoint(index, { x: -20, y: -20 }), null);
});

test("hitTest prefers the smallest overlapping item rectangle", () => {
  const { document } = fixture();
  const locations = Array.from(document.itemsById.values());
  assert.ok(locations.length >= 2);

  const first = locations[0];
  const second = locations[1];
  const graphics: GraphicSheetLike = {
    items: [
      {
        ...first.idParts,
        rect: rect(0, 0, 30, 30),
      },
      {
        ...second.idParts,
        rect: rect(10, 10, 20, 20),
      },
    ],
    measures: [
      {
        partId: "P1",
        measureNumber: "1",
        rect: rect(0, 0, 50, 50),
      },
    ],
  };
  const index = buildHitTestIndex(graphics, document);

  assert.equal(
    itemIdAtPoint(index, { x: 15, y: 15 }),
    second.id,
  );
});

test("selectionForClick selects a single note", () => {
  const { index } = fixture();
  const note = item(
    index,
    (candidate) =>
      candidate.kind === "note" &&
      candidate.measureNumber === "2" &&
      candidate.staff === 1,
  );

  assert.deepEqual(
    selectionForClick(index, center(note.rect), null),
    { type: "note", target: note.id },
  );
});

test("selectionForClick on either chord member selects the chord", () => {
  const { index } = fixture();
  const chord = item(
    index,
    (candidate) => candidate.kind === "chord",
  );

  assert.deepEqual(
    selectionForClick(index, center(chord.rect), null),
    {
      type: "chord",
      target: chord.chordIds[0],
    },
  );
});

test("selectionForClick selects a rest", () => {
  const { index } = fixture();
  const rest = item(
    index,
    (candidate) =>
      candidate.kind === "rest" &&
      candidate.measureNumber === "1",
  );

  assert.deepEqual(
    selectionForClick(index, center(rest.rect), null),
    { type: "rest", target: rest.id },
  );
});

test("selectionForClick clears selection outside indexed areas", () => {
  const { index } = fixture();
  const previous = {
    type: "measure" as const,
    partId: "P1",
    measureNumber: "1",
  };

  assert.equal(
    selectionForClick(
      index,
      { x: 500, y: 500 },
      previous,
    ),
    null,
  );
});

test("double-click selects the containing measure", () => {
  const { index } = fixture();
  const note = item(
    index,
    (candidate) => candidate.measureNumber === "2",
  );

  assert.deepEqual(
    selectionForClick(
      index,
      center(note.rect),
      null,
      false,
      2,
    ),
    {
      type: "measure",
      partId: "P1",
      measureNumber: "2",
    },
  );
});

test("shift-click creates a complete-measure range", () => {
  const { index } = fixture();
  const first = item(
    index,
    (candidate) =>
      candidate.measureNumber === "1" &&
      candidate.staff === 1 &&
      candidate.voice === 1,
  );
  const second = item(
    index,
    (candidate) =>
      candidate.measureNumber === "2" &&
      candidate.staff === 1 &&
      candidate.voice === 1,
  );

  const anchor = selectionForClick(
    index,
    center(first.rect),
    null,
  );
  const range = selectionForClick(
    index,
    center(second.rect),
    anchor,
    true,
  );

  assert.deepEqual(range, {
    type: "range",
    partId: "P1",
    startMeasureNumber: "1",
    endMeasureNumber: "2",
    staff: 1,
    voice: 1,
  });
});

test("selectionForMeasureDrag supports a same-measure drag", () => {
  const { index } = fixture();

  assert.deepEqual(
    selectionForMeasureDrag(
      index,
      { x: 5, y: 60 },
      { x: 80, y: 60 },
    ),
    {
      type: "range",
      partId: "P1",
      startMeasureNumber: "1",
      endMeasureNumber: "1",
      staff: 1,
      voice: 1,
    },
  );
});

test("selectionForMeasureDrag spans multiple measures", () => {
  const { index } = fixture();

  assert.deepEqual(
    selectionForMeasureDrag(
      index,
      { x: 20, y: 50 },
      { x: 180, y: 50 },
    ),
    {
      type: "range",
      partId: "P1",
      startMeasureNumber: "1",
      endMeasureNumber: "2",
      staff: 1,
      voice: 1,
    },
  );
});

test("ArrowRight and ArrowLeft follow document order", () => {
  const { index } = fixture();
  const first = index.items[0];
  const second = index.items[1];

  const movedRight = navigateSelection(
    index,
    { type: "note", target: first.id },
    "ArrowRight",
  );
  assert.equal(
    movedRight &&
      "target" in movedRight
      ? movedRight.target
      : null,
    second.kind === "chord"
      ? second.chordIds[0]
      : second.id,
  );

  const movedLeft = navigateSelection(
    index,
    movedRight,
    "ArrowLeft",
  );
  assert.equal(
    movedLeft &&
      "target" in movedLeft
      ? movedLeft.target
      : null,
    first.kind === "chord"
      ? first.chordIds[0]
      : first.id,
  );
});

test("ArrowRight steps past a chord group to the next event", () => {
  const { index } = fixture();
  const chord = item(
    index,
    (candidate) =>
      candidate.measureNumber === "1" &&
      candidate.staff === 1 &&
      candidate.voice === 1 &&
      candidate.onset === 0,
  );
  const rest = item(
    index,
    (candidate) =>
      candidate.kind === "rest" && candidate.measureNumber === "1",
  );

  // Every member of the group maps to the same chord selection, so a
  // single step must not stop on a member again.
  const movedRight = navigateSelection(
    index,
    { type: "chord", target: chord.chordIds[0] },
    "ArrowRight",
  );
  assert.deepEqual(movedRight, { type: "rest", target: rest.id });
});

test("ArrowLeft steps back from a rest onto a chord group", () => {
  const { index } = fixture();
  const chord = item(
    index,
    (candidate) =>
      candidate.measureNumber === "1" &&
      candidate.staff === 1 &&
      candidate.voice === 1 &&
      candidate.onset === 0,
  );
  const rest = item(
    index,
    (candidate) =>
      candidate.kind === "rest" && candidate.measureNumber === "1",
  );

  const movedLeft = navigateSelection(
    index,
    { type: "rest", target: rest.id },
    "ArrowLeft",
  );
  assert.deepEqual(movedLeft, {
    type: "chord",
    target: chord.chordIds[0],
  });
});

test("ArrowDown moves to the next lane at the same onset", () => {
  const { index } = fixture();
  const upper = item(
    index,
    (candidate) =>
      candidate.measureNumber === "1" &&
      candidate.staff === 1 &&
      candidate.onset === 0,
  );
  const lower = item(
    index,
    (candidate) =>
      candidate.measureNumber === "1" &&
      candidate.staff === 2 &&
      candidate.onset === 0,
  );

  const result = navigateSelection(
    index,
    {
      type: upper.kind === "chord" ? "chord" : "note",
      target:
        upper.kind === "chord"
          ? upper.chordIds[0]
          : upper.id,
    },
    "ArrowDown",
  );

  assert.deepEqual(result, {
    type: "note",
    target: lower.id,
  });
});

test("Home and End select measure boundary items", () => {
  const { index } = fixture();
  const measureItems = index.items.filter(
    (candidate) => candidate.measureNumber === "2",
  );
  const middle = measureItems[
    Math.floor(measureItems.length / 2)
  ];
  const current = {
    type: middle.kind === "rest"
      ? "rest" as const
      : "note" as const,
    target: middle.id,
  };

  const home = navigateSelection(index, current, "Home");
  const end = navigateSelection(index, current, "End");

  assert.equal(
    home && "target" in home ? home.target : null,
    measureItems[0].kind === "chord"
      ? measureItems[0].chordIds[0]
      : measureItems[0].id,
  );
  assert.equal(
    end && "target" in end ? end.target : null,
    measureItems[measureItems.length - 1].kind === "chord"
      ? measureItems[measureItems.length - 1].chordIds[0]
      : measureItems[measureItems.length - 1].id,
  );
});

test("Escape clears the selection", () => {
  const { index } = fixture();

  assert.equal(
    navigateSelection(
      index,
      { type: "note", target: index.items[0].id },
      "Escape",
    ),
    null,
  );
});

test("rectsForSelection returns all chord member rectangles", () => {
  const { index } = fixture();
  const chord = item(
    index,
    (candidate) => candidate.kind === "chord",
  );
  const rectangles = rectsForSelection(index, {
    type: "chord",
    target: chord.chordIds[0],
  });

  assert.equal(rectangles.length, 2);
});

test("rectsForSelection filters a range by staff and voice", () => {
  const { index } = fixture();
  const rectangles = rectsForSelection(index, {
    type: "range",
    partId: "P1",
    startMeasureNumber: "1",
    endMeasureNumber: "2",
    staff: 2,
    voice: 2,
  });
  const expected = index.items.filter(
    (candidate) =>
      candidate.staff === 2 &&
      candidate.voice === 2,
  );

  assert.deepEqual(
    rectangles,
    expected.map((candidate) => candidate.rect),
  );
});
