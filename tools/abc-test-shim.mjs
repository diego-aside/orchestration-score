// Tiny DOM shim so musicxml.ts runs under node for tests (not used by the app).
class El { constructor(t,a,p){this.tagName=t;this.attrs=a;this.children=[];this.parent=p;this.text="";}
  getAttribute(k){return this.attrs[k]??null;}
  get textContent(){return this.children.length?this.children.map(c=>c.textContent).join(""):this.text;}
  all(){return this.children.flatMap(c=>[c,...c.all()]);}
  querySelector(sel){return this.querySelectorAll(sel)[0]??null;}
  querySelectorAll(sel){
    const parts=sel.split(">").map(s=>s.trim());
    const test=(e,s)=>{const m=s.match(/^([\w-]+)(?:\[(\w+)="([^"]*)"\])?$/);return e.tagName===m[1]&&(!m[2]||e.attrs[m[2]]===m[3]);};
    return this.all().filter(e=>{let cur=e;for(let i=parts.length-1;i>=0;i--){if(!cur||!test(cur,parts[i]))return false;cur=cur.parent;}return true;});}
}
function ser(e){const a=Object.entries(e.attrs).map(([k,v])=>` ${k}="${v}"`).join("");
  if(!e.children.length&&!e.text)return `<${e.tagName}${a}/>`;
  return `<${e.tagName}${a}>${e.children.map(ser).join("")||e.text}</${e.tagName}>`;}
globalThis.XMLSerializer=class{serializeToString(e){return ser(e);}};
globalThis.DOMParser=class{parseFromString(x){
  x=x.replace(/<\?xml[^>]*\?>/,"").replace(/<!DOCTYPE[^>]*>/,"");
  const root=new El("#doc",{},null);let cur=root;
  for(const m of x.matchAll(/<(\/?)([\w-]+)((?:\s+[\w-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g)){
    if(m[5]!==undefined){cur.text+=m[5].replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&amp;/g,"&");continue;}
    if(m[1]){cur=cur.parent;continue;}
    const at={};for(const a of m[3].matchAll(/([\w-]+)="([^"]*)"/g))at[a[1]]=a[2];
    const e=new El(m[2],at,cur);cur.children.push(e);if(!m[4])cur=e;}
  const d=root.children[0];return {documentElement:d,querySelector:s=>s==="parsererror"?null:d.querySelector(s)};}};
