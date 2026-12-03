// Minimal MusicXML <-> internal model. No external MusicXML library.

export type StartStop = "start" | "stop";

export interface Tie {
  type: StartStop;
  number?: number;
}

export interface Slur {
  type: StartStop;
  number?: number;
}

export interface Beam {
  number: number;
  value: string;
  hook?: string;
}

export interface Note {
  kind: "note";
  rest: boolean;
  step?: string;
  alter?: number;
  octave?: number;
  duration?: number; // absent for grace notes
  type: string;
  voice: number;
  staff: number;
  chord: boolean;
  grace: boolean;
  dots?: number; // number of augmentation dots
  beam?: string; // beam 1 value: begin | continue | end
  slur?: string; // first slur type: start | stop
  ties?: Tie[];
  slurs?: Slur[];
  beams?: Beam[];
  /**
   * Serialized source <note>.
   * Unknown children such as accidental, lyric, articulations, dynamics, stem,
   * notehead, and time-modification remain in this XML.
   */
  rawXml?: string;
}

export interface Backup {
  kind: "backup";
  duration: number;
}

/** Elements the model does not interpret (attributes, direction, ...) are kept verbatim. */
export interface Raw {
  kind: "raw";
  xml: string;
}

export type Item = Note | Backup | Raw;

export interface Measure {
  number: string;
  items: Item[];
  /** <measure implicit="yes"> — short measure (pickup / split half); validation skips strict voice-duration checks. */
  implicit?: boolean;
}

export interface Part {
  id: string;
  name: string;
  measures: Measure[];
}

export interface Score {
  title: string;
  movementTitle: string;
  composer: string;
  parts: Part[];
}

const text = (el: Element | null | undefined): string =>
  el?.textContent?.trim() ?? "";

const child = (el: Element | null | undefined, name: string): Element | null =>
  el
    ? (Array.from(el.children).find(
        (candidate) => candidate.tagName === name,
      ) ?? null)
    : null;

const childWithAttribute = (
  el: Element | null | undefined,
  name: string,
  attrName: string,
  attrValue: string,
): Element | null =>
  el
    ? (Array.from(el.children).find(
        (candidate) =>
          candidate.tagName === name &&
          candidate.getAttribute(attrName) === attrValue,
      ) ?? null)
    : null;

const children = (el: Element, name: string): Element[] =>
  Array.from(el.children).filter((candidate) => candidate.tagName === name);

const optionalNumber = (
  value: string | null | undefined,
): number | undefined => {
  if (value === null || value === undefined || value.trim() === "") {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const startStop = (value: string | null): StartStop | undefined =>
  value === "start" || value === "stop" ? value : undefined;

const arrayEqual = <T>(
  left: readonly T[] | undefined,
  right: readonly T[] | undefined,
  equal: (a: T, b: T) => boolean,
): boolean => {
  const a = left ?? [];
  const b = right ?? [];

  return (
    a.length === b.length &&
    a.every((value, index) => equal(value, b[index]))
  );
};

export function parseMusicXML(xml: string): Score {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const parseErrors = doc.getElementsByTagName("parsererror");

  if (parseErrors.length > 0) {
    throw new Error("MusicXML parse error: " + text(parseErrors[0]));
  }

  const root = doc.documentElement;

  if (root.tagName !== "score-partwise") {
    throw new Error("score-partwise only");
  }

  const names = new Map<string, string>();

  const partList = child(root, "part-list");

  if (partList) {
    for (const scorePart of Array.from(partList.children)) {
      if (scorePart.tagName !== "score-part") continue;
      names.set(
        scorePart.getAttribute("id") ?? "",
        text(child(scorePart, "part-name")),
      );
    }
  }

  const serializer = new XMLSerializer();

  const parts: Part[] = Array.from(root.children)
    .filter((candidate) => candidate.tagName === "part")
    .map((partElement) => {
      const id = partElement.getAttribute("id") ?? "";

      const measures: Measure[] = Array.from(partElement.children)
        .filter((candidate) => candidate.tagName === "measure")
        .map((measureElement) => ({
          number: measureElement.getAttribute("number") ?? "",
          ...(measureElement.getAttribute("implicit") === "yes"
            ? { implicit: true as const }
            : {}),
          items: Array.from(measureElement.children).map((element): Item => {
            if (element.tagName === "note") {
              return parseNote(element, serializer.serializeToString(element));
            }

            if (element.tagName === "backup") {
              return {
                kind: "backup",
                duration: Number(text(child(element, "duration"))),
              };
            }

            return {
              kind: "raw",
              xml: serializer.serializeToString(element),
            };
          }),
        }));

      return {
        id,
        name: names.get(id) ?? "",
        measures,
      };
    });

  return {
    title: text(child(child(root, "work"), "work-title")),
    movementTitle: text(child(root, "movement-title")),
    composer: text(
      childWithAttribute(
        child(root, "identification"),
        "creator",
        "type",
        "composer",
      ),
    ),
    parts,
  };
}

function parseNote(element: Element, rawXml?: string): Note {
  const pitch = child(element, "pitch");
  const duration = child(element, "duration");
  const alter = pitch ? child(pitch, "alter") : null;

  const notationElement = child(element, "notations");

  const tiedElements = notationElement
    ? children(notationElement, "tied")
    : [];

  const soundTieElements = children(element, "tie");

  const sourceTieElements =
    tiedElements.length > 0 ? tiedElements : soundTieElements;

  const ties: Tie[] = sourceTieElements.flatMap((tieElement) => {
    const type = startStop(tieElement.getAttribute("type"));

    if (!type) {
      return [];
    }

    return [
      {
        type,
        number: optionalNumber(tieElement.getAttribute("number")),
      },
    ];
  });

  const slurs: Slur[] = (
    notationElement ? children(notationElement, "slur") : []
  ).flatMap((slurElement) => {
    const type = startStop(slurElement.getAttribute("type"));

    if (!type) {
      return [];
    }

    return [
      {
        type,
        number: optionalNumber(slurElement.getAttribute("number")),
      },
    ];
  });

  const beams: Beam[] = children(element, "beam").map(
    (beamElement, index) => ({
      number:
        optionalNumber(beamElement.getAttribute("number")) ?? index + 1,
      value: text(beamElement),
      hook: beamElement.getAttribute("fan") ?? undefined,
    }),
  );

  return {
    kind: "note",
    rest: !!child(element, "rest"),
    step: pitch ? text(child(pitch, "step")) : undefined,
    alter: alter ? Number(text(alter)) : undefined,
    octave: pitch ? Number(text(child(pitch, "octave"))) : undefined,
    duration: duration ? Number(text(duration)) : undefined,
    type: text(child(element, "type")),
    voice: Number(text(child(element, "voice")) || "1"),
    staff: Number(text(child(element, "staff")) || "1"),
    chord: !!child(element, "chord"),
    grace: !!child(element, "grace"),
    dots: children(element, "dot").length || undefined,
    beam: beams.find((beam) => beam.number === 1)?.value,
    slur: slurs[0]?.type,
    ties: ties.length > 0 ? ties : undefined,
    slurs: slurs.length > 0 ? slurs : undefined,
    beams: beams.length > 0 ? beams : undefined,
    rawXml,
  };
}

const esc = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const escAttr = (value: string): string =>
  esc(value)
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

function effectiveSlurs(note: Note): Slur[] {
  if (note.slurs !== undefined) {
    return note.slurs;
  }

  const type = startStop(note.slur ?? null);
  return type ? [{ type, number: 1 }] : [];
}

function effectiveBeams(note: Note): Beam[] {
  if (note.beams !== undefined) {
    return note.beams;
  }

  return note.beam
    ? [{ number: 1, value: note.beam }]
    : [];
}

function notesEqual(left: Note, right: Note): boolean {
  return (
    left.rest === right.rest &&
    left.step === right.step &&
    left.alter === right.alter &&
    left.octave === right.octave &&
    left.duration === right.duration &&
    left.type === right.type &&
    left.voice === right.voice &&
    left.staff === right.staff &&
    left.chord === right.chord &&
    left.grace === right.grace &&
    left.dots === right.dots &&
    arrayEqual(
      left.ties,
      right.ties,
      (a, b) => a.type === b.type && a.number === b.number,
    ) &&
    arrayEqual(
      effectiveSlurs(left),
      effectiveSlurs(right),
      (a, b) => a.type === b.type && a.number === b.number,
    ) &&
    arrayEqual(
      effectiveBeams(left),
      effectiveBeams(right),
      (a, b) =>
        a.number === b.number &&
        a.value === b.value &&
        a.hook === b.hook,
    )
  );
}

function parseRawNote(rawXml: string): Element | null {
  const doc = new DOMParser().parseFromString(rawXml, "application/xml");

  if (doc.getElementsByTagName("parsererror").length > 0) {
    return null;
  }

  return doc.documentElement.tagName === "note"
    ? doc.documentElement
    : null;
}

function firstDirectChildIndex(parent: Element, names: Set<string>): number {
  return Array.from(parent.children).findIndex((element) =>
    names.has(element.tagName),
  );
}

function insertDirectChild(
  parent: Element,
  element: Element,
  beforeNames: readonly string[],
): void {
  const index = firstDirectChildIndex(parent, new Set(beforeNames));
  const reference = index >= 0 ? parent.children.item(index) : null;
  parent.insertBefore(element, reference);
}

function makeElement(doc: Document, name: string, value?: string): Element {
  const element = doc.createElement(name);

  if (value !== undefined) {
    element.textContent = value;
  }

  return element;
}

function setOptionalDirectText(
  parent: Element,
  name: string,
  value: string | undefined,
  beforeNames: readonly string[],
): void {
  const matches = children(parent, name);

  if (value === undefined) {
    matches.forEach((element) => element.remove());
    return;
  }

  const target = matches[0] ?? makeElement(parent.ownerDocument, name);
  target.textContent = value;

  matches.slice(1).forEach((element) => element.remove());

  if (!target.parentElement) {
    insertDirectChild(parent, target, beforeNames);
  }
}

function setPresence(
  parent: Element,
  name: string,
  present: boolean,
  beforeNames: readonly string[],
): void {
  const matches = children(parent, name);

  if (!present) {
    matches.forEach((element) => element.remove());
    return;
  }

  matches.slice(1).forEach((element) => element.remove());

  if (matches.length === 0) {
    insertDirectChild(
      parent,
      makeElement(parent.ownerDocument, name),
      beforeNames,
    );
  }
}

function patchPitch(noteElement: Element, note: Note): void {
  const document = noteElement.ownerDocument;
  const pitches = children(noteElement, "pitch");
  const rests = children(noteElement, "rest");

  if (note.rest) {
    pitches.forEach((element) => element.remove());
    rests.slice(1).forEach((element) => element.remove());

    if (rests.length === 0) {
      insertDirectChild(
        noteElement,
        makeElement(document, "rest"),
        ["duration", "tie", "voice", "type", "dot", "accidental", "time-modification"],
      );
    }

    return;
  }

  rests.forEach((element) => element.remove());

  const pitch = pitches[0] ?? makeElement(document, "pitch");
  pitches.slice(1).forEach((element) => element.remove());

  setOptionalDirectText(
    pitch,
    "step",
    note.step,
    ["alter", "octave"],
  );

  setOptionalDirectText(
    pitch,
    "alter",
    note.alter === undefined ? undefined : String(note.alter),
    ["octave"],
  );

  setOptionalDirectText(
    pitch,
    "octave",
    note.octave === undefined ? undefined : String(note.octave),
    [],
  );

  if (!pitch.parentElement) {
    insertDirectChild(
      noteElement,
      pitch,
      ["duration", "tie", "voice", "type", "dot", "accidental", "time-modification"],
    );
  }
}

function patchDots(noteElement: Element, count: number): void {
  children(noteElement, "dot").forEach((element) => element.remove());

  const beforeNames = [
    "accidental",
    "time-modification",
    "stem",
    "notehead",
    "staff",
    "beam",
    "notations",
    "lyric",
  ];

  for (let index = 0; index < count; index += 1) {
    insertDirectChild(
      noteElement,
      makeElement(noteElement.ownerDocument, "dot"),
      beforeNames,
    );
  }
}

function setNumberAttribute(element: Element, number: number | undefined): void {
  if (number === undefined) {
    element.removeAttribute("number");
  } else {
    element.setAttribute("number", String(number));
  }
}

function patchSoundTies(noteElement: Element, ties: readonly Tie[]): void {
  const existing = children(noteElement, "tie");
  existing.forEach((element) => element.remove());

  for (const tie of ties) {
    const element = makeElement(noteElement.ownerDocument, "tie");
    element.setAttribute("type", tie.type);
    setNumberAttribute(element, tie.number);

    insertDirectChild(
      noteElement,
      element,
      ["voice", "type", "dot", "accidental", "time-modification", "stem", "notehead", "staff", "beam", "notations", "lyric"],
    );
  }
}

function ensureNotations(noteElement: Element): Element {
  const existing = child(noteElement, "notations");

  if (existing) {
    return existing;
  }

  const notations = makeElement(noteElement.ownerDocument, "notations");

  insertDirectChild(
    noteElement,
    notations,
    ["lyric", "play", "listen"],
  );

  return notations;
}

function removeEmptyNotations(notations: Element): void {
  if (
    notations.children.length === 0 &&
    text(notations) === ""
  ) {
    notations.remove();
  }
}

function patchTiedNotations(
  noteElement: Element,
  ties: readonly Tie[],
  hadTiedElements: boolean,
): void {
  const currentNotations = child(noteElement, "notations");

  if (!hadTiedElements && ties.length === 0) {
    return;
  }

  if (!currentNotations && ties.length === 0) {
    return;
  }

  const notations = currentNotations ?? ensureNotations(noteElement);
  children(notations, "tied").forEach((element) => element.remove());

  for (const tie of ties) {
    const tied = makeElement(noteElement.ownerDocument, "tied");
    tied.setAttribute("type", tie.type);
    setNumberAttribute(tied, tie.number);

    insertDirectChild(
      notations,
      tied,
      ["slur", "tuplet", "glissando", "slide", "ornaments", "technical", "articulations", "dynamics", "fermata", "arpeggiate", "non-arpeggiate", "accidental-mark", "other-notation"],
    );
  }

  removeEmptyNotations(notations);
}

function patchSlurs(noteElement: Element, slurs: readonly Slur[]): void {
  const currentNotations = child(noteElement, "notations");

  if (!currentNotations && slurs.length === 0) {
    return;
  }

  const notations = currentNotations ?? ensureNotations(noteElement);
  children(notations, "slur").forEach((element) => element.remove());

  for (const slur of slurs) {
    const element = makeElement(noteElement.ownerDocument, "slur");
    element.setAttribute("type", slur.type);
    setNumberAttribute(element, slur.number);

    insertDirectChild(
      notations,
      element,
      ["tuplet", "glissando", "slide", "ornaments", "technical", "articulations", "dynamics", "fermata", "arpeggiate", "non-arpeggiate", "accidental-mark", "other-notation"],
    );
  }

  removeEmptyNotations(notations);
}

function patchBeams(noteElement: Element, beams: readonly Beam[]): void {
  children(noteElement, "beam").forEach((element) => element.remove());

  for (const beam of beams) {
    const element = makeElement(
      noteElement.ownerDocument,
      "beam",
      beam.value,
    );

    element.setAttribute("number", String(beam.number));

    if (beam.hook !== undefined) {
      element.setAttribute("fan", beam.hook);
    }

    insertDirectChild(
      noteElement,
      element,
      ["notations", "lyric", "play", "listen"],
    );
  }
}

function patchRawNote(noteElement: Element, note: Note): string {
  setPresence(
    noteElement,
    "grace",
    note.grace,
    ["chord", "pitch", "unpitched", "rest"],
  );

  setPresence(
    noteElement,
    "chord",
    note.chord,
    ["pitch", "unpitched", "rest"],
  );

  patchPitch(noteElement, note);

  setOptionalDirectText(
    noteElement,
    "duration",
    note.grace || note.duration === undefined
      ? undefined
      : String(note.duration),
    ["tie", "voice", "type", "dot", "accidental", "time-modification", "stem", "notehead", "staff", "beam", "notations", "lyric"],
  );

  setOptionalDirectText(
    noteElement,
    "voice",
    String(note.voice),
    ["type", "dot", "accidental", "time-modification", "stem", "notehead", "staff", "beam", "notations", "lyric"],
  );

  setOptionalDirectText(
    noteElement,
    "type",
    note.type || undefined,
    ["dot", "accidental", "time-modification", "stem", "notehead", "staff", "beam", "notations", "lyric"],
  );

  patchDots(noteElement, note.dots ?? 0);

  setOptionalDirectText(
    noteElement,
    "staff",
    String(note.staff),
    ["beam", "notations", "lyric", "play", "listen"],
  );

  const ties = note.ties ?? [];
  const notations = child(noteElement, "notations");
  const hadTiedElements =
    notations !== null && children(notations, "tied").length > 0;

  patchSoundTies(noteElement, ties);
  patchTiedNotations(noteElement, ties, hadTiedElements);
  patchSlurs(noteElement, effectiveSlurs(note));
  patchBeams(noteElement, effectiveBeams(note));

  return new XMLSerializer().serializeToString(noteElement);
}

function freshNoteXML(note: Note): string {
  let xml = "      <note>\n";

  if (note.grace) {
    xml += "        <grace/>\n";
  }

  if (note.chord) {
    xml += "        <chord/>\n";
  }

  if (note.rest) {
    xml += "        <rest/>\n";
  } else {
    xml += `        <pitch><step>${esc(note.step ?? "")}</step>`;

    if (note.alter !== undefined) {
      xml += `<alter>${note.alter}</alter>`;
    }

    xml += `<octave>${note.octave ?? ""}</octave></pitch>\n`;
  }

  if (!note.grace && note.duration !== undefined) {
    xml += `        <duration>${note.duration}</duration>\n`;
  }

  for (const tie of note.ties ?? []) {
    const number =
      tie.number === undefined
        ? ""
        : ` number="${escAttr(String(tie.number))}"`;

    xml += `        <tie type="${tie.type}"${number}/>\n`;
  }

  xml += `        <voice>${note.voice}</voice>\n`;

  if (note.type) {
    xml += `        <type>${esc(note.type)}</type>\n`;
  }

  if (note.dots) {
    xml += "        <dot/>\n".repeat(note.dots);
  }

  xml += `        <staff>${note.staff}</staff>\n`;

  for (const beam of effectiveBeams(note)) {
    const hook =
      beam.hook === undefined
        ? ""
        : ` fan="${escAttr(beam.hook)}"`;

    xml += `        <beam number="${beam.number}"${hook}>${esc(beam.value)}</beam>\n`;
  }

  const ties = note.ties ?? [];
  const slurs = effectiveSlurs(note);

  if (ties.length > 0 || slurs.length > 0) {
    xml += "        <notations>\n";

    for (const tie of ties) {
      const number =
        tie.number === undefined
          ? ""
          : ` number="${escAttr(String(tie.number))}"`;

      xml += `          <tied type="${tie.type}"${number}/>\n`;
    }

    for (const slur of slurs) {
      const number =
        slur.number === undefined
          ? ""
          : ` number="${escAttr(String(slur.number))}"`;

      xml += `          <slur type="${slur.type}"${number}/>\n`;
    }

    xml += "        </notations>\n";
  }

  return xml + "      </note>\n";
}

/**
 * Serialize a model note to a standalone <note> element string.
 * Notes created by editing commands carry no source XML; raw-XML editors
 * (lyrics, articulations) use this so they work on input-created notes too.
 */
export function noteToRawXml(note: Note): string {
  return freshNoteXML(note).trim();
}

function noteXML(note: Note): string {
  if (!note.rawXml) {
    return freshNoteXML(note);
  }

  const rawElement = parseRawNote(note.rawXml);

  if (!rawElement) {
    return freshNoteXML(note);
  }

  const original = parseNote(rawElement);

  if (notesEqual(note, original)) {
    return "      " + note.rawXml + "\n";
  }

  return "      " + patchRawNote(rawElement, note) + "\n";
}

export function serializeMusicXML(score: Score): string {
  let xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n' +
    '<score-partwise version="4.0">\n';

  xml += `  <work><work-title>${esc(score.title)}</work-title></work>\n`;
  xml += `  <movement-title>${esc(score.movementTitle)}</movement-title>\n`;
  xml +=
    `  <identification>\n` +
    `    <creator type="composer">${esc(score.composer)}</creator>\n` +
    `  </identification>\n`;

  xml += "  <part-list>\n";

  for (const part of score.parts) {
    xml +=
      `    <score-part id="${escAttr(part.id)}">` +
      `<part-name>${esc(part.name)}</part-name>` +
      `</score-part>\n`;
  }

  xml += "  </part-list>\n";

  for (const part of score.parts) {
    xml += `  <part id="${escAttr(part.id)}">\n`;

    for (const measure of part.measures) {
      xml += `    <measure number="${escAttr(measure.number)}"${measure.implicit === true ? ' implicit="yes"' : ""}>\n`;

      for (const item of measure.items) {
        if (item.kind === "note") {
          xml += noteXML(item);
        } else if (item.kind === "backup") {
          xml +=
            `      <backup><duration>${item.duration}</duration></backup>\n`;
        } else {
          xml += "      " + item.xml + "\n";
        }
      }

      xml += "    </measure>\n";
    }

    xml += "  </part>\n";
  }

  return xml + "</score-partwise>\n";
}

// ---- helpers used by the verification panel ----

export function pitchName(note: Note): string {
  const accidental =
    note.alter === -1
      ? "b"
      : note.alter === 1
        ? "#"
        : "";

  return `${note.step}${accidental}${note.octave}`;
}

export function pitchedNotes(score: Score): Note[] {
  return score.parts.flatMap((part) =>
    part.measures.flatMap((measure) =>
      measure.items.filter(
        (item): item is Note =>
          item.kind === "note" && !item.rest,
      ),
    ),
  );
}

/** Per measure, per staff+voice: sum of durations (chord/grace excluded). */
export function voiceTotals(score: Score): string[] {
  const out: string[] = [];

  for (const part of score.parts) {
    for (const measure of part.measures) {
      const totals = new Map<string, number>();

      for (const item of measure.items) {
        if (
          item.kind === "note" &&
          !item.chord &&
          !item.grace
        ) {
          const key = `staff${item.staff}/voice${item.voice}`;

          totals.set(
            key,
            (totals.get(key) ?? 0) + (item.duration ?? 0),
          );
        }
      }

      totals.forEach((value, key) => {
        out.push(`m${measure.number} ${key}: ${value}`);
      });
    }
  }

  return out;
}
