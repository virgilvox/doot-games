<script setup lang="ts">
/**
 * Party Bingo host, the big-screen caller. A custom-flow Host that parks the engine
 * on the single `partybingo` round and drives the whole game over the relay's
 * custom channels:
 *   - `/x/setup`  (host -> all, retained): pool + win patterns + auto-draw +
 *                  media manifest, so every phone deals the SAME per-player ticket it
 *                  would (tickets are seeded by room+pid, never sent, so a reconnecting
 *                  phone re-derives its identical ticket).
 *   - `/x/draws`  (host -> all): `{phase:'rolling', seq}` ephemeral (drives the
 *                  tumbler) then `{phase:'called', draws, last, seq}` retained (the
 *                  growing drawn list; ~360 B at 90 numbers).
 *   - `/x/daub/<pid>` (phone -> host, retained key): a manual daub with client-clock
 *                  deltas; the host re-derives the phone's card from the seed and
 *                  verifies the number is genuinely on it AND drawn.
 *   - `/x/fast`   (host -> all, retained, throttled): a new per-number fastest-daub
 *                  record, for the stage + phone stings.
 *   - `/x/claim/<pid>` (phone -> host): a player claims (key `claim/<pid>`); the host
 *                  re-derives that player's card and verifies the pattern against the
 *                  host-verified daub set, so a tampered phone can't win.
 *   - `/x/result` (host -> all, retained): the verified winners + fastest-daub stats.
 * All win detection + scoring is the pure, tested logic in `logic.ts`.
 */
import type { RelayValue } from "@doot-games/engine";
import { injectDootRoom } from "@doot-games/engine/vue";
import type { GameComposition, GamePlugin, StandardResults } from "@doot-games/sdk";
import { ConfettiBurst, DButton, Icon, RoomTicket, RosterChips } from "@doot-games/ui";
import { type Ref, computed, inject, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { PartyBingoContent } from "./block";
import BingoBall from "./BingoBall.vue";
import GameResults from "./GameResults.vue";
import NumberTumbler from "./NumberTumbler.vue";
import { createPartyBingoAudio } from "./audio";
import { CLUE_EMOJI, DEFAULT_CLUES } from "./clues";
import {
  DEFAULT_WIN_PATTERNS,
  type DaubEvent,
  type MediaSlot,
  NUMBER_POOL,
  WIN_PATTERNS,
  WIN_PATTERN_LABELS,
  type WinPattern,
  type Winner,
  bingoLeaderboard,
  callOrder,
  columnNumber,
  fastestDaub,
  mediaFor,
  plausibleDaubMs,
  verifyDaub,
  verifyPatternClaim,
} from "./logic";
import { nicknameFor } from "./nicknames";
import { nicknameSfxFor } from "./sfx-map";

defineProps<{ plugin: GamePlugin }>();
const room = injectDootRoom();
const audio = createPartyBingoAudio();

const config = computed<GameComposition | null>(
  () => (room.config.value as unknown as GameComposition) ?? null,
);
const content = computed<PartyBingoContent | null>(
  () => (config.value?.rounds[0]?.content as PartyBingoContent) ?? null,
);
const joinUrl = computed(() => {
  const code = room.code.value;
  return typeof window === "undefined" ? `/play/${code}` : `${window.location.origin}/play/${code}`;
});
const seed = computed(() => room.code.value);

// ── Lobby controls ───────────────────────────────────────────────────────────
const playerCap = inject<Ref<number | null>>("dootPlayerCap", ref(null));
function toggleCap(on: boolean) {
  playerCap.value = on ? 30 : null;
}
function setCap(raw: string) {
  const n = Math.floor(Number(raw));
  playerCap.value = Number.isFinite(n) && n > 0 ? n : null;
}

// Lobby options.
const winPatterns = ref<WinPattern[]>([...DEFAULT_WIN_PATTERNS]);
const autoDraw = ref(false);
const drawInterval = ref(5000);
const soundOn = ref(true);

// Per-number clue manifest, host-editable: "number=imageURL" lines parsed into
// MediaSlot[] at start. A number with an entry is a CLUE number (its picture shows
// on the reveal); the rest are straight numbers. Empty = every number straight.
const mediaText = ref("");
const mediaError = ref("");
/** The manifest this game actually runs with (pasted lines win over block content). */
const setupMedia = ref<MediaSlot[]>([]);
/** The clue picture for the number now showing (host stage), if it's a clue number. */
const stageClue = ref<string | null>(null);
/** Optional fallback picture (e.g. the generated PNG) tried if the primary fails. */
const stageClueFallback = ref<string | null>(null);
/** Set when the clue picture fails to load; we then show the emoji fallback. */
const stageClueFailed = ref(false);
/** Image @error: try the fallback picture once, else give up and show the emoji. */
function onStageClueError() {
  if (stageClueFallback.value && stageClue.value !== stageClueFallback.value) {
    stageClue.value = stageClueFallback.value;
    stageClueFallback.value = null;
    return;
  }
  stageClueFailed.value = true;
}
function parseMedia(text: string): MediaSlot[] {
  const slots: MediaSlot[] = [];
  const bad: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) {
      bad.push(line);
      continue;
    }
    const number = line.slice(0, eq).trim();
    const url = line.slice(eq + 1).trim();
    if (!/^\d+$/.test(number) || Number(number) < 1 || Number(number) > 90) {
      bad.push(line);
      continue;
    }
    if (!/^https?:\/\//i.test(url)) {
      bad.push(line);
      continue;
    }
    slots.push({ number, image: url });
  }
  mediaError.value = bad.length ? `Skipped ${bad.length} bad line(s): ${bad.slice(0, 3).join(", ")}` : "";
  return slots;
}
function togglePattern(p: WinPattern) {
  const set = new Set(winPatterns.value);
  if (set.has(p)) {
    // Never leave the room with zero win conditions.
    if (set.size > 1) set.delete(p);
  } else set.add(p);
  winPatterns.value = WIN_PATTERNS.filter((x) => set.has(x));
}

// ── Live state ───────────────────────────────────────────────────────────────
const pool = ref<string[]>([]); // the 90 numbers (frozen at start)
const order = ref<string[]>([]); // the seeded draw order
const calledCount = ref(0);
const winners = ref<Winner[]>([]);
const confetti = ref(false);
const lastWinnerName = ref("");
const lastWinType = ref<WinPattern | null>(null);

// Live draw state.
const draws = ref<string[]>([]); // the drawn numbers, in order (retained mirror)
const rolling = ref(false);
const seq = ref(0);
/** Host-verified daubs: pid -> the numbers that phone has daubed (verified). */
const daubs = ref<Map<string, Set<string>>>(new Map());
const daubEvents = ref<DaubEvent[]>([]);
const fastBest = ref<Map<string, DaubEvent>>(new Map());
const fastBanner = ref<{ name: string; deltaMs: number; number: string } | null>(null);
let fastTimer: ReturnType<typeof setTimeout> | null = null;
let rollTimer: ReturnType<typeof setTimeout> | null = null;
let autoTimer: ReturnType<typeof setTimeout> | null = null;
let autoPaused = false;
const ROLL_MS = 1800;

const called = computed(() => order.value.slice(0, calledCount.value));
const drawnSet = computed(() => new Set(draws.value));
const lastDraw = computed(() => (draws.value.length ? draws.value[draws.value.length - 1] : null));
const lastDrawCol = computed(() => (lastDraw.value ? columnNumber(lastDraw.value) : null));
/** Emoji fallback for the current clue number (Twemoji-style glyph). */
const stageClueEmoji = computed(() => (lastDraw.value ? CLUE_EMOJI[lastDraw.value] ?? "" : ""));
/** The traditional British bingo call for the number now showing ('' if none). */
const lastNickname = computed(() => (lastDraw.value ? nicknameFor(lastDraw.value) : ""));
const allCalled = computed(() => calledCount.value >= order.value.length && order.value.length > 0);
const rosterName = (pid: string) => room.players.value.find((p) => p.id === pid)?.name ?? "Someone";
const wonPids = computed(() => new Set(winners.value.map((p) => p.pid)));
const fastestTonight = computed(() => fastestDaub(daubEvents.value));

function publishSetup() {
  const pasted = parseMedia(mediaText.value);
  // Host-pasted manifest wins; else the block content's manifest; else the built-in
  // default clue pictures (~1 in 4 numbers). Straight numbers are simply absent.
  const blockMedia = (content.value?.media ?? []) as MediaSlot[];
  setupMedia.value = pasted.length ? pasted : blockMedia.length ? blockMedia : DEFAULT_CLUES;
  room.publishExtra("setup", {
    pool: pool.value,
    autoDraw: autoDraw.value,
    winPatterns: winPatterns.value,
    // Host-pasted manifest wins; the block content's manifest is the fallback.
    media: setupMedia.value,
  } as unknown as RelayValue);
}
function publishDraws(phase: "rolling" | "called") {
  seq.value++;
  if (phase === "rolling") {
    room.publishExtra("draws", { phase: "rolling", seq: seq.value } as unknown as RelayValue);
  } else {
    room.publishExtra("draws", {
      phase: "called",
      draws: draws.value,
      last: lastDraw.value,
      seq: seq.value,
    } as unknown as RelayValue);
  }
}
function publishResult(over: boolean) {
  room.publishExtra("result", {
    winners: winners.value,
    fastest: fastestTonight.value
      ? {
          pid: fastestTonight.value.pid,
          name: fastestTonight.value.name,
          deltaMs: fastestTonight.value.deltaMs,
          number: fastestTonight.value.number,
        }
      : null,
    daubCount: daubEvents.value.length,
    over,
  } as unknown as RelayValue);
}

function startGame() {
  // The Start tap is the host gesture: unlock the show audio here.
  void audio.start();
  audio.setMuted(!soundOn.value);
  restored = true; // a fresh game in this mount: nothing to pick back up
  heldClaims.clear(); // claims seen so far were left by an earlier game
  heldDaubs.clear();
  daubs.value = new Map();
  daubEvents.value = [];
  fastBest.value = new Map();
  winners.value = [];
  pool.value = [...NUMBER_POOL];
  order.value = callOrder(seed.value, pool.value);
  draws.value = [];
  calledCount.value = 0;
  rolling.value = false;
  room.host.start();
  publishSetup();
  publishDraws("called"); // an empty retained draws list: phones re-derive clean cards
  publishResult(false);
}

// ── Draw: rolling -> called, two-step, host-driven ──────────────────────────
function beginRoll() {
  if (allCalled.value || !order.value.length || rolling.value) return;
  rolling.value = true;
  publishDraws("rolling");
  audio.sfx.drumroll(ROLL_MS);
  // A host tap during the roll reveals immediately (drumroll is skippable).
  if (rollTimer) clearTimeout(rollTimer);
  rollTimer = setTimeout(revealNext, ROLL_MS);
}

function revealNext() {
  if (rollTimer) {
    clearTimeout(rollTimer);
    rollTimer = null;
  }
  if (!rolling.value || allCalled.value || !order.value.length) return;
  rolling.value = false;
  calledCount.value++;
  draws.value = [...called.value];
  publishDraws("called");
  audio.sfx.reveal();
  const col = lastDrawCol.value;
  if (col) audio.sfx.columnTone(col);
  // The number's British bingo call: the iconic synthesized cue for it. Clue
  // numbers add a picture on the stage (stageClue); straight numbers show none.
  const n = lastDraw.value;
  if (n) {
    const cue = nicknameSfxFor(n);
    if (cue) audio.sfx.nicknameCue(cue);
    const slot = mediaFor(setupMedia.value, n);
    stageClue.value = slot?.image ?? null;
    stageClueFallback.value = slot?.fallback ?? null;
    stageClueFailed.value = false;
  }
  scheduleAuto();
}

/** The single "Call" choke point: during a roll it reveals now, otherwise it starts
 *  the next roll. */
function callNext() {
  if (rolling.value) {
    revealNext();
    return;
  }
  beginRoll();
}

function scheduleAuto() {
  clearAuto();
  if (!autoDraw.value || autoPaused || allCalled.value) return;
  autoTimer = setTimeout(beginRoll, drawInterval.value);
}
function clearAuto() {
  if (autoTimer) {
    clearTimeout(autoTimer);
    autoTimer = null;
  }
}
function toggleAuto() {
  autoDraw.value = !autoDraw.value;
  autoPaused = false;
  if (autoDraw.value) scheduleAuto();
  else clearAuto();
}
// The lobby sound toggle applies live too (the context is already unlocked by
// Start), not just at game start.
watch(soundOn, (on) => {
  audio.setMuted(!on);
});

// ── Cross-round champion (persists across "Play again" within this tab) ─────
/** Bingos + fastest-daub wins per player across rounds played in this tab, so a
 *  party can crown an overall champion without any server-side state. */
const champions = ref<Map<string, { name: string; bingos: number; fastest: number }>>(new Map());
function recordChampions() {
  const m = new Map(champions.value);
  for (const w of winners.value) {
    const cur = m.get(w.pid) ?? { name: w.name, bingos: 0, fastest: 0 };
    m.set(w.pid, { ...cur, name: w.name, bingos: cur.bingos + 1 });
  }
  const ft = fastestTonight.value;
  if (ft) {
    const cur = m.get(ft.pid) ?? { name: ft.name, bingos: 0, fastest: 0 };
    m.set(ft.pid, { ...cur, name: ft.name, fastest: cur.fastest + 1 });
  }
  champions.value = m;
}
const championRow = computed(() => {
  let best: { name: string; bingos: number; fastest: number } | null = null;
  for (const c of champions.value.values()) {
    if (!best || c.bingos > best.bingos || (c.bingos === best.bingos && c.fastest > best.fastest)) {
      best = c;
    }
  }
  return best;
});

function endGame() {
  clearAuto();
  recordChampions();
  const roster = room.players.value.map((p) => ({ id: p.id, name: p.name }));
  const board = bingoLeaderboard(winners.value, roster);
  const first = winners.value[0];
  const ft = fastestTonight.value;
  const stats: Array<{ label: string; value: string | number }> = [
    { label: "Numbers called", value: calledCount.value },
    { label: "Bingos", value: winners.value.length },
    { label: "Daubs", value: daubEvents.value.length },
  ];
  if (ft)
    stats.push({
      label: "Fastest daub",
      value: `${ft.name} · ${(ft.deltaMs / 1000).toFixed(2)}s`,
    });
  if (championRow.value)
    stats.push({
      label: "Party champion",
      value: `${championRow.value.name} · ${championRow.value.bingos} bingo${championRow.value.bingos === 1 ? "" : "s"}`,
    });
  const summary: StandardResults = {
    headline: first ? `${first.name} got the first bingo` : "No bingo this time",
    leaderboard: board,
    stats,
  };
  publishResult(true);
  room.host.finish(summary as unknown as RelayValue);
}

function playAgain() {
  if (typeof window !== "undefined") window.location.reload();
}

// ── Daubs: verify, store, rank ───────────────────────────────────────────────
function onDaub(key: string, v: unknown) {
  const pid = key.split("/")[1];
  if (!pid) return;
  const d = v as { number?: string; drawAt?: number; daubAt?: number; deltaMs?: number } | null;
  const number = d?.number;
  if (!number) return;
  // Host is the sole authority: the number must be on this phone's re-derived
  // card AND genuinely drawn. Unverified daubs are ignored for stats.
  if (!verifyDaub(seed.value, pid, pool.value, number, drawnSet.value)) return;
  const set = daubs.value.get(pid) ?? new Set<string>();
  if (set.has(number)) return; // already counted: a repeat publish can't double-count
  const next = new Set([...set, number]);
  daubs.value = new Map([...daubs.value, [pid, next]]);
  // Tamper guard: clamp implausible (sub-50ms) deltas up instead of trusting them.
  const raw = Number.isFinite(d?.deltaMs)
    ? (d?.deltaMs as number)
    : Number.isFinite(d?.daubAt) && Number.isFinite(d?.drawAt)
      ? (d.daubAt as number) - (d.drawAt as number)
      : 0;
  const deltaMs = plausibleDaubMs(raw) ? raw : 50;
  const event: DaubEvent = { pid, name: rosterName(pid), number, deltaMs };
  daubEvents.value = [...daubEvents.value, event];
  // Per-number fastest record -> throttled `/x/fast` snapshot.
  const prev = fastBest.value.get(number);
  if (!prev || deltaMs < prev.deltaMs) {
    fastBest.value = new Map([...fastBest.value, [number, event]]);
    if (!fastTimer) {
      fastTimer = setTimeout(() => {
        fastTimer = null;
        const best = fastBest.value.get(number);
        if (!best) return;
        room.publishExtra("fast", {
          number: best.number,
          pid: best.pid,
          name: best.name,
          deltaMs: best.deltaMs,
          prevDeltaMs: prev?.deltaMs ?? null,
        } as unknown as RelayValue);
        fastBanner.value = { name: best.name, deltaMs: best.deltaMs, number: best.number };
        audio.sfx.fastSting();
        if (typeof window !== "undefined") setTimeout(() => { fastBanner.value = null }, 3000);
      }, 1000);
    }
  }
}

// ── Claims: verify against the host-verified daub set ────────────────────────
function onClaim(key: string) {
  const pid = key.split("/")[1];
  if (!pid || wonPids.value.has(pid)) return;
  // The claim must match a completed pattern on the host-verified daub set (a
  // cell counts only if the host saw a verified daub for it), re-derived from
  // the card seed so a tampered phone can't win.
  const coveredSet = daubs.value.get(pid) ?? new Set<string>();
  const pattern = verifyPatternClaim(
    seed.value,
    pid,
    pool.value,
    coveredSet,
    winPatterns.value,
  );
  if (!pattern) return;
  winners.value = [
    ...winners.value,
    { pid, name: rosterName(pid), place: winners.value.length + 1 },
  ];
  lastWinnerName.value = rosterName(pid);
  lastWinType.value = pattern;
  confetti.value = true;
  if (lastWinType.value === "fullhouse") audio.sfx.fullHouseFanfare();
  else audio.sfx.fanfare();
  publishResult(false);
  if (typeof window !== "undefined") setTimeout(() => { confetti.value = false }, 2600);
}

// ── Host reload ──────────────────────────────────────────────────────────────
// The engine resumes the running round, but the draw order, daub store and
// winners lived in this component, so a reloaded caller had an empty order (and
// "Roll the next number" published an empty list over every phone's card). Rebuild
// from the host's own retained `setup`, `draws` and `result`; daubs/claims that
// land first are held and checked after (retained keys survive a reload).
let restored = false;
const heldClaims = new Set<string>();
const heldDaubs = new Map<string, unknown>();
const retained: {
  setup?: {
    pool?: string[];
    winPatterns?: WinPattern[];
  };
  draws?: { phase?: string; draws?: string[] };
  result?: { winners?: Winner[] };
} = {};
function tryRestore() {
  if (restored || room.phase.value !== "active" || order.value.length) return;
  const setupPool = retained.setup?.pool;
  if (!Array.isArray(setupPool) || !setupPool.length) return;
  if (!retained.draws) return;
  restored = true;
  if (Array.isArray(retained.setup?.winPatterns) && retained.setup.winPatterns.length)
    winPatterns.value = retained.setup.winPatterns;
  pool.value = [...setupPool];
  order.value = callOrder(seed.value, pool.value);
  winners.value = Array.isArray(retained.result?.winners) ? [...retained.result.winners] : [];
  // The order is seeded by the room, so it should match what was drawn; count
  // only the matching prefix in case it doesn't.
  const list = Array.isArray(retained.draws?.draws) ? (retained.draws?.draws as string[]) : [];
  let n = 0;
  while (n < list.length && list[n] === order.value[n]) n++;
  calledCount.value = n;
  draws.value = order.value.slice(0, n);
  // Resume auto-draw scheduling from the restored count (no catch-up burst).
  scheduleAuto();
  for (const [key, v] of heldDaubs) onDaub(key, v);
  heldDaubs.clear();
  for (const key of heldClaims) onClaim(key);
  heldClaims.clear();
}
watch(() => room.phase.value, tryRestore);

onMounted(() => {
  room.onExtra("setup", (v) => {
    retained.setup = (v as typeof retained.setup) ?? undefined;
    tryRestore();
  });
  room.onExtra("draws", (v) => {
    const d = v as typeof retained.draws | null;
    if (d?.phase === "rolling") {
      // Ephemeral spin frame: keep the stage in sync for late joiners.
      if (room.phase.value === "active") rolling.value = true;
      return;
    }
    retained.draws = d ?? undefined;
    if (d && Array.isArray(d.draws)) {
      draws.value = d.draws;
      calledCount.value = Math.max(calledCount.value, d.draws.length);
    }
    tryRestore();
  });
  room.onExtra("result", (v) => {
    retained.result = (v as typeof retained.result) ?? undefined;
    tryRestore();
  });
  room.onExtra("daub/*", (_v, key) => {
    if (!restored && room.phase.value !== "lobby") {
      heldDaubs.set(key, _v);
      return;
    }
    onDaub(key, _v);
  });
  room.onExtra("claim/*", (_v, key) => {
    if (!restored && room.phase.value !== "lobby") {
      heldClaims.add(key);
      return;
    }
    onClaim(key);
  });
});

onBeforeUnmount(() => {
  clearAuto();
  if (rollTimer) clearTimeout(rollTimer);
  if (fastTimer) clearTimeout(fastTimer);
  audio.stop();
});
</script>

<template>
  <!-- LOBBY -->
  <div v-if="room.phase.value === 'lobby'" class="lobby">
    <section class="panel ticket-card">
      <RoomTicket :code="room.code.value" :url="joinUrl" />
    </section>
    <section class="panel roster-card">
      <div class="roster-head">
        <div class="kicker">Players</div>
        <span class="count mono">{{ room.players.value.length }} joined</span>
      </div>
      <RosterChips :players="room.players.value" />

      <div class="pick">
        <span class="kicker">Win patterns</span>
        <div class="seg" role="group" aria-label="Win patterns">
          <button v-for="p in WIN_PATTERNS" :key="p" type="button" class="seg-btn" :class="{ on: winPatterns.includes(p) }" :aria-pressed="winPatterns.includes(p)" @click="togglePattern(p)">{{ WIN_PATTERN_LABELS[p] }}</button>
        </div>
      </div>
      <div class="pick">
        <label class="cap-row">
          <input type="checkbox" v-model="autoDraw" />
          <span class="kicker">Auto-draw numbers on a timer</span>
        </label>
        <div v-if="autoDraw" class="seg" role="group" aria-label="Draw interval">
          <button v-for="s in [2500, 5000, 10000]" :key="s" type="button" class="seg-btn" :class="{ on: drawInterval === s }" :aria-pressed="drawInterval === s" @click="drawInterval = s">{{ s / 1000 }}s</button>
        </div>
      </div>
      <div class="pick">
        <label class="cap-row">
          <input type="checkbox" v-model="soundOn" />
          <span class="kicker">Sound effects (synthesized)</span>
        </label>
      </div>

      <div class="pick">
        <span class="kicker">Clue pictures (optional)</span>
        <p class="note">Roughly 1 in 3-4 numbers are "clue numbers" that show a generated picture on the reveal; the rest are straight numbers. Paste a picture URL per clue number. Format: <code>number=imageURL</code>, one per line (e.g. <code>22=https://.../ducks.png</code>). Leave empty and every number is straight (ball + British bingo call only).</p>
        <textarea
          v-model="mediaText"
          class="media-input"
          rows="3"
          aria-label="Per-number clue picture URLs, one number=imageURL per line"
          placeholder="22=https://example.com/ducks.png&#10;53=https://example.com/herbie.png"
        />
        <p v-if="mediaError" class="note err" role="alert">{{ mediaError }}</p>
      </div>

      <div class="pick">
        <label class="cap-row">
          <input type="checkbox" :checked="playerCap != null" @change="toggleCap(($event.target as HTMLInputElement).checked)" />
          <span class="kicker">Limit how many can join</span>
        </label>
        <input v-if="playerCap != null" type="number" min="1" inputmode="numeric" class="cap-input" :value="playerCap ?? 30" aria-label="Maximum players" @input="setCap(($event.target as HTMLInputElement).value)" />
      </div>

      <div class="lobby-actions">
        <DButton variant="primary" size="lg" :disabled="!content || room.players.value.length < 1" @click="startGame">Start bingo</DButton>
      </div>
      <p class="note">Classic 90-ball UK bingo on 3x9 tickets. Numbers roll in with a drumroll; players tap their own cells to daub, and the room highlights the fastest daub of each number.</p>
    </section>
  </div>

  <!-- RESULTS -->
  <div v-else-if="room.phase.value === 'results' && room.results.value" class="results-wrap">
    <GameResults :results="room.results.value as any" />
    <div class="results-next">
      <button type="button" class="btn btn-primary btn-lg" @click="playAgain">Play again</button>
      <a class="btn btn-ghost btn-lg" href="/explore">Pick another game</a>
      <a class="btn btn-ghost btn-lg" href="/">Home</a>
    </div>
  </div>

  <!-- THE CALL -->
  <div v-else-if="room.phase.value === 'active'" class="stage">
    <ConfettiBurst v-if="confetti" class="stage-confetti" />
    <div class="hud">
      <span class="tag">{{ calledCount }} / {{ order.length }} CALLED</span>
      <span class="tag pack">Party Bingo</span>
      <span v-if="fastestTonight" class="tag fast">⚡ Fastest: {{ fastestTonight.name }} · {{ (fastestTonight.deltaMs / 1000).toFixed(2) }}s</span>
    </div>

    <div v-if="fastBanner" class="fast-banner" role="status">⚡ Fastest daub: {{ fastBanner.name }} — {{ (fastBanner.deltaMs / 1000).toFixed(2) }}s</div>

    <div v-if="lastWinnerName && winners.length" class="winner-banner" role="status">
      <Icon name="crown" :size="20" /> {{ lastWinnerName }} got {{ lastWinType === 'fullhouse' ? 'a FULL HOUSE' : lastWinType === 'twoline' ? 'TWO LINES' : 'bingo' }}!
    </div>

    <div class="call-card" :class="{ pop: !!lastDraw && !rolling }">
      <div class="kicker"><Icon name="bell" :size="18" /> Now calling</div>
      <NumberTumbler v-if="rolling" :spinning="rolling" />
      <template v-else-if="lastDraw">
        <div class="big-number">
          <BingoBall :number="lastDraw" size="lg" class="stage-ball" />
          <span v-if="lastDrawCol" class="bn-letter">col {{ lastDrawCol }}</span>
        </div>
        <div v-if="lastNickname" class="nickname-call" role="status" aria-live="polite">
          &ldquo;{{ lastNickname }}&rdquo;
        </div>
        <img
          v-if="stageClue && !stageClueFailed"
          class="stage-clue"
          :src="stageClue"
          :alt="`Clue for ${lastDraw}`"
          @error="onStageClueError"
        />
        <div v-else-if="stageClue && stageClueFailed && stageClueEmoji" class="stage-clue stage-clue-emoji" role="img" :aria-label="`Clue for ${lastDraw}`">
          {{ stageClueEmoji }}
        </div>
      </template>
      <h1 v-else class="big-call dim">Tap "Roll the first number" to begin</h1>
    </div>

    <!-- Only show the history once a second number is drawn: with one draw the chip
         would just duplicate the big "Now calling" headline above it. -->
    <div v-if="draws.length > 1" class="called-grid" aria-label="Numbers drawn so far">
      <BingoBall
        v-for="(c, i) in draws"
        :key="c + i"
        :number="c"
        size="sm"
        chip
        :class="{ latest: i === draws.length - 1 }"
      />
    </div>

    <ol v-if="winners.length" class="winners">
      <li v-for="w in winners" :key="w.pid"><b>{{ w.place }}.</b> {{ w.name }}</li>
    </ol>

    <div class="ctrls">
      <DButton variant="ghost" @click="endGame">End game</DButton>
      <DButton variant="ghost" :disabled="!autoDraw" @click="toggleAuto">{{ autoDraw ? '❚❚ Pause auto' : 'Auto ▸' }}</DButton>
      <DButton variant="primary" size="lg" :disabled="allCalled && !rolling" @click="callNext">{{ rolling ? 'Reveal now' : calledCount === 0 ? 'Roll the first number' : allCalled ? 'All called' : 'Roll the next number' }}</DButton>
    </div>
  </div>

  <div v-else class="stage"><p class="loading">Setting up the cards…</p></div>
</template>

<style scoped>
.lobby { flex: 1; display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 18px; align-items: start; }
.ticket-card { padding: 30px; }
.roster-card { padding: 22px; }
.roster-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
.count { color: var(--c5-text); font-weight: 700; }
.pick { margin-top: 16px; }
.pick > .kicker, .cap-row .kicker { font-size: 15px; }
.seg { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 6px; }
.seg-btn { min-width: 64px; padding: 9px 16px; border-radius: 10px; border: var(--bd) solid var(--line-soft); background: var(--surface); color: var(--ink); font: inherit; font-weight: 800; cursor: pointer; }
.seg-btn.on { background: var(--primary); color: var(--primary-ink); border-color: var(--line); }
.cap-row { display: inline-flex; align-items: center; gap: 12px; cursor: pointer; }
.cap-row input[type='checkbox'] { width: 26px; height: 26px; flex: none; accent-color: var(--primary); cursor: pointer; }
.cap-input { display: block; margin-top: 8px; width: 110px; padding: 9px 12px; border-radius: 10px; border: var(--bd) solid var(--line-soft); background: var(--surface); color: var(--ink); font: inherit; font-weight: 700; }
.media-input { display: block; margin-top: 6px; width: 100%; padding: 9px 12px; border-radius: 10px; border: var(--bd) solid var(--line-soft); background: var(--surface); color: var(--ink); font: inherit; font-size: 13px; resize: vertical; }
.note.err { color: var(--c1, #d64545); font-weight: 700; }
.lobby-actions { margin-top: 18px; }
.note { margin-top: 12px; font-size: 13px; color: var(--ink-soft); line-height: 1.5; }

.results-wrap { flex: 1; display: flex; flex-direction: column; }
.results-next { display: flex; gap: 12px; flex-wrap: wrap; justify-content: center; margin-top: 24px; }

.stage { flex: 1; position: relative; display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 18px; padding: 28px 20px; border-radius: var(--radius-lg); background: radial-gradient(120% 90% at 50% -10%, color-mix(in srgb, var(--primary) 14%, var(--surface)), var(--surface)); min-height: 70vh; overflow: hidden; }
.stage-confetti { position: absolute; inset: 0; pointer-events: none; }
.hud { width: 100%; display: flex; gap: 10px; flex-wrap: wrap; justify-content: space-between; }
.tag { font-weight: 800; font-size: 13px; letter-spacing: 1px; padding: 7px 12px; border: var(--bd) solid var(--line-soft); background: var(--surface); border-radius: 6px; color: var(--ink-soft); }
.tag.pack { color: var(--primary); }
.tag.fast { color: var(--c4, #b8860b); }
.fast-banner { font-weight: 900; font-size: clamp(16px, 2.6vw, 24px); color: var(--c4, #b8860b); background: color-mix(in srgb, var(--c4, #daa520) 16%, var(--surface)); border: var(--bd) solid var(--c4, #daa520); border-radius: 999px; padding: 8px 20px; animation: banner-in 0.3s ease-out; }
.winner-banner { display: inline-flex; align-items: center; gap: 8px; font-weight: 900; font-size: clamp(18px, 3vw, 26px); color: var(--primary); background: color-mix(in srgb, var(--primary) 14%, var(--surface)); border: var(--bd) solid var(--primary); border-radius: 999px; padding: 8px 20px; }
.call-card { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px; }
.kicker { display: inline-flex; align-items: center; gap: 8px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: var(--primary); font-size: 14px; }
.big-call { font-weight: 900; font-size: clamp(34px, 8vw, 84px); line-height: 1.02; max-width: 18ch; }
.big-call.dim { color: var(--ink-soft); font-size: clamp(20px, 4vw, 34px); font-weight: 800; }
.big-number { display: flex; align-items: center; gap: 16px; }
.stage-ball { animation: reveal-pop 0.4s ease-out; }
.nickname-call { font-weight: 900; font-size: clamp(20px, 4.4vw, 44px); line-height: 1.1; color: var(--primary); animation: nickname-in 0.35s ease-out; max-width: 22ch; }
@keyframes nickname-in { from { opacity: 0; transform: translateY(8px) scale(0.94); } to { opacity: 1; transform: none; } }
.stage-clue { margin-top: 10px; width: clamp(140px, 24vw, 260px); height: clamp(140px, 24vw, 260px); object-fit: cover; border-radius: 16px; border: var(--bd) solid var(--line-soft); box-shadow: 0 8px 28px rgb(0 0 0 / 0.22); animation: nickname-in 0.35s ease-out; }
.stage-clue-emoji { display: flex; align-items: center; justify-content: center; font-size: clamp(72px, 14vw, 150px); line-height: 1; background: var(--surface); }
.bn-letter { font-weight: 800; font-size: clamp(20px, 3.5vw, 36px); color: var(--ink-soft); }
.call-card.pop .big-number { animation: reveal-pop 0.4s ease-out; }
.called-grid { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; align-items: center; max-width: 920px; }
.called-grid :deep(.ball.latest) { outline: 3px solid var(--primary); outline-offset: 2px; }
.winners { list-style: none; margin: 0; padding: 10px 0 0; display: flex; gap: 18px; flex-wrap: wrap; justify-content: center; font-weight: 700; }
.winners b { color: var(--primary); }
.ctrls { margin-top: auto; display: flex; gap: 12px; align-items: center; }
.loading { color: var(--ink-soft); }
@keyframes reveal-pop { 0% { transform: scale(0.6); } 60% { transform: scale(1.08); } 100% { transform: scale(1); } }
@keyframes banner-in { 0% { transform: translateY(-8px); opacity: 0; } 100% { transform: translateY(0); opacity: 1; } }
@media (max-width: 900px) { .lobby { grid-template-columns: 1fr; } }
@media (prefers-reduced-motion: reduce) {
  .call-card.pop .big-number { animation: none; }
  .fast-banner { animation: none; }
}
</style>