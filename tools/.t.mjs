// tools/abc-test-shim.mjs
var El = class {
  constructor(t2, a, p) {
    this.tagName = t2;
    this.attrs = a;
    this.children = [];
    this.parent = p;
    this.text = "";
  }
  getAttribute(k) {
    return this.attrs[k] ?? null;
  }
  get textContent() {
    return this.children.length ? this.children.map((c) => c.textContent).join("") : this.text;
  }
  all() {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  querySelectorAll(sel) {
    const parts = sel.split(">").map((s) => s.trim());
    const test = (e2, s) => {
      const m2 = s.match(/^([\w-]+)(?:\[(\w+)="([^"]*)"\])?$/);
      return e2.tagName === m2[1] && (!m2[2] || e2.attrs[m2[2]] === m2[3]);
    };
    return this.all().filter((e2) => {
      let cur = e2;
      for (let i = parts.length - 1; i >= 0; i--) {
        if (!cur || !test(cur, parts[i])) return false;
        cur = cur.parent;
      }
      return true;
    });
  }
};
function ser(e2) {
  const a = Object.entries(e2.attrs).map(([k, v]) => ` ${k}="${v}"`).join("");
  if (!e2.children.length && !e2.text) return `<${e2.tagName}${a}/>`;
  return `<${e2.tagName}${a}>${e2.children.map(ser).join("") || e2.text}</${e2.tagName}>`;
}
globalThis.XMLSerializer = class {
  serializeToString(e2) {
    return ser(e2);
  }
};
globalThis.DOMParser = class {
  parseFromString(x) {
    x = x.replace(/<\?xml[^>]*\?>/, "").replace(/<!DOCTYPE[^>]*>/, "");
    const root = new El("#doc", {}, null);
    let cur = root;
    for (const m2 of x.matchAll(/<(\/?)([\w-]+)((?:\s+[\w-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g)) {
      if (m2[5] !== void 0) {
        cur.text += m2[5].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
        continue;
      }
      if (m2[1]) {
        cur = cur.parent;
        continue;
      }
      const at = {};
      for (const a of m2[3].matchAll(/([\w-]+)="([^"]*)"/g)) at[a[1]] = a[2];
      const e2 = new El(m2[2], at, cur);
      cur.children.push(e2);
      if (!m2[4]) cur = e2;
    }
    const d = root.children[0];
    return { documentElement: d, querySelector: (s) => s === "parsererror" ? null : d.querySelector(s) };
  }
};

// tools/abc-test.ts
import { readFileSync } from "node:fs";

// src/musicxml.ts
var text = (el) => el?.textContent?.trim() ?? "";
var child = (el, name) => Array.from(el.children).find((c) => c.tagName === name) ?? null;
function parseMusicXML(xml) {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const err = doc.querySelector("parsererror");
  if (err) throw new Error("MusicXML parse error: " + err.textContent);
  const root = doc.documentElement;
  if (root.tagName !== "score-partwise") throw new Error("score-partwise only");
  const names = /* @__PURE__ */ new Map();
  root.querySelectorAll("part-list > score-part").forEach((sp) => {
    names.set(sp.getAttribute("id") ?? "", text(sp.querySelector("part-name")));
  });
  const ser2 = new XMLSerializer();
  const parts = Array.from(root.children).filter((c) => c.tagName === "part").map((p) => {
    const id = p.getAttribute("id") ?? "";
    const measures = Array.from(p.children).filter((m2) => m2.tagName === "measure").map((m2) => ({
      number: m2.getAttribute("number") ?? "",
      items: Array.from(m2.children).map((e2) => {
        if (e2.tagName === "note") return parseNote(e2);
        if (e2.tagName === "backup") {
          return { kind: "backup", duration: Number(text(child(e2, "duration"))) };
        }
        return { kind: "raw", xml: ser2.serializeToString(e2) };
      })
    }));
    return { id, name: names.get(id) ?? "", measures };
  });
  return {
    title: text(root.querySelector("work > work-title")),
    movementTitle: text(child(root, "movement-title")),
    composer: text(root.querySelector('identification > creator[type="composer"]')),
    parts
  };
}
function parseNote(e2) {
  const pitch = child(e2, "pitch");
  const dur = child(e2, "duration");
  const alter = pitch ? child(pitch, "alter") : null;
  const slur = e2.querySelector("notations > slur");
  return {
    kind: "note",
    rest: !!child(e2, "rest"),
    step: pitch ? text(child(pitch, "step")) : void 0,
    alter: alter ? Number(text(alter)) : void 0,
    octave: pitch ? Number(text(child(pitch, "octave"))) : void 0,
    duration: dur ? Number(text(dur)) : void 0,
    type: text(child(e2, "type")),
    voice: Number(text(child(e2, "voice")) || "1"),
    staff: Number(text(child(e2, "staff")) || "1"),
    chord: !!child(e2, "chord"),
    grace: !!child(e2, "grace"),
    dots: Array.from(e2.children).filter((c) => c.tagName === "dot").length || void 0,
    beam: text(child(e2, "beam")) || void 0,
    slur: slur?.getAttribute("type") ?? void 0
  };
}
var esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function noteXML(n) {
  let s = "      <note>\n";
  if (n.grace) s += "        <grace/>\n";
  if (n.chord) s += "        <chord/>\n";
  if (n.rest) s += "        <rest/>\n";
  else {
    s += `        <pitch><step>${n.step}</step>`;
    if (n.alter) s += `<alter>${n.alter}</alter>`;
    s += `<octave>${n.octave}</octave></pitch>
`;
  }
  if (!n.grace) s += `        <duration>${n.duration}</duration>
`;
  s += `        <voice>${n.voice}</voice>
        <type>${n.type}</type>
`;
  if (n.dots) s += "        <dot/>\n".repeat(n.dots);
  s += `        <staff>${n.staff}</staff>
`;
  if (n.beam) s += `        <beam number="1">${n.beam}</beam>
`;
  if (n.slur) s += `        <notations><slur type="${n.slur}" number="1"/></notations>
`;
  return s + "      </note>\n";
}
function serializeMusicXML(score) {
  let s = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise version="4.0">\n';
  s += `  <work><work-title>${esc(score.title)}</work-title></work>
`;
  s += `  <movement-title>${esc(score.movementTitle)}</movement-title>
`;
  s += `  <identification>
    <creator type="composer">${esc(score.composer)}</creator>
  </identification>
`;
  s += "  <part-list>\n";
  for (const p of score.parts) {
    s += `    <score-part id="${p.id}"><part-name>${esc(p.name)}</part-name></score-part>
`;
  }
  s += "  </part-list>\n";
  for (const p of score.parts) {
    s += `  <part id="${p.id}">
`;
    for (const m2 of p.measures) {
      s += `    <measure number="${m2.number}">
`;
      for (const it of m2.items) {
        if (it.kind === "note") s += noteXML(it);
        else if (it.kind === "backup") s += `      <backup><duration>${it.duration}</duration></backup>
`;
        else s += "      " + it.xml + "\n";
      }
      s += "    </measure>\n";
    }
    s += "  </part>\n";
  }
  return s + "</score-partwise>\n";
}
function pitchName(n) {
  const acc = n.alter === -1 ? "b" : n.alter === 1 ? "#" : "";
  return `${n.step}${acc}${n.octave}`;
}
function pitchedNotes(score) {
  return score.parts.flatMap(
    (p) => p.measures.flatMap(
      (m2) => m2.items.filter((i) => i.kind === "note" && !i.rest)
    )
  );
}

// src/abc.ts
var ABCError = class extends Error {
};
var SHARP_ORDER = ["F", "C", "G", "D", "A", "E", "B"];
var FLAT_ORDER = ["B", "E", "A", "D", "G", "C", "F"];
var MAJOR_KEYS = {
  C: 0,
  G: 1,
  D: 2,
  A: 3,
  E: 4,
  B: 5,
  "F#": 6,
  "C#": 7,
  F: -1,
  Bb: -2,
  Eb: -3,
  Ab: -4,
  Db: -5,
  Gb: -6,
  Cb: -7
};
var MINOR_KEYS = {
  A: 0,
  E: 1,
  B: 2,
  "F#": 3,
  "C#": 4,
  "G#": 5,
  "D#": 6,
  "A#": 7,
  D: -1,
  G: -2,
  C: -3,
  F: -4,
  Bb: -5,
  Eb: -6,
  Ab: -7
};
var nameOfFifths = (table, f) => Object.keys(table).find((k) => table[k] === f);
function keyAlters(fifths) {
  const r2 = {};
  if (fifths > 0) SHARP_ORDER.slice(0, fifths).forEach((s) => r2[s] = 1);
  if (fifths < 0) FLAT_ORDER.slice(0, -fifths).forEach((s) => r2[s] = -1);
  return r2;
}
var CLEFS = {
  treble: { sign: "G", line: 2 },
  bass: { sign: "F", line: 4 },
  alto: { sign: "C", line: 3 },
  tenor: { sign: "C", line: 4 }
};
var clefXML = (name) => {
  const c = CLEFS[name] ?? CLEFS.treble;
  return `<sign>${c.sign}</sign><line>${c.line}</line>`;
};
var TYPES = [[4, "whole"], [2, "half"], [1, "quarter"], [0.5, "eighth"], [0.25, "16th"], [0.125, "32nd"]];
function typeOf(q) {
  for (const [b, t2] of TYPES) {
    if (Math.abs(q - b) < 1e-9) return { type: t2, dots: 0 };
    if (Math.abs(q - b * 1.5) < 1e-9) return { type: t2, dots: 1 };
  }
  return null;
}
function readAttrs(score) {
  const a = { divisions: 2, fifths: 0, mode: "major", beats: 4, beatType: 4, clefs: {} };
  const raw = score.parts[0]?.measures.flatMap((m2) => m2.items).find((i) => i.kind === "raw" && i.xml.includes("<attributes"));
  if (!raw || raw.kind !== "raw") return a;
  const x = raw.xml;
  const num = (re) => x.match(re)?.[1];
  a.divisions = Number(num(/<divisions[^>]*>\s*(\d+)/) ?? a.divisions);
  a.fifths = Number(num(/<fifths[^>]*>\s*(-?\d+)/) ?? a.fifths);
  a.mode = num(/<mode[^>]*>\s*(\w+)/) ?? a.mode;
  a.beats = Number(num(/<beats[^>]*>\s*(\d+)/) ?? a.beats);
  a.beatType = Number(num(/<beat-type[^>]*>\s*(\d+)/) ?? a.beatType);
  for (const m2 of x.matchAll(/<clef(?:\s+number="(\d+)")?[^>]*>\s*<sign>(\w)<\/sign>\s*<line>(\d)<\/line>/g)) {
    const staff = Number(m2[1] ?? 1);
    const name = Object.keys(CLEFS).find((k) => CLEFS[k].sign === m2[2] && CLEFS[k].line === Number(m2[3]));
    if (name) a.clefs[staff] = name;
  }
  return a;
}
function lenStr(q) {
  for (const den of [1, 2, 4, 8, 16, 32]) {
    const num = q * den;
    if (num > 0 && Math.abs(num - Math.round(num)) < 1e-9) {
      const n = Math.round(num);
      if (den === 1) return n === 1 ? "" : String(n);
      return n === 1 ? den === 2 ? "/" : `/${den}` : `${n}/${den}`;
    }
  }
  return "";
}
function pitchStr(n, key, state) {
  const step = n.step ?? "C";
  const oct = n.octave ?? 4;
  const want = n.alter ?? 0;
  const id = step + oct;
  const cur = state.get(id) ?? key[step] ?? 0;
  let acc = "";
  if (want !== cur) {
    acc = want === 0 ? "=" : want > 0 ? "^".repeat(want) : "_".repeat(-want);
    state.set(id, want);
  }
  const letter = oct >= 5 ? step.toLowerCase() : step;
  const marks = oct >= 5 ? "'".repeat(oct - 5) : ",".repeat(4 - oct);
  return acc + letter + marks;
}
function writeMeasure(notes, D, key) {
  const state = /* @__PURE__ */ new Map();
  const events = [];
  let graces = [];
  for (const n of notes) {
    if (n.grace) {
      graces.push(n);
      continue;
    }
    if (n.chord && events.length && !graces.length) events[events.length - 1].notes.push(n);
    else {
      events.push({ graces, notes: [n] });
      graces = [];
    }
  }
  let out = "";
  let joined = false;
  for (const ev of events) {
    if (out && !joined) out += " ";
    const main = ev.notes[0];
    const g0 = ev.graces[0];
    if (g0?.slur === "start") out += "(";
    if (ev.graces.length) out += "{" + ev.graces.map((g) => pitchStr(g, key, state)).join("") + "}";
    if (main.slur === "start" && g0?.slur !== "start") out += "(";
    const len = lenStr((main.duration ?? 0) / D);
    if (main.rest) out += "z" + len;
    else if (ev.notes.length === 1) out += pitchStr(main, key, state) + len;
    else out += "[" + ev.notes.map((n) => pitchStr(n, key, state)).join("") + "]" + len;
    if (ev.notes.some((n) => n.slur === "stop")) out += ")";
    joined = main.beam === "begin" || main.beam === "continue";
  }
  return out;
}
function modelToABC(score) {
  const a = readAttrs(score);
  const table = a.mode === "minor" ? MINOR_KEYS : MAJOR_KEYS;
  const keyName = (nameOfFifths(table, a.fifths) ?? "C") + (a.mode === "minor" ? "m" : "");
  const key = keyAlters(a.fifths);
  const L = ["X:1", `T:${score.title}`];
  if (score.movementTitle) L.push(`T:${score.movementTitle}`);
  if (score.composer) L.push(`C:${score.composer}`);
  L.push(`M:${a.beats}/${a.beatType}`, "L:1/4", `K:${keyName}`);
  for (const p of score.parts) {
    const voices = [];
    for (const m2 of p.measures)
      for (const it of m2.items)
        if (it.kind === "note") {
          const k = `${it.staff}/${it.voice}`;
          if (!voices.includes(k)) voices.push(k);
        }
    voices.forEach((k, idx) => {
      const [staff, voice] = k.split("/").map(Number);
      const clef = a.clefs[staff] ?? (staff === 2 ? "bass" : "treble");
      const name = idx === 0 ? ` name="${p.name.replace(/"/g, "'")}"` : "";
      L.push(`V:${p.id}.s${staff}.v${voice} clef=${clef}${name}`);
      const segs = p.measures.map(
        (m2) => writeMeasure(
          m2.items.filter((i) => i.kind === "note" && i.staff === staff && i.voice === voice),
          a.divisions,
          key
        )
      );
      for (let i = 0; i < segs.length; i += 4) {
        const last = i + 4 >= segs.length;
        L.push(segs.slice(i, i + 4).join(" | ") + (last ? " |]" : " |"));
      }
    });
  }
  return L.join("\n") + "\n";
}
function abcToModel(abc3, base) {
  const warnings = [];
  const titles = [];
  let composer;
  let beats = 4, beatType = 4, unit = 1, fifths = -2, mode = "major";
  let sawKey = false, sawBody = false, warnedQ = false;
  const voices = [];
  let cur = null;
  const useVoice = (id, attrs = "") => {
    let v = voices.find((x) => x.id === id);
    if (!v) {
      const m2 = id.match(/^(\w+)\.s(\d+)\.v(\d+)$/);
      v = m2 ? { id, part: m2[1], staff: Number(m2[2]), voice: Number(m2[3]), text: "" } : { id, part: "P1", staff: 1, voice: voices.filter((x) => x.part === "P1").length + 1, text: "" };
      voices.push(v);
    }
    for (const am of attrs.matchAll(/(\w+)=("[^"]*"|\S+)/g)) {
      const val = am[2].replace(/^"|"$/g, "");
      if (am[1] === "clef") {
        if (!CLEFS[val]) throw new ABCError(`V:${id}: \uC54C \uC218 \uC5C6\uB294 clef "${val}"`);
        v.clef = val;
      } else if (am[1] === "name") v.name = val;
    }
    return v;
  };
  abc3.split(/\r?\n/).forEach((raw, ln) => {
    const line = raw.replace(/%.*$/, "").trim();
    if (!line) return;
    const f = line.match(/^([A-Za-z]):\s*(.*)$/);
    if (!f) {
      sawBody = true;
      cur ??= useVoice("P1.s1.v1");
      cur.text += line + "\n";
      return;
    }
    const [, field, val] = f;
    const where = `${ln + 1}\uD589 "${line}"`;
    switch (field) {
      case "V": {
        const [id, ...rest] = val.split(/\s+/);
        if (!id) throw new ABCError(`${where}: V: \uB4A4\uC5D0 \uBCF4\uC774\uC2A4 id \uD544\uC694`);
        cur = useVoice(id, rest.join(" "));
        break;
      }
      case "T":
        titles.push(val);
        break;
      case "C":
        composer = val;
        break;
      case "M":
      case "L":
      case "K":
        if (sawBody) throw new ABCError(`${where}: \uBCF8\uBB38 \uC911\uAC04\uC758 ${field}: \uBCC0\uACBD\uC740 \uC9C0\uC6D0\uD558\uC9C0 \uC54A\uC74C`);
        if (field === "M") {
          const m2 = val === "C" ? ["", "4", "4"] : val === "C|" ? ["", "2", "2"] : val.match(/^(\d+)\/(\d+)$/);
          if (!m2) throw new ABCError(`${where}: M: \uD615\uC2DD \uC624\uB958 (\uC608: M:4/4)`);
          beats = Number(m2[1]);
          beatType = Number(m2[2]);
        } else if (field === "L") {
          const m2 = val.match(/^(\d+)\/(\d+)$/);
          if (!m2) throw new ABCError(`${where}: L: \uD615\uC2DD \uC624\uB958 (\uC608: L:1/4)`);
          unit = 4 * Number(m2[1]) / Number(m2[2]);
        } else {
          const m2 = val.match(/^([A-G])([#b]?)\s*(m|min|minor|maj|major)?\b/);
          if (!m2) throw new ABCError(`${where}: K: \uD615\uC2DD \uC624\uB958 (\uC608: K:Bb, K:Gm)`);
          const minor = m2[3] === "m" || m2[3] === "min" || m2[3] === "minor";
          const f2 = (minor ? MINOR_KEYS : MAJOR_KEYS)[m2[1] + m2[2]];
          if (f2 === void 0) throw new ABCError(`${where}: \uC9C0\uC6D0\uD558\uC9C0 \uC54A\uB294 \uC870 "${m2[1]}${m2[2]}${minor ? "m" : ""}"`);
          fifths = f2;
          mode = minor ? "minor" : "major";
          sawKey = true;
        }
        break;
      case "Q":
        if (!warnedQ) {
          warnings.push("Q:(\uD15C\uD3EC)\uB294 \uBB34\uC2DC\uB428 \u2014 \uD15C\uD3EC\uB294 \uBAA8\uB378\uC758 direction\uC744 \uC720\uC9C0");
          warnedQ = true;
        }
        break;
      default:
        break;
    }
  });
  if (!sawKey) warnings.push("K: \uC5C6\uC74C \u2014 \uAE30\uBCF8\uAC12 Bb(\uB0B4\uB9BC\uD45C 2\uAC1C) \uC801\uC6A9");
  const keyAl = keyAlters(fifths);
  const meta = /* @__PURE__ */ new Map();
  const parsed = /* @__PURE__ */ new Map();
  for (const v of voices) {
    const s = v.text;
    const measures = [];
    let evs = [];
    let graces = [];
    let state = /* @__PURE__ */ new Map();
    let sep = true;
    let pendingStart = false;
    let openSlurs = 0;
    let lastMain = null;
    let i = 0;
    const err = (msg) => new ABCError(`${v.id} ${measures.length + 1}\uB9C8\uB514: ${msg}`);
    const readLen = () => {
      let num = 1, den = 1;
      const d = s.slice(i).match(/^\d+/);
      if (d) {
        num = Number(d[0]);
        i += d[0].length;
      }
      while (s[i] === "/") {
        i++;
        const dd = s.slice(i).match(/^\d+/);
        if (dd) {
          den *= Number(dd[0]);
          i += dd[0].length;
        } else den *= 2;
      }
      return num / den;
    };
    const readPitch = () => {
      let acc;
      for (; ; ) {
        const c = s[i];
        if (c === "^" || c === "#") acc = (acc ?? 0) + 1;
        else if (c === "_") acc = (acc ?? 0) - 1;
        else if (c === "=") acc = 0;
        else break;
        i++;
      }
      const L = s[i];
      if (!L || !/[A-Ga-g]/.test(L)) throw err(`\uC74C\uB192\uC774 \uBB38\uC790\uAC00 \uD544\uC694\uD568 (\uC704\uCE58 "${s.slice(i, i + 6).trim()}")`);
      i++;
      let octave = L === L.toUpperCase() ? 4 : 5;
      while (s[i] === "'") {
        octave++;
        i++;
      }
      while (s[i] === ",") {
        octave--;
        i++;
      }
      const step = L.toUpperCase();
      const id = step + octave;
      let alter;
      if (acc !== void 0) {
        alter = acc;
        state.set(id, acc);
      } else alter = state.get(id) ?? keyAl[step] ?? 0;
      return { step, alter: alter || void 0, octave };
    };
    const mk = (p, q, grace = false) => {
      const n = {
        kind: "note",
        rest: false,
        type: grace ? "eighth" : "",
        voice: v.voice,
        staff: v.staff,
        chord: false,
        grace,
        ...p
      };
      if (!grace) meta.set(n, { q, where: `${v.id} ${measures.length + 1}\uB9C8\uB514` });
      return n;
    };
    const endMeasure = () => {
      const beamable = (e2) => !e2.notes[0].rest && (meta.get(e2.notes[0])?.q ?? 1) < 1;
      for (let a = 0; a < evs.length; ) {
        if (!beamable(evs[a])) {
          a++;
          continue;
        }
        let b = a;
        while (b + 1 < evs.length && beamable(evs[b + 1]) && evs[b + 1].attached) b++;
        if (b > a) {
          for (let k = a; k <= b; k++) {
            const val = k === a ? "begin" : k === b ? "end" : "continue";
            evs[k].notes.forEach((n) => n.beam = val);
          }
        }
        a = b + 1;
      }
      measures.push(evs.flatMap((e2) => [...e2.graces, ...e2.notes]));
      evs = [];
      graces = [];
      state = /* @__PURE__ */ new Map();
      lastMain = null;
      sep = true;
    };
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) {
        sep = true;
        i++;
        continue;
      }
      if (c === "|") {
        endMeasure();
        i++;
        while (s[i] === "|" || s[i] === "]" || s[i] === ":") i++;
        continue;
      }
      if (c === "(") {
        if (/\d/.test(s[i + 1] ?? "")) throw err("\uC5F0\uC74C(triplet) \uAE30\uD638 (n \uB294 \uC9C0\uC6D0\uD558\uC9C0 \uC54A\uC74C");
        pendingStart = true;
        openSlurs++;
        i++;
        continue;
      }
      if (c === ")") {
        if (!lastMain || openSlurs === 0) throw err("\uC9DD \uC5C6\uB294 ) \u2014 \uC5EC\uB294 ( \uAC00 \uC5C6\uC74C");
        openSlurs--;
        lastMain[0].slur = "stop";
        i++;
        continue;
      }
      if (c === "{") {
        const end = s.indexOf("}", i);
        if (end < 0) throw err("{ \uC5D0 \uB300\uC751\uD558\uB294 } \uC5C6\uC74C");
        i++;
        while (i < end) {
          if (/\s/.test(s[i])) {
            i++;
            continue;
          }
          const p = readPitch();
          readLen();
          const g = mk(p, 0, true);
          if (pendingStart) {
            g.slur = "start";
            pendingStart = false;
          }
          graces.push(g);
        }
        i = end + 1;
        continue;
      }
      if (c === '"') {
        const end = s.indexOf('"', i + 1);
        if (end < 0) throw err('\uB2EB\uB294 " \uC5C6\uC74C');
        warnings.push(`${v.id} ${measures.length + 1}\uB9C8\uB514: \uCF54\uB4DC \uC2EC\uBCFC ${s.slice(i, end + 1)} \uBB34\uC2DC\uB428`);
        i = end + 1;
        continue;
      }
      let notes;
      if (c === "z") {
        i++;
        const q = unit * readLen();
        notes = [mk({ rest: true }, q)];
      } else if (c === "[") {
        if (/^\[[A-Za-z]:/.test(s.slice(i, i + 3))) throw err("\uBCF8\uBB38 \uB0B4 \uC778\uB77C\uC778 \uD544\uB4DC([V:] \uB4F1)\uB294 \uC9C0\uC6D0\uD558\uC9C0 \uC54A\uC74C");
        i++;
        const ps = [];
        while (i < s.length && s[i] !== "]") {
          if (/\s/.test(s[i])) {
            i++;
            continue;
          }
          const p = readPitch();
          ps.push({ p, l: readLen() });
        }
        if (s[i] !== "]") throw err("[ \uC5D0 \uB300\uC751\uD558\uB294 ] \uC5C6\uC74C");
        i++;
        if (!ps.length) throw err("\uBE48 \uD654\uC74C []");
        const outer = readLen();
        notes = ps.map((x, k) => mk({ ...x.p, chord: k > 0 }, unit * x.l * outer));
      } else if (/[A-Ga-g^_=#]/.test(c)) {
        const p = readPitch();
        notes = [mk(p, unit * readLen())];
      } else {
        throw err(`\uC9C0\uC6D0\uD558\uC9C0 \uC54A\uB294 \uAE30\uD638 "${c}"`);
      }
      if (pendingStart) {
        notes[0].slur = "start";
        pendingStart = false;
      }
      const ev = { graces, notes, attached: !sep && evs.length > 0 };
      graces = [];
      evs.push(ev);
      lastMain = notes;
      sep = false;
    }
    if (evs.length || graces.length) endMeasure();
    if (openSlurs > 0) throw new ABCError(`${v.id}: \uB2EB\uD788\uC9C0 \uC54A\uC740 ( \uAC00 ${openSlurs}\uAC1C \uC788\uC74C`);
    parsed.set(v, measures);
  }
  if (![...parsed.values()].some((ms) => ms.some((m2) => m2.length))) throw new ABCError("\uC545\uBCF4 \uBCF8\uBB38\uC774 \uBE44\uC5B4 \uC788\uC74C");
  const all = [...meta.values()];
  let D = 2;
  while (D <= 16 && !all.every((m2) => Math.abs(m2.q * D - Math.round(m2.q * D)) < 1e-9)) D *= 2;
  if (D > 16) throw new ABCError("\uC9C0\uC6D0\uD558\uC9C0 \uC54A\uB294 \uC74C\uAE38\uC774 (32\uBD84\uC74C\uD45C\uBCF4\uB2E4 \uC9E7\uC740 \uBD84\uD560)");
  for (const [n, m2] of meta) {
    const t2 = typeOf(m2.q);
    if (!t2) throw new ABCError(`${m2.where}: \uD45C\uAE30\uD560 \uC218 \uC5C6\uB294 \uC74C\uAE38\uC774 ${m2.q}\uBC15 (\uC810\uC74C\uD45C \uC678 \uBD99\uC784\uC904 \uD544\uC694 \u2014 \uBBF8\uC9C0\uC6D0)`);
    n.duration = Math.round(m2.q * D);
    n.type = t2.type;
    if (t2.dots) n.dots = t2.dots;
  }
  const expected = beats * 4 / beatType;
  for (const v of voices) {
    parsed.get(v).forEach((m2, mi) => {
      const total = m2.filter((n) => !n.chord && !n.grace).reduce((a, n) => a + (meta.get(n)?.q ?? 0), 0);
      if (total > 0 && Math.abs(total - expected) > 1e-9)
        warnings.push(`${v.id} ${mi + 1}\uB9C8\uB514: \uBC15 \uD569\uACC4 ${total} (\uBC15\uC790\uD45C \uAE30\uC900 ${expected})`);
    });
  }
  const partIds = [...new Set(voices.map((v) => v.part))];
  const parts = partIds.map((id) => {
    const vs = voices.filter((v) => v.part === id);
    const nStaves = Math.max(...vs.map((v) => v.staff));
    const basePart = base?.parts.find((p) => p.id === id);
    const nMeasures = Math.max(...vs.map((v) => parsed.get(v).length));
    const measures = [];
    for (let mi = 0; mi < nMeasures; mi++) {
      const items = [];
      if (mi === 0) {
        let x = `<attributes><divisions>${D}</divisions><key><fifths>${fifths}</fifths><mode>${mode}</mode></key><time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time>`;
        if (nStaves > 1) x += `<staves>${nStaves}</staves>`;
        for (let st = 1; st <= nStaves; st++) {
          const clef = vs.find((v) => v.staff === st && v.clef)?.clef ?? (st === 2 ? "bass" : "treble");
          x += nStaves > 1 ? `<clef number="${st}">${clefXML(clef)}</clef>` : `<clef>${clefXML(clef)}</clef>`;
        }
        items.push({ kind: "raw", xml: x + "</attributes>" });
      }
      basePart?.measures.find((m2) => m2.number === String(mi + 1))?.items.forEach((it) => {
        if (it.kind === "raw" && !it.xml.startsWith("<attributes")) items.push(it);
      });
      let prevTotal = null;
      for (const v of vs) {
        const ns = parsed.get(v)[mi] ?? [];
        if (!ns.length) continue;
        if (prevTotal !== null) items.push({ kind: "backup", duration: prevTotal });
        items.push(...ns);
        prevTotal = ns.filter((n) => !n.chord && !n.grace).reduce((a, n) => a + (n.duration ?? 0), 0);
      }
      measures.push({ number: String(mi + 1), items });
    }
    const name = vs.find((v) => v.name)?.name ?? basePart?.name ?? id;
    return { id, name, measures };
  });
  return {
    score: {
      title: titles[0] ?? base?.title ?? "",
      movementTitle: titles[1] ?? base?.movementTitle ?? "",
      composer: composer ?? base?.composer ?? "",
      parts
    },
    warnings
  };
}

// tools/abc-test.ts
var P = console.log;
var m = parseMusicXML(readFileSync("public/present-b1-2.musicxml", "utf8"));
var abc = modelToABC(m);
P("--- ABC\n" + abc);
var r = abcToModel(abc, m);
P("warnings:", JSON.stringify(r.warnings));
var x1 = serializeMusicXML(m);
var x2 = serializeMusicXML(r.score);
P("xml equal after model->abc->model:", x1 === x2);
if (x1 !== x2) {
  const a = x1.split("\n"), b = x2.split("\n");
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) {
    P("diff line", i, a[i], "|", b[i]);
    break;
  }
}
P("abc stable:", modelToABC(r.score) === abc);
var t = m.parts[0].measures[1].items.find((i) => i.kind == "note" && i.step == "B" && i.alter == -1 && i.octave == 4);
t.step = "A";
t.alter = void 0;
var abc2 = modelToABC(m).split("\n");
var o = abc.split("\n");
P("edit demo changed lines:", o.map((l, i) => l !== abc2[i] ? `${l}  =>  ${abc2[i]}` : "").filter(Boolean).join("\n"));
var e = abcToModel("M:3/4\nL:1/8\nK:Gm\nB^c =B B | c'3/2 d/ e2 | D,,2 z4 |]");
P("extra:", JSON.stringify(e.warnings), pitchedNotes(e.score).map((n) => pitchName(n) + ":" + n.duration + n.type + (n.dots || "")).join(" "));
var s16 = abcToModel("K:C\nC/ D/ E/ F/ G2 z |");
P("16th divisions:", s16.score.parts[0].measures[0].items[0].xml.match(/<divisions>\d+/)[0], JSON.stringify(s16.warnings));
for (const bad of ["K:C\nC H D|", "K:C\n(C D", "K:C\nC )", "K:Z\nC", "", "K:C\n{C D", "K:C\nC-C|", "K:C\nC5/3|"]) {
  try {
    abcToModel(bad);
    P("NO ERROR:", JSON.stringify(bad));
  } catch (er) {
    P("err ok:", JSON.stringify(bad), "->", er.message);
  }
}
