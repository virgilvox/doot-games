<script setup lang="ts">
/**
 * The number tumbler: a slot-machine reel that spins through random 1-75 numbers
 * while the host's draw is in its rolling phase. rAF-driven CSS transform cycling
 * (~20 fps); under `prefers-reduced-motion` it degrades to a static "..." pulse.
 * Purely presentational - the host decides when rolling starts/ends.
 */
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { NUMBER_POOL, columnOf } from "./logic";

const props = defineProps<{
  /** Spin while true; hide and go quiet while false. */
  spinning: boolean;
}>();

const reduced =
  typeof window !== "undefined" &&
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

const current = ref("75");
const col = computed(() => columnOf(current.value));
let raf = 0;
let last = 0;

function tick(t: number) {
  // ~20 fps cycle through the pool.
  if (t - last > 50) {
    last = t;
    current.value = NUMBER_POOL[Math.floor(Math.random() * NUMBER_POOL.length)] ?? "75";
  }
  raf = requestAnimationFrame(tick);
}

watch(
  () => props.spinning,
  (on) => {
    cancelAnimationFrame(raf);
    if (on && !reduced) raf = requestAnimationFrame(tick);
  },
  { immediate: true },
);

onBeforeUnmount(() => cancelAnimationFrame(raf));
</script>

<template>
  <div v-if="spinning" class="tumbler" :class="{ calm: reduced }" role="status" aria-label="Drawing a number">
    <div v-if="reduced" class="t-num dim">…</div>
    <template v-else>
      <div class="reel">
        <div class="t-num ghost">{{ columnOf(NUMBER_POOL[(NUMBER_POOL.indexOf(current) + 74) % NUMBER_POOL.length] ?? '1') }}</div>
        <div class="t-main" :data-col="col ?? ''">
          <span class="t-letter">{{ col ?? '?' }}</span>
          <span class="t-digit">{{ current }}</span>
        </div>
        <div class="t-num ghost">{{ columnOf(NUMBER_POOL[(NUMBER_POOL.indexOf(current) + 1) % NUMBER_POOL.length] ?? '1') }}</div>
      </div>
      <div class="t-label">drawing…</div>
    </template>
  </div>
</template>

<style scoped>
.tumbler { display: flex; flex-direction: column; align-items: center; gap: 6px; }
.reel { display: flex; align-items: center; gap: 14px; }
.ghost { opacity: 0.25; font-size: clamp(18px, 3vw, 30px); font-weight: 800; min-width: 1.4em; text-align: center; }
.t-main {
  display: flex; align-items: baseline; gap: 10px; padding: 10px 26px;
  border-radius: var(--radius-lg); border: 3px solid var(--line);
  background: var(--surface); box-shadow: 0 6px 24px color-mix(in srgb, var(--primary) 20%, transparent);
}
.t-letter { font-weight: 900; font-size: clamp(26px, 5vw, 52px); color: var(--ink-soft); }
.t-digit { font-weight: 900; font-size: clamp(40px, 8vw, 88px); line-height: 1; font-variant-numeric: tabular-nums; }
.t-main[data-col='B'] .t-letter { color: #d64545; }
.t-main[data-col='I'] .t-letter { color: #e08a2e; }
.t-main[data-col='N'] .t-letter { color: #3f9e5a; }
.t-main[data-col='G'] .t-letter { color: #3d7fd6; }
.t-main[data-col='O'] .t-letter { color: #8e5ad6; }
.t-label { font-weight: 800; text-transform: uppercase; letter-spacing: 0.12em; font-size: 13px; color: var(--ink-soft); }
.t-num.dim { font-size: clamp(40px, 8vw, 88px); font-weight: 900; color: var(--ink-soft); }
</style>