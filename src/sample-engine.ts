export interface SampleVariant {
  url: string;
  contentType: string;
  bytes?: number;
  hash?: string;
}

export interface SampleZone {
  /** 일반 뱅크는 MIDI 번호, 타악기 뱅크(perc/lm2)는 샘플 이름 */
  root: number | string;
  velocityRange?: [number, number];
  variants: SampleVariant[];
}

export interface SampleManifest {
  formatVersion: number;
  id: string;
  setVersion?: string;
  envelope?: string;
  attackSeconds?: number;
  releaseSeconds?: number;
  gain?: number;
  resumable?: boolean;
  samples: SampleZone[];
}

export interface BankInfo {
  id: string;
  name: string;
  gmProgram: number | null;
  kind: "piano" | "gm" | "percussion";
}

const GM_BANK_IDS = [
  "gm/electric_grand_piano",
  "gm/honkytonk_piano",
  "gm/electric_piano_1",
  "gm/electric_piano_2",
  "gm/harpsichord",
  "gm/clavinet",
  "gm/celesta",
  "gm/glockenspiel",
  "gm/music_box",
  "gm/vibraphone",
  "gm/marimba",
  "gm/xylophone",
  "gm/tubular_bells",
  "gm/dulcimer",
  "gm/drawbar_organ",
  "gm/percussive_organ",
  "gm/rock_organ",
  "gm/church_organ",
  "gm/reed_organ",
  "gm/accordion",
  "gm/harmonica",
  "gm/tango_accordion",
  "gm/acoustic_guitar_nylon",
  "gm/acoustic_guitar_steel",
  "gm/electric_guitar_jazz",
  "gm/electric_guitar_clean",
  "gm/electric_guitar_muted",
  "gm/overdriven_guitar",
  "gm/distortion_guitar",
  "gm/guitar_harmonics",
  "gm/acoustic_bass",
  "gm/electric_bass_finger",
  "gm/electric_bass_pick",
  "gm/fretless_bass",
  "gm/slap_bass_1",
  "gm/slap_bass_2",
  "gm/synth_bass_1",
  "gm/synth_bass_2",
  "gm/violin",
  "gm/viola",
  "gm/cello",
  "gm/contrabass",
  "gm/tremolo_strings",
  "gm/pizzicato_strings",
  "gm/orchestral_harp",
  "gm/timpani",
  "gm/string_ensemble_1",
  "gm/string_ensemble_2",
  "gm/synth_strings_1",
  "gm/synth_strings_2",
  "gm/choir_aahs",
  "gm/voice_oohs",
  "gm/synth_choir",
  "gm/orchestra_hit",
  "gm/trumpet",
  "gm/trombone",
  "gm/tuba",
  "gm/muted_trumpet",
  "gm/french_horn",
  "gm/brass_section",
  "gm/synth_brass_1",
  "gm/synth_brass_2",
  "gm/soprano_sax",
  "gm/alto_sax",
  "gm/tenor_sax",
  "gm/baritone_sax",
  "gm/oboe",
  "gm/english_horn",
  "gm/bassoon",
  "gm/clarinet",
  "gm/piccolo",
  "gm/flute",
  "gm/recorder",
  "gm/pan_flute",
  "gm/blown_bottle",
  "gm/shakuhachi",
  "gm/whistle",
  "gm/ocarina",
  "gm/lead_1_square",
  "gm/lead_2_sawtooth",
  "gm/lead_3_calliope",
  "gm/lead_4_chiff",
  "gm/lead_5_charang",
  "gm/lead_6_voice",
  "gm/lead_7_fifths",
  "gm/lead_8_bass__lead",
  "gm/pad_1_new_age",
  "gm/pad_2_warm",
  "gm/pad_3_polysynth",
  "gm/pad_4_choir",
  "gm/pad_5_bowed",
  "gm/pad_6_metallic",
  "gm/pad_7_halo",
  "gm/pad_8_sweep",
  "gm/fx_1_rain",
  "gm/fx_2_soundtrack",
  "gm/fx_3_crystal",
  "gm/fx_4_atmosphere",
  "gm/fx_5_brightness",
  "gm/fx_6_goblins",
  "gm/fx_7_echoes",
  "gm/fx_8_scifi",
  "gm/sitar",
  "gm/banjo",
  "gm/shamisen",
  "gm/koto",
  "gm/kalimba",
  "gm/bagpipe",
  "gm/fiddle",
  "gm/shanai",
  "gm/tinkle_bell",
  "gm/agogo",
  "gm/steel_drums",
  "gm/woodblock",
  "gm/taiko_drum",
  "gm/melodic_tom",
  "gm/synth_drum",
  "gm/reverse_cymbal",
  "gm/guitar_fret_noise",
  "gm/breath_noise",
  "gm/seashore",
  "gm/bird_tweet",
  "gm/telephone_ring",
  "gm/helicopter",
  "gm/applause",
  "gm/gunshot",
] as const;

const WORD_NAMES: Readonly<Record<string, string>> = {
  aahs: "Aahs",
  fx: "FX",
  gm: "GM",
  honkytonk: "Honky-Tonk",
  lm2: "LM-2",
  nylon: "Nylon",
  oohs: "Oohs",
  scifi: "Sci-Fi",
  sax: "Sax",
};

function humanizeBankId(id: string): string {
  const rawName = id.startsWith("gm/") ? id.slice(3) : id;
  const words = rawName.split("_").filter(Boolean);

  return words
    .map((word) => {
      const known = WORD_NAMES[word.toLowerCase()];
      if (known !== undefined) {
        return known;
      }
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

export const PERCUSSION_BANK_ID = "perc/lm2";

export const BANKS: BankInfo[] = [
  {
    id: "splendid-grand-piano",
    name: "Grand Piano",
    gmProgram: 0,
    kind: "piano",
  },
  ...GM_BANK_IDS.map(
    (id, index): BankInfo => ({
      id,
      name: humanizeBankId(id),
      gmProgram: index + 2,
      kind: "gm",
    }),
  ),
  {
    id: PERCUSSION_BANK_ID,
    name: "Percussion (LM-2)",
    gmProgram: null,
    kind: "percussion",
  },
];

const BANKS_BY_ID = new Map(BANKS.map((bank) => [bank.id, bank]));
const BANKS_BY_PROGRAM = new Map<number, BankInfo>();

for (const bank of BANKS) {
  if (bank.gmProgram !== null) {
    BANKS_BY_PROGRAM.set(bank.gmProgram, bank);
  }
}

export function bankById(id: string): BankInfo | null {
  return BANKS_BY_ID.get(id) ?? null;
}

export function bankForGmProgram(program: number): BankInfo | null {
  if (!Number.isInteger(program) || program < 0 || program > 127) {
    return null;
  }

  if (program === 1) {
    return BANKS_BY_PROGRAM.get(0) ?? null;
  }

  return BANKS_BY_PROGRAM.get(program) ?? null;
}

export function defaultBankForPartName(name: string): string {
  const normalized = name.trim().toLocaleLowerCase();

  if (
    /(percussion|타악|drum|드럼|리듬)/i.test(normalized)
  ) {
    return PERCUSSION_BANK_ID;
  }

  if (/(piano|피아노|건반|keyboard)/i.test(normalized)) {
    return "splendid-grand-piano";
  }

  if (/(contrabass|double\s*bass|콘트라베이스|더블\s*베이스)/i.test(normalized)) {
    return "gm/contrabass";
  }

  if (/(cello|첼로)/i.test(normalized)) {
    return "gm/cello";
  }

  if (/(violin|바이올린)/i.test(normalized)) {
    return "gm/violin";
  }

  if (/(viola|비올라)/i.test(normalized)) {
    return "gm/viola";
  }

  if (/(strings?|현악)/i.test(normalized)) {
    return "gm/string_ensemble_1";
  }

  if (
    /(soprano|alto|tenor|bass|choir|voice|합창|소프라노|알토|테너|베이스|성악)/i.test(
      normalized,
    )
  ) {
    return "gm/choir_aahs";
  }

  if (/(flute|플루트)/i.test(normalized)) {
    return "gm/flute";
  }

  if (/(clarinet|클라리넷)/i.test(normalized)) {
    return "gm/clarinet";
  }

  if (/(trumpet|트럼펫)/i.test(normalized)) {
    return "gm/trumpet";
  }

  if (/(horn|호른)/i.test(normalized)) {
    return "gm/french_horn";
  }

  if (/(organ|오르간)/i.test(normalized)) {
    return "gm/church_organ";
  }

  if (/(guitar|기타)/i.test(normalized)) {
    return "gm/acoustic_guitar_nylon";
  }

  if (/(harp|하프)/i.test(normalized)) {
    return "gm/orchestral_harp";
  }

  if (/(timpani|팀파니)/i.test(normalized)) {
    return "gm/timpani";
  }

  return "splendid-grand-piano";
}

export function samplesBaseUrl(): string {
  const meta = import.meta as ImportMeta & {
    env?: {
      VITE_SAMPLES_BASE_URL?: unknown;
    };
  };
  const configured = meta.env?.VITE_SAMPLES_BASE_URL;
  const base =
    typeof configured === "string" && configured.length > 0
      ? configured
      : "/samples";

  const trimmed = base.replace(/\/+$/, "");
  return trimmed || "/";
}

export function pickVariant(
  variants: SampleVariant[],
  canPlay: (contentType: string) => boolean,
): SampleVariant | null {
  const playable = (variant: SampleVariant): boolean => {
    try {
      return canPlay(variant.contentType);
    } catch {
      return false;
    }
  };

  const ogg = variants.find(
    (variant) =>
      variant.contentType.toLocaleLowerCase().includes("ogg") &&
      playable(variant),
  );
  if (ogg !== undefined) {
    return ogg;
  }

  const mp4 = variants.find((variant) => {
    const type = variant.contentType.toLocaleLowerCase();
    return (type.includes("mp4") || type.includes("m4a")) && playable(variant);
  });
  if (mp4 !== undefined) {
    return mp4;
  }

  return variants.find(playable) ?? null;
}

function normalizedVelocity(velocity: number): number {
  if (!Number.isFinite(velocity)) {
    return 96;
  }
  return Math.max(0, Math.min(127, velocity));
}

export function pickZone(
  manifest: SampleManifest,
  midi: number,
  velocity = 96,
): SampleZone | null {
  if (manifest.samples.length === 0) {
    return null;
  }

  const effectiveVelocity = normalizedVelocity(velocity);
  const velocityMatches = manifest.samples.filter((zone) => {
    if (zone.velocityRange === undefined) {
      return false;
    }

    const [low, high] = zone.velocityRange;
    return effectiveVelocity >= low && effectiveVelocity <= high;
  });

  const numeric = manifest.samples.filter(
    (zone): zone is SampleZone & { root: number } => typeof zone.root === "number",
  );
  if (numeric.length === 0) {
    return null;
  }
  const velocityNumeric = velocityMatches.filter(
    (zone): zone is SampleZone & { root: number } => typeof zone.root === "number",
  );
  const candidates = velocityNumeric.length > 0 ? velocityNumeric : numeric;

  let best = candidates[0] ?? null;
  if (best === null) {
    return null;
  }

  for (const zone of candidates.slice(1)) {
    const distance = Math.abs(zone.root - midi);
    const bestDistance = Math.abs(best.root - midi);

    if (
      distance < bestDistance ||
      (distance === bestDistance && zone.root < best.root)
    ) {
      best = zone;
    }
  }

  return best;
}

/** GM 타악기 MIDI 노트 -> perc/lm2 샘플 이름 (percussion-note-map.tsv) */
export const PERCUSSION_NOTE_MAP: Record<number, string> = {
  35: "kick-alt", 36: "kick", 37: "stick-m", 38: "snare-m", 39: "clap",
  40: "snare-h", 41: "tom-ll", 42: "hhclosed", 43: "tom-l", 44: "hhclosed-short",
  45: "tom-l", 46: "hhopen", 47: "tom-m", 48: "tom-h", 49: "crash",
  50: "tom-hh", 51: "ride", 52: "crash", 53: "ride", 54: "tambourine",
  55: "crash", 56: "cowbell", 57: "crash", 58: "cabasa", 59: "ride",
  60: "conga-h", 61: "conga-m", 62: "conga-hh", 63: "conga-h", 64: "conga-l",
  65: "tom-hh", 66: "tom-h", 67: "cowbell", 68: "cowbell", 69: "cabasa",
  70: "cabasa", 71: "tambourine", 72: "tambourine", 73: "cabasa", 74: "cabasa",
  75: "stick-h", 76: "stick-h", 77: "stick-l", 78: "conga-hh", 79: "conga-h",
  80: "stick-h", 81: "tambourine",
};

export function pickPercussionZone(
  manifest: SampleManifest,
  midi: number,
): SampleZone | null {
  const name = PERCUSSION_NOTE_MAP[Math.round(midi)];
  if (!name) return null;
  return manifest.samples.find((zone) => zone.root === name) ?? null;
}

export interface LoadedSample {
  buffer: AudioBuffer;
  playbackRate: number;
  gain: number;
  attackSeconds: number;
  releaseSeconds: number;
}

export interface PlayNoteOptions {
  bankId: string;
  midi: number;
  when: number;
  duration: number;
  gain?: number;
  pan?: number;
  reverb?: number;
  velocity?: number;
}

interface ActiveSource {
  source: AudioBufferSourceNode;
  cleanup: () => void;
}

function joinUrl(...parts: string[]): string {
  return parts
    .map((part, index) =>
      index === 0 ? part.replace(/\/+$/, "") : part.replace(/^\/+|\/+$/g, ""),
    )
    .filter((part, index) => part.length > 0 || index === 0)
    .join("/");
}

function defaultCanPlay(contentType: string): boolean {
  if (typeof document === "undefined") {
    const type = contentType.toLocaleLowerCase();
    return (
      type.includes("ogg") ||
      type.includes("mp4") ||
      type.includes("m4a")
    );
  }

  try {
    return document.createElement("audio").canPlayType(contentType) !== "";
  } catch {
    return false;
  }
}

export class SampleEngine {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly canPlay: (contentType: string) => boolean;
  private readonly manifestCache = new Map<
    string,
    Promise<SampleManifest | null>
  >();
  private readonly audioCache = new Map<
    string,
    Promise<AudioBuffer | null>
  >();
  private readonly activeSources = new Set<ActiveSource>();

  constructor(opts?: {
    baseUrl?: string;
    fetchFn?: typeof fetch;
    canPlay?: (contentType: string) => boolean;
  }) {
    const configuredBase = opts?.baseUrl ?? samplesBaseUrl();
    this.baseUrl = configuredBase.replace(/\/+$/, "") || "/";
    this.fetchFn = opts?.fetchFn ?? fetch;
    this.canPlay = opts?.canPlay ?? defaultCanPlay;
  }

  async loadManifest(bankId: string): Promise<SampleManifest | null> {
    const cached = this.manifestCache.get(bankId);
    if (cached !== undefined) {
      return cached;
    }

    const request = (async (): Promise<SampleManifest | null> => {
      try {
        const url = joinUrl(this.baseUrl, bankId, "manifest-v2.json");
        const response = await this.fetchFn(url);

        if (!response.ok) {
          return null;
        }

        const value: unknown = await response.json();
        if (!this.isManifest(value)) {
          return null;
        }

        return value;
      } catch {
        return null;
      }
    })();

    this.manifestCache.set(bankId, request);
    return request;
  }

  async bufferFor(
    ctx: BaseAudioContext,
    bankId: string,
    midi: number,
    velocity = 96,
  ): Promise<LoadedSample | null> {
    try {
      const manifest = await this.loadManifest(bankId);
      if (manifest === null) {
        return null;
      }

      const zone = bankId === PERCUSSION_BANK_ID
        ? pickPercussionZone(manifest, midi)
        : pickZone(manifest, midi, velocity);
      if (zone === null) {
        return null;
      }

      const variant = pickVariant(zone.variants, this.canPlay);
      if (variant === null) {
        return null;
      }

      const cacheKey = `${bankId}\n${variant.url}`;
      let decoded = this.audioCache.get(cacheKey);

      if (decoded === undefined) {
        decoded = this.fetchAndDecode(ctx, bankId, variant.url);
        this.audioCache.set(cacheKey, decoded);
      }

      const buffer = await decoded;
      if (buffer === null) {
        return null;
      }

      return {
        buffer,
        playbackRate: typeof zone.root === "number" ? 2 ** ((midi - zone.root) / 12) : 1,
        gain: manifest.gain ?? 1,
        attackSeconds: manifest.attackSeconds ?? 0.01,
        releaseSeconds: manifest.releaseSeconds ?? 0.08,
      };
    } catch {
      return null;
    }
  }

  async preload(
    ctx: BaseAudioContext,
    bankId: string,
    midis: number[],
    velocity = 96,
  ): Promise<number> {
    try {
      const manifest = await this.loadManifest(bankId);
      if (manifest === null) {
        return 0;
      }

      const representatives = new Map<string, number>();

      for (const midi of midis) {
        const zone = bankId === PERCUSSION_BANK_ID
          ? pickPercussionZone(manifest, midi)
          : pickZone(manifest, midi, velocity);
        if (zone === null) {
          continue;
        }

        const variant = pickVariant(zone.variants, this.canPlay);
        if (variant === null) {
          continue;
        }

        const key = `${zone.root}\n${variant.url}`;
        if (!representatives.has(key)) {
          representatives.set(key, midi);
        }
      }

      const results = await Promise.all(
        [...representatives.values()].map((midi) =>
          this.bufferFor(ctx, bankId, midi, velocity),
        ),
      );

      return results.reduce(
        (count, result) => count + (result === null ? 0 : 1),
        0,
      );
    } catch {
      return 0;
    }
  }

  async playNote(
    ctx: BaseAudioContext,
    destination: AudioNode,
    opts: PlayNoteOptions,
  ): Promise<boolean> {
    try {
      const loaded = await this.bufferFor(
        ctx,
        opts.bankId,
        opts.midi,
        opts.velocity ?? 96,
      );

      if (loaded === null) {
        return false;
      }

      const source = ctx.createBufferSource();
      const envelope = ctx.createGain();
      const when = Math.max(ctx.currentTime, opts.when);
      const duration = Math.max(0, opts.duration);
      const attack = Math.max(0, loaded.attackSeconds);
      const release = Math.max(0, loaded.releaseSeconds);
      const noteGain = Math.max(0, opts.gain ?? 1) * loaded.gain;
      const releaseStart = when + duration;
      const stopAt = releaseStart + release + 0.1;

      source.buffer = loaded.buffer;
      source.playbackRate.setValueAtTime(loaded.playbackRate, when);

      envelope.gain.cancelScheduledValues(when);
      envelope.gain.setValueAtTime(0, when);

      if (attack > 0) {
        envelope.gain.linearRampToValueAtTime(noteGain, when + attack);
      } else {
        envelope.gain.setValueAtTime(noteGain, when);
      }

      envelope.gain.setValueAtTime(noteGain, releaseStart);

      if (release > 0) {
        envelope.gain.linearRampToValueAtTime(0, releaseStart + release);
      } else {
        envelope.gain.setValueAtTime(0, releaseStart);
      }

      source.connect(envelope);

      let output: AudioNode = envelope;
      let panner: StereoPannerNode | null = null;

      if (typeof ctx.createStereoPanner === "function") {
        panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(
          Math.max(-1, Math.min(1, opts.pan ?? 0)),
          when,
        );
        output.connect(panner);
        output = panner;
      }

      output.connect(destination);

      const reverbAmount = Math.max(0, Math.min(100, opts.reverb ?? 0)) / 100;
      let delay: DelayNode | null = null;
      let wetGain: GainNode | null = null;
      let feedbackGain: GainNode | null = null;

      if (reverbAmount > 0 && typeof ctx.createDelay === "function") {
        delay = ctx.createDelay(1);
        wetGain = ctx.createGain();
        feedbackGain = ctx.createGain();

        delay.delayTime.setValueAtTime(0.12, when);
        wetGain.gain.setValueAtTime(reverbAmount * 0.5, when);
        feedbackGain.gain.setValueAtTime(
          Math.min(0.72, reverbAmount * 0.65),
          when,
        );

        output.connect(delay);
        delay.connect(wetGain);
        wetGain.connect(destination);
        delay.connect(feedbackGain);
        feedbackGain.connect(delay);
      }

      let active: ActiveSource;
      const cleanup = (): void => {
        this.activeSources.delete(active);

        try {
          source.disconnect();
          envelope.disconnect();
          panner?.disconnect();
          delay?.disconnect();
          wetGain?.disconnect();
          feedbackGain?.disconnect();
        } catch {
          // 이미 해제된 노드는 무시한다.
        }
      };

      active = { source, cleanup };
      this.activeSources.add(active);
      source.addEventListener("ended", cleanup, { once: true });

      source.start(when);
      source.stop(stopAt);
      return true;
    } catch {
      return false;
    }
  }

  stopAll(): void {
    const activeSources = [...this.activeSources];

    for (const active of activeSources) {
      try {
        active.source.stop();
      } catch {
        // 이미 종료된 소스는 무시한다.
      } finally {
        active.cleanup();
      }
    }
  }

  private async fetchAndDecode(
    ctx: BaseAudioContext,
    bankId: string,
    variantUrl: string,
  ): Promise<AudioBuffer | null> {
    try {
      const url = joinUrl(this.baseUrl, bankId, variantUrl);
      const response = await this.fetchFn(url);

      if (!response.ok) {
        return null;
      }

      const encoded = await response.arrayBuffer();
      return await ctx.decodeAudioData(encoded);
    } catch {
      return null;
    }
  }

  private isManifest(value: unknown): value is SampleManifest {
    if (typeof value !== "object" || value === null) {
      return false;
    }

    const candidate = value as Partial<SampleManifest>;

    return (
      typeof candidate.formatVersion === "number" &&
      typeof candidate.id === "string" &&
      Array.isArray(candidate.samples)
    );
  }
}

export const sharedSampleEngine = new SampleEngine();
