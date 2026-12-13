import { getFigmaBridge, type FigmaNoteEvent, type FigmaScoreInfo } from "./figma-bridge.ts";
import { SETTING_SCREENS } from "./figma-data.ts";
import { BANKS, defaultBankForPartName, sharedSampleEngine } from "./sample-engine.ts";
import { createOmrJob, fetchOmrMusicXml, getOmrJob, omrStageIndex, retryOmrJob, type OmrJob } from "./omr-client.ts";
import {
  blankScoreXml,
  countPdfPages,
  downloadBlob,
  escapeHtml,
  formatTime,
  keyName,
  midiToMusicXml,
  musicXmlToMxl,
  renderWav,
  scoreToGuitarPro,
  validateMediaLink,
} from "./figma-utils.ts";

type Route = "home" | "review" | "processing" | "editor" | "mixer" | "settings" | "spec" | "blank";
type Format = "PDF" | "MusicXML" | "MIDI" | "Guitar Pro" | "오디오" | "영상";
type Track = { volume: number; pan: number; reverb: number; mute: boolean; solo: boolean; hidden: boolean; voice: string };
type PageState = { id: number; selected: boolean; rotation: number; crop: number };
type AppState = {
  route: Route;
  file: File | null;
  link: string;
  pages: PageState[];
  imageUrl: string;
  reviewMemo: string;
  omrJob: OmrJob | null;
  omrIssues: { kind: string; severity: string; part_index: number; measure: string | number | null; voice: string | number | null; message: string; candidates?: { midi: number; label: string }[] }[];
  jobId: string;
  jobStarted: number;
  stage: number;
  done: boolean;
  error: string;
  timer: number | null;
  raf: number | null;
  audio: AudioContext | null;
  playing: boolean;
  playStarted: number;
  playOffset: number;
  speed: number;
  tempoOverride: number | null;
  selectedPart: number | null;
  tracks: Track[];
  master: number;
  metronome: boolean;
  rollOpen: boolean;
  rollHeight: number;
  viewMode: "view" | "edit";
  mobileLayout: "score" | "both" | "roll";
  fit: "page" | "width";
  sourceVisible: boolean;
  format: Format;
  exportPart: number | null | "all";
  mxl: boolean;
  settingsTab: number;
  settingValues: Record<string, string>;
  localTitle: string;
  recording: MediaRecorder | null;
  recordChunks: Blob[];
  lastFocus: HTMLElement | null;
};

const S: AppState = {
  route: "home", file: null, link: "", pages: [], imageUrl: "", reviewMemo: "", omrJob: null, omrIssues: [],
  jobId: "", jobStarted: 0, stage: 0, done: false, error: "", timer: null, raf: null,
  audio: null, playing: false, playStarted: 0, playOffset: 0, speed: 1,
  tempoOverride: null, selectedPart: null, tracks: [], master: 100, metronome: false,
  rollOpen: false, rollHeight: 260, viewMode: "view", mobileLayout: "score",
  fit: "page", sourceVisible: false, format: "MusicXML", exportPart: null, mxl: false,
  settingsTab: 0, settingValues: readJson<Record<string, string>>("fx-settings", {}),
  localTitle: "", recording: null, recordChunks: [], lastFocus: null,
};

let root: HTMLElement;
let fileInput: HTMLInputElement;
let captureInput: HTMLInputElement;

function readJson<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
}

function bridge() {
  return getFigmaBridge();
}

function info(): FigmaScoreInfo {
  return bridge()?.info() ?? {
    title: "", movementTitle: "", composer: "", fileName: "", parts: [],
    tempo: null, keyFifths: null, measures: 0, divisions: 0, xml: "",
  };
}

function h(value: unknown): string {
  return escapeHtml(String(value ?? ""));
}

function attr(value: unknown): string {
  return h(value).replace(/"/g, "&quot;");
}

function button(label: string, action: string, kind = ""): string {
  return `<button class="fx-btn ${kind}" data-action="${action}">${h(label)}</button>`;
}

function chip(label: string, action: string, selected = false): string {
  return `<button class="fx-chip ${selected ? "fx-selected" : ""}" data-action="${action}">${h(label)}</button>`;
}

function go(route: Route): void {
  location.hash = `#/${route}`;
}

function routeFromHash(): Route {
  const value = location.hash.replace(/^#\//, "") as Route;
  return ["home", "review", "processing", "editor", "mixer", "settings", "spec", "blank"].includes(value) ? value : "home";
}

function cleanup(): void {
  if (S.timer !== null) window.clearInterval(S.timer);
  S.timer = null;
  if (S.raf !== null) cancelAnimationFrame(S.raf);
  S.raf = null;
  stopPlayback(false);
  bridge()?.unmountEditor();
}

function syncTracks(): void {
  const parts = info().parts;
  const n = parts.length;
  while (S.tracks.length < n) {
    const idx = S.tracks.length;
    S.tracks.push({ volume: 100, pan: 0, reverb: 15, mute: false, solo: false, hidden: false, voice: defaultBankForPartName(parts[idx]?.name ?? "") });
  }
  S.tracks.forEach((t, idx) => { if (!t.voice) t.voice = defaultBankForPartName(parts[idx]?.name ?? ""); });
  S.tracks.length = n;
}

function topbar(step = ""): string {
  const name = localStorage.getItem("fx-user") ?? "";
  return `<header class="fx-top">
    <button class="fx-logo" data-action="home">악보 오케스트레이션</button>
    <nav><button data-action="sample">예시 악보</button><button data-action="help-menu">도움말</button></nav>
    <span class="fx-grow"></span>
    ${step ? `<span class="fx-chip fx-selected">${h(step)}</span>` : ""}
    <button data-action="${name ? "logout" : "login"}">${h(name || "로그인")}</button>
    ${button("시작하기", "pick", "fx-primary")}
  </header>`;
}

function render(): void {
  cleanup();
  S.route = routeFromHash();
  root.innerHTML =
    S.route === "home" ? homeView() :
    S.route === "review" ? reviewView() :
    S.route === "processing" ? processingView() :
    S.route === "editor" ? editorView() :
    S.route === "mixer" ? mixerView() :
    S.route === "settings" ? settingsView() :
    S.route === "spec" ? specView() : blankView();

  if (S.route === "editor") {
    syncTracks();
    const host = root.querySelector<HTMLElement>("#fx-editor-host");
    if (host) bridge()?.mountEditor(host);
  }
  if (S.route === "processing") startProcessingClock();
  updateTransport();
}

function homeView(): string {
  return `<div class="fx-page">${topbar()}
    <main class="fx-home">
      <h1>악보를 넣으면, 편집할 수 있는 악보로</h1>
      <p class="fx-lead">녹음·영상·악보 PDF와 사진을 넣으면 총보와 파트보로 나눠 드립니다. 대화로 고치고, 파일로 가져가세요.</p>
      <div class="fx-wrap">${chip("악보 미리보기", "sample")}${chip("MusicXML 다운로드", "download")}
        ${chip("총보 · 파트보", "sample")}${chip("오디오 · 영상 채보", "pick")}</div>
      <section class="fx-input-card">
        <button class="fx-drop" data-action="pick">
          <strong>악보 PDF나 녹음을 여기에 놓으세요</strong>
          <span>PDF · 사진 · MusicXML · MIDI · 오디오 · 영상</span>
          <span class="fx-btn fx-primary">악보 PDF 선택</span>
          <small>끌어놓지 않아도 됩니다. Tab으로 이동해 Enter로 선택할 수 있습니다.</small>
        </button>
        <div class="fx-row"><input id="fx-link" value="${attr(S.link)}" placeholder="YouTube · Instagram · TikTok 링크 붙여넣기">
          ${button("링크 확인", "check-link")}</div>
        <p id="fx-link-error" class="fx-error" aria-live="polite"></p>
      </section>
      <div class="fx-secondary">
        <button data-action="record"><b>● 녹음하기</b><span>연주하거나 노래해 주세요. 권한을 허용한 뒤에만 녹음이 시작됩니다.</span></button>
        <button data-action="capture"><b>▣ 악보 촬영하기</b><span>종이를 평평하게 놓고 화면을 채워 주세요.</span></button>
      </div>
      ${button("예시 PDF와 변환 결과 비교하기 →", "sample")}
    </main>
    <nav class="fx-home-nav">${["기능","실제 예시 악보","출력 형식","이용자 후기 · 언론","자주 묻는 질문","다시 업로드"]
      .map((x, i) => chip(x, `section-${i}`)).join("")}</nav>
    <div class="fx-sections">
      <section id="fx-section-0"><h2>기능</h2><div class="fx-grid"><article>파일 제출과 쪽 선택</article><article>총보·파트보 편집</article><article>피아노롤과 믹서 재생</article><article>여러 형식으로 내보내기</article></div></section>
      <section id="fx-section-1"><h2>실제 예시 악보</h2>${button("예시 악보 열기", "sample", "fx-primary")}</section>
      <section id="fx-section-2"><h2>출력 형식</h2><p>PDF · MusicXML · MIDI · Guitar Pro · WAV · WebM</p></section>
      <section id="fx-section-3"><h2>이용자 후기 · 언론</h2></section>
      <section id="fx-section-4"><h2>자주 묻는 질문</h2>${[
        ["어떤 파일을 넣을 수 있나요?","PDF, 사진, MusicXML, MIDI, 오디오와 영상을 선택할 수 있습니다."],
        ["쪽을 제외할 수 있나요?","제출 검토에서 각 쪽을 눌러 선택하거나 제외할 수 있습니다."],
        ["인식되지 않은 파일은 어떻게 되나요?","빈 악보를 열어 원본을 보며 직접 입력할 수 있습니다."],
        ["파트별로 받을 수 있나요?","다운로드 대화상자에서 총보나 개별 파트, 전부 포함을 고를 수 있습니다."],
        ["설정은 유지되나요?","표시 설정과 모바일 화면 구성은 이 브라우저에 저장됩니다."],
      ].map(([q,a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("")}</section>
      <section id="fx-section-5"><h2>다시 업로드</h2>${button("파일 선택", "pick", "fx-primary")}</section>
    </div>
  </div>`;
}

function fileKind(file: File): string {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "PDF";
  if (["png","jpg","jpeg","webp","gif","heic"].includes(ext) || file.type.startsWith("image/")) return "이미지";
  if (["xml","musicxml","mxl"].includes(ext)) return "MusicXML";
  if (["mid","midi"].includes(ext)) return "MIDI";
  if (file.type.startsWith("audio/")) return "오디오";
  if (file.type.startsWith("video/")) return "영상";
  return "파일";
}

function reviewView(): string {
  const selected = S.pages.filter(p => p.selected).length;
  const total = S.pages.length;
  const current = S.pages.find(p => p.selected) ?? S.pages[0];
  const kind = S.file ? fileKind(S.file) : "링크";
  const detail = kind === "PDF" ? `${total}쪽` :
    kind === "MusicXML" || kind === "MIDI" ? scoreSummary() : kind;
  return `<div class="fx-page">${topbar("1단계 · 제출 검토")}
    <main class="fx-review">
      <section><h1>선택한 쪽을 확인하세요</h1>
        <div class="fx-banner"><b>원본 ${h(detail)}을 제출합니다</b><span>쪽 순서와 회전을 확인하세요. 빼고 싶은 쪽만 직접 제외할 수 있습니다.</span></div>
        <div class="fx-tray">${S.pages.map((p, i) => `<button class="fx-thumb ${p.selected ? "fx-on" : ""}" data-page="${p.id}" style="transform:rotate(${p.rotation}deg)">
          ${S.imageUrl && i === 0 ? `<img src="${attr(S.imageUrl)}" alt="">` : `<b>${kind === "PDF" ? `${i + 1}쪽` : h(kind)}</b>`}
          <span>${p.selected ? "선택됨 · 제출" : "제외됨"}${p.crop ? ` · 자르기 ${p.crop}%` : ""}</span></button>`).join("")}</div>
        <div class="fx-wrap">${chip("왼쪽 회전","rotate-left")}${chip("오른쪽 회전","rotate-right")}
          ${chip("모서리 자르기","crop")}${chip("순서 바꾸기","reorder")}${chip("쪽 다시 선택","select-all")}</div>
        <div id="fx-tool-panel">${current ? `<label>선택 쪽 자르기 <input data-page-crop="${current.id}" type="range" min="0" max="30" value="${current.crop}"></label>
          <div>${button("앞으로","page-prev")}${button("뒤로","page-next")}</div>` : ""}</div>
        <p>쪽마다 원본 번호·회전·자른 모서리를 따로 보관합니다. 오선 수가 달라지는 지점에서도 성부가 이어지는지 검수 단계에서 확인합니다.</p>
      </section>
      <aside class="fx-panel"><h2>제출 범위와 조건</h2>
        ${fact("원본", `${S.file?.name ?? S.link} · ${detail}`)}
        ${fact("제출", `${selected}${kind === "PDF" ? "쪽" : "개"}${selected === total ? " 전부" : ""}`)}
        ${fact("제외", total - selected ? `${total - selected}${kind === "PDF" ? "쪽" : "개"}` : "없음")}
        ${fact("예상 시간", selected ? "선택한 자료를 순서대로 처리" : "")}
        ${fact("결과", "PDF · MusicXML · MIDI · 오디오 · 영상")}
        <label class="fx-check"><input id="fx-rights" type="checkbox"> 이 악보를 사용할 권리가 있습니다
          <small>이용약관 · 개인정보 처리방침에 동의합니다.</small></label>
        <p id="fx-rights-reason" class="fx-warn">권리를 확인하면 변환 버튼이 켜집니다.</p>
        <button id="fx-convert" class="fx-btn fx-primary" data-action="convert" disabled>선택한 ${selected}${kind === "PDF" ? "쪽" : "개"} 변환</button>
        ${button("뒤로","home")}
      </aside>
    </main>
  </div>`;
}

function fact(label: string, value: string): string {
  return `<div class="fx-fact"><b>${h(label)}</b><span>${h(value)}</span></div>`;
}

function scoreSummary(): string {
  const i = info();
  const values: string[] = [];
  if (i.parts.length) values.push(`${i.parts.length}파트`);
  if (i.measures) values.push(`${i.measures}마디`);
  return values.join(" · ");
}

function processingView(): string {
  const elapsed = S.jobStarted ? formatTime((Date.now() - S.jobStarted) / 1000) : "0:00";
  const stages = [
    ["업로드 완료","파일 전송이 끝났습니다. 전송 구간만 실제 바이트로 셉니다."],
    ["페이지 스캔 중",`선택한 ${S.pages.filter(p => p.selected).length}개 자료를 읽고 있습니다.`],
    ["악보 조립","성부와 가사 음절을 음표에 연결합니다."],
    ["검증","마디별 박자와 성부 시간을 다시 계산합니다. 어긋나면 검수 필요로 표시합니다."],
  ];
  return `<div class="fx-page">${topbar("2단계 · 변환 중")}<main class="fx-processing">
    <h1>악보를 만들고 있어요</h1>
    <div class="fx-wrap"><span class="fx-chip">작업 번호 ${h(S.jobId)}</span><span id="fx-elapsed" class="fx-chip">경과 ${elapsed}</span>
      <span class="fx-chip fx-selected">이 페이지를 닫아도 작업 번호로 돌아올 수 있습니다</span></div>
    <section class="fx-panel">${stages.map((x,i) => `<div class="fx-stage ${i < S.stage ? "fx-complete" : i === S.stage ? "fx-active" : ""}">
      <b>${x[0]}</b><span>${x[1]}</span></div>`).join("")}
      <progress value="${Math.min(100, S.stage * 25)}" max="100"></progress></section>
    <div class="fx-banner"><b>기다리는 동안</b><span>결과를 어디에 쓸지 묻는 설문은 악보를 확인한 뒤에 둡니다. 대답하지 않아도 변환은 끝납니다.</span></div>
    <div class="fx-fail"><b>${S.error || "실패하면 이렇게 알려 드립니다"}</b><p>실패한 쪽 번호와 이유를 표시합니다. 같은 작업으로 다시 시도하거나 파일을 다시 선택할 수 있습니다.</p>
      ${button("같은 작업으로 다시 시도","retry")}${button("파일 다시 선택","pick")}</div>
    <div>${button("결과 악보 보기","editor",`fx-primary ${S.done ? "" : "fx-disabled"}`)}
      <span> 변환이 끝나면 이 버튼으로 결과 제목에 초점이 이동합니다.</span></div>
  </main></div>`;
}

function editorView(): string {
  const i = info();
  const title = S.localTitle || i.title;
  const tempo = S.tempoOverride ?? i.tempo;
  const key = i.keyFifths === null ? "" : keyName(i.keyFifths);
  const partLabel = i.parts.length ? `총보 · ${i.parts.length}/${i.parts.length}` : "총보";
  return `<div class="fx-editor">
    <header class="fx-tools">
      <div class="fx-segment">${chip("보기","mode-view",S.viewMode==="view")}${chip("편집","mode-edit",S.viewMode==="edit")}</div>
      <div class="fx-transport">${button("|◀","rewind")}${button(S.playing ? "❚❚" : "▶","play","fx-play")}
        <span class="fx-time">0:00 / ${formatTime(duration())}</span>
        ${chip(tempo === null ? "" : `♩ = ${tempo}`,"tempo")}${chip(key ? `조성 ${key}` : "","key")}</div>
      ${button("AI 코파일럿","copilot")}${button("다운로드","download")}${button("설정","settings")}
    </header>
    <div class="fx-mobile-head"><div>${button("☰","mobile-more")}<strong>${h(title)}</strong></div>
      <div>${chip(partLabel,"part-score",S.selectedPart===null)}${chip("원본","source",S.sourceVisible)}</div>
      <div>${chip("쪽 맞춤","fit-page",S.fit==="page")}${chip("오선 너비 맞춤","fit-width",S.fit==="width")}</div></div>
    <div class="fx-editor-body">
      <nav class="fx-rail">${button("＋\n새 프로젝트","home")}${button("♪\n프로젝트","editor")}
        ${button("⌕\n검색 ⌘K","search")}${button("◷\n최근","recent")}</nav>
      <aside class="fx-score-panel ${S.viewMode === "view" ? "fx-collapsed" : ""}">
        <button class="fx-title" data-action="score-info">${h(title)}</button>
        <div class="fx-wrap">${chip(partLabel,"part-score",S.selectedPart===null)}
          ${i.parts.map((p,n)=>chip(p.name,`part-${n}`,S.selectedPart===n)).join("")}${chip("악기","instruments")}</div>
        <div class="fx-review-box"><b>원본과 대조해 검수하세요</b><p>${h(i.fileName || S.file?.name || "")}<br>${h(S.reviewMemo)}</p>
          ${button("원본 / 결과 나란히 보기","source",S.sourceVisible ? "fx-primary" : "")}
          ${S.omrIssues.length ? `<div class="fx-issues"><b>검수 의심 ${S.omrIssues.length}건</b>${S.omrIssues.slice(0,30).map((x,n)=>`<button data-action="issue-${n}">${h(x.measure ? `${x.measure}마디 · ` : "")}${h(x.message)}${x.candidates?.length ? ` 후보: ${x.candidates.map(c=>h(c.label)).join(", ")}` : ""}</button>`).join("")}</div>` : ""}</div>
        ${menu("조옮김","반음 단위","transpose")}${menu("난이도",S.speed===.75 ? "쉬운 버전" : "원본 · 쉬운 버전","difficulty")}
        ${menu("공유","현재 주소","share")}${menu("문제 신고","운지 · 코드 · 양손 분리","report")}${menu("둘러보기","5단계 안내","tour")}
      </aside>
      <main class="fx-work ${S.fit === "width" ? "fx-fit-width" : ""}">
        <div class="fx-score-wrap">${S.sourceVisible ? sourcePreview() : ""}<div id="fx-editor-host"></div></div>
        ${rollView()}
      </main>
    </div>
    <footer class="fx-mobile-bottom"><input type="range" min="0" max="${Math.max(1,duration())}" value="${S.playOffset}">
      <div>${button(S.playing ? "❚❚" : "▶","play","fx-play")}<span class="fx-time">0:00 / ${formatTime(duration())}</span>${button("··· 더보기","mobile-more")}</div></footer>
  </div>`;
}

function menu(label: string, sub: string, action: string): string {
  return `<button class="fx-menu" data-action="${action}"><b>${h(label)}</b><span>${h(sub)}</span></button>`;
}

function sourcePreview(): string {
  if (S.imageUrl) return `<aside class="fx-source"><img src="${attr(S.imageUrl)}" alt="원본"></aside>`;
  return `<aside class="fx-source"><b>${h(S.file?.name || S.link)}</b></aside>`;
}

function rollView(): string {
  if (!S.rollOpen) return `<div class="fx-rollbar"><b>피아노롤</b><span>기본은 접혀 있습니다</span>${button("피아노롤 열기 ∧","roll-open")}</div>`;
  const notes = bridge()?.notes() ?? [];
  const maxBeat = Math.max(1, ...notes.map(n => n.start + n.dur));
  const colors = ["#2FA84F","#E8833A","#4F8FEA","#B56CE0","#D4B238"];
  return `<div class="fx-divider" tabindex="0" role="separator" aria-label="악보와 피아노롤 크기 조절">악보 / 피아노롤 크기 조절</div>
    <section class="fx-roll" style="height:${S.rollHeight}px"><header><b>피아노롤</b>
      <span>${info().parts.map((p,n)=>`<button data-action="hide-${n}" class="${S.tracks[n]?.hidden ? "fx-off" : ""}" style="color:${colors[n%colors.length]}">${h(p.name)}</button>`).join(" · ")}</span>
      ${button("피아노롤 닫기 ∨","roll-close")}</header>
      <div class="fx-note-area">${notes.map((n,k)=>noteBlock(n,k,maxBeat,colors)).join("")}<i class="fx-playhead"></i></div>
      <div class="fx-keys">${Array.from({length:88},(_,n)=>`<button data-midi="${n+21}" class="${[1,3,6,8,10].includes((n+9)%12)?"black":""}" aria-label="MIDI ${n+21}"></button>`).join("")}</div>
    </section>`;
}

function noteBlock(n: FigmaNoteEvent, k: number, max: number, colors: string[]): string {
  return `<button class="fx-note" data-note="${k}" aria-label="파트 ${n.partIndex+1}, MIDI ${n.midi}"
    style="left:${n.start/max*96+2}%;width:${Math.max(.5,n.dur/max*96)}%;bottom:${(n.midi-21)/87*88+4}%;background:${colors[n.partIndex%colors.length]}"></button>`;
}

function mixerView(): string {
  syncTracks();
  const i = info();
  const bpm = S.tempoOverride ?? i.tempo;
  return `<div class="fx-page"><header class="fx-mixer-head"><h1>재생과 믹서</h1>
    <p>파트를 보는 선택과, 솔로로 듣는 선택은 다릅니다.</p>${button(S.playing?"일시정지":"재생","play","fx-primary")}
    <span class="fx-time">0:00 / ${formatTime(duration())}</span>${button("편집기로 돌아가기","editor")}</header>
    <main class="fx-mixer"><aside class="fx-panel"><h2>연습 속도</h2>
      <strong class="fx-speed">${bpm === null ? `${S.speed}×` : `♩ = ${Math.round(bpm*S.speed)} · ${S.speed}×`}</strong>
      <div class="fx-wrap">${[.5,.75,1,1.25,1.5,2].map(x=>chip(`${x}×`,`speed-${x}`,S.speed===x)).join("")}</div>
      <label>속도 <input data-speed type="range" min=".5" max="2" step=".05" value="${S.speed}"> <output>${S.speed}×</output></label>
      ${button("처음으로","rewind")}${button("기준 박 바꾸기","tempo")}
      <div class="fx-banner"><b>숨긴 줄은 소리도 나지 않습니다</b><span>피아노롤에서 숨기면 음소거됩니다.</span></div>
      <p>건반은 A0부터 C8까지 88개입니다. 눌러서 음을 확인할 수 있습니다.</p>
    </aside><section class="fx-tracks">
      ${i.parts.map((p,n)=>trackCard(n,p.name)).join("")}
      ${specialTrack("메트로놈",S.metronome,"metronome")}
      ${masterTrack()}
      <p>슬라이더는 키보드 화살표로 한 단계씩 움직이고, 두 번 누르면 처음 값으로 돌아갑니다. 값과 단위를 함께 읽어 줍니다.</p>
    </section></main></div>`;
}

function trackCard(n: number, name: string): string {
  const t = S.tracks[n];
  return `<article class="fx-track"><header><div><b>${h(name)}</b>
    <select data-voice="${n}" aria-label="파트 음색">${BANKS.map(b=>`<option value="${b.id}" ${t.voice===b.id?"selected":""}>${h(b.name)}</option>`).join("")}</select></div>
    ${chip("음소거",`mute-${n}`,t.mute)}${chip("솔로",`solo-${n}`,t.solo)}</header>
    ${slider("좌우",`pan-${n}`,-50,50,t.pan,0)}${slider("울림",`reverb-${n}`,0,100,t.reverb,15)}${slider("음량",`volume-${n}`,0,100,t.volume,100)}</article>`;
}

function slider(label: string, id: string, min: number, max: number, value: number, reset: number): string {
  return `<label>${label}<input data-mix="${id}" data-reset="${reset}" type="range" min="${min}" max="${max}" value="${value}">
    <output>${value}</output></label>`;
}

function specialTrack(name: string, on: boolean, action: string): string {
  return `<article class="fx-track"><header><b>${name}</b>${chip(on?"끄기":"켜기",action,on)}</header></article>`;
}

function masterTrack(): string {
  return `<article class="fx-track"><header><b>전체 음량</b></header>${slider("음량","master",0,100,S.master,100)}</article>`;
}

function settingsView(): string {
  const screens = SETTING_SCREENS;
  const screen = screens[S.settingsTab] ?? screens[0];
  return `<div class="fx-page"><header class="fx-settings-head"><h1>${h(screen?.title ?? "설정")}</h1>
    ${button("편집기로 돌아가기","editor")}</header><nav class="fx-tabs">${screens.map((x,n)=>chip(x.title,`settings-tab-${n}`,n===S.settingsTab)).join("")}</nav>
    <div class="fx-settings-tools"><input id="fx-setting-search" placeholder="설정 검색">
      ${["Modern","Classical","Jazz"].map(x=>chip(x,`profile-${x}`)).join("")}${button("범주 초기화","settings-reset")}</div>
    <main class="fx-settings-list">${screen?.groups.map((g,gi)=>`<section data-setting-group><h2>${h(g.name)}</h2><p>${h(g.desc)}</p>
      ${g.rows.map((r,ri)=>settingRow(r.label,r.options,r.value,`${S.settingsTab}.${gi}.${ri}`)).join("")}</section>`).join("") ?? ""}</main></div>`;
}

function settingRow(label: string, options: string, value: string, key: string): string {
  const current = S.settingValues[key] ?? value;
  const choices = options.split(" · ").map(x=>x.trim()).filter(Boolean);
  const control = choices.length > 1
    ? `<select data-setting="${key}">${choices.map(x=>`<option ${x===current?"selected":""}>${h(x)}</option>`).join("")}</select>`
    : /^-?\d+(\.\d+)?$/.test(current)
      ? `<input data-setting="${key}" type="number" value="${attr(current)}">`
      : `<input data-setting="${key}" value="${attr(current)}">`;
  return `<label class="fx-setting-row" data-search="${attr(`${label} ${options}`.toLowerCase())}">
    <span><b>${h(label)}</b><small>${h(options)}</small></span>${control}</label>`;
}

function specView(): string {
  return docPage("상태 · 접근성 명세","악보 데이터와 보기·재생 상태를 나눠 관리합니다.",`
    <section><h2>세 가지 상태를 따로 관리합니다</h2>
      ${docCard("악보 데이터","음표·가사·성부를 고치는 편집이 여기에만 닿습니다.")}
      ${docCard("보기 상태","총보/파트·가사 표시·확대·원본 비교. 데이터를 지우지 않습니다.")}
      ${docCard("재생 상태","음소거·솔로·울림·배속·재생 위치. 악보와 롤이 같은 시계를 씁니다.")}
      <div class="fx-panel"><h2>변환 작업의 상태</h2><p>검토 → 업로드 → 스캔 → 조립 → 검증 → 준비 완료</p>
      <p>검수 필요 · 실패 시 쪽 번호와 이유 표시</p></div></section>
    <section><h2>컴포넌트 경계</h2>
      ${["입력·쪽 트레이|파일 → 원본 쪽수 · 선택 순서 · 회전 · 제외 이유","제출 검토|쪽 선택 + 이용 조건 → 유효한 제출",
      "작업 진행|작업 번호 + 서버 단계 → 상태와 재시도 안내","악보 작업면|같은 문서·선택 마디 → 악보 · 원본 비교 · 피아노롤",
      "재생·모바일 더보기|공통 명령 → 넓은 화면 도구막대 또는 모바일 메뉴","내보내기|형식 + 파트 → 내보내기 요청"]
      .map(x=>{const [a,b]=x.split("|");return docCard(a,b);}).join("")}
      <div class="fx-banner"><h2>접근성 인수 기준</h2><ul><li>키보드만으로 파일 선택, 쪽수와 제외 이유를 한 번에 읽을 수 있습니다.</li>
      <li>단계 변경은 알리되 매초 타이머를 읽지 않습니다. 완료하면 결과 제목으로 이동합니다.</li>
      <li>파트·마디·음높이·가사를 확인할 대체 구조와 현재 재생 위치를 제공합니다.</li>
      <li>터치 칸 44px 이상, 분할선은 키보드로도 조절합니다.</li>
      <li>대화상자는 제목으로 이동하고 Esc와 닫기를 모두 둡니다.</li></ul></div></section>`);
}

function blankView(): string {
  return docPage("데이터 연결 · 공란 규칙","제출한 파일에서 읽은 값만 화면에 채웁니다. 파일에 없는 항목은 공란으로 둡니다.",`
    <section><h2>파일에 따라 바뀌는 값</h2>${[
      ["파일명 · 쪽수","제출한 파일 그대로. 쪽수는 실제 쪽 수로 셉니다."],["곡 제목 · 부제 · 작곡가","악보에서 읽은 글자만. 없으면 제목 자리 공란."],
      ["템포 · 조성 · 박자","악보 표기 그대로. 템포 표기가 없으면 공란."],["파트명 · 파트 수","파일의 파트 구성 그대로. 이름이 없으면 공란."],
      ["가사 · 코드 기호","읽힌 음절과 기호만. 없는 마디는 비워 둡니다."],["음표 · 마디 · 오선","인식 결과 그대로. 읽지 못한 곳은 빈 마디로 둡니다."],
      ["작업 번호 · 경과 시간","작업이 만들어진 뒤에만 표시합니다."],["다운로드 파일명 · 쪽 번호","곡 제목과 실제 쪽 수에서 만듭니다. 제목이 없으면 파일명 기준."],
    ].map(x=>docCard(x[0],x[1])).join("")}</section>
    <section><div class="fx-banner"><h2>공란 원칙</h2><ul><li>예시 값이나 기본값으로 채우지 않습니다. 제목 없음, 무제 같은 대체 문구도 넣지 않습니다.</li>
    <li>공란인 자리는 자리만 유지합니다. 사용자가 입력하면 그때부터 표시합니다.</li><li>인식이 틀렸을 수 있는 값은 고칠 수 있는 입력 칸으로 보여 줍니다.</li>
    <li>파일을 바꾸면 이전 파일의 값이 남지 않습니다.</li></ul></div>
    <div class="fx-blank-paper"><h2>제목과 템포가 없는 파일의 예시</h2><div class="fx-paper"><div></div><div class="fx-staff"></div><div class="fx-staff"></div></div>
    <p>괄호 표시는 이 명세에서만 쓰는 설명입니다. 실제 화면에는 아무 글자도 넣지 않습니다.</p></div></section>`);
}

function docPage(title: string, sub: string, body: string): string {
  return `<div class="fx-page"><header class="fx-doc-head"><h1>${title}</h1><p>${sub}</p>${button("돌아가기","home")}</header>
    <main class="fx-doc">${body}</main></div>`;
}

function docCard(a: string, b: string): string {
  return `<article class="fx-doc-card"><b>${a}</b><span>${b}</span></article>`;
}

async function acceptFile(file: File): Promise<void> {
  S.file = file;
  S.link = "";
  S.reviewMemo = "";
  S.imageUrl = "";
  const kind = fileKind(file);
  let count = 1;
  if (kind === "PDF") {
    try { count = await countPdfPages(await file.arrayBuffer()); } catch { count = 1; }
  } else if (kind === "이미지") {
    S.imageUrl = URL.createObjectURL(file);
  } else if (kind === "MusicXML") {
    try { await bridge()?.loadXml(await file.text(), file.name); } catch { /* reviewed during conversion */ }
  } else if (kind === "MIDI") {
    try { await bridge()?.loadXml(await midiToMusicXml(await file.arrayBuffer(), file.name), file.name); } catch { /* reviewed during conversion */ }
  }
  S.pages = Array.from({length:Math.max(1,count)},(_,id)=>({id,selected:true,rotation:0,crop:0}));
  rememberFile(file.name);
  go("review");
}

function rememberFile(name: string): void {
  const list = readJson<string[]>("fx-recent", []);
  localStorage.setItem("fx-recent", JSON.stringify([name,...list.filter(x=>x!==name)].slice(0,10)));
}

async function convert(): Promise<void> {
  if (!S.file && !S.link) return;
  S.jobStarted = Date.now(); S.stage = 0; S.done = false; S.error = ""; S.omrJob = null; S.omrIssues = [];
  go("processing");
  try {
    if (S.file) {
      const kind = fileKind(S.file);
      if (kind === "MusicXML") { S.jobId = `job-${crypto.randomUUID().slice(0,6)}`; await progress(1); await bridge()?.loadXml(await S.file.text(), S.file.name); }
      else if (kind === "MIDI") { S.jobId = `job-${crypto.randomUUID().slice(0,6)}`; await progress(1); await bridge()?.loadXml(await midiToMusicXml(await S.file.arrayBuffer(), S.file.name), S.file.name); }
      else if (kind === "PDF" || kind === "이미지") {
        const recognized = await recognizeWithHomr(S.file);
        if (!recognized) return;
      } else {
        S.jobId = `job-${crypto.randomUUID().slice(0,6)}`;
        await progress(1);
        await bridge()?.loadXml(blankScoreXml(), S.file.name);
        S.reviewMemo = `${S.file.name}\n인식 결과가 아직 없어 빈 악보로 시작합니다. 원본을 보며 입력하세요.`;
      }
    } else {
      S.jobId = `job-${crypto.randomUUID().slice(0,6)}`;
      await progress(1);
      await bridge()?.loadXml(blankScoreXml(), S.link);
      S.reviewMemo = `${S.link}\n인식 결과가 아직 없어 빈 악보로 시작합니다. 원본을 보며 입력하세요.`;
    }
    await progress(4);
    S.done = true;
    render();
    requestAnimationFrame(()=>root.querySelector<HTMLButtonElement>('[data-action="editor"]')?.focus());
  } catch (e: unknown) {
    S.error = e instanceof Error ? e.message : "변환하지 못했습니다.";
    render();
  }
}

async function recognizeWithHomr(file: File): Promise<boolean> {
  const selected = S.pages.filter(p => p.selected).map(p => ({ page: p.id + 1, rotation: p.rotation }));
  let job: OmrJob;
  try {
    job = await createOmrJob(file, selected);
  } catch {
    S.jobId = `job-${crypto.randomUUID().slice(0,6)}`;
    await progress(1);
    await bridge()?.loadXml(blankScoreXml(), file.name);
    S.reviewMemo = `${file.name}\n인식 서버에 닿지 않아 빈 악보로 시작합니다. 원본을 보며 입력하세요.`;
    return true;
  }
  S.omrJob = job;
  S.jobId = job.job_id.slice(0, 12);
  render();
  for (;;) {
    const stage = omrStageIndex(job.status);
    if (stage >= 0 && stage !== S.stage) { S.stage = Math.min(3, stage); render(); }
    if (job.status === "ready" || job.status === "needs_review") break;
    if (job.status === "failed") {
      S.error = job.error ? `${job.error.page ? `${job.error.page}쪽: ` : ""}${job.error.message}` : "인식하지 못했습니다.";
      render();
      return false;
    }
    await new Promise<void>(resolve => setTimeout(resolve, 2000));
    job = await getOmrJob(job.job_id);
    S.omrJob = job;
  }
  const xml = await fetchOmrMusicXml(job.job_id);
  await bridge()?.loadXml(xml, file.name);
  const r = job.result;
  S.omrIssues = job.result?.issues ?? [];
  S.reviewMemo = `${file.name}\nHomr 인식 결과입니다${r ? ` · ${r.part_count}파트 · ${r.measure_count}마디 · 음 ${r.note_count}개` : ""}. 원본과 대조해 검수하세요.${job.status === "needs_review" ? "\n일부 쪽은 검수가 필요합니다." : ""}`;
  return true;
}

async function progress(stage: number): Promise<void> {
  await new Promise<void>(resolve=>setTimeout(resolve,240));
  S.stage = stage; render();
}

function startProcessingClock(): void {
  S.timer = window.setInterval(()=>{
    const el = root.querySelector("#fx-elapsed");
    if (el && S.jobStarted) el.textContent = `경과 ${formatTime((Date.now()-S.jobStarted)/1000)}`;
  },1000);
}

function duration(): number {
  const notes = bridge()?.notes() ?? [];
  const beats = Math.max(0,...notes.map(n=>n.start+n.dur));
  return beats / ((S.tempoOverride ?? info().tempo ?? 60) / 60) / S.speed;
}

function ensureAudio(): AudioContext {
  S.audio ??= new AudioContext();
  return S.audio;
}

function tone(midi: number, when = 0, length = .25, gain = .12, pan = 0, reverb = 0): void {
  const ctx = ensureAudio();
  const osc = ctx.createOscillator(), amp = ctx.createGain(), stereo = ctx.createStereoPanner();
  const delay = ctx.createDelay(), feedback = ctx.createGain();
  osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
  amp.gain.setValueAtTime(0.0001, ctx.currentTime + when);
  amp.gain.exponentialRampToValueAtTime(Math.max(.0001,gain*S.master/100),ctx.currentTime+when+.01);
  amp.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+when+length);
  stereo.pan.value = pan / 50;
  delay.delayTime.value = .16; feedback.gain.value = Math.min(.7,reverb/130);
  osc.connect(amp).connect(stereo).connect(ctx.destination);
  if (reverb) stereo.connect(delay).connect(feedback).connect(delay), delay.connect(ctx.destination);
  osc.start(ctx.currentTime+when); osc.stop(ctx.currentTime+when+length+.03);
}

async function togglePlayback(): Promise<void> {
  if (S.playing) { stopPlayback(true); render(); return; }
  const notes = bridge()?.notes() ?? [];
  const bpm = S.tempoOverride ?? info().tempo ?? 60;
  const solo = S.tracks.some(t=>t.solo);
  const ctx = ensureAudio();
  await ctx.resume().catch(()=>undefined);
  // 필요한 음만 먼저 불러온다. 실패한 음은 합성음으로 폴백한다.
  const wanted = new Map<string, Set<number>>();
  for (const n of notes) {
    const t = S.tracks[n.partIndex];
    if (!t || t.mute || t.hidden || (solo && !t.solo)) continue;
    const bank = t.voice || defaultBankForPartName(info().parts[n.partIndex]?.name ?? "");
    if (!wanted.has(bank)) wanted.set(bank, new Set());
    wanted.get(bank)!.add(n.midi);
  }
  await Promise.all([...wanted].map(([bank, midis]) => sharedSampleEngine.preload(ctx, bank, [...midis])));
  S.playing = true; S.playStarted = performance.now();
  const base = ctx.currentTime + 0.05;
  for (const n of notes) {
    const t = S.tracks[n.partIndex] ?? {volume:100,pan:0,reverb:0,mute:false,solo:false,hidden:false,voice:""};
    if (t.mute || t.hidden || (solo && !t.solo)) continue;
    const start = n.start * 60 / bpm / S.speed - S.playOffset;
    if (start < 0) continue;
    const length = n.dur*60/bpm/S.speed;
    const bank = t.voice || defaultBankForPartName(info().parts[n.partIndex]?.name ?? "");
    void sharedSampleEngine.playNote(ctx, ctx.destination, {
      bankId: bank, midi: n.midi, when: base + start, duration: length,
      gain: (t.volume/100) * (S.master/100) * 0.9, pan: t.pan, reverb: t.reverb,
    }).then(ok => { if (!ok && S.playing) tone(n.midi, Math.max(0, base + start - ctx.currentTime), length, t.volume/700, t.pan, t.reverb); });
  }
  animatePlayback();
  render();
}

function stopPlayback(keep: boolean): void {
  if (S.playing && keep) S.playOffset += (performance.now()-S.playStarted)/1000;
  S.playing = false;
  if (S.raf !== null) cancelAnimationFrame(S.raf);
  S.raf = null;
  sharedSampleEngine.stopAll();
  if (S.audio) { void S.audio.close(); S.audio = null; }
}

function animatePlayback(): void {
  if (!S.playing) return;
  const now = S.playOffset + (performance.now()-S.playStarted)/1000;
  if (now >= duration()) { S.playOffset=0; stopPlayback(false); render(); return; }
  root.querySelectorAll(".fx-time").forEach(x=>x.textContent=`${formatTime(now)} / ${formatTime(duration())}`);
  const line = root.querySelector<HTMLElement>(".fx-playhead");
  if (line) line.style.left = `${Math.min(100,now/Math.max(1,duration())*100)}%`;
  S.raf = requestAnimationFrame(animatePlayback);
}

function updateTransport(): void {
  root.querySelectorAll(".fx-time").forEach(x=>x.textContent=`${formatTime(S.playOffset)} / ${formatTime(duration())}`);
}

function openDialog(content: string, wide = false): void {
  S.lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const host = document.createElement("div");
  host.className = "fx-modal-host";
  host.innerHTML = `<div class="fx-modal ${wide?"fx-wide":""}" role="dialog" aria-modal="true">${content}</div>`;
  document.body.append(host);
  host.querySelector<HTMLElement>("h2,input,button")?.focus();
}

function closeDialog(): void {
  document.querySelector(".fx-modal-host")?.remove();
  S.lastFocus?.focus();
}

function downloadDialog(): void {
  const i = info();
  const formats: Format[] = ["PDF","MusicXML","MIDI","Guitar Pro","오디오","영상"];
  openDialog(`<header><h2 tabindex="-1">무엇을 받을까요?</h2>${button("✕ Esc","close")}</header>
    <div class="fx-format-grid">${formats.map(x=>`<button data-format="${x}" class="${S.format===x?"fx-selected":""}"><b>${x}</b><span>${
      x==="PDF"?"인쇄용 악보":x==="MusicXML"?".musicxml · .mxl":x==="MIDI"?"연주 데이터":x==="Guitar Pro"?"타브 악보":x==="오디오"?"연주 녹음":"악보 연주 영상"
    }</span></button>`).join("")}</div>
    <div class="fx-export-body"><section><h3>받을 파트</h3><div class="fx-wrap">
      ${chip("총보","export-score",S.exportPart===null)}${i.parts.map((p,n)=>chip(p.name,`export-part-${n}`,S.exportPart===n)).join("")}
      ${chip("전부 포함","export-all",S.exportPart==="all")}</div>${formatOptions()}</section>
      <aside class="fx-preview"><b>${h(S.localTitle||i.title)}</b><div class="fx-staff"></div><div class="fx-staff"></div><span>1쪽 · ${S.exportPart===null?"총보":S.exportPart==="all"?"전부 포함":h(i.parts[S.exportPart]?.name)}</span></aside></div>
    <footer>${button("취소","close")}${button(exportLabel(),"do-export","fx-primary")}</footer>`,true);
}

function formatOptions(): string {
  if (S.format === "MusicXML") return `<div class="fx-options"><h3>MusicXML 옵션</h3>
    <label><input type="radio" name="mxl" value="plain" ${!S.mxl?"checked":""}> 평문 .musicxml</label>
    <label><input type="radio" name="mxl" value="mxl" ${S.mxl?"checked":""}> 압축 .mxl</label></div>`;
  if (S.format === "PDF") return `<div class="fx-options"><label>종이 크기 <select><option>A4</option><option>Letter</option></select></label>
    <label>방향 <select><option>세로</option><option>가로</option></select></label><label>여백 <input type="number" value="12"></label></div>`;
  if (S.format === "오디오") return `<div class="fx-options"><label>음량 <input id="fx-audio-volume" type="range" min="0" max="100" value="${S.master}"></label></div>`;
  if (S.format === "영상") return `<div class="fx-options"><label>해상도 <select id="fx-video-size"><option>1280×720</option><option>1920×1080</option></select></label></div>`;
  return `<div class="fx-options"><p>${h(S.format)} 형식으로 내보냅니다.</p></div>`;
}

function exportLabel(): string {
  const part = S.exportPart === null ? "총보" : S.exportPart === "all" ? "전부 포함" : info().parts[S.exportPart]?.name ?? "";
  return `${part} ${S.format} 받기`;
}

async function doExport(): Promise<void> {
  const parts = S.exportPart === "all" ? [null,...info().parts.map((_,n)=>n)] : [S.exportPart];
  for (const p of parts) await exportOne(p);
}

async function exportOne(part: number | null): Promise<void> {
  const b = bridge(); if (!b) return;
  const i = info(), base = safeName(S.localTitle || i.title || i.fileName.replace(/\.[^.]+$/,"") || "score");
  const suffix = part === null ? "" : `-${safeName(i.parts[part]?.name || String(part+1))}`;
  if (S.format === "PDF") { b.exportPdf(); return; }
  if (S.format === "MIDI") { b.exportMidi(part); return; }
  const xml = b.musicXmlFor(part);
  if (S.format === "MusicXML") {
    if (S.mxl) downloadBlob(new Blob([musicXmlToMxl(xml) as BlobPart]),`${base}${suffix}.mxl`);
    else downloadBlob(new Blob([xml],{type:"application/vnd.recordare.musicxml+xml"}),`${base}${suffix}.musicxml`);
  } else if (S.format === "Guitar Pro") {
    downloadBlob(new Blob([scoreToGuitarPro(xml,S.localTitle||i.title) as BlobPart]),`${base}${suffix}.gp`);
  } else if (S.format === "오디오") {
    downloadBlob(await renderWav(b.notes(),S.tempoOverride??i.tempo??60,{volume:S.master/100,bankForPart:(idx)=>S.tracks[idx]?.voice || defaultBankForPartName(i.parts[idx]?.name ?? "")}),`${base}${suffix}.wav`);
  } else await exportVideo(`${base}${suffix}.webm`);
}

async function exportVideo(name: string): Promise<void> {
  const canvas = document.createElement("canvas"); canvas.width=1280; canvas.height=720;
  const stream = canvas.captureStream?.(30);
  if (!stream || typeof MediaRecorder === "undefined") { toast("이 브라우저에서는 영상 녹화를 지원하지 않습니다."); return; }
  const ctx=canvas.getContext("2d"); if (!ctx) return;
  const chunks: Blob[]=[]; const rec=new MediaRecorder(stream);
  rec.ondataavailable=e=>chunks.push(e.data); rec.onstop=()=>downloadBlob(new Blob(chunks,{type:"video/webm"}),name);
  rec.start(); const start=performance.now(), len=Math.max(2,duration());
  const frame=():void=>{const t=(performance.now()-start)/1000;ctx.fillStyle="#fff";ctx.fillRect(0,0,1280,720);
    ctx.fillStyle="#1B1B1F";ctx.font="bold 42px sans-serif";ctx.textAlign="center";ctx.fillText(S.localTitle||info().title,640,90);
    ctx.strokeStyle="#777";for(let y=190;y<530;y+=70)for(let q=0;q<5;q++){ctx.beginPath();ctx.moveTo(130,y+q*8);ctx.lineTo(1150,y+q*8);ctx.stroke();}
    ctx.strokeStyle="#1E9E6A";ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(130+t/len*1020,160);ctx.lineTo(130+t/len*1020,570);ctx.stroke();
    if(t<len)requestAnimationFrame(frame);else rec.stop();}; frame();
}

function safeName(s: string): string {
  return s.replace(/[\\/:*?"<>|]/g,"_").trim() || "score";
}

function toast(message: string): void {
  const el=document.createElement("div"); el.className="fx-toast"; el.textContent=message; document.body.append(el);
  window.setTimeout(()=>el.remove(),3000);
}

function mobileSheet(): void {
  openDialog(`<header><h2>더보기</h2>${button("✕","close")}</header>
    <div>${menu("공유","현재 주소","share")}${menu("다운로드","PDF · MusicXML · MIDI","download")}
      ${menu("믹서","파트별 음량 · 솔로","mixer")}${menu("보기","쪽 · 무한 너비 · 무한 높이 · 확대","view-options")}
      ${menu("설정","표시 · 문자 · 배치 · 조판","settings")}${menu("편집","보기 / 편집 전환","toggle-edit")}</div>
    <h3>화면에 보여줄 것</h3><div class="fx-wrap">${chip("악보만","layout-score",S.mobileLayout==="score")}
      ${chip("둘 다","layout-both",S.mobileLayout==="both")}${chip("피아노롤만","layout-roll",S.mobileLayout==="roll")}</div>
    ${menu("악기","숨긴 줄은 소리도 나지 않습니다","instruments")}${menu("재생 속도",`${S.speed}×`,"mixer")}
    ${menu("조옮김","반음 단위 · 되돌리기","transpose")}
    <div class="fx-banner"><b>닫아도 그대로입니다</b><span>재생 위치와 선택한 파트가 유지됩니다.</span></div>`);
}

async function act(action: string): Promise<void> {
  if (action==="home"||action==="editor"||action==="mixer"||action==="settings") {
    if (action==="editor" && !S.done && S.route==="processing") return;
    closeDialog(); go(action as Route); return;
  }
  if (action==="pick") { fileInput.click(); return; }
  if (action==="capture") { captureInput.click(); return; }
  if (action==="sample") { await bridge()?.loadSample(); S.done=true; go("editor"); return; }
  if (action==="download") { downloadDialog(); return; }
  if (action==="close") { closeDialog(); return; }
  if (action==="play") { togglePlayback(); return; }
  if (action==="rewind") { S.playOffset=0; stopPlayback(false); updateTransport(); return; }
  if (action.startsWith("issue-")) { const issue = S.omrIssues[Number(action.slice(6))]; if (issue && issue.part_index >= 0) S.selectedPart = issue.part_index; render(); return; }
  if (action==="convert") { await convert(); return; }
  if (action==="retry") {
    if (S.omrJob && S.file && (S.omrJob.status === "failed" || S.omrJob.status === "needs_review")) {
      S.error = ""; S.done = false; S.jobStarted = Date.now();
      try { S.omrJob = await retryOmrJob(S.omrJob.job_id); } catch { /* fall through to convert */ }
      if (S.omrJob.status !== "failed") { const ok = await recognizeWithHomr(S.file); if (ok) { S.done = true; render(); } return; }
    }
    await convert(); return;
  }
  if (action==="copilot") { bridge()?.openCopilot(); return; }
  if (action==="instruments") { bridge()?.openInstruments(); return; }
  if (action==="score-info") { bridge()?.openScoreInfo(); return; }
  if (action==="roll-open") { S.rollOpen=true; render(); return; }
  if (action==="roll-close") { S.rollOpen=false; render(); return; }
  if (action==="mobile-more") { mobileSheet(); return; }
  if (action==="source") { S.sourceVisible=!S.sourceVisible; render(); return; }
  if (action==="mode-view") { S.viewMode="view"; render(); return; }
  if (action==="mode-edit"||action==="toggle-edit") { S.viewMode="edit"; closeDialog(); render(); return; }
  if (action==="part-score") { S.selectedPart=null; render(); return; }
  if (action.startsWith("part-")) { S.selectedPart=Number(action.slice(5)); render(); return; }
  if (action.startsWith("hide-")) { const n=Number(action.slice(5));S.tracks[n].hidden=!S.tracks[n].hidden;S.tracks[n].mute=S.tracks[n].hidden;render();return; }
  if (action.startsWith("mute-")) { const n=Number(action.slice(5));S.tracks[n].mute=!S.tracks[n].mute;render();return; }
  if (action.startsWith("solo-")) { const n=Number(action.slice(5));S.tracks[n].solo=!S.tracks[n].solo;render();return; }
  if (action.startsWith("speed-")) { S.speed=Number(action.slice(6));render();return; }
  if (action==="metronome") { S.metronome=!S.metronome;render();return; }
  if (action==="fit-page"||action==="fit-width") { S.fit=action==="fit-page"?"page":"width";render();return; }
  if (action.startsWith("layout-")) { S.mobileLayout=action.slice(7) as AppState["mobileLayout"];S.rollOpen=S.mobileLayout!=="score";closeDialog();render();return; }
  if (action==="tempo") { const v=prompt("기준 템포(BPM)",String(S.tempoOverride??info().tempo??""));if(v!==null&&v.trim()&&Number(v)>0)S.tempoOverride=Number(v);render();return; }
  if (action==="transpose") { const v=prompt("옮길 반음 수 (-12~12)","0");if(v!==null){const n=Math.max(-12,Math.min(12,Number(v)));if(Number.isFinite(n))await bridge()?.transposeAll(n);}return; }
  if (action==="difficulty") { S.speed=S.speed===.75?1:.75;root.classList.toggle("fx-easy",S.speed===.75);render();return; }
  if (action==="share") { if(navigator.share)await navigator.share({url:location.href,title:S.localTitle||info().title});else await navigator.clipboard.writeText(location.href);toast("현재 주소를 복사했습니다.");return; }
  if (action==="report") { reportDialog();return; }
  if (action==="tour") { tour(0);return; }
  if (action==="search") { searchDialog();return; }
  if (action==="recent") { recentDialog();return; }
  if (action==="login") { loginDialog();return; }
  if (action==="logout") { localStorage.removeItem("fx-user");render();return; }
  if (action==="help-menu") { openDialog(`<header><h2>도움말</h2>${button("✕","close")}</header>${button("상태 · 접근성 명세","spec")}${button("데이터 연결 · 공란 규칙","blank")}`);return; }
  if (action==="spec"||action==="blank") { closeDialog();go(action as Route);return; }
  if (action==="record") { await record();return; }
  if (action==="check-link") { await checkLink();return; }
  if (action.startsWith("section-")) { document.querySelector(`#fx-section-${action.slice(8)}`)?.scrollIntoView({behavior:"smooth"});return; }
  if (["rotate-left","rotate-right","select-all","page-prev","page-next"].includes(action)) { pageAction(action);return; }
  if (action.startsWith("settings-tab-")) { S.settingsTab=Number(action.slice(13));render();return; }
  if (action.startsWith("profile-")) { applyProfile(action.slice(8));return; }
  if (action==="settings-reset") { resetSettings();return; }
  if (action==="export-score") { S.exportPart=null;closeDialog();downloadDialog();return; }
  if (action==="export-all") { S.exportPart="all";closeDialog();downloadDialog();return; }
  if (action.startsWith("export-part-")) { S.exportPart=Number(action.slice(12));closeDialog();downloadDialog();return; }
  if (action==="do-export") { await doExport();closeDialog();return; }
}

function pageAction(action: string): void {
  if (action==="select-all") S.pages.forEach(p=>p.selected=true);
  const p=S.pages.find(x=>x.selected); if(!p){render();return;}
  if(action==="rotate-left")p.rotation=(p.rotation+270)%360;
  if(action==="rotate-right")p.rotation=(p.rotation+90)%360;
  const i=S.pages.indexOf(p);
  if(action==="page-prev"&&i>0)[S.pages[i-1],S.pages[i]]=[S.pages[i],S.pages[i-1]];
  if(action==="page-next"&&i<S.pages.length-1)[S.pages[i+1],S.pages[i]]=[S.pages[i],S.pages[i+1]];
  render();
}

async function checkLink(): Promise<void> {
  const input=root.querySelector<HTMLInputElement>("#fx-link"); if(!input)return;
  S.link=input.value;
  const error=root.querySelector<HTMLElement>("#fx-link-error");
  try {
    const valid=await validateMediaLink(S.link);
    if(!valid)throw new Error();
    S.file=null;S.pages=[{id:0,selected:true,rotation:0,crop:0}];go("review");
  } catch { if(error)error.textContent="유효한 링크를 넣어 주세요. 입력한 내용은 그대로 남아 있습니다."; }
}

async function record(): Promise<void> {
  if(S.recording){S.recording.stop();return;}
  try {
    const stream=await navigator.mediaDevices.getUserMedia({audio:true});
    S.recordChunks=[];const rec=new MediaRecorder(stream);S.recording=rec;
    rec.ondataavailable=e=>S.recordChunks.push(e.data);
    rec.onstop=()=>{stream.getTracks().forEach(t=>t.stop());S.recording=null;void acceptFile(new File(S.recordChunks,"recording.webm",{type:rec.mimeType}));};
    rec.start();toast("녹음 중입니다. 녹음하기를 다시 눌러 중지하세요.");
  } catch { toast("마이크 권한을 확인해 주세요."); }
}

function reportDialog(): void {
  openDialog(`<header><h2>문제 신고</h2>${button("✕","close")}</header><label>항목 <select id="fx-report-kind"><option>운지</option><option>코드</option><option>양손 분리</option><option>기타</option></select></label>
    <label>내용 <textarea id="fx-report-text"></textarea></label>${button("접수","save-report","fx-primary")}`);
}

function searchDialog(): void {
  openDialog(`<header><h2>검색</h2>${button("✕","close")}</header><input id="fx-search" placeholder="화면 또는 설정 검색"><div id="fx-search-results"></div>`);
}

function recentDialog(): void {
  const list=readJson<string[]>("fx-recent",[]);
  openDialog(`<header><h2>최근 파일</h2>${button("✕","close")}</header>${list.map(x=>`<button class="fx-menu" data-action="close"><b>${h(x)}</b></button>`).join("")}`);
}

function loginDialog(): void {
  openDialog(`<header><h2>로그인</h2>${button("✕","close")}</header><label>이름 <input id="fx-login-name"></label>${button("저장","save-login","fx-primary")}`);
}

function tour(step: number): void {
  const texts=["보기와 편집 모드를 바꿀 수 있습니다.","재생과 템포를 조절할 수 있습니다.","현재 악보와 파트를 고릅니다.","악보 아래에서 피아노롤을 엽니다.","다운로드에서 형식과 파트를 고릅니다."];
  openDialog(`<h2>둘러보기 ${step+1}/5</h2><p>${texts[step]}</p>${step?button("이전",`tour-${step-1}`):""}${step<4?button("다음",`tour-${step+1}`,"fx-primary"):button("끝내기","close","fx-primary")}`);
}

function applyProfile(name: string): void {
  const values=name==="Modern"?["숨김","자동","100"]:name==="Classical"?["표시","고정","90"]:["표시","자동","110"];
  Object.keys(S.settingValues).slice(0,3).forEach((k,n)=>S.settingValues[k]=values[n]??values[0]);
  saveSettings();render();
}

function resetSettings(): void {
  for(const key of Object.keys(S.settingValues))if(key.startsWith(`${S.settingsTab}.`))delete S.settingValues[key];
  saveSettings();render();
}

function saveSettings(): void {
  localStorage.setItem("fx-settings",JSON.stringify(S.settingValues));
  bridge()?.applyDisplaySettings(S.settingValues);
}

function onClick(e: MouseEvent): void {
  const target=e.target instanceof Element?e.target.closest<HTMLElement>("[data-action],[data-page],[data-note],[data-midi],[data-format]"):null;
  if(!target)return;
  if(target.dataset.action){const a=target.dataset.action;if(a==="save-login"){const v=document.querySelector<HTMLInputElement>("#fx-login-name")?.value.trim();if(v)localStorage.setItem("fx-user",v);closeDialog();render();return;}
    if(a==="save-report"){const reports=readJson<unknown[]>("fx-reports",[]);reports.push({kind:document.querySelector<HTMLSelectElement>("#fx-report-kind")?.value,text:document.querySelector<HTMLTextAreaElement>("#fx-report-text")?.value,time:Date.now()});localStorage.setItem("fx-reports",JSON.stringify(reports));closeDialog();toast("접수했습니다.");return;}
    if(a.startsWith("tour-")){closeDialog();tour(Number(a.slice(5)));return;}void act(a);return;}
  if(target.dataset.page!==undefined){const p=S.pages.find(x=>x.id===Number(target.dataset.page));if(p)p.selected=!p.selected;render();return;}
  if(target.dataset.note!==undefined){const n=bridge()?.notes()[Number(target.dataset.note)];if(n)tone(n.midi);return;}
  if(target.dataset.midi!==undefined){tone(Number(target.dataset.midi));return;}
  if(target.dataset.format){S.format=target.dataset.format as Format;closeDialog();downloadDialog();}
}

function onInput(e: Event): void {
  const t=e.target;
  if(!(t instanceof HTMLInputElement||t instanceof HTMLSelectElement||t instanceof HTMLTextAreaElement))return;
  if(t.id==="fx-rights"&&t instanceof HTMLInputElement){const btn=root.querySelector<HTMLButtonElement>("#fx-convert"),reason=root.querySelector("#fx-rights-reason");if(btn)btn.disabled=!t.checked;if(reason)reason.textContent=t.checked?"":"권리를 확인하면 변환 버튼이 켜집니다.";return;}
  if(t.dataset.pageCrop){const p=S.pages.find(x=>x.id===Number(t.dataset.pageCrop));if(p)p.crop=Number(t.value);return;}
  if(t.dataset.speed!==undefined){S.speed=Number(t.value);const o=t.parentElement?.querySelector("output");if(o)o.value=`${S.speed}×`;return;}
  if(t.dataset.mix){const [kind,indexText]=t.dataset.mix.split("-"),value=Number(t.value),index=Number(indexText);if(kind==="master")S.master=value;else{const track=S.tracks[index];if(track){if(kind==="pan")track.pan=value;if(kind==="reverb")track.reverb=value;if(kind==="volume")track.volume=value;}}const o=t.parentElement?.querySelector("output");if(o)o.value=String(value);return;}
  if(t.dataset.voice){S.tracks[Number(t.dataset.voice)].voice=t.value;return;}
  if(t.dataset.setting){S.settingValues[t.dataset.setting]=t.value;saveSettings();return;}
  if(t.id==="fx-setting-search"){const q=t.value.toLowerCase();root.querySelectorAll<HTMLElement>(".fx-setting-row").forEach(r=>r.hidden=!!q&&!r.dataset.search?.includes(q));root.querySelectorAll<HTMLElement>("[data-setting-group]").forEach(g=>g.hidden=!g.querySelector(".fx-setting-row:not([hidden])"));return;}
  if(t.id==="fx-search"){const q=t.value.toLowerCase(),results=document.querySelector("#fx-search-results");if(results){const routes=["홈","편집기","믹서","설정","상태 · 접근성 명세","데이터 연결 · 공란 규칙"];results.innerHTML=routes.filter(x=>x.toLowerCase().includes(q)).map(x=>`<p>${h(x)}</p>`).join("");}return;}
  if(t.name==="mxl"){S.mxl=t.value==="mxl";}
}

function onDoubleClick(e: MouseEvent): void {
  const t=e.target;if(!(t instanceof HTMLInputElement)||!t.dataset.mix)return;
  t.value=t.dataset.reset??"0";t.dispatchEvent(new Event("input",{bubbles:true}));
}

function installCss(): void {
  const style=document.createElement("style");style.id="fx-style";style.textContent=`
  body.figma-mode{margin:0;color:#1B1B1F;background:#fff;font-family:"Noto Sans KR",sans-serif}
  body.figma-mode > .float-panel{display:none!important}
  body.figma-mode #top-bar,body.figma-mode #menu-bar,body.figma-mode #pill-toolbar,body.figma-mode #shell-ribbon,
  body.figma-mode #score-tabs,body.figma-mode #file-row,body.figma-mode #status-bar,body.figma-mode #shell-status,
  body.figma-mode #verify,body.figma-mode #banner{display:none!important}
  #figma-app{min-height:100vh}*{box-sizing:border-box}button,input,select,textarea{font:inherit}button{cursor:pointer}
  .fx-page{min-height:100vh}.fx-top,.fx-tools,.fx-mixer-head,.fx-settings-head,.fx-doc-head{display:flex;align-items:center;gap:22px;padding:16px 36px;border-bottom:1px solid #D9D9DE;background:#fff}
  .fx-top nav{display:flex;gap:20px}.fx-top button,.fx-logo{border:0;background:none}.fx-logo{font-weight:800}.fx-grow{flex:1}
  .fx-btn,.fx-chip{min-height:38px;border:1px solid #D9D9DE;border-radius:999px;background:#fff;padding:8px 16px}
  .fx-primary,.fx-selected{background:#1565C0!important;color:#fff!important;border-color:#1565C0!important}.fx-disabled{pointer-events:none;opacity:.45}
  .fx-home{display:flex;flex-direction:column;align-items:center;gap:22px;padding:42px max(22px,15vw)}h1{font-size:36px;margin:.3em 0}h2{margin:.4em 0}
  .fx-home h1{font-size:46px;text-align:center}.fx-lead{max-width:820px;text-align:center;color:#5A5A63}.fx-wrap{display:flex;gap:8px;flex-wrap:wrap}
  .fx-input-card{width:min(950px,100%);padding:22px;background:#F2F2F4;border-radius:20px}.fx-drop{width:100%;min-height:210px;border:1px dashed #B9C6D6;border-radius:14px;background:#fff;display:flex;flex-direction:column;gap:10px;align-items:center;justify-content:center}
  .fx-row{display:flex;gap:12px;margin-top:14px}.fx-row input{flex:1}.fx-error{color:#B3261E}.fx-secondary{display:grid;grid-template-columns:1fr 1fr;gap:12px;width:min(950px,100%)}
  .fx-secondary button,.fx-doc-card{display:flex;flex-direction:column;gap:6px;text-align:left;padding:18px;border:1px solid #D9D9DE;border-radius:14px;background:#fff}
  .fx-home-nav{position:sticky;bottom:0;display:flex;gap:8px;padding:14px 36px;background:#F0F4F9;overflow:auto}.fx-sections{padding:30px max(24px,12vw)}.fx-sections section{padding:28px 0;border-bottom:1px solid #D9D9DE}.fx-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.fx-grid article{padding:24px;background:#F5F5F5;border-radius:14px}
  .fx-review{display:grid;grid-template-columns:minmax(0,1fr) 430px;gap:36px;padding:36px 56px}.fx-banner{display:flex;flex-direction:column;gap:5px;padding:18px;background:#E3EEFA;border-radius:14px}.fx-tray{display:flex;gap:14px;overflow:auto;padding:20px 0}
  .fx-thumb{min-width:145px;height:190px;border:2px solid #D9D9DE;border-radius:12px;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px}.fx-thumb.fx-on{border-color:#1565C0}.fx-thumb img{max-width:100%;max-height:130px}
  .fx-panel{padding:24px;background:#F5F5F5;border-radius:18px}.fx-fact{display:grid;grid-template-columns:92px 1fr;gap:12px;padding:10px 0}.fx-check{display:flex;flex-wrap:wrap;gap:8px;margin:18px 0}.fx-check small{width:100%;color:#5A5A63}.fx-warn{color:#8A5A00}
  .fx-processing{display:flex;flex-direction:column;gap:22px;padding:44px max(24px,21vw)}.fx-stage{display:flex;flex-direction:column;padding:12px;opacity:.45}.fx-stage.fx-active,.fx-stage.fx-complete{opacity:1}.fx-stage.fx-complete b{color:#1E7A46}progress{width:100%}.fx-fail{padding:20px;background:#FBE9E7;border-radius:14px}
  .fx-tools{padding:10px 18px}.fx-transport{flex:1;display:flex;justify-content:center;align-items:center;gap:10px;padding:6px 12px;background:#ECECEF;border-radius:999px}.fx-editor{height:100dvh;display:flex;flex-direction:column;overflow:hidden}.fx-tools{flex:none}.fx-editor-body{flex:1;min-height:0;display:flex}.fx-rail{width:76px;flex:none;display:flex;flex-direction:column;gap:12px;padding:18px 6px;background:#F5F5F5}.fx-rail button{white-space:pre;border:0;background:none;min-height:55px;line-height:1.45;padding:6px 2px;font-size:12px;text-align:center}
  .fx-score-panel{width:310px;padding:20px;border-right:1px solid #D9D9DE;overflow:auto}.fx-score-panel.fx-collapsed{display:none}.fx-title{border:0;background:none;font-size:19px;font-weight:800;text-align:left}.fx-review-box{margin:14px 0;padding:16px;background:#FFF3D6;border-radius:14px}.fx-menu{width:100%;display:flex;flex-direction:column;align-items:flex-start;gap:3px;padding:12px;border:0;background:#fff;border-radius:10px}.fx-menu:hover{background:#F5F5F5}.fx-menu span{color:#5A5A63;font-size:13px}
  .fx-work{display:flex;flex:1;min-width:0;min-height:0;flex-direction:column;background:#E9E9EC}.fx-score-wrap{display:flex;flex:1 1 auto;min-height:120px;overflow:auto;justify-content:center;align-items:flex-start;padding:18px}.fx-score-wrap #fx-editor-host{display:flex;width:min(100%,1050px);height:100%;min-width:0;min-height:0;background:#fff}.fx-score-wrap #fx-editor-host>main{width:100%;height:100%;min-width:0;min-height:0}.fx-score-wrap #fx-editor-host .canvas-column{min-width:0;min-height:0}.fx-fit-width #fx-editor-host{width:100%}.fx-easy #fx-editor-host{zoom:1.2}.fx-source{width:40%;background:#fff;margin-right:12px;padding:15px}.fx-source img{max-width:100%}
  .fx-rollbar,.fx-roll header{display:flex;flex:0 0 auto;align-items:center;gap:14px;padding:9px 18px;background:#0A0A0A;color:#fff}.fx-rollbar span,.fx-roll header span{flex:1;color:#C9C9CF}.fx-divider{flex:0 0 auto;text-align:center;padding:8px;background:#fff;border-block:1px solid #D9D9DE;cursor:ns-resize}.fx-roll{display:flex;flex:0 1 auto;flex-direction:column;max-height:45vh;min-height:160px;box-sizing:border-box;overflow:hidden;background:#0A0A0A;color:#fff}.fx-note-area{flex:1 1 auto;min-height:0;position:relative}.fx-note{position:absolute;height:6px;border:0;border-radius:4px}.fx-playhead{position:absolute;left:0;top:0;bottom:0;width:2px;background:#fff}.fx-keys{display:flex;flex:0 0 58px;height:58px;background:#fff}.fx-keys button{flex:1;border:1px solid #aaa;background:#fff;padding:0}.fx-keys button.black{background:#111;height:65%;z-index:2}
  .fx-mixer-head p{flex:1}.fx-mixer{display:grid;grid-template-columns:390px 1fr;gap:28px;padding:20px 40px}.fx-speed{font-size:26px}.fx-tracks{display:flex;flex-direction:column;gap:12px}.fx-track{padding:16px;border:1px solid #D9D9DE;border-radius:14px}.fx-track header{display:flex;align-items:center;gap:10px}.fx-track header>div,.fx-track header>b{flex:1}.fx-track label{display:inline-flex;align-items:center;gap:8px;margin:12px 20px 0 0}
  .fx-tabs,.fx-settings-tools{display:flex;gap:10px;padding:16px 40px}.fx-settings-tools input{flex:1}.fx-settings-list{padding:0 40px 40px}.fx-settings-list section{margin:18px 0}.fx-setting-row{display:grid;grid-template-columns:1fr 280px;align-items:center;padding:14px;border-top:1px solid #D9D9DE}.fx-setting-row span{display:flex;flex-direction:column}.fx-setting-row small{color:#5A5A63}
  .fx-doc-head{align-items:flex-start;flex-direction:column;position:relative}.fx-doc-head .fx-btn{position:absolute;right:40px;top:35px}.fx-doc{display:grid;grid-template-columns:1fr 1fr;gap:28px;padding:20px 44px}.fx-doc-card{margin:8px 0}.fx-blank-paper{padding:20px;background:#F5F5F5;border-radius:16px}.fx-paper{height:300px;padding:60px;background:#fff}.fx-staff{height:45px;margin:35px 0;background:repeating-linear-gradient(#fff 0 8px,#8A8A93 8px 9px)}
  .fx-modal-host{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;padding:24px;background:#0008}.fx-modal{width:min(560px,100%);max-height:90vh;overflow:auto;padding:26px;background:#fff;border-radius:20px;box-shadow:0 20px 60px #0004}.fx-modal.fx-wide{width:min(1200px,100%)}.fx-modal>header,.fx-modal>footer{display:flex;align-items:center;justify-content:space-between;gap:12px}.fx-format-grid{display:grid;grid-template-columns:repeat(6,1fr);gap:10px;margin:20px 0}.fx-format-grid button{min-height:100px;border:1px solid #D9D9DE;border-radius:14px;background:#fff;display:flex;flex-direction:column;justify-content:center}.fx-export-body{display:grid;grid-template-columns:1fr 360px;gap:28px}.fx-options{margin:20px 0;padding:18px;background:#F5F5F5;border-radius:14px}.fx-preview{height:370px;padding:20px;border:1px solid #D9D9DE;text-align:center}.fx-modal footer{justify-content:flex-end}.fx-modal input,.fx-modal textarea,.fx-modal select{width:100%;min-height:44px;margin:6px 0 14px}
  .fx-toast{position:fixed;z-index:20000;left:50%;bottom:30px;transform:translateX(-50%);padding:12px 20px;background:#101012;color:#fff;border-radius:999px}.fx-mobile-head,.fx-mobile-bottom{display:none}
  input,select,textarea{min-height:40px;border:1px solid #D9D9DE;border-radius:9px;padding:8px}textarea{min-height:110px}
  @media(max-width:640px){
    .fx-tools,.fx-rail,.fx-score-panel{display:none!important}.fx-editor-body{flex:1;min-height:0}.fx-mobile-head,.fx-mobile-bottom{flex:none}.fx-mobile-head{display:flex;flex-direction:column;gap:9px;padding:12px 16px;background:#fff}.fx-mobile-head>div{display:flex;gap:8px;align-items:center}.fx-mobile-head strong{flex:1}.fx-mobile-head button{min-height:44px}
    .fx-work{width:100%}.fx-score-wrap{padding:0}.fx-score-wrap #fx-editor-host{width:100%;height:100%}.fx-rollbar{min-height:50px}.fx-mobile-bottom{display:flex;flex-direction:column;padding:10px 18px;background:#fff}.fx-mobile-bottom>div{display:flex;justify-content:center;gap:16px;align-items:center}.fx-mobile-bottom button{min-height:44px}
    .fx-review,.fx-mixer,.fx-doc{grid-template-columns:1fr;padding:20px}.fx-top{padding:12px}.fx-top nav{display:none}.fx-home{padding:28px 16px}.fx-home h1{font-size:34px}.fx-secondary,.fx-grid{grid-template-columns:1fr}.fx-home-nav{padding:10px}.fx-format-grid{grid-template-columns:repeat(2,1fr)}.fx-export-body{grid-template-columns:1fr}.fx-preview{display:none}.fx-mixer-head{flex-wrap:wrap;padding:16px}.fx-mixer{padding:14px}.fx-settings-head,.fx-tabs,.fx-settings-tools,.fx-settings-list{padding:12px}.fx-setting-row{grid-template-columns:1fr;gap:8px}.fx-doc-head{padding:20px}.fx-doc-head .fx-btn{position:static}.fx-source{position:absolute;z-index:3;width:90%;height:80%}
    .fx-editor:has(.fx-roll) .fx-score-wrap{display:${S.mobileLayout==="roll"?"none":"flex"}}.fx-editor:has(.fx-roll) .fx-roll{display:${S.mobileLayout==="score"?"none":"block"};height:${S.mobileLayout==="roll"?"100%":`${S.rollHeight}px`}!important}
  }`;
  document.head.append(style);
}

export function initFigmaShell(): void {
  if (document.getElementById("figma-app")) return;
  document.body.classList.add("figma-mode");
  root=document.createElement("div");root.id="figma-app";document.body.prepend(root);
  fileInput=document.createElement("input");fileInput.type="file";fileInput.hidden=true;
  fileInput.accept=".pdf,image/*,.musicxml,.xml,.mxl,.mid,.midi,audio/*,video/*";
  captureInput=document.createElement("input");captureInput.type="file";captureInput.accept="image/*";captureInput.capture="environment";captureInput.hidden=true;
  document.body.append(fileInput,captureInput);
  installCss();
  fileInput.addEventListener("change",()=>{const f=fileInput.files?.[0];if(f)void acceptFile(f);fileInput.value="";});
  captureInput.addEventListener("change",()=>{const f=captureInput.files?.[0];if(f)void acceptFile(f);captureInput.value="";});
  document.addEventListener("click",onClick);
  document.addEventListener("input",onInput);
  document.addEventListener("change",onInput);
  document.addEventListener("dblclick",onDoubleClick);
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&document.querySelector(".fx-modal-host"))closeDialog();
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"){e.preventDefault();searchDialog();}
    if(e.target instanceof HTMLElement&&e.target.classList.contains("fx-divider")&&(e.key==="ArrowUp"||e.key==="ArrowDown")){e.preventDefault();S.rollHeight=Math.max(160,Math.min(520,S.rollHeight+(e.key==="ArrowUp"?10:-10)));render();}
  });
  let dragging=false,lastY=0;
  document.addEventListener("pointerdown",e=>{if(e.target instanceof HTMLElement&&e.target.classList.contains("fx-divider")){dragging=true;lastY=e.clientY;e.target.setPointerCapture(e.pointerId);}});
  document.addEventListener("pointermove",e=>{if(dragging){S.rollHeight=Math.max(160,Math.min(520,S.rollHeight+lastY-e.clientY));lastY=e.clientY;const roll=root.querySelector<HTMLElement>(".fx-roll");if(roll)roll.style.height=`${S.rollHeight}px`;}});
  document.addEventListener("pointerup",()=>{dragging=false;});
  root.addEventListener("dragover",e=>e.preventDefault());
  root.addEventListener("drop",e=>{e.preventDefault();const f=e.dataTransfer?.files[0];if(f)void acceptFile(f);});
  window.addEventListener("hashchange",render);
  if(!location.hash)history.replaceState(null,"","#/home");
  render();
}
