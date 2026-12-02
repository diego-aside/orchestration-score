import "./abc-test-shim.mjs";
import { serializeMusicXML } from "../src/musicxml";
import { abcToModel } from "../src/abc";
const r = abcToModel("K:C\nC//D//E//F// G/A/ B2 |");
console.log(r.warnings, serializeMusicXML(r.score).match(/<divisions>\d+|<type>[\w]+/g)?.join(" "));
