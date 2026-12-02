import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
globalThis.DOMParser = DOMParser;
globalThis.XMLSerializer = XMLSerializer;
import fs from "node:fs";
import { DocumentSession } from "./src/document.ts";
import { validateScore } from "./src/validate.ts";
const xml = fs.readFileSync(process.argv[2], "utf-8");
const session = DocumentSession.fromXML(xml);
const violations = validateScore(session.score);
let pitched = 0, rests = 0, chords = 0, ties = 0;
for (const part of session.score.parts) {
  for (const m of part.measures) {
    for (const item of m.items) {
      if (item.kind === "note") {
        if (item.rest) rests++;
        else { pitched++; if (item.chord) chords++; if (item.ties && item.ties.length) ties++; }
      }
    }
  }
}
console.log(JSON.stringify({
  parts: session.score.parts.map(p => p.id),
  measures: session.score.parts[0].measures.length,
  pitched, rests, chords, ties,
  violations: violations.length,
  violationDetails: violations.slice(0, 5),
  hasPerMinute117: xml.includes("<per-minute>117</per-minute>"),
  hasDivisions24: xml.includes("<divisions>24</divisions>"),
  hasSoundTempo: xml.includes('tempo="117"'),
  xmlBytes: xml.length,
}, null, 2));
