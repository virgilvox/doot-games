/**
 * The Party Bingo show audio engine. Cues play REAL recordings from the BBC Sound
 * Effects archive (served from /party-bingo/sfx/, see sfx-files.ts) when available,
 * decoded once through the Web Audio API and cached; every cue falls back to its
 * synthesized Web Audio version (modeled on `quiz-or-die/audio.ts`) if the file is
 * missing or fails to decode, so the show is never silent.
 *
 * Strictly client-only and lazy: nothing touches an AudioContext until `start()`
 * is called from a user gesture (the host's Start/Call taps; a phone's daub tap -
 * the tap IS the gesture, so phone audio unlocks naturally). The factory is inert
 * on the server and a clean no-op where Web Audio is unavailable. Every cue is
 * try/catch-silent, like `packages/ui/src/audio/sfx.ts`. All clips are one-shots -
 * nothing loops or beds (the no-humming guarantee).
 */

import { cueFileUrl, nicknameFileUrl } from "./sfx-files";

export interface PartyBingoSfx {
  /** Filtered-noise drumroll with rising amplitude, `ms` long. */
  drumroll(ms?: number): void;
  /** Bright reveal stab + noise splash when a number is called. */
  reveal(): void;
  /** Short sine thunk when a player daubs a cell. */
  daubTap(): void;
  /** Two descending square blips: tapped a cell that isn't daubable. */
  nope(): void;
  /** Rising 3-note arpeggio: a new fastest-daub record. */
  fastSting(): void;
  /** 5-note major fanfare: the first bingo. */
  fanfare(): void;
  /** Fanfare + octave doubling + noise crash: a full house. */
  fullHouseFanfare(): void;
  /** One pentatonic tone per ticket column (1-9), for per-number flavor. */
  columnTone(column: number): void;
  /** The iconic cue for a number's British bingo call (quack, cough, knock,
   *  beep, drum, click, chime, tea, tiny fanfare, buzz). No-op when the number
   *  has no iconic association. */
  nicknameCue(kind: string): void;
  /** Play a real per-number clip (from the media manifest) instead of the
   *  synthesized cue. Resolves when it ends (or immediately on failure). */
  playUrl(url: string): Promise<void>;
  /** Stop any playing per-number music bed (called on the next draw/teardown). */
  stopMusic(): void;
}

export interface PartyBingoAudio {
  /** Boot the context (needs a prior user gesture). */
  start(): Promise<void>;
  /** Resume a suspended context (e.g. after a tab returns to the foreground). */
  resume(): void;
  stop(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  sfx: PartyBingoSfx;
}

/** Whether synthesized audio can play here (a browser with Web Audio). */
export function canPlayPartyBingoAudio(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { AudioContext?: unknown; webkitAudioContext?: unknown };
  return !!(w.AudioContext || w.webkitAudioContext);
}

const NOOP_SFX: PartyBingoSfx = {
  drumroll() {},
  reveal() {},
  daubTap() {},
  nope() {},
  fastSting() {},
  fanfare() {},
  fullHouseFanfare() {},
  columnTone() {},
  nicknameCue() {},
  async playUrl() {},
  stopMusic() {},
};

/**
 * Build the (inert until `start()`) bingo audio engine. Safe to call on the
 * server and where Web Audio is missing: every method becomes a no-op.
 */
export function createPartyBingoAudio(): PartyBingoAudio {
  if (!canPlayPartyBingoAudio()) {
    return {
      async start() {},
      resume() {},
      stop() {},
      setMuted() {},
      isMuted: () => true,
      sfx: NOOP_SFX,
    };
  }

  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let sfxBus: GainNode | null = null;
  /** The currently playing per-number music bed, if any (for stopMusic). */
  let musicSource: AudioBufferSourceNode | null = null;
  let muted = false;
  /** Decoded BBC clip buffers, keyed by URL (lazy, fetched on first play). */
  const clipCache = new Map<string, AudioBuffer>();
  /** URLs whose fetch already failed, so we don't retry every cue. */
  const clipFailed = new Set<string>();

  function ensure(): AudioContext | null {
    if (muted) return null;
    if (!ctx) return null;
    return ctx;
  }

  /**
   * Fetch + decode a clip once, cache the buffer. Returns null on any failure
   * (network, 404, decode) so the caller can fall back to synthesis.
   */
  async function loadClip(url: string): Promise<AudioBuffer | null> {
    const c = ctx;
    if (!c) return null;
    const cached = clipCache.get(url);
    if (cached) return cached;
    if (clipFailed.has(url)) return null;
    try {
      const res = await fetch(url);
      if (!res.ok) {
        clipFailed.add(url);
        return null;
      }
      const buf = await res.arrayBuffer();
      const audioBuf = await c.decodeAudioData(buf);
      clipCache.set(url, audioBuf);
      return audioBuf;
    } catch {
      clipFailed.add(url);
      return null;
    }
  }

  /** Fire a decoded clip buffer through the sfx bus (one-shot). */
  function playBuffer(buf: AudioBuffer, gain = 0.9): void {
    const c = ensure();
    if (!c) return;
    try {
      const src = c.createBufferSource();
      src.buffer = buf;
      const g = c.createGain();
      g.gain.value = gain;
      src.connect(g);
      g.connect(sfxBus as GainNode);
      src.start();
    } catch {
      /* silent */
    }
  }

  function noiseBuffer(sec: number): AudioBuffer {
    const c = ctx as AudioContext;
    const len = Math.max(1, Math.floor(c.sampleRate * sec));
    const b = c.createBuffer(1, len, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  function tone(
    freq: number,
    type: OscillatorType,
    at: number,
    dur: number,
    peak: number,
    bus?: GainNode,
  ) {
    const c = ensure();
    if (!c) return;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g);
    g.connect(bus ?? (sfxBus as GainNode));
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  function splash(at: number, dur: number, peak: number, hpHz: number) {
    const c = ensure();
    if (!c) return;
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(dur);
    const f = c.createBiquadFilter();
    f.type = "highpass";
    f.frequency.value = hpHz;
    const g = c.createGain();
    g.gain.setValueAtTime(peak, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f);
    f.connect(g);
    g.connect(sfxBus as GainNode);
    src.start(at);
    src.stop(at + dur + 0.05);
  }

  const sfx: PartyBingoSfx = {
    drumroll(ms = 1800) {
      const url = cueFileUrl("drumroll");
      if (url) {
        void loadClip(url).then((buf) => {
          if (buf) playBuffer(buf, 0.85);
          else synthDrumroll(ms);
        });
        return;
      }
      synthDrumroll(ms);
    },

    reveal() {
      const url = cueFileUrl("reveal");
      if (url) {
        void loadClip(url).then((buf) => {
          if (buf) playBuffer(buf);
          else synthReveal();
        });
        return;
      }
      synthReveal();
    },

    daubTap() {
      try {
        const c = ensure();
        if (!c) return;
        tone(150, "sine", c.currentTime, 0.06, 0.35);
      } catch {
        /* silent */
      }
    },

    nope() {
      const url = cueFileUrl("nope");
      if (url) {
        void loadClip(url).then((buf) => {
          if (buf) playBuffer(buf, 0.7);
          else synthNope();
        });
        return;
      }
      synthNope();
    },

    fastSting() {
      const url = cueFileUrl("fastSting");
      if (url) {
        void loadClip(url).then((buf) => {
          if (buf) playBuffer(buf);
          else synthFastSting();
        });
        return;
      }
      synthFastSting();
    },

    fanfare() {
      const url = cueFileUrl("fanfare");
      if (url) {
        void loadClip(url).then((buf) => {
          if (buf) playBuffer(buf);
          else synthFanfare();
        });
        return;
      }
      synthFanfare();
    },

    fullHouseFanfare() {
      const url = cueFileUrl("fullHouseFanfare");
      if (url) {
        void loadClip(url).then((buf) => {
          if (buf) playBuffer(buf);
          else synthFullHouse();
        });
        return;
      }
      synthFullHouse();
    },

    columnTone(column) {
      try {
        const c = ensure();
        if (!c) return;
        // Pentatonic steps C D E G A (repeating up an octave past column 5) ->
        // a distinct pitch per ticket column.
        const scale = [523.3, 587.3, 659.3, 784, 880];
        const freq = scale[(column - 1) % scale.length] ?? 659.3;
        tone(freq, "triangle", c.currentTime, 0.18, 0.2);
      } catch {
        /* silent */
      }
    },

    nicknameCue(kind) {
      const url = nicknameFileUrl(kind);
      if (url) {
        void loadClip(url).then((buf) => {
          if (buf) playBuffer(buf);
          else synthNickname(kind);
        });
        return;
      }
      synthNickname(kind);
    },

    async playUrl(url) {
      try {
        const c = ensure();
        if (!c) return;
        const cctx = c;
        if (cctx.state === "suspended") await cctx.resume();
        const res = await fetch(url);
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        const audioBuf = await cctx.decodeAudioData(buf);
        const src = cctx.createBufferSource();
        src.buffer = audioBuf;
        const g = cctx.createGain();
        g.gain.value = 0.9;
        src.connect(g);
        g.connect(sfxBus as GainNode);
        musicSource = src;
        await new Promise<void>((resolve) => {
          src.onended = () => {
            if (musicSource === src) musicSource = null;
            resolve();
          };
          src.start();
        });
      } catch {
        /* silent: synthesized fallback already played */
      }
    },

    stopMusic() {
      try {
        if (musicSource) {
          musicSource.onended = null;
          try {
            musicSource.stop();
          } catch {
            /* already stopped */
          }
          musicSource = null;
        }
      } catch {
        /* silent */
      }
    },
  };

  // ── Synthesized fallbacks (used when a real BBC clip is unavailable) ──────
  function synthDrumroll(ms = 1800) {
    try {
      const c = ensure();
      if (!c) return;
      const at = c.currentTime;
      const sec = ms / 1000;
      const src = c.createBufferSource();
      src.buffer = noiseBuffer(sec);
      const f = c.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = 900;
      f.Q.value = 0.8;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.22, at + sec * 0.85);
      g.gain.exponentialRampToValueAtTime(0.0001, at + sec);
      // Tremolo: the roll's rattle.
      const trem = c.createOscillator();
      trem.type = "square";
      trem.frequency.value = 26;
      const tremGain = c.createGain();
      tremGain.gain.value = 0.4;
      trem.connect(tremGain);
      tremGain.connect(g.gain);
      src.connect(f);
      f.connect(g);
      g.connect(sfxBus as GainNode);
      src.start(at);
      src.stop(at + sec + 0.05);
      trem.start(at);
      trem.stop(at + sec + 0.05);
    } catch {
      /* silent */
    }
  }

  function synthReveal() {
    try {
      const c = ensure();
      if (!c) return;
      const at = c.currentTime;
      tone(880, "triangle", at, 0.28, 0.3);
      tone(1318.5, "triangle", at + 0.02, 0.22, 0.18);
      splash(at, 0.18, 0.12, 5000);
    } catch {
      /* silent */
    }
  }

  function synthNope() {
    try {
      const c = ensure();
      if (!c) return;
      const at = c.currentTime;
      tone(330, "square", at, 0.07, 0.1);
      tone(247, "square", at + 0.09, 0.09, 0.1);
    } catch {
      /* silent */
    }
  }

  function synthFastSting() {
    try {
      const c = ensure();
      if (!c) return;
      const at = c.currentTime;
      tone(659.3, "triangle", at, 0.1, 0.22);
      tone(830.6, "triangle", at + 0.09, 0.1, 0.22);
      tone(987.8, "triangle", at + 0.18, 0.16, 0.26);
    } catch {
      /* silent */
    }
  }

  function synthFanfare() {
    try {
      const c = ensure();
      if (!c) return;
      const at = c.currentTime;
      // C5 E5 G5 C6 E6 - a bright major climb.
      const notes = [523.3, 659.3, 784, 1046.5, 1318.5];
      notes.forEach((f, i) => tone(f, "triangle", at + i * 0.12, 0.3, 0.24));
      splash(at + 0.5, 0.25, 0.08, 6000);
    } catch {
      /* silent */
    }
  }

  function synthFullHouse() {
    try {
      const c = ensure();
      if (!c) return;
      const at = c.currentTime;
      const notes = [523.3, 659.3, 784, 1046.5, 1318.5, 1568, 2093];
      notes.forEach((f, i) => {
        tone(f, "triangle", at + i * 0.11, 0.32, 0.22);
        tone(f / 2, "triangle", at + i * 0.11, 0.32, 0.12); // octave doubling
      });
      splash(at + 0.7, 0.5, 0.16, 3000); // noise crash
    } catch {
      /* silent */
    }
  }

  function synthNickname(kind: string) {
    try {
      const c = ensure();
      if (!c) return;
      const at = c.currentTime;
      switch (kind) {
        case "quack": {
          // Quack: a sawtooth honk with a fast downward bend, twice.
          for (const t0 of [0, 0.18]) {
            const o = c.createOscillator();
            o.type = "sawtooth";
            o.frequency.setValueAtTime(420, at + t0);
            o.frequency.exponentialRampToValueAtTime(240, at + t0 + 0.12);
            const f = c.createBiquadFilter();
            f.type = "bandpass";
            f.frequency.value = 900;
            f.Q.value = 2;
            const g = c.createGain();
            g.gain.setValueAtTime(0.0001, at + t0);
            g.gain.exponentialRampToValueAtTime(0.3, at + t0 + 0.02);
            g.gain.exponentialRampToValueAtTime(0.0001, at + t0 + 0.14);
            o.connect(f);
            f.connect(g);
            g.connect(sfxBus as GainNode);
            o.start(at + t0);
            o.stop(at + t0 + 0.16);
          }
          break;
        }
        case "cough": {
          // Cough cough: two short filtered-noise bursts.
          for (const t0 of [0, 0.16]) splash(at + t0, 0.09, 0.25, 400);
          break;
        }
        case "knock": {
          // Knock knock: three low woody thumps.
          for (const t0 of [0, 0.14, 0.28]) {
            tone(140, "sine", at + t0, 0.07, 0.4);
            splash(at + t0, 0.03, 0.08, 2000);
          }
          break;
        }
        case "beep": {
          // Beep beep: two flat square beeps (Herbie's horn).
          tone(740, "square", at, 0.12, 0.14);
          tone(740, "square", at + 0.18, 0.12, 0.14);
          break;
        }
        case "drum": {
          // Bang on the drum: one big low thump + rattle.
          tone(90, "sine", at, 0.2, 0.5);
          splash(at, 0.15, 0.12, 800);
          break;
        }
        case "click": {
          // Clickety click: two crisp high ticks.
          splash(at, 0.02, 0.3, 6000);
          splash(at + 0.1, 0.02, 0.3, 6000);
          break;
        }
        case "chime": {
          // Chime: a bright bell pair (heaven's gate).
          tone(1318.5, "sine", at, 0.5, 0.16);
          tone(1975.5, "sine", at + 0.12, 0.6, 0.1);
          break;
        }
        case "tea": {
          // Cup of tea: a soft two-note "ding" (the kettle).
          tone(1046.5, "triangle", at, 0.25, 0.18);
          tone(1318.5, "triangle", at + 0.14, 0.3, 0.18);
          break;
        }
        case "fanfare-tiny": {
          // Bullseye: a tiny three-note hit.
          tone(659.3, "triangle", at, 0.1, 0.2);
          tone(880, "triangle", at + 0.08, 0.1, 0.2);
          tone(1318.5, "triangle", at + 0.16, 0.18, 0.24);
          break;
        }
        case "buzz": {
          // Unlucky for some: a short descending buzz.
          tone(196, "sawtooth", at, 0.3, 0.1);
          tone(185, "sawtooth", at + 0.05, 0.3, 0.08);
          break;
        }
        case "brass": {
          // Trombones: a short brassy three-note rise (sawtooth + lowpass).
          for (const [f, t0] of [
            [233.1, 0],
            [293.7, 0.12],
            [349.2, 0.24],
          ] as Array<[number, number]>) {
            const o = c.createOscillator();
            o.type = "sawtooth";
            o.frequency.value = f;
            const f2 = c.createBiquadFilter();
            f2.type = "lowpass";
            f2.frequency.value = 1200;
            const g = c.createGain();
            g.gain.setValueAtTime(0.0001, at + t0);
            g.gain.exponentialRampToValueAtTime(0.22, at + t0 + 0.03);
            g.gain.exponentialRampToValueAtTime(0.0001, at + t0 + 0.22);
            o.connect(f2);
            f2.connect(g);
            g.connect(sfxBus as GainNode);
            o.start(at + t0);
            o.stop(at + t0 + 0.24);
          }
          break;
        }
        case "top": {
          // Top of the shop / final end: a bright triumphant finish.
          tone(523.3, "triangle", at, 0.12, 0.22);
          tone(659.3, "triangle", at + 0.1, 0.12, 0.22);
          tone(784, "triangle", at + 0.2, 0.12, 0.22);
          tone(1046.5, "triangle", at + 0.3, 0.3, 0.26);
          break;
        }
        default:
          break;
      }
    } catch {
      /* silent */
    }
  }

  return {
    async start() {
      try {
        if (!ctx) {
          const w = window as unknown as {
            AudioContext?: typeof AudioContext;
            webkitAudioContext?: typeof AudioContext;
          };
          const AC = w.AudioContext ?? w.webkitAudioContext;
          if (!AC) return;
          ctx = new AC();
          master = ctx.createGain();
          master.gain.value = muted ? 0 : 1;
          master.connect(ctx.destination);
          sfxBus = ctx.createGain();
          sfxBus.gain.value = 0.9;
          sfxBus.connect(master);
        }
        if (ctx.state === "suspended") await ctx.resume();
      } catch {
        /* silent */
      }
    },

    resume() {
      try {
        if (ctx && ctx.state === "suspended") void ctx.resume();
      } catch {
        /* silent */
      }
    },

    stop() {
      try {
        if (musicSource) {
          musicSource.onended = null;
          try {
            musicSource.stop();
          } catch {
            /* already stopped */
          }
          musicSource = null;
        }
      } catch {
        /* silent */
      }
    },

    setMuted(m) {
      muted = m;
      try {
        if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.02);
      } catch {
        /* silent */
      }
    },

    isMuted() {
      return muted;
    },

    sfx,
  };
}
