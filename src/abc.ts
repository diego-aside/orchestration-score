// Minimal ABC <-> internal model (musicxml.ts). No external ABC library.
//
// Supported subset
//   header : X: T: (1st = title, 2nd = movement title) C: M: L: K:   (Q: and others are ignored)
//   voices : "V:<part>.s<staff>.v<voice> [clef=treble|bass|alto|tenor] [name=\"Piano\"]"
//            (no V: line at all -> one voice P1.s1.v1; plain "V:1" -> P1, staff 1, voice 1)
//   notes  : A-G (octave 4), a-g (octave 5), ' = +1 octave, , = -1 octave,
//            accidentals ^ ^^ _ __ = (and # as alias of ^), length 2 3 /2 / // 3/2 (L:1/4 default),
//            z rest, [CEG]2 chord, {Ac} grace notes, ( ) slur, | bar line, space = beam break.
//   The key signature applies to notes (K:F -> plain B is Bb); an accidental holds for the
//   same pitch + octave until the bar line, as in standard ABC.
// Flats are written "_" (not "b"): in ABC "b" is the pitch letter B5.

import type { Item, Measure, Note, Part, Score } from "./musicxml.ts";

export class ABCError extends Error {}
export interface ABCResult { score: Score; warnings: string[] }

const SHARP_ORDER = ["F", "C", "G", "D", "A", "E", "B"];
const FLAT_ORDER = ["B", "E", "A", "D", "G", "C", "F"];
const MAJOR_KEYS: Record<string, number> = {
  C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, "F#": 6, "C#": 7,
  F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6, Cb: -7,
};
const MINOR_KEYS: Record<string, number> = {
  A: 0, E: 1, B: 2, "F#": 3, "C#": 4, "G#": 5, "D#": 6, "A#": 7,
  D: -1, G: -2, C: -3, F: -4, Bb: -5, Eb: -6, Ab: -7,
};
const nameOfFifths = (table: Record<string, number>, f: number) =>
  Object.keys(table).find((k) => table[k] === f);

function keyAlters(fifths: number): Record<string, number> {
  const r: Record<string, number> = {};
  if (fifths > 0) SHARP_ORDER.slice(0, fifths).forEach((s) => (r[s] = 1));
  if (fifths < 0) FLAT_ORDER.slice(0, -fifths).forEach((s) => (r[s] = -1));
  return r;
}

const CLEFS: Record<string, { sign: string; line: number }> = {
  treble: { sign: "G", line: 2 },
  bass: { sign: "F", line: 4 },
  alto: { sign: "C", line: 3 },
  tenor: { sign: "C", line: 4 },
};
const clefXML = (name: string) => {
  const c = CLEFS[name] ?? CLEFS.treble;
  return `<sign>${c.sign}</sign><line>${c.line}</line>`;
};

const TYPES: [number, string][] = [[4, "whole"], [2, "half"], [1, "quarter"], [0.5, "eighth"], [0.25, "16th"], [0.125, "32nd"]];
function typeOf(q: number): { type: string; dots: number } | null {
  for (const [b, t] of TYPES) {
    if (Math.abs(q - b) < 1e-9) return { type: t, dots: 0 };
    if (Math.abs(q - b * 1.5) < 1e-9) return { type: t, dots: 1 };
  }
  return null;
}

// ---------------------------------------------------------------- model -> ABC

interface Attrs {
  divisions: number; fifths: number; mode: string; beats: number; beatType: number;
  clefs: Record<number, string>;
}

function readAttrs(score: Score): Attrs {
  const a: Attrs = { divisions: 2, fifths: 0, mode: "major", beats: 4, beatType: 4, clefs: {} };
  const raw = score.parts[0]?.measures
    .flatMap((m) => m.items)
    .find((i) => i.kind === "raw" && i.xml.includes("<attributes"));
  if (!raw || raw.kind !== "raw") return a;
  const x = raw.xml;
  const num = (re: RegExp) => x.match(re)?.[1];
  a.divisions = Number(num(/<divisions[^>]*>\s*(\d+)/) ?? a.divisions);
  a.fifths = Number(num(/<fifths[^>]*>\s*(-?\d+)/) ?? a.fifths);
  a.mode = num(/<mode[^>]*>\s*(\w+)/) ?? a.mode;
  a.beats = Number(num(/<beats[^>]*>\s*(\d+)/) ?? a.beats);
  a.beatType = Number(num(/<beat-type[^>]*>\s*(\d+)/) ?? a.beatType);
  for (const m of x.matchAll(/<clef(?:\s+number="(\d+)")?[^>]*>\s*<sign>(\w)<\/sign>\s*<line>(\d)<\/line>/g)) {
    const staff = Number(m[1] ?? 1);
    const name = Object.keys(CLEFS).find((k) => CLEFS[k].sign === m[2] && CLEFS[k].line === Number(m[3]));
    if (name) a.clefs[staff] = name;
  }
  return a;
}

function lenStr(q: number): string {
  for (const den of [1, 2, 4, 8, 16, 32]) {
    const num = q * den;
    if (num > 0 && Math.abs(num - Math.round(num)) < 1e-9) {
      const n = Math.round(num);
      if (den === 1) return n === 1 ? "" : String(n);
      return n === 1 ? (den === 2 ? "/" : `/${den}`) : `${n}/${den}`;
    }
  }
  return "";
}

type AccState = Map<string, number>;

function pitchStr(n: Note, key: Record<string, number>, state: AccState): string {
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

function writeMeasure(notes: Note[], D: number, key: Record<string, number>): string {
  const state: AccState = new Map();
  const events: { graces: Note[]; notes: Note[] }[] = [];
  let graces: Note[] = [];
  for (const n of notes) {
    if (n.grace) { graces.push(n); continue; }
    if (n.chord && events.length && !graces.length) events[events.length - 1].notes.push(n);
    else { events.push({ graces, notes: [n] }); graces = []; }
  }
  let out = "";
  let joined = false; // previous event is beamed to this one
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

export function modelToABC(score: Score): string {
  const a = readAttrs(score);
  const table = a.mode === "minor" ? MINOR_KEYS : MAJOR_KEYS;
  const keyName = (nameOfFifths(table, a.fifths) ?? "C") + (a.mode === "minor" ? "m" : "");
  const key = keyAlters(a.fifths);
  const L = ["X:1", `T:${score.title}`];
  if (score.movementTitle) L.push(`T:${score.movementTitle}`);
  if (score.composer) L.push(`C:${score.composer}`);
  L.push(`M:${a.beats}/${a.beatType}`, "L:1/4", `K:${keyName}`);

  for (const p of score.parts) {
    const voices: string[] = []; // "staff/voice" keys in order of first appearance
    for (const m of p.measures)
      for (const it of m.items)
        if (it.kind === "note") {
          const k = `${it.staff}/${it.voice}`;
          if (!voices.includes(k)) voices.push(k);
        }
    voices.forEach((k, idx) => {
      const [staff, voice] = k.split("/").map(Number);
      const clef = a.clefs[staff] ?? (staff === 2 ? "bass" : "treble");
      const name = idx === 0 ? ` name="${p.name.replace(/"/g, "'")}"` : "";
      L.push(`V:${p.id}.s${staff}.v${voice} clef=${clef}${name}`);
      const segs = p.measures.map((m) =>
        writeMeasure(
          m.items.filter((i): i is Note => i.kind === "note" && i.staff === staff && i.voice === voice),
          a.divisions, key,
        ),
      );
      for (let i = 0; i < segs.length; i += 4) {
        const last = i + 4 >= segs.length;
        L.push(segs.slice(i, i + 4).join(" | ") + (last ? " |]" : " |"));
      }
    });
  }
  return L.join("\n") + "\n";
}

// ---------------------------------------------------------------- ABC -> model

interface VoiceSrc {
  id: string; part: string; staff: number; voice: number;
  name?: string; clef?: string; text: string;
}
interface Meta { q: number; where: string }
interface Ev { graces: Note[]; notes: Note[]; attached: boolean }

export function abcToModel(abc: string, base?: Score): ABCResult {
  const warnings: string[] = [];
  const titles: string[] = [];
  let composer: string | undefined;
  let beats = 4, beatType = 4, unit = 1, fifths = -2, mode = "major";
  let sawKey = false, sawBody = false, warnedQ = false;
  const voices: VoiceSrc[] = [];
  let cur: VoiceSrc | null = null;

  const useVoice = (id: string, attrs = ""): VoiceSrc => {
    let v = voices.find((x) => x.id === id);
    if (!v) {
      const m = id.match(/^(\w+)\.s(\d+)\.v(\d+)$/);
      v = m
        ? { id, part: m[1], staff: Number(m[2]), voice: Number(m[3]), text: "" }
        : { id, part: "P1", staff: 1, voice: voices.filter((x) => x.part === "P1").length + 1, text: "" };
      voices.push(v);
    }
    for (const am of attrs.matchAll(/(\w+)=("[^"]*"|\S+)/g)) {
      const val = am[2].replace(/^"|"$/g, "");
      if (am[1] === "clef") {
        if (!CLEFS[val]) throw new ABCError(`V:${id}: 알 수 없는 clef "${val}"`);
        v.clef = val;
      } else if (am[1] === "name") v.name = val;
    }
    return v;
  };

  abc.split(/\r?\n/).forEach((raw, ln) => {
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
    const where = `${ln + 1}행 "${line}"`;
    switch (field) {
      case "V": {
        const [id, ...rest] = val.split(/\s+/);
        if (!id) throw new ABCError(`${where}: V: 뒤에 보이스 id 필요`);
        cur = useVoice(id, rest.join(" "));
        break;
      }
      case "T": titles.push(val); break;
      case "C": composer = val; break;
      case "M":
      case "L":
      case "K":
        if (sawBody) throw new ABCError(`${where}: 본문 중간의 ${field}: 변경은 지원하지 않음`);
        if (field === "M") {
          const m = val === "C" ? ["", "4", "4"] : val === "C|" ? ["", "2", "2"] : val.match(/^(\d+)\/(\d+)$/);
          if (!m) throw new ABCError(`${where}: M: 형식 오류 (예: M:4/4)`);
          beats = Number(m[1]); beatType = Number(m[2]);
        } else if (field === "L") {
          const m = val.match(/^(\d+)\/(\d+)$/);
          if (!m) throw new ABCError(`${where}: L: 형식 오류 (예: L:1/4)`);
          unit = (4 * Number(m[1])) / Number(m[2]);
        } else {
          const m = val.match(/^([A-G])([#b]?)\s*(m|min|minor|maj|major)?\b/);
          if (!m) throw new ABCError(`${where}: K: 형식 오류 (예: K:Bb, K:Gm)`);
          const minor = m[3] === "m" || m[3] === "min" || m[3] === "minor";
          const f2 = (minor ? MINOR_KEYS : MAJOR_KEYS)[m[1] + m[2]];
          if (f2 === undefined) throw new ABCError(`${where}: 지원하지 않는 조 "${m[1]}${m[2]}${minor ? "m" : ""}"`);
          fifths = f2; mode = minor ? "minor" : "major"; sawKey = true;
        }
        break;
      case "Q":
        if (!warnedQ) { warnings.push("Q:(템포)는 무시됨 — 템포는 모델의 direction을 유지"); warnedQ = true; }
        break;
      default: break; // X: and others
    }
  });
  if (!sawKey) warnings.push("K: 없음 — 기본값 Bb(내림표 2개) 적용");
  const keyAl = keyAlters(fifths);

  // ---- note-level parsing
  const meta = new Map<Note, Meta>();
  const parsed = new Map<VoiceSrc, Note[][]>();

  for (const v of voices) {
    const s = v.text;
    const measures: Note[][] = [];
    let evs: Ev[] = [];
    let graces: Note[] = [];
    let state: AccState = new Map();
    let sep = true;
    let pendingStart = false;
    let openSlurs = 0;
    let lastMain: Note[] | null = null;
    let i = 0;
    const err = (msg: string) => new ABCError(`${v.id} ${measures.length + 1}마디: ${msg}`);

    const readLen = (): number => {
      let num = 1, den = 1;
      const d = s.slice(i).match(/^\d+/);
      if (d) { num = Number(d[0]); i += d[0].length; }
      while (s[i] === "/") {
        i++;
        const dd = s.slice(i).match(/^\d+/);
        if (dd) { den *= Number(dd[0]); i += dd[0].length; } else den *= 2;
      }
      return num / den;
    };
    const readPitch = (): { step: string; alter?: number; octave: number } => {
      let acc: number | undefined;
      for (;;) {
        const c = s[i];
        if (c === "^" || c === "#") acc = (acc ?? 0) + 1;
        else if (c === "_") acc = (acc ?? 0) - 1;
        else if (c === "=") acc = 0;
        else break;
        i++;
      }
      const L = s[i];
      if (!L || !/[A-Ga-g]/.test(L)) throw err(`음높이 문자가 필요함 (위치 "${s.slice(i, i + 6).trim()}")`);
      i++;
      let octave = L === L.toUpperCase() ? 4 : 5;
      while (s[i] === "'") { octave++; i++; }
      while (s[i] === ",") { octave--; i++; }
      const step = L.toUpperCase();
      const id = step + octave;
      let alter: number;
      if (acc !== undefined) { alter = acc; state.set(id, acc); }
      else alter = state.get(id) ?? keyAl[step] ?? 0;
      return { step, alter: alter || undefined, octave };
    };
    const mk = (p: Partial<Note>, q: number, grace = false): Note => {
      const n: Note = {
        kind: "note", rest: false, type: grace ? "eighth" : "", voice: v.voice, staff: v.staff,
        chord: false, grace, ...p,
      };
      if (!grace) meta.set(n, { q, where: `${v.id} ${measures.length + 1}마디` });
      return n;
    };
    const endMeasure = () => {
      // auto-beam: adjacent (no space) pitched notes of eighth or shorter
      const beamable = (e: Ev) => !e.notes[0].rest && (meta.get(e.notes[0])?.q ?? 1) < 1;
      for (let a = 0; a < evs.length; ) {
        if (!beamable(evs[a])) { a++; continue; }
        let b = a;
        while (b + 1 < evs.length && beamable(evs[b + 1]) && evs[b + 1].attached) b++;
        if (b > a) {
          for (let k = a; k <= b; k++) {
            const val = k === a ? "begin" : k === b ? "end" : "continue";
            evs[k].notes.forEach((n) => (n.beam = val));
          }
        }
        a = b + 1;
      }
      measures.push(evs.flatMap((e) => [...e.graces, ...e.notes]));
      evs = []; graces = []; state = new Map(); lastMain = null; sep = true;
    };

    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { sep = true; i++; continue; }
      if (c === "|") {
        endMeasure();
        i++;
        while (s[i] === "|" || s[i] === "]" || s[i] === ":") i++;
        continue;
      }
      if (c === "(") {
        if (/\d/.test(s[i + 1] ?? "")) throw err("연음(triplet) 기호 (n 는 지원하지 않음");
        pendingStart = true; openSlurs++; i++; continue;
      }
      if (c === ")") {
        if (!lastMain || openSlurs === 0) throw err("짝 없는 ) — 여는 ( 가 없음");
        openSlurs--;
        lastMain[0].slur = "stop"; i++; continue;
      }
      if (c === "{") {
        const end = s.indexOf("}", i);
        if (end < 0) throw err("{ 에 대응하는 } 없음");
        i++;
        while (i < end) {
          if (/\s/.test(s[i])) { i++; continue; }
          const p = readPitch();
          readLen(); // grace length is ignored (always eighth, no duration)
          const g = mk(p, 0, true);
          if (pendingStart) { g.slur = "start"; pendingStart = false; }
          graces.push(g);
        }
        i = end + 1;
        continue;
      }
      if (c === '"') {
        const end = s.indexOf('"', i + 1);
        if (end < 0) throw err('닫는 " 없음');
        warnings.push(`${v.id} ${measures.length + 1}마디: 코드 심볼 ${s.slice(i, end + 1)} 무시됨`);
        i = end + 1; continue;
      }
      let notes: Note[];
      if (c === "z") {
        i++;
        const q = unit * readLen();
        notes = [mk({ rest: true }, q)];
      } else if (c === "[") {
        if (/^\[[A-Za-z]:/.test(s.slice(i, i + 3))) throw err("본문 내 인라인 필드([V:] 등)는 지원하지 않음");
        i++;
        const ps: { p: ReturnType<typeof readPitch>; l: number }[] = [];
        while (i < s.length && s[i] !== "]") {
          if (/\s/.test(s[i])) { i++; continue; }
          const p = readPitch();
          ps.push({ p, l: readLen() });
        }
        if (s[i] !== "]") throw err("[ 에 대응하는 ] 없음");
        i++;
        if (!ps.length) throw err("빈 화음 []");
        const outer = readLen();
        notes = ps.map((x, k) => mk({ ...x.p, chord: k > 0 }, unit * x.l * outer));
      } else if (/[A-Ga-g^_=#]/.test(c)) {
        const p = readPitch();
        notes = [mk(p, unit * readLen())];
      } else {
        throw err(`지원하지 않는 기호 "${c}"`);
      }
      // grace notes + pending slur start attach to this event
      if (pendingStart) { notes[0].slur = "start"; pendingStart = false; }
      const ev: Ev = { graces, notes, attached: !sep && evs.length > 0 };
      graces = [];
      evs.push(ev);
      lastMain = notes;
      sep = false;
    }
    if (evs.length || graces.length) endMeasure();
    if (openSlurs > 0) throw new ABCError(`${v.id}: 닫히지 않은 ( 가 ${openSlurs}개 있음`);
    parsed.set(v, measures);
  }

  if (![...parsed.values()].some((ms) => ms.some((m) => m.length))) throw new ABCError("악보 본문이 비어 있음");

  // ---- durations -> divisions
  const all = [...meta.values()];
  let D = 2;
  while (D <= 16 && !all.every((m) => Math.abs(m.q * D - Math.round(m.q * D)) < 1e-9)) D *= 2;
  if (D > 16) throw new ABCError("지원하지 않는 음길이 (32분음표보다 짧은 분할)");
  for (const [n, m] of meta) {
    const t = typeOf(m.q);
    if (!t) throw new ABCError(`${m.where}: 표기할 수 없는 음길이 ${m.q}박 (점음표 외 붙임줄 필요 — 미지원)`);
    n.duration = Math.round(m.q * D);
    n.type = t.type;
    if (t.dots) n.dots = t.dots;
  }

  // ---- measure-length warnings
  const expected = (beats * 4) / beatType;
  for (const v of voices) {
    parsed.get(v)!.forEach((m, mi) => {
      const total = m.filter((n) => !n.chord && !n.grace).reduce((a, n) => a + (meta.get(n)?.q ?? 0), 0);
      if (total > 0 && Math.abs(total - expected) > 1e-9)
        warnings.push(`${v.id} ${mi + 1}마디: 박 합계 ${total} (박자표 기준 ${expected})`);
    });
  }

  // ---- assemble Score
  const partIds = [...new Set(voices.map((v) => v.part))];
  const parts: Part[] = partIds.map((id) => {
    const vs = voices.filter((v) => v.part === id);
    const nStaves = Math.max(...vs.map((v) => v.staff));
    const basePart = base?.parts.find((p) => p.id === id);
    const nMeasures = Math.max(...vs.map((v) => parsed.get(v)!.length));
    const measures: Measure[] = [];
    for (let mi = 0; mi < nMeasures; mi++) {
      const items: Item[] = [];
      if (mi === 0) {
        let x = `<attributes><divisions>${D}</divisions><key><fifths>${fifths}</fifths><mode>${mode}</mode></key>` +
          `<time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time>`;
        if (nStaves > 1) x += `<staves>${nStaves}</staves>`;
        for (let st = 1; st <= nStaves; st++) {
          const clef = vs.find((v) => v.staff === st && v.clef)?.clef ?? (st === 2 ? "bass" : "treble");
          x += nStaves > 1 ? `<clef number="${st}">${clefXML(clef)}</clef>` : `<clef>${clefXML(clef)}</clef>`;
        }
        items.push({ kind: "raw", xml: x + "</attributes>" });
      }
      // directions etc. are not expressible in ABC: keep them from the previous model by measure number
      basePart?.measures
        .find((m) => m.number === String(mi + 1))
        ?.items.forEach((it) => {
          if (it.kind === "raw" && !it.xml.startsWith("<attributes")) items.push(it);
        });
      let prevTotal: number | null = null;
      for (const v of vs) {
        const ns = parsed.get(v)![mi] ?? [];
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
      parts,
    },
    warnings,
  };
}
