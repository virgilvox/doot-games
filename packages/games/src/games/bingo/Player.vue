<script setup lang="ts">
/**
 * Bingo phone surface. Two modes, keyed off `setup.mode` on the retained `/x/setup`:
 *
 * WORDS mode (unchanged): the card auto-marks from the host's retained `/x/calls`
 * (a cell is covered iff its item was called) - reconnect-safe by construction, no
 * per-player state. The player's one action is to slam BINGO when a line lights up.
 *
 * NUMBER mode (75-ball): MANUAL DAUB. Cells only become daubable once their number
 * is in the retained `/x/draws` list; the player taps their own cells (haptic buzz +
 * synthesized tap SFX - the tap is the user gesture, so phone audio unlocks
 * naturally). Each daub publishes `/x/daub/<pid>` with single-clock client deltas
 * (tap time minus the time the number was received as called) for the host's
 * fastest-daub stats. Reconnect safety: draws are retained, so a reconnecting phone
 * re-derives its card and re-taps any cells it wants marked - the host re-verifies
 * every daub against the card seed + drawn list, so a lost daub message costs only
 * a stat, never the card. Claims are verified host-side as before, now against the
 * player's DAUBED set (a cell counts only if the host saw a verified daub for it).
 */
import { injectDootRoom } from "@doot-games/engine/vue";
import type { GamePlugin } from "@doot-games/sdk";
import { Icon } from "@doot-games/ui";
import { computed, onMounted, ref, watch } from "vue";
import GameResults from "../../runtime/GameResults.vue";
import { createBingoAudio } from "./audio";
import {
  type BingoCard,
  type MediaSlot,
  type WinPattern,
  buildCard,
  columnOf,
  completedLines,
  completedPattern,
  cornerIndices,
  freeIndex,
  isCovered,
} from "./logic";

defineProps<{ plugin: GamePlugin }>();
const room = injectDootRoom();
const myId = computed(() => room.me.value.id);

interface Setup {
  packName: string;
  size: number;
  pool: string[];
  mode?: "words" | "numbers";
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

const audio = createBingoAudio();

const setup = ref<Setup | null>(null);
const calls = ref<string[]>([]);
const draws = ref<string[]>([]);
const rolling = ref(false);
const result = ref<Result | null>(null);
const fast = ref<Fast | null>(null);
const claimed = ref(false);
/** Numbers this phone has daubed locally (number mode). The host re-verifies each
 *  against the card seed + drawn list; this local set is only the optimistic view. */
const daubed = ref<Set<string>>(new Set());
/** Client-clock ms when each number was received as called (for honest deltas). */
const drawAt = new Map<string, number>();
const shakeIndex = ref<number | null>(null);
let claimTimer: ReturnType<typeof setTimeout> | null = null;

const isNumbers = computed(() => setup.value?.mode === "numbers");
const patterns = computed<WinPattern[]>(() => setup.value?.winPatterns ?? ["line", "fullhouse"]);

onMounted(() => {
  room.onExtra("setup", (v) => {
    setup.value = (v as Setup | null) ?? null;
    claimed.value = false;
    daubed.value = new Set();
    drawAt.clear();
  });
  room.onExtra("calls", (v) => {
    calls.value = (v as { calls?: string[] } | null)?.calls ?? [];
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

const card = computed<BingoCard | null>(() => {
  const s = setup.value;
  if (!s) return null;
  return buildCard(room.code.value, myId.value, s.pool, s.size);
});
const calledSet = computed(() => new Set(calls.value));
const drawnSet = computed(() => new Set(draws.value));
const fi = computed(() => (card.value ? freeIndex(card.value.size) : null));
const lastCall = computed(() => (calls.value.length ? calls.value[calls.value.length - 1] : null));
const lastDraw = computed(() => (draws.value.length ? draws.value[draws.value.length - 1] : null));

/** Number mode: the covered set for pattern checks = this phone's daubed numbers
 *  (the optimistic mirror; the host re-verifies every daub before counting it). */
const daubedSet = computed<Set<string>>(() => daubed.value);

function covered(i: number): boolean {
  if (!card.value) return false;
  // Number mode: covered iff this phone has daubed the cell's number.
  if (isNumbers.value) {
    if (card.value.free && i === fi.value) return true;
    const item = card.value.cells[i];
    return !!item && daubed.value.has(item);
  }
  // Words mode: the auto-mark derive (unchanged).
  return isCovered(card.value, i, calledSet.value);
}

/** A cell the player may tap: number mode only, its number drawn, not yet daubed. */
function daubable(i: number): boolean {
  if (!isNumbers.value || !card.value) return false;
  if (card.value.free && i === fi.value) return false;
  const item = card.value.cells[i];
  return !!item && drawnSet.value.has(item) && !daubed.value.has(item);
}

function cellLabel(i: number): string {
  const c = card.value;
  if (!c) return "";
  if (c.free && i === fi.value) return "Free space, marked";
  const item = c.cells[i] || "blank";
  if (isNumbers.value) {
    const col = columnOf(item);
    const label = col ? `${col}-${item}` : item;
    if (covered(i)) return `${label}, daubed`;
    return daubable(i) ? `${label}, tap to daub` : label;
  }
  return covered(i) ? `${item}, marked` : item;
}

function daub(i: number) {
  if (!isNumbers.value || !card.value) return;
  const c = card.value;
  if (c.free && i === fi.value) return;
  const item = c.cells[i];
  if (!item) return;
  if (daubed.value.has(item)) return; // already daubed: no-op
  if (!drawnSet.value.has(item)) {
    // Not called yet: shake + soft nope blip.
    shakeIndex.value = i;
    if (typeof window !== "undefined") setTimeout(() => { shakeIndex.value = null }, 450);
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

/** The completed pattern on the DAUBED set (number mode) or the auto-marked
 *  called set (words mode), among the enabled win patterns. */
const winPattern = computed<WinPattern | null>(() => {
  if (!card.value) return null;
  if (isNumbers.value) return completedPattern(card.value, daubedSet.value, patterns.value);
  return completedLines(card.value, calledSet.value).length ? "line" : null;
});
const lineSet = computed(() => {
  if (!card.value || !winPattern.value) return new Set<number>();
  if (winPattern.value === "line") {
    const coveredSet = isNumbers.value ? daubedSet.value : calledSet.value;
    return new Set(completedLines(card.value, coveredSet)[0] ?? []);
  }
  if (winPattern.value === "corners") return new Set(cornerIndices(card.value.size));
  return new Set<number>();
});
const amWinner = computed(() => result.value?.winners.find((w) => w.pid === myId.value) ?? null);

const patternClaimText = computed(() => {
  if (winPattern.value === "fullhouse") return "Full house! Tap Bingo to claim it.";
  if (winPattern.value === "corners") return "Corners complete! Tap Bingo to claim it.";
  return "You have a line. Tap Bingo to claim it.";
});

const status = computed(() => {
  if (claimed.value)
    return amWinner.value ? "Bingo confirmed. Watch the big screen." : "Checking your card...";
  if (winPattern.value) return patternClaimText.value;
  if (isNumbers.value) {
    if (rolling.value) return "A number is rolling...";
    if (lastDraw.value) {
      const col = columnOf(lastDraw.value);
      const label = col ? `${col}-${lastDraw.value}` : lastDraw.value;
      const mine = card.value?.cells.includes(lastDraw.value);
      return mine ? `Just called: ${label} - it's on your card, tap it!` : `Just called: ${label}`;
    }
    return "Waiting for the first number...";
  }
  if (lastCall.value) return `Just called: ${lastCall.value}`;
  return "Waiting for the first call...";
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
</script>

<template>
  <div class="bingo-player">
    <div v-if="!room.ready.value" class="big">Joining...</div>

    <div v-else-if="room.phase.value === 'lobby'" class="big">
      <h2>You're in</h2>
      <p v-if="isNumbers">When the game starts you'll get your 5x5 number card. Tap your cells when the host calls your numbers, then claim BINGO.</p>
      <p v-else>When the game starts you'll get your own card. Cells mark themselves as the host calls; tap Bingo when you complete a line.</p>
    </div>

    <template v-else-if="room.phase.value === 'results' && room.results.value">
      <GameResults :results="room.results.value as any" :me="room.me.value.id" compact />
      <a class="btn btn-ghost btn-block" href="/">Back to start</a>
    </template>

    <div v-else-if="!card" class="big"><h2>Getting your card...</h2></div>

    <template v-else>
      <div class="head">
        <span class="kicker">{{ setup?.packName ?? 'Bingo' }}</span>
        <span v-if="fast" class="fast-tag" role="status">⚡ {{ fast.name }} {{ (fast.deltaMs / 1000).toFixed(2) }}s</span>
        <span v-if="amWinner" class="badge"><Icon name="crown" :size="14" /> Bingo #{{ amWinner.place }}</span>
      </div>

      <!-- Number mode: B-I-N-G-O column header strip over the 5x5 card. -->
      <div v-if="isNumbers && card.size === 5" class="col-strip" aria-hidden="true">
        <span v-for="l in ['B', 'I', 'N', 'G', 'O']" :key="l" class="col-h" :data-col="l">{{ l }}</span>
      </div>

      <p class="callbar" role="status" aria-live="polite">{{ status }}</p>

      <ul class="grid" :style="{ gridTemplateColumns: `repeat(${card.size}, 1fr)` }" aria-label="Your bingo card">
        <li
          v-for="(item, i) in card.cells"
          :key="i"
          class="cell"
          :class="{
            free: card.free && i === fi,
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
          <span class="cell-t">{{ card.free && i === fi ? 'FREE' : item }}</span>
          <span v-if="covered(i)" class="dot" aria-hidden="true" />
        </li>
      </ul>

      <button v-if="winPattern && !claimed" class="btn btn-primary btn-block btn-lg bingo-btn" @click="claim"><Icon name="cheer" :size="20" /> Bingo!</button>
      <p v-else class="hint">{{ claimed && !amWinner ? 'Checking your card...' : amWinner ? 'Nice. You called it first.' : isNumbers ? 'Tap your cells when the host calls your numbers.' : 'Your card fills itself, watch for a full line.' }}</p>
    </template>
  </div>
</template>

<style scoped>
.bingo-player { display: flex; flex-direction: column; gap: 12px; flex: 1; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.kicker { font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: var(--primary); }
.fast-tag { font-size: 11px; font-weight: 800; color: var(--c4, #b8860b); background: color-mix(in srgb, var(--c4, #daa520) 18%, var(--surface)); border: var(--bd) solid var(--c4, #daa520); border-radius: 999px; padding: 3px 9px; }
.badge { display: inline-flex; align-items: center; gap: 5px; font-weight: 800; font-size: 12px; color: var(--primary-ink); background: var(--primary); border-radius: 999px; padding: 4px 10px; }
.col-strip { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
.col-h { text-align: center; font-weight: 900; font-size: 15px; letter-spacing: 0.05em; padding: 4px 0; border-radius: 8px; background: var(--surface-2); border: var(--bd) solid var(--line-soft); }
.col-h[data-col='B'] { color: #d64545; }
.col-h[data-col='I'] { color: #e08a2e; }
.col-h[data-col='N'] { color: #3f9e5a; }
.col-h[data-col='G'] { color: #3d7fd6; }
.col-h[data-col='O'] { color: #8e5ad6; }
.callbar { margin: 0; text-align: center; font-weight: 700; font-size: clamp(14px, 4vw, 17px); color: var(--ink); background: var(--surface-2); border: var(--bd) solid var(--line-soft); border-radius: var(--radius); padding: 10px 12px; line-height: 1.3; }
.grid { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.cell {
  position: relative; aspect-ratio: 1; display: flex; align-items: center; justify-content: center; padding: 4px;
  border-radius: 10px; border: var(--bd) solid var(--line-soft); background: var(--surface-2);
  color: var(--ink); font-weight: 700; overflow: hidden; transition: background 0.18s, border-color 0.18s;
  min-height: 44px;
}
.cell-t { font-size: clamp(12px, 3.4vw, 17px); line-height: 1.1; text-align: center; overflow-wrap: break-word; hyphens: auto; }
.cell.free { background: color-mix(in srgb, var(--c3) 22%, var(--surface-2)); border-color: var(--c3); font-weight: 900; }
.cell.covered { background: var(--primary); color: var(--primary-ink); border-color: var(--line); }
.cell.covered .cell-t { animation: stamp 0.18s ease-out; }
/* Daubable-but-undaubed: pulsing outline invites the tap (corner dot stays the
   non-color marker convention; the pulse is disabled under reduced motion). */
.cell.daubable { border-color: var(--primary); cursor: pointer; animation: daub-pulse 1.2s ease-in-out infinite; }
.cell.shake { animation: shake 0.4s ease-in-out; }
/* Non-color "marked" marker (a corner dot), so coverage is not signalled by color alone. */
.dot { position: absolute; top: 4px; right: 4px; width: 7px; height: 7px; border-radius: 999px; background: var(--primary-ink); opacity: 0.9; }
.cell.free .dot, .cell.win .dot { background: var(--ink); }
.cell.win { background: color-mix(in srgb, var(--c3) 32%, var(--surface-2)); border-color: var(--c3); color: var(--ink); box-shadow: 0 0 0 2px var(--c3) inset; }
.bingo-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; }
.hint { text-align: center; color: var(--ink-soft); font-weight: 600; font-size: 14px; }
.big { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 12px; }
.big h2 { font-size: clamp(24px, 6.5vw, 34px); font-weight: 800; }
.big p { color: var(--ink-soft); max-width: 30ch; line-height: 1.45; }
@keyframes stamp { 0% { transform: scale(1.4) rotate(8deg); } 100% { transform: scale(1) rotate(0deg); } }
@keyframes daub-pulse { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--primary) 55%, transparent); } 50% { box-shadow: 0 0 0 4px color-mix(in srgb, var(--primary) 25%, transparent); } }
@keyframes shake { 0%, 100% { transform: translateX(0); } 25% { transform: translateX(-4px); } 50% { transform: translateX(4px); } 75% { transform: translateX(-3px); } }
@media (prefers-reduced-motion: reduce) {
  .cell.daubable { animation: none; border-style: dashed; }
  .cell.covered .cell-t { animation: none; }
  .cell.shake { animation: none; }
}
</style>