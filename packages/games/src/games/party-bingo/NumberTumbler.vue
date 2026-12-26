<script setup lang="ts">
/**
 * The ball tumbler: the rolling phase of the two-step draw, styled like a bingo
 * machine - a handful of coloured balls rattling and bouncing inside a drum while
 * the host draws. Pure CSS keyframes (cheap, no rAF loop); under
 * `prefers-reduced-motion` the balls sit still in a calm row. The winning ball
 * "drops out" into the reveal position once rolling stops (handled by the parent
 * swapping this for the big BingoBall). Purely presentational.
 */
import { NUMBER_POOL, columnColor } from "./logic";

defineProps<{
  /** Spin while true; hide while false. */
  spinning: boolean;
}>();

const reduced =
  typeof window !== "undefined" &&
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

/** A fixed handful of balls with staggered bounce timings so the drum looks busy
 *  without any per-frame JS. Numbers/colours are decorative - the real called
 *  number is revealed by the parent when rolling ends. */
const balls = Array.from({ length: 7 }, (_, i) => {
  const n = NUMBER_POOL[(i * 13 + 5) % NUMBER_POOL.length] ?? "1";
  return {
    n,
    color: columnColor(n),
    delay: `${(i * 0.13).toFixed(2)}s`,
    dur: `${(0.7 + (i % 3) * 0.12).toFixed(2)}s`,
  };
});
</script>

<template>
  <div v-if="spinning" class="tumbler" :class="{ calm: reduced }" role="status" aria-label="Drawing a number">
    <div class="drum">
      <span
        v-for="(b, i) in balls"
        :key="i"
        class="tb"
        :style="{
          '--shell': b.color,
          '--delay': b.delay,
          '--dur': b.dur,
        }"
      >
        <span class="tb__patch">{{ b.n }}</span>
        <span class="tb__shine" aria-hidden="true" />
      </span>
    </div>
    <div class="t-label">{{ reduced ? "drawing…" : "rattling the drum…" }}</div>
  </div>
</template>

<style scoped>
.tumbler { display: flex; flex-direction: column; align-items: center; gap: 10px; }
.drum {
  position: relative; display: flex; align-items: flex-end; justify-content: center;
  gap: 6px; height: 120px; padding: 0 18px;
  border-radius: 24px; border: 4px solid var(--line);
  background:
    radial-gradient(circle at 50% 120%, color-mix(in srgb, var(--primary) 16%, transparent), transparent 60%),
    var(--surface);
  box-shadow: inset 0 -10px 24px rgb(0 0 0 / 0.12), 0 8px 26px rgb(0 0 0 / 0.16);
  overflow: hidden;
}
/* Each ball: a small coloured sphere that bounces inside the drum. */
.tb {
  --d: 40px;
  position: relative; display: inline-flex; align-items: center; justify-content: center;
  width: var(--d); height: var(--d); border-radius: 50%; margin-bottom: 8px;
  background: radial-gradient(circle at 32% 28%, color-mix(in srgb, var(--shell) 55%, white) 0%, var(--shell) 46%, color-mix(in srgb, var(--shell) 72%, black) 100%);
  box-shadow: inset 0 -3px 6px color-mix(in srgb, var(--shell) 60%, black), 0 4px 8px rgb(0 0 0 / 0.3);
  animation: bounce var(--dur) ease-in-out var(--delay) infinite alternate;
}
.tb__patch {
  display: flex; align-items: center; justify-content: center; width: 62%; height: 62%;
  border-radius: 50%; background: radial-gradient(circle at 40% 34%, #fff 0%, #f2f2f0 70%, #e0e0dc 100%);
  font-weight: 900; font-size: 13px; color: #1c1c1c; font-variant-numeric: tabular-nums;
  box-shadow: inset 0 1px 2px rgb(0 0 0 / 0.18);
}
.tb__shine {
  position: absolute; top: 12%; left: 18%; width: 30%; height: 22%; border-radius: 50%;
  background: linear-gradient(160deg, rgb(255 255 255 / 0.85), rgb(255 255 255 / 0)); pointer-events: none;
}
.t-label { font-weight: 800; text-transform: uppercase; letter-spacing: 0.12em; font-size: 13px; color: var(--ink-soft); }
@keyframes bounce {
  from { transform: translateY(0) rotate(-8deg); }
  to { transform: translateY(-56px) rotate(10deg); }
}
/* Reduced motion: balls rest in a calm row, no bounce. */
.tumbler.calm .tb { animation: none; margin-bottom: 0; }
.tumbler.calm .drum { align-items: center; }
@media (prefers-reduced-motion: reduce) { .tb { animation: none; } }
</style>
