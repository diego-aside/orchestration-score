import "./abc-test-shim.mjs";
import { readFileSync } from "node:fs";
import { parseMusicXML, serializeMusicXML, pitchedNotes, pitchName } from "../src/musicxml";
import { modelToABC, abcToModel } from "../src/abc";
const P = console.log;
const m = parseMusicXML(readFileSync("public/present-b1-2.musicxml", "utf8"));
const abc = modelToABC(m); P("--- ABC\n" + abc);
const r = abcToModel(abc, m); P("warnings:", JSON.stringify(r.warnings));
const x1 = serializeMusicXML(m), x2 = serializeMusicXML(r.score);
P("xml equal after model->abc->model:", x1 === x2);
if (x1 !== x2) { const a = x1.split("\n"), b = x2.split("\n"); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { P("diff line", i, a[i], "|", b[i]); break; } }
P("abc stable:", modelToABC(r.score) === abc);
const t: any = m.parts[0].measures[1].items.find((i: any) => i.kind == "note" && i.step == "B" && i.alter == -1 && i.octave == 4);
t.step = "A"; t.alter = undefined;
const abc2 = modelToABC(m).split("\n"), o = abc.split("\n");
P("edit demo changed lines:", o.map((l, i) => l !== abc2[i] ? `${l}  =>  ${abc2[i]}` : "").filter(Boolean).join("\n"));
const e = abcToModel("M:3/4\nL:1/8\nK:Gm\nB^c =B B | c'3/2 d/ e2 | D,,2 z4 |]");
P("extra:", JSON.stringify(e.warnings), pitchedNotes(e.score).map((n) => pitchName(n) + ":" + n.duration + n.type + (n.dots || "")).join(" "));
const s16 = abcToModel("K:C\nC/ D/ E/ F/ G2 z |");
P("16th divisions:", (s16.score.parts[0].measures[0].items[0] as any).xml.match(/<divisions>\d+/)![0], JSON.stringify(s16.warnings));
for (const bad of ["K:C\nC H D|", "K:C\n(C D", "K:C\nC )", "K:Z\nC", "", "K:C\n{C D", "K:C\nC-C|", "K:C\nC5/3|"]) {
  try { abcToModel(bad); P("NO ERROR:", JSON.stringify(bad)); } catch (er: any) { P("err ok:", JSON.stringify(bad), "->", er.message); }
}
