<script setup lang="ts">
/**
 * Party Bingo phone surface: 90-ball British number bingo on a 3x9 ticket with
 * MANUAL DAUB.
 *
 * Cells only become daubable once their number is in the retained `/x/draws`
 * list; the player taps their own cells (haptic buzz + synthesized tap SFX - the
 * tap is the user gesture, so phone audio unlocks naturally). Each daub publishes
 * `/x/daub/<pid>` with single-clock client deltas (tap time minus the time the
 * number was received as called) for the host's fastest-daub stats. Reconnect
 * safety: draws are retained, so a reconnecting phone re-derives its ticket and
 * re-taps any cells it wants marked - the host re-verifies every daub against the
 * ticket seed + drawn list, so a lost daub message costs only a stat, never the
 * ticket. Claims are verified host-side against the player's DAUBED set (a cell
 * counts only if the host saw a verified daub for it).
 *
 * Phone-first layout: the current call (number + British bingo call) is a big
 * thumb-reachable hero at the BOTTOM of the screen, with a recent-calls strip
 * above it, so a player never has to look up at the big screen. A screen wake
 * lock (best-effort, graceful fallback) keeps the phone lit while the game runs.
 */
import { injectDootRoom } from "@doot-games/engine/vue";
import type { GamePlugin } from "@doot-games/sdk";
import { Icon } from "@doot-games/ui";
import { computed, onBeforeUnmount, onMounted, ref, watch, watchEffect } from "vue";
import BingoBall from "./BingoBall.vue";
import GameResults from "./GameResults.vue";
import { createPartyBingoAudio } from "./audio";
import { CLUE_EMOJI } from "./clues";
import {
  type BingoTicket,
  type MediaSlot,
  type WinPattern,
  buildTicket,
  columnNumber,
  columnRange,
  completedLines,
  completedPattern,
  lineProgress,
  mediaFor,
} from "./logic";
import { nicknameFor } from "./nicknames";

defineProps<{ plugin: GamePlugin }>();
const room = injectDootRoom();
const myId = computed(() => room.me.value.id);

interface Setup {
  pool: string[];
  winPatterns?: WinPattern[];
  media?: MediaSlot[];
}
interface Result {
  winners: Array<{ pid: string; name: string; place: number }>;
  over: boolean;
}
interface Fast {
  number: string;
  pid: string;
  name: string;
  deltaMs: number;
}

const audio = createPartyBingoAudio();

const setup = ref<Setup | null>(null);
const draws = ref<string[]>([]);
const rolling = ref(false);
const result = ref<Result | null>(null);
const fast = ref<Fast | null>(null);
const claimed = ref(false);
/** Numbers this phone has daubed locally. The host re-verifies each against the
 *  card seed + drawn list; this local set is only the optimistic view. */
const daubed = ref<Set<string>>(new Set());
/** Client-clock ms when each number was received as called (for honest deltas). */
const drawAt = new Map<string, number>();
const shakeIndex = ref<number | null>(null);
let claimTimer: ReturnType<typeof setTimeout> | null = null;
let shakeTimer: ReturnType<typeof setTimeout> | null = null;

const patterns = computed<WinPattern[]>(() => setup.value?.winPatterns ?? ["line", "fullhouse"]);

// ── Screen wake lock (best-effort) ──────────────────────────────────────────
// A party phone that sleeps mid-game misses calls. The Wake Lock API is the
// cheap, standards-based way to hold the screen on; it is unsupported on some
// browsers (and denied when the battery is low), so everything fails graceful:
// no lock, no error, just the phone's normal sleep behavior. Re-acquired when
// the tab returns to the foreground (browsers release locks on hide).
interface WakeSentinel {
  released: boolean;
  release(): Promise<void>;
  addEventListener(type: "release", cb: () => void): void;
  removeEventListener(type: "release", cb: () => void): void;
}
type WakeLockRequester = { wakeLock?: { request(type: "screen"): Promise<WakeSentinel> } };
let wakeLock: WakeSentinel | null = null;
let wakeWanted = false;

async function acquireWakeLock() {
  if (!wakeWanted) return;
  const nav = typeof navigator !== "undefined" ? (navigator as unknown as WakeLockRequester) : null;
  if (!nav?.wakeLock || wakeLock) return;
  try {
    wakeLock = await nav.wakeLock.request("screen");
    if (!wakeWanted) {
      // The game ended (or the component died) while the request was in flight.
      wakeLock = null;
      return;
    }
    wakeLock.addEventListener("release", () => {
      wakeLock = null; // the browser released it (hidden tab, battery); re-acquire on visibility
    });
  } catch {
    wakeLock = null; // denied or unsupported: the phone just sleeps normally
  }
}
function releaseWakeLock() {
  try {
    wakeLock?.release();
  } catch {
    /* already released */
  }
  wakeLock = null;
}
function onVisibility() {
  if (document.visibilityState === "visible") {
    void acquireWakeLock();
    audio.resume(); // mobile browsers suspend the context when the tab hides
  }
}

onMounted(() => {
  document.addEventListener("visibilitychange", onVisibility);
  room.onExtra("setup", (v) => {
    setup.value = (v as Setup | null) ?? null;
    claimed.value = false;
    daubed.value = new Set();
    drawAt.clear();
  });
  room.onExtra("draws", (v) => {
    const d = v as { phase?: string; draws?: string[] } | null;
    if (!d) return;
    if (d.phase === "rolling") {
      rolling.value = true;
      return;
    }
    rolling.value = false;
    const now = Date.now();
    const prev = new Set(draws.value);
    draws.value = d.draws ?? [];
    // Stamp the client clock for every number newly called since last frame.
    for (const n of draws.value) if (!prev.has(n)) drawAt.set(n, now);
    // The daub tap IS the user gesture: unlock phone audio on any draw update.
    void audio.start();
  });
  room.onExtra("result", (v) => {
    result.value = (v as Result | null) ?? null;
  });
  room.onExtra("fast", (v) => {
    const f = v as Fast | null;
    if (f && f.pid === myId.value) void audio.start();
    fast.value = f;
  });
});

onBeforeUnmount(() => {
  wakeWanted = false;
  releaseWakeLock();
  document.removeEventListener("visibilitychange", onVisibility);
  if (claimTimer) clearTimeout(claimTimer);
  if (shakeTimer) clearTimeout(shakeTimer);
});

const ticket = computed<BingoTicket | null>(() => {
  const s = setup.value;
  if (!s) return null;
  return buildTicket(room.code.value, myId.value, s.pool);
});
const drawnSet = computed(() => new Set(draws.value));
const lastDraw = computed(() => (draws.value.length ? draws.value[draws.value.length - 1] : null));
const lastCol = computed(() => (lastDraw.value ? columnNumber(lastDraw.value) : null));
/** The number range a 0-based column holds, for the ticket's column header strip. */
function colHeader(col: number): string {
  const r = columnRange(col);
  return r ? `${r[0]}-${r[1]}` : "";
}
const lastNick = computed(() => (lastDraw.value ? nicknameFor(lastDraw.value) : ""));
/** The clue picture for the current call, if this is a clue number (else null =
 *  a straight number, just the ball + call). */
const lastClue = computed(() =>
  lastDraw.value ? mediaFor(setup.value?.media ?? [], lastDraw.value) : null,
);
/** Set when the clue picture fails to load; we then show the emoji fallback. */
const clueFailed = ref(false);
/** The picture URL actually shown: primary, or the fallback once the primary errors. */
const clueSrc = ref<string | null>(null);
/** Image @error: try the fallback picture once, else give up and show the emoji. */
function onClueError() {
  const fb = lastClue.value?.fallback;
  if (fb && clueSrc.value !== fb) {
    clueSrc.value = fb;
    return;
  }
  clueFailed.value = true;
}
/** Emoji fallback for the current clue number (Twemoji-style glyph). */
const clueEmoji = computed(() => (lastDraw.value ? (CLUE_EMOJI[lastDraw.value] ?? "") : ""));
/** The most recent calls, newest first, for the "recent" strip (max 6). */
const recent = computed(() => [...draws.value].reverse().slice(0, 6));

/** The covered set for pattern checks = this phone's daubed numbers (the
 *  optimistic mirror; the host re-verifies every daub before counting it). */
const daubedSet = computed<Set<string>>(() => daubed.value);

/** Near-line progress on the daubed set: the most-covered row and how many of
 *  its numbers are still missing. Only surfaced as a "one away" tease when a row
 *  is genuinely close (need === 1) and not yet complete, so it never competes
 *  with the claim prompt or the "just called" status. */
const nearLine = computed(() => {
  if (!ticket.value) return null;
  const p = lineProgress(ticket.value, daubedSet.value);
  return p.need === 1 ? p : null;
});

function covered(i: number): boolean {
  if (!ticket.value) return false;
  // Covered iff this phone has daubed the cell's number (blanks never are).
  const item = ticket.value.cells[i];
  return !!item && daubed.value.has(item);
}

/** A cell the player may tap: its number drawn, not yet daubed. */
function daubable(i: number): boolean {
  if (!ticket.value) return false;
  const item = ticket.value.cells[i];
  return !!item && drawnSet.value.has(item) && !daubed.value.has(item);
}

function cellLabel(i: number): string {
  const t = ticket.value;
  if (!t) return "";
  const item = t.cells[i];
  if (!item) return `Row ${Math.floor(i / t.cols) + 1}, blank`;
  const col = columnNumber(item);
  const label = col ? `column ${col}, ${item}` : item;
  if (covered(i)) return `${label}, daubed`;
  return daubable(i) ? `${label}, tap to daub` : label;
}

function daub(i: number) {
  if (!ticket.value) return;
  const t = ticket.value;
  const item = t.cells[i];
  if (!item) return; // a blank cell: nothing to daub
  if (daubed.value.has(item)) return; // already daubed: no-op
  if (!drawnSet.value.has(item)) {
    // Not called yet: shake + soft nope blip, so a mis-tap reads as feedback
    // rather than a broken button.
    shakeIndex.value = i;
    if (shakeTimer) clearTimeout(shakeTimer);
    shakeTimer = setTimeout(() => {
      shakeIndex.value = null;
    }, 450);
    void audio.start().then(() => audio.sfx.nope());
    return;
  }
  // Daub it: haptics + tap SFX + optimistic local mark, then publish the event
  // with single-clock client deltas for the fastest-daub stats.
  daubed.value = new Set([...daubed.value, item]);
  if (typeof navigator !== "undefined") navigator.vibrate?.(15);
  void audio.start().then(() => audio.sfx.daubTap());
  const at = drawAt.get(item) ?? Date.now();
  const daubAt = Date.now();
  room.publishExtra(`daub/${myId.value}`, {
    number: item,
    drawAt: at,
    daubAt,
    deltaMs: Math.max(0, daubAt - at),
  } as never);
}

/** The completed pattern on the DAUBED set, among the enabled win patterns. */
const winPattern = computed<WinPattern | null>(() => {
  if (!ticket.value) return null;
  return completedPattern(ticket.value, daubedSet.value, patterns.value);
});
const lineSet = computed(() => {
  if (!ticket.value || !winPattern.value) return new Set<number>();
  if (winPattern.value === "line") {
    return new Set(completedLines(ticket.value, daubedSet.value)[0] ?? []);
  }
  if (winPattern.value === "twoline") {
    const out = new Set<number>();
    for (const line of completedLines(ticket.value, daubedSet.value).slice(0, 2))
      for (const i of line) out.add(i);
    return out;
  }
  return new Set<number>();
});
const amWinner = computed(() => result.value?.winners.find((w) => w.pid === myId.value) ?? null);
/** Someone else won while this phone is still playing (game not over). */
const otherWinner = computed(() =>
  result.value && !amWinner.value
    ? (result.value.winners.find((w) => w.pid !== myId.value) ?? null)
    : null,
);

const patternClaimText = computed(() => {
  if (winPattern.value === "fullhouse") return "Full house! Tap Bingo to claim it.";
  if (winPattern.value === "twoline") return "Two lines complete! Tap Bingo to claim it.";
  return "You have a line. Tap Bingo to claim it.";
});

const status = computed(() => {
  if (claimed.value)
    return amWinner.value ? "Bingo confirmed. Watch the big screen." : "Checking your ticket...";
  if (winPattern.value) return patternClaimText.value;
  if (rolling.value) return "A number is rolling...";
  if (lastDraw.value) {
    const col = columnNumber(lastDraw.value);
    const range = col ? columnRange(col - 1) : null;
    const label = range ? `${lastDraw.value} (${range[0]}-${range[1]})` : lastDraw.value;
    const nick = nicknameFor(lastDraw.value);
    const call = nick ? `${label} \u2014 \u201c${nick}\u201d` : label;
    const mine = ticket.value?.cells.includes(lastDraw.value);
    return mine ? `Just called: ${call} - it's on your ticket, tap it!` : `Just called: ${call}`;
  }
  return "Waiting for the first number...";
});

function claim() {
  if (!winPattern.value || claimed.value) return;
  claimed.value = true;
  room.publishExtra(`claim/${myId.value}`, { type: winPattern.value } as never);
  // Safety net: if the host never confirms (a lost claim message), revert so the button
  // returns and the player can shout again rather than hang on "Checking..." forever.
  // Generous (8s) so a slow relay round-trip doesn't flap the button back mid-verify;
  // re-claims are keyed by pid on the host, so a repeat can never double-win.
  if (claimTimer) clearTimeout(claimTimer);
  claimTimer = setTimeout(() => {
    if (!amWinner.value) claimed.value = false;
  }, 8000);
}

watch(amWinner, (w) => {
  if (w && claimTimer) {
    clearTimeout(claimTimer);
    claimTimer = null;
  }
});
// A fresh deal (host restarts) clears the local claim + daub state.
watch(
  () => setup.value?.pool.length,
  () => {
    claimed.value = false;
    daubed.value = new Set();
    drawAt.clear();
  },
);
// A new call resets the clue-picture error flag so the next clue retries its image.
watch(lastDraw, () => {
  clueFailed.value = false;
  clueSrc.value = lastClue.value?.image ?? null;
});
// Initial mount / setup load: seed the clue picture for whatever is already showing.
watchEffect(() => {
  if (clueSrc.value === null && lastClue.value) clueSrc.value = lastClue.value.image;
});

// Hold the screen awake while a game is actually running; release otherwise
// (lobby, results, unmounted) so the phone sleeps normally between rounds.
watch(
  [() => room.phase.value, () => room.ready.value],
  ([phase, ready]) => {
    wakeWanted = ready === true && phase === "active";
    if (wakeWanted) void acquireWakeLock();
    else releaseWakeLock();
  },
  { immediate: true },
);
</script>

<template>
  <div class="bingo-player">
    <div v-if="!room.ready.value" class="big">Joining...</div>

    <div v-else-if="room.phase.value === 'lobby'" class="big">
      <h2>You're in</h2>
      <p>When the game starts you'll get your 3x9 number ticket. Tap your numbers when the host calls them, then claim BINGO.</p>
    </div>

    <template v-else-if="room.phase.value === 'results' && room.results.value">
      <GameResults :results="room.results.value as any" :me="room.me.value.id" compact />
      <a class="btn btn-ghost btn-block" href="/">Back to start</a>
    </template>

    <div v-else-if="!ticket" class="big"><h2>Getting your ticket...</h2></div>

    <template v-else>
      <div class="head">
        <span class="kicker">Party Bingo</span>
        <span v-if="fast" class="fast-tag" role="status">⚡ {{ fast.name }} {{ (fast.deltaMs / 1000).toFixed(2) }}s</span>
        <span v-else-if="nearLine && !winPattern && !amWinner" class="near-tag" role="status">🔥 One away from a line</span>
        <span v-if="amWinner" class="badge"><Icon name="crown" :size="14" /> Bingo #{{ amWinner.place }}</span>
      </div>

      <!-- Column header strip over the 3x9 ticket: the number range each column
           holds (1-9, 10-19, ... 80-90), so players can scan by column. -->
      <div class="col-strip" aria-hidden="true">
        <span v-for="c in 9" :key="c" class="col-h">{{ colHeader(c - 1) }}</span>
      </div>

      <ul class="grid" :style="{ gridTemplateColumns: `repeat(${ticket.cols}, 1fr)` }" aria-label="Your bingo ticket">
        <li
          v-for="(item, i) in ticket.cells"
          :key="i"
          class="cell"
          :class="{
            blank: !item,
            covered: covered(i),
            daubable: daubable(i),
            win: lineSet.has(i),
            shake: shakeIndex === i,
          }"
          :aria-label="cellLabel(i)"
          :role="daubable(i) ? 'button' : undefined"
          :tabindex="daubable(i) ? 0 : undefined"
          @click="daub(i)"
          @keydown.enter.space.prevent="daub(i)"
        >
          <span class="cell-t">{{ item }}</span>
          <span v-if="covered(i)" class="dot" aria-hidden="true" />
        </li>
      </ul>

      <!-- The current call, big and thumb-reachable: number + column number +
           British bingo call, so nobody has to look up at the big screen. -->
      <div class="call-hero" :class="{ rolling }" :data-col="lastCol ?? ''" role="status" aria-live="polite">
        <template v-if="rolling">
          <span class="hero-dots" aria-hidden="true">•••</span>
          <span class="hero-label">a number is rolling…</span>
        </template>
        <template v-else-if="lastDraw">
          <div class="hero-ball-row">
            <BingoBall :number="lastDraw" size="md" class="hero-ball" />
            <img
              v-if="lastClue && clueSrc && !clueFailed"
              class="hero-clue"
              :src="clueSrc"
              :alt="`Clue for ${lastDraw}`"
              loading="lazy"
              @error="onClueError"
            />
            <span
              v-else-if="lastClue && clueFailed && clueEmoji"
              class="hero-clue hero-clue-emoji"
              role="img"
              :aria-label="`Clue for ${lastDraw}`"
            >{{ clueEmoji }}</span>
          </div>
          <span v-if="lastCol" class="hero-letter">col {{ lastCol }}</span>
          <span v-if="lastNick" class="hero-nick">&ldquo;{{ lastNick }}&rdquo;</span>
          <span v-else class="hero-label">just called</span>
        </template>
        <template v-else>
          <span class="hero-label">Waiting for the first number…</span>
        </template>
      </div>

      <!-- Recent calls strip: the last few numbers, newest first. -->
      <div v-if="recent.length > 1" class="recent-strip" aria-label="Recent calls">
        <BingoBall
          v-for="(r, i) in recent"
          :key="r + i"
          :number="r"
          size="sm"
          chip
          :class="{ latest: i === 0 }"
        />
      </div>

      <p class="callbar" role="status" aria-live="polite">{{ status }}</p>

      <button v-if="winPattern && !claimed" class="btn btn-primary btn-block btn-lg bingo-btn" @click="claim"><Icon name="cheer" :size="20" /> Bingo!</button>
      <p v-else-if="amWinner" class="hint won-hint">🎉 You called it — place #{{ amWinner.place }}. Watch the big screen.</p>
      <p v-else-if="otherWinner" class="hint">{{ otherWinner.name }} got bingo! Keep playing for the next one.</p>
      <p v-else class="hint">{{ claimed ? 'Checking your ticket...' : 'Tap your numbers when the host calls them.' }}</p>
    </template>
  </div>
</template>

<style scoped>
.bingo-player { display: flex; flex-direction: column; gap: 12px; flex: 1; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.kicker { font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: var(--primary); }
.fast-tag { font-size: 11px; font-weight: 800; color: var(--c4, #b8860b); background: color-mix(in srgb, var(--c4, #daa520) 18%, var(--surface)); border: var(--bd) solid var(--c4, #daa520); border-radius: 999px; padding: 3px 9px; }
.near-tag { font-size: 11px; font-weight: 800; color: var(--c1, #d64545); background: color-mix(in srgb, var(--c1, #d64545) 14%, var(--surface)); border: var(--bd) solid var(--c1, #d64545); border-radius: 999px; padding: 3px 9px; }
.badge { display: inline-flex; align-items: center; gap: 5px; font-weight: 800; font-size: 12px; color: var(--primary-ink); background: var(--primary); border-radius: 999px; padding: 4px 10px; }
.col-strip { display: grid; grid-template-columns: repeat(9, 1fr); gap: 3px; }
.col-h { text-align: center; font-weight: 800; font-size: 10px; letter-spacing: 0.02em; padding: 3px 0; border-radius: 6px; background: var(--surface-2); border: var(--bd) solid var(--line-soft); color: var(--ink-soft); }
.callbar { margin: 0; text-align: center; font-weight: 700; font-size: clamp(14px, 4vw, 17px); color: var(--ink); background: var(--surface-2); border: var(--bd) solid var(--line-soft); border-radius: var(--radius); padding: 10px 12px; line-height: 1.3; }
.grid { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.cell {
  position: relative; aspect-ratio: 1; display: flex; align-items: center; justify-content: center; padding: 2px;
  border-radius: 8px; border: var(--bd) solid var(--line-soft); background: var(--surface-2);
  color: var(--ink); font-weight: 700; overflow: hidden; transition: background 0.18s, border-color 0.18s;
  min-height: 34px;
}
/* Blank ticket cells: visibly inert (no number, muted), never daubable. */
.cell.blank { background: transparent; border-style: dashed; border-color: var(--line-soft); opacity: 0.45; }
.cell-t { font-size: clamp(11px, 3.2vw, 16px); line-height: 1.1; text-align: center; }
.cell.covered { background: var(--primary); color: var(--primary-ink); border-color: var(--line); }
.cell.covered .cell-t { animation: stamp 0.18s ease-out; }
/* Daubable-but-undaubed: pulsing outline invites the tap (corner dot stays the
   non-color marker convention; the pulse is disabled under reduced motion). */
.cell.daubable { border-color: var(--primary); cursor: pointer; animation: daub-pulse 1.2s ease-in-out infinite; }
.cell.shake { animation: shake 0.4s ease-in-out; }
/* Non-color "marked" marker (a corner dot), so coverage is not signalled by color alone. */
.dot { position: absolute; top: 3px; right: 3px; width: 6px; height: 6px; border-radius: 999px; background: var(--primary-ink); opacity: 0.9; }
.cell.win .dot { background: var(--ink); }
.cell.win { background: color-mix(in srgb, var(--c3) 32%, var(--surface-2)); border-color: var(--c3); color: var(--ink); box-shadow: 0 0 0 2px var(--c3) inset; }
/* The current call: a big, glanceable hero below the ticket (thumb zone), with
   the column number tinted so column identity carries over from the big screen. */
.call-hero {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  min-height: 84px; padding: 10px 14px; border-radius: var(--radius);
  background: var(--surface-2); border: var(--bd) solid var(--line-soft); text-align: center;
}
.hero-ball-row { display: inline-flex; align-items: center; gap: 12px; }
.hero-ball { animation: ball-pop 0.4s cubic-bezier(0.2, 1.4, 0.4, 1); }
.hero-clue {
  width: clamp(56px, 18vw, 84px); height: clamp(56px, 18vw, 84px); object-fit: cover;
  border-radius: var(--radius); border: var(--bd) solid var(--line-soft);
  box-shadow: 0 4px 14px rgb(0 0 0 / 0.18);
}
.hero-clue-emoji {
  display: inline-flex; align-items: center; justify-content: center;
  font-size: clamp(34px, 11vw, 52px); line-height: 1; background: var(--surface);
}
.hero-letter { font-weight: 800; font-size: clamp(14px, 4.5vw, 18px); color: var(--ink-soft); }
.hero-nick { font-weight: 700; font-size: clamp(14px, 4.2vw, 17px); color: var(--ink-soft); }
.hero-label { font-weight: 700; font-size: clamp(14px, 4.2vw, 17px); color: var(--ink-soft); }
.hero-dots { font-weight: 900; font-size: 26px; letter-spacing: 0.2em; color: var(--ink-soft); animation: dots 1s ease-in-out infinite; }
@keyframes ball-pop { 0% { transform: scale(0.4); opacity: 0; } 70% { transform: scale(1.12); } 100% { transform: scale(1); opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .hero-ball { animation: none; } }
.recent-strip { display: flex; gap: 6px; flex-wrap: wrap; justify-content: center; align-items: center; }
.recent-strip :deep(.ball.latest) { outline: 2px solid var(--primary); outline-offset: 2px; }
.bingo-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; }
.hint { text-align: center; color: var(--ink-soft); font-weight: 600; font-size: 14px; }
.won-hint { color: var(--ink); font-weight: 800; }
.big { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 12px; }
.big h2 { font-size: clamp(24px, 6.5vw, 34px); font-weight: 800; }
.big p { color: var(--ink-soft); max-width: 30ch; line-height: 1.45; }
@keyframes stamp { 0% { transform: scale(1.4) rotate(8deg); } 100% { transform: scale(1) rotate(0deg); } }
@keyframes daub-pulse { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--primary) 55%, transparent); } 50% { box-shadow: 0 0 0 4px color-mix(in srgb, var(--primary) 25%, transparent); } }
@keyframes shake { 0%, 100% { transform: translateX(0); } 25% { transform: translateX(-4px); } 50% { transform: translateX(4px); } 75% { transform: translateX(-3px); } }
@keyframes dots { 0%, 100% { opacity: 0.35; } 50% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  .cell.daubable { animation: none; border-style: dashed; }
  .cell.covered .cell-t { animation: none; }
  .cell.shake { animation: none; }
  .hero-dots { animation: none; }
}
</style>