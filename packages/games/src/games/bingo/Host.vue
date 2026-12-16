<script setup lang="ts">
/**
 * Bingo host, the big-screen caller. A custom-flow Host that parks the engine on the
 * single `bingo` round and drives the whole game over the relay's custom channels:
 *   - `/x/setup`  (host -> all, retained): mode + pack + size + pool + win patterns +
 *                  auto-draw + media manifest, so every phone deals the SAME per-player
 *                  card it would (cards are seeded by room+pid, never sent, so a
 *                  reconnecting phone re-derives its identical card).
 *   - `/x/calls`  (host -> all, retained): WORDS mode - the items called so far.
 *   - `/x/draws`  (host -> all): NUMBER mode - `{phase:'rolling', seq}` ephemeral
 *                  (drives the tumbler) then `{phase:'called', draws, last, seq}`
 *                  retained (the growing drawn list; ~300 B at 75 numbers).
 *   - `/x/daub/<pid>` (phone -> host, retained key): a manual daub with client-clock
 *                  deltas; the host re-derives the phone's card from the seed and
 *                  verifies the number is genuinely on it AND drawn.
 *   - `/x/fast`   (host -> all, retained, throttled): a new per-number fastest-daub
 *                  record, for the stage + phone stings.
 *   - `/x/claim/<pid>` (phone -> host): a player claims (key `claim/<pid>`); the host
 *                  re-derives that player's card and verifies the pattern against
 *                  what has actually been called (words: called set; number: the
 *                  host-verified daub set), so a tampered phone can't win.
 *   - `/x/result` (host -> all, retained): the verified winners + fastest-daub stats.
 * All win detection + scoring is the pure, tested logic in `logic.ts`.
 */
import type { RelayValue } from "@doot-games/engine";
import { injectDootRoom } from "@doot-games/engine/vue";
import type { GameComposition, GamePlugin, StandardResults } from "@doot-games/sdk";
import { ConfettiBurst, DButton, Icon, RoomTicket, RosterChips } from "@doot-games/ui";
import { type Ref, computed, inject, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { BingoContent } from "../../blocks/bingo/block";
import GameResults from "../../runtime/GameResults.vue";
import NumberTumbler from "./NumberTumbler.vue";
import { createBingoAudio } from "./audio";
import {
  type BingoSize,
  DEFAULT_WIN_PATTERNS,
  type DaubEvent,
  type MediaSlot,
  NUMBER_POOL,
  NUMBER_SIZE,
  WIN_PATTERNS,
  type WinPattern,
  type Winner,
  bingoLeaderboard,
  buildCard,
  callOrder,
  columnOf,
  completedPattern,
  fastestDaub,
  plausibleDaubMs,
  verifyClaim,
  verifyDaub,
} from "./logic";

defineProps<{ plugin: GamePlugin }>();
const room = injectDootRoom();
const audio = createBingoAudio();

const config = computed<GameComposition | null>(
  () => (room.config.value as unknown as GameComposition) ?? null,
);
const content = computed<BingoContent | null>(
  () => (config.value?.rounds[0]?.content as BingoContent) ?? null,
);
const joinUrl = computed(() => {
  const code = room.code.value;
  return typeof window === "undefined" ? `/play/${code}` : `${window.location.origin}/play/${code}`;
});
const seed = computed(() => room.code.value);

// ── Lobby controls ───────────────────────────────────────────────────────────
const packs = computed(() => content.value?.packs ?? []);
const packKey = ref("");
const size = ref<BingoSize>((content.value?.size as BingoSize) ?? 5);
const chosenPack = computed(
  () => packs.value.find((p) => p.key === packKey.value) ?? packs.value[0] ?? null,
);
const playerCap = inject<Ref<number | null>>("dootPlayerCap", ref(null));
function toggleCap(on: boolean) {
  playerCap.value = on ? 30 : null;
}
function setCap(raw: string) {
  const n = Math.floor(Number(raw));
  playerCap.value = Number.isFinite(n) && n > 0 ? n : null;
}

// Number-mode lobby options.
const mode = ref<"words" | "numbers">("words");
const winPatterns = ref<WinPattern[]>([...DEFAULT_WIN_PATTERNS]);
const autoDraw = ref(false);
const drawInterval = ref(5000);
const soundOn = ref(true);
function togglePattern(p: WinPattern) {
  const set = new Set(winPatterns.value);
  if (set.has(p)) {
    // Never leave the room with zero win conditions.
    if (set.size > 1) set.delete(p);
  } else set.add(p);
  winPatterns.value = WIN_PATTERNS.filter((x) => set.has(x));
}

// ── Live state ───────────────────────────────────────────────────────────────
const pool = ref<string[]>([]); // the active pack's items / the 75 numbers (frozen at start)
const order = ref<string[]>([]); // the seeded call order
const calledCount = ref(0);
const winners = ref<Winner[]>([]);
const confetti = ref(false);
const lastWinnerName = ref("");
const lastWinType = ref<WinPattern | null>(null);

// Number-mode live state.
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

const isNumbers = computed(() => mode.value === "numbers");
const called = computed(() => order.value.slice(0, calledCount.value));
const calledSet = computed(() => new Set(called.value));
const drawnSet = computed(() => new Set(draws.value));
const lastCall = computed(() =>
  calledCount.value > 0 ? order.value[calledCount.value - 1] : null,
);
const lastDraw = computed(() => (draws.value.length ? draws.value[draws.value.length - 1] : null));
const lastDrawCol = computed(() => (lastDraw.value ? columnOf(lastDraw.value) : null));
const allCalled = computed(() => calledCount.value >= order.value.length && order.value.length > 0);
const rosterName = (pid: string) => room.players.value.find((p) => p.id === pid)?.name ?? "Someone";
const wonPids = computed(() => new Set(winners.value.map((p) => p.pid)));
const fastestTonight = computed(() => fastestDaub(daubEvents.value));

function publishSetup() {
  room.publishExtra("setup", {
    mode: mode.value,
    packKey: chosenPack.value?.key ?? (isNumbers.value ? "numbers" : ""),
    packName: isNumbers.value ? "Number Bingo" : (chosenPack.value?.name ?? "Bingo"),
    size: size.value,
    pool: pool.value,
    autoDraw: autoDraw.value,
    winPatterns: winPatterns.value,
    media: [] as MediaSlot[],
  } as unknown as RelayValue);
}
function publishCalls() {
  room.publishExtra("calls", {
    calls: called.value,
    last: lastCall.value,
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
  void audio.start({ ambient: soundOn.value });
  audio.setMuted(!soundOn.value);
  restored = true; // a fresh game in this mount: nothing to pick back up
  heldClaims.clear(); // claims seen so far were left by an earlier game
  heldDaubs.clear();
  daubs.value = new Map();
  daubEvents.value = [];
  fastBest.value = new Map();
  winners.value = [];
  if (isNumbers.value) {
    size.value = NUMBER_SIZE;
    pool.value = [...NUMBER_POOL];
    order.value = callOrder(seed.value, pool.value);
    draws.value = [];
    calledCount.value = 0;
    rolling.value = false;
    room.host.start();
    publishSetup();
    publishDraws("called"); // an empty retained draws list: phones re-derive clean cards
    publishResult(false);
  } else {
    const pack = chosenPack.value;
    if (!pack) return;
    pool.value = [...new Set(pack.items)];
    order.value = callOrder(seed.value, pool.value);
    calledCount.value = 0;
    room.host.start();
    publishSetup();
    publishCalls();
    publishResult(false);
  }
}

// ── Number-mode draw: rolling -> called, two-step, host-driven ──────────────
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
  scheduleAuto();
}

/** The single "Call" choke point: during a roll it reveals now, otherwise it starts
 *  the next roll. */
function callNext() {
  if (isNumbers.value) {
    if (rolling.value) {
      revealNext();
      return;
    }
    beginRoll();
    return;
  }
  if (allCalled.value || !order.value.length) return;
  calledCount.value++;
  publishCalls();
}

function scheduleAuto() {
  clearAuto();
  if (!autoDraw.value || autoPaused || !isNumbers.value || allCalled.value) return;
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

function endGame() {
  clearAuto();
  const roster = room.players.value.map((p) => ({ id: p.id, name: p.name }));
  const board = bingoLeaderboard(winners.value, roster);
  const first = winners.value[0];
  const ft = fastestTonight.value;
  const stats: Array<{ label: string; value: string | number }> = [
    { label: isNumbers.value ? "Numbers called" : "Items called", value: calledCount.value },
    { label: "Bingos", value: winners.value.length },
  ];
  if (isNumbers.value) {
    stats.push({ label: "Daubs", value: daubEvents.value.length });
    if (ft)
      stats.push({
        label: "Fastest daub",
        value: `${ft.name} · ${(ft.deltaMs / 1000).toFixed(2)}s`,
      });
  }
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
  if (!isNumbers.value) return;
  const pid = key.split("/")[1];
  if (!pid) return;
  const d = v as { number?: string; drawAt?: number; daubAt?: number; deltaMs?: number } | null;
  const number = d?.number;
  if (!number) return;
  // Host is the sole authority: the number must be on this phone's re-derived
  // card AND genuinely drawn. Unverified daubs are ignored for stats.
  if (!verifyDaub(seed.value, pid, pool.value, size.value, number, drawnSet.value)) return;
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

// ── Claims: verify against the mode's covered set ────────────────────────────
function claimCovered(pid: string): Set<string> {
  if (isNumbers.value) return daubs.value.get(pid) ?? new Set<string>();
  return calledSet.value;
}

function onClaim(key: string) {
  const pid = key.split("/")[1];
  if (!pid || wonPids.value.has(pid)) return;
  const card = buildCard(seed.value, pid, pool.value, size.value);
  const coveredSet = claimCovered(pid);
  if (isNumbers.value) {
    // Number mode: the claim must match a completed pattern on the host-verified
    // daub set (a cell counts only if the host saw a verified daub for it).
    if (!completedPattern(card, coveredSet, winPatterns.value)) return;
  } else if (!verifyClaim(seed.value, pid, pool.value, size.value, coveredSet)) return;
  winners.value = [
    ...winners.value,
    { pid, name: rosterName(pid), place: winners.value.length + 1 },
  ];
  lastWinnerName.value = rosterName(pid);
  lastWinType.value = isNumbers.value
    ? completedPattern(card, coveredSet, winPatterns.value)
    : "line";
  confetti.value = true;
  if (lastWinType.value === "fullhouse") audio.sfx.fullHouseFanfare();
  else audio.sfx.fanfare();
  publishResult(false);
  if (typeof window !== "undefined") setTimeout(() => { confetti.value = false }, 2600);
}

// ── Host reload ──────────────────────────────────────────────────────────────
// The engine resumes the running round, but the pack, call order, daub store and
// winners lived in this component, so a reloaded caller had an empty order (and
// "Call next" published an empty list over every phone's card). Rebuild from the
// host's own retained `setup`, `calls`/`draws` and `result`; daubs/claims that land
// first are held and checked after (retained keys survive a reload).
let restored = false;
const heldClaims = new Set<string>();
const heldDaubs = new Map<string, unknown>();
const retained: {
  setup?: {
    mode?: string;
    packKey?: string;
    size?: number;
    pool?: string[];
    winPatterns?: WinPattern[];
  };
  calls?: { calls?: string[] };
  draws?: { phase?: string; draws?: string[] };
  result?: { winners?: Winner[] };
} = {};
function tryRestore() {
  if (restored || room.phase.value !== "active" || order.value.length) return;
  const setupPool = retained.setup?.pool;
  if (!Array.isArray(setupPool) || !setupPool.length) return;
  const isNum = retained.setup?.mode === "numbers";
  if (!isNum && !retained.calls) return;
  if (isNum && !retained.draws) return;
  restored = true;
  if (retained.setup?.packKey) packKey.value = retained.setup.packKey;
  if (retained.setup?.size) size.value = retained.setup.size as BingoSize;
  if (retained.setup?.mode === "numbers" || retained.setup?.mode === "words")
    mode.value = retained.setup.mode;
  if (Array.isArray(retained.setup?.winPatterns) && retained.setup.winPatterns.length)
    winPatterns.value = retained.setup.winPatterns;
  pool.value = [...setupPool];
  order.value = callOrder(seed.value, pool.value);
  winners.value = Array.isArray(retained.result?.winners) ? [...retained.result.winners] : [];
  if (isNum) {
    // The order is seeded by the room, so it should match what was drawn; count
    // only the matching prefix in case it doesn't.
    const list = Array.isArray(retained.draws?.draws) ? (retained.draws?.draws as string[]) : [];
    let n = 0;
    while (n < list.length && list[n] === order.value[n]) n++;
    calledCount.value = n;
    draws.value = order.value.slice(0, n);
    // Resume auto-draw scheduling from the restored count (no catch-up burst).
    scheduleAuto();
  } else {
    const calls = Array.isArray(retained.calls?.calls) ? (retained.calls!.calls as string[]) : [];
    let n = 0;
    while (n < calls.length && calls[n] === order.value[n]) n++;
    calledCount.value = n;
  }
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
  room.onExtra("calls", (v) => {
    retained.calls = (v as typeof retained.calls) ?? undefined;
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
        <span class="kicker">Game mode</span>
        <div class="seg" role="group" aria-label="Game mode">
          <button type="button" class="seg-btn" :class="{ on: mode === 'words' }" :aria-pressed="mode === 'words'" @click="mode = 'words'">Words</button>
          <button type="button" class="seg-btn" :class="{ on: mode === 'numbers' }" :aria-pressed="mode === 'numbers'" @click="mode = 'numbers'">Numbers (75-ball)</button>
        </div>
      </div>

      <div v-if="mode === 'words'" class="pick">
        <span class="kicker">Pick a pack</span>
        <div class="pack-opts" role="group" aria-label="Call pack">
          <button v-for="p in packs" :key="p.key" type="button" class="pack-opt" :class="{ on: (packKey || packs[0]?.key) === p.key }" :aria-pressed="(packKey || packs[0]?.key) === p.key" @click="packKey = p.key">
            <span class="pack-name">{{ p.name }}</span>
            <span class="pack-blurb">{{ p.blurb }}</span>
          </button>
        </div>
      </div>

      <div v-if="mode === 'words'" class="pick">
        <span class="kicker">Card size</span>
        <div class="seg" role="group" aria-label="Card size">
          <button v-for="s in [3, 4, 5]" :key="s" type="button" class="seg-btn" :class="{ on: size === s }" :aria-pressed="size === s" @click="size = s as BingoSize">{{ s }} x {{ s }}</button>
        </div>
      </div>

      <template v-if="mode === 'numbers'">
        <div class="pick">
          <span class="kicker">Win patterns</span>
          <div class="seg" role="group" aria-label="Win patterns">
            <button v-for="p in WIN_PATTERNS" :key="p" type="button" class="seg-btn" :class="{ on: winPatterns.includes(p) }" :aria-pressed="winPatterns.includes(p)" @click="togglePattern(p)">{{ p === 'line' ? 'Line' : p === 'corners' ? 'Corners' : 'Full house' }}</button>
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
            <span class="kicker">Show sound (synthesized)</span>
          </label>
        </div>
      </template>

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
      <p v-if="mode === 'numbers'" class="note">Standard 75-ball number bingo on 5x5 cards. Numbers roll in with a drumroll; players tap their own cells to daub, and the room highlights the fastest daub of each number.</p>
      <p v-else class="note">Every player gets a different card on their phone. Call items one at a time from this screen; players mark theirs and shout bingo when they complete a line, row, or diagonal. You need at least two players.</p>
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
      <span class="tag">{{ calledCount }} / {{ order.length }} {{ isNumbers ? 'CALLED' : 'CALLED' }}</span>
      <span class="tag pack">{{ isNumbers ? 'Number Bingo' : (chosenPack?.name ?? 'Bingo') }}</span>
      <span v-if="isNumbers && fastestTonight" class="tag fast">⚡ Fastest: {{ fastestTonight.name }} · {{ (fastestTonight.deltaMs / 1000).toFixed(2) }}s</span>
    </div>

    <div v-if="fastBanner" class="fast-banner" role="status">⚡ Fastest daub: {{ fastBanner.name }} — {{ (fastBanner.deltaMs / 1000).toFixed(2) }}s</div>

    <div v-if="lastWinnerName && winners.length" class="winner-banner" role="status">
      <Icon name="crown" :size="20" /> {{ lastWinnerName }} got {{ lastWinType === 'fullhouse' ? 'a FULL HOUSE' : lastWinType === 'corners' ? 'the corners' : 'bingo' }}!
    </div>

    <div class="call-card" :class="{ pop: !isNumbers || (!!lastDraw && !rolling) }" :data-col="lastDrawCol ?? ''">
      <div class="kicker"><Icon name="bell" :size="18" /> Now calling</div>
      <NumberTumbler v-if="isNumbers && rolling" :spinning="rolling" />
      <template v-else-if="isNumbers && lastDraw">
        <div class="big-number">
          <span class="bn-letter">{{ lastDrawCol }}</span>
          <span class="bn-digit">{{ lastDraw }}</span>
        </div>
      </template>
      <h1 v-else-if="isNumbers" class="big-call dim">Tap "Roll the first number" to begin</h1>
      <h1 v-else-if="lastCall" class="big-call">{{ lastCall }}</h1>
      <h1 v-else class="big-call dim">Tap "Call the first item" to begin</h1>
    </div>

    <!-- Only show the history once a second item is called: with one call the chip
         would just duplicate the big "Now calling" headline above it. -->
    <div v-if="(isNumbers ? draws : called).length > 1" class="called-grid" aria-label="Items called so far">
      <span
        v-for="(c, i) in (isNumbers ? draws : called)"
        :key="c + i"
        class="called-chip"
        :class="{ latest: i === (isNumbers ? draws : called).length - 1, [`col-${columnOf(c) ?? ''}`]: isNumbers }"
      >{{ isNumbers ? `${columnOf(c) ?? ''}${c}` : c }}</span>
    </div>

    <ol v-if="winners.length" class="winners">
      <li v-for="w in winners" :key="w.pid"><b>{{ w.place }}.</b> {{ w.name }}</li>
    </ol>

    <div class="ctrls">
      <DButton variant="ghost" @click="endGame">End game</DButton>
      <DButton v-if="isNumbers" variant="ghost" :disabled="!autoDraw" @click="toggleAuto">{{ autoDraw ? '❚❚ Pause auto' : 'Auto ▸' }}</DButton>
      <DButton v-if="isNumbers" variant="primary" size="lg" :disabled="allCalled && !rolling" @click="callNext">{{ rolling ? 'Reveal now' : calledCount === 0 ? 'Roll the first number' : allCalled ? 'All called' : 'Roll the next number' }}</DButton>
      <DButton v-else variant="primary" size="lg" :disabled="allCalled" @click="callNext">{{ calledCount === 0 ? 'Call the first item' : allCalled ? 'All called' : 'Call the next item' }}</DButton>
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
.pack-opts { display: grid; gap: 8px; margin-top: 8px; }
.pack-opt { display: flex; flex-direction: column; gap: 2px; text-align: left; padding: 12px 16px; border-radius: 12px; border: var(--bd) solid var(--line-soft); background: var(--surface); color: var(--ink); font: inherit; cursor: pointer; }
.pack-opt.on { border-color: var(--primary); background: color-mix(in srgb, var(--primary) 12%, var(--surface)); }
.pack-name { font-weight: 800; }
.pack-blurb { font-size: 13px; color: var(--ink-soft); }
.seg { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 6px; }
.seg-btn { min-width: 64px; padding: 9px 16px; border-radius: 10px; border: var(--bd) solid var(--line-soft); background: var(--surface); color: var(--ink); font: inherit; font-weight: 800; cursor: pointer; }
.seg-btn.on { background: var(--primary); color: var(--primary-ink); border-color: var(--line); }
.cap-row { display: inline-flex; align-items: center; gap: 12px; cursor: pointer; }
.cap-row input[type='checkbox'] { width: 26px; height: 26px; flex: none; accent-color: var(--primary); cursor: pointer; }
.cap-input { display: block; margin-top: 8px; width: 110px; padding: 9px 12px; border-radius: 10px; border: var(--bd) solid var(--line-soft); background: var(--surface); color: var(--ink); font: inherit; font-weight: 700; }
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
.big-number { display: flex; align-items: baseline; gap: 14px; }
.bn-letter { font-weight: 900; font-size: clamp(30px, 6vw, 64px); color: var(--ink-soft); }
.bn-digit { font-weight: 900; font-size: clamp(48px, 10vw, 110px); line-height: 1; font-variant-numeric: tabular-nums; }
.call-card[data-col='B'] .bn-letter { color: #d64545; }
.call-card[data-col='I'] .bn-letter { color: #e08a2e; }
.call-card[data-col='N'] .bn-letter { color: #3f9e5a; }
.call-card[data-col='G'] .bn-letter { color: #3d7fd6; }
.call-card[data-col='O'] .bn-letter { color: #8e5ad6; }
.call-card.pop .big-number { animation: reveal-pop 0.4s ease-out; }
.called-grid { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; max-width: 920px; }
.called-chip { padding: 6px 12px; border-radius: 999px; font-weight: 700; font-size: 14px; background: var(--surface); border: var(--bd) solid var(--line-soft); color: var(--ink-soft); }
.called-chip.latest { background: var(--primary); color: var(--primary-ink); border-color: var(--line); }
.called-chip.col-B { border-color: #d64545; }
.called-chip.col-I { border-color: #e08a2e; }
.called-chip.col-N { border-color: #3f9e5a; }
.called-chip.col-G { border-color: #3d7fd6; }
.called-chip.col-O { border-color: #8e5ad6; }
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