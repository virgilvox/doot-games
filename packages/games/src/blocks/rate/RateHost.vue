<script setup lang="ts">
/**
 * Big-screen view of a Rate round.
 *
 * While the round is open the room sees only how many ratings are in: a live average
 * on the TV pulls everyone toward the crowd's number and spends the reveal early
 * (an author can turn that back on with `hideUntilReveal: false`). At the reveal a
 * single-category round gets one big score, the way a judge's card reads, with how
 * the room's votes spread across the scale underneath; several categories keep one
 * bar each.
 */
import type { RelayValue, RoundState } from '@doot-games/engine'
import { VoteBars } from '@doot-games/ui'
import { computed } from 'vue'
import { type RateContent, type RateInput, formatScore, scaleMax, scaleMin, stepsForScale } from './block'

const props = defineProps<{
  content: RateContent
  inputs: Map<string, RelayValue>
  state: RoundState
  answer?: unknown
}>()

const steps = computed(() => stepsForScale(props.content.scale))
const min = computed(() => scaleMin(props.content.scale))
const max = computed(() => scaleMax(props.content.scale))

const cats = computed(() =>
  props.content.categories.map((cat) => {
    const values: number[] = []
    for (const input of props.inputs.values()) {
      const v = (input as RateInput | null)?.ratings?.[cat.id]
      if (typeof v === 'number' && Number.isFinite(v)) values.push(v)
    }
    const n = values.length
    const avg = n ? values.reduce((a, b) => a + b, 0) / n : min.value
    return { id: cat.id, label: cat.label, values, n, avg }
  }),
)
// Every phone that has rated anything this round (a phone rates all categories at once).
const ratedCount = computed(() => {
  let n = 0
  for (const input of props.inputs.values()) {
    const r = (input as RateInput | null)?.ratings
    if (r && Object.values(r).some((v) => typeof v === 'number')) n++
  }
  return n
})

const hidden = computed(() => props.content.hideUntilReveal !== false && props.state !== 'reveal')
const solo = computed(() => cats.value.length === 1 ? cats.value[0] : null)

const bars = computed(() =>
  cats.value.map((c) => ({
    label: c.label,
    value: c.avg,
    min: min.value,
    max: max.value,
    // Show the tier/grade label (e.g. "B") rather than the raw average.
    display: c.n ? formatScore(c.avg, props.content.scale) : '-',
    note: c.n ? `${c.n} rating${c.n === 1 ? '' : 's'}` : 'waiting for ratings',
  })),
)

const scoreText = computed(() => (solo.value?.n ? formatScore(solo.value.avg, props.content.scale) : '-'))
const outOf = computed(() =>
  props.content.scale.kind === 'numeric' ? `out of ${props.content.scale.max}` : '',
)
const fillPct = computed(() => {
  const c = solo.value
  if (!c?.n) return 0
  const span = max.value - min.value
  return span > 0 ? Math.min(100, Math.max(0, ((c.avg - min.value) / span) * 100)) : 0
})
// How the room's votes spread across the scale. Only for a short scale: a 0-100
// slider would be a hundred hairline columns.
const spread = computed(() => {
  const c = solo.value
  if (!c?.n || steps.value.length > 12) return null
  const counts = steps.value.map((s) => c.values.filter((v) => v === s.value).length)
  const top = Math.max(1, ...counts)
  return steps.value.map((s, i) => ({
    label: s.label,
    count: counts[i] ?? 0,
    h: Math.round(((counts[i] ?? 0) / top) * 100),
    peak: (counts[i] ?? 0) === top && top > 0,
  }))
})
</script>

<template>
  <!-- Open (score held back): only the count, so the reveal is still a reveal. -->
  <div v-if="hidden" class="rate-wait panel" aria-live="polite">
    <span class="rw-label">{{ cats.map((c) => c.label).join(' · ') }}</span>
    <span class="rw-count"><b>{{ ratedCount }}</b> rating{{ ratedCount === 1 ? '' : 's' }} in</span>
    <span class="rw-note">{{ state === 'open' ? 'The score shows when you reveal.' : 'Ratings are locked. Reveal when ready.' }}</span>
  </div>

  <!-- Reveal, one category: the judge's card. -->
  <div v-else-if="solo" class="rate-card panel" aria-live="polite">
    <span class="rc-label">{{ solo.label }}</span>
    <div class="rc-score">
      <span class="rc-num">{{ scoreText }}</span>
      <span v-if="outOf" class="rc-of">{{ outOf }}</span>
    </div>
    <div class="rc-track" aria-hidden="true"><span class="rc-fill" :style="{ width: `${fillPct}%` }" /></div>
    <span class="rc-n mono">{{ solo.n ? `${solo.n} rating${solo.n === 1 ? '' : 's'}` : 'No ratings this round' }}</span>
    <ol v-if="spread" class="rc-spread" :aria-label="`How the room voted on ${solo.label}`">
      <li v-for="s in spread" :key="s.label" :class="{ peak: s.peak }">
        <span class="sp-n">{{ s.count || '' }}</span>
        <span class="sp-bar"><i :style="{ height: `${s.h}%` }" /></span>
        <span class="sp-l">{{ s.label }}</span>
        <span class="sr-only">{{ s.count }} rated it {{ s.label }}</span>
      </li>
    </ol>
  </div>

  <!-- Several categories (or a live tally the author asked for): one bar each. -->
  <VoteBars v-else :bars="bars" />
</template>

<style scoped>
.rate-wait,
.rate-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: clamp(4px, 1vh, 10px);
  padding: clamp(14px, 2.4vh, 32px) clamp(18px, 2.4vw, 36px);
  border-radius: var(--radius-lg);
}
.rw-label,
.rc-label {
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  font-size: clamp(14px, 1.4vw, 20px);
  color: var(--ink-soft);
}
.rw-count {
  font-family: var(--font-display);
  font-size: clamp(28px, 3.2vw, 48px);
  font-weight: 800;
  color: var(--ink);
}
.rw-count b {
  color: var(--primary-text);
}
.rw-note {
  color: var(--ink-soft);
  font-size: clamp(14px, 1.2vw, 18px);
}
.rc-score {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 12px;
  line-height: 0.9;
}
.rc-num {
  font-family: var(--font-display);
  font-weight: 800;
  /* Sized by the screen's height as well as its width: at the reveal the standings
     take the bottom of the stage, and a width-only size overflowed what was left. */
  font-size: clamp(56px, min(11vw, 12.5vh), 180px);
  color: var(--c2-text);
  animation: rc-pop 0.5s cubic-bezier(0.2, 1.4, 0.4, 1) both;
}
.rc-of {
  font-family: var(--font-mono);
  font-size: clamp(16px, 1.6vw, 24px);
  color: var(--ink-soft);
}
.rc-track {
  width: 100%;
  height: 16px;
  border-radius: 999px;
  background: var(--surface-2);
  border: var(--bd) solid var(--line-soft);
  overflow: hidden;
}
.rc-fill {
  display: block;
  height: 100%;
  background: var(--primary);
  border-radius: inherit;
  transition: width 0.8s ease;
}
.rc-n {
  font-size: clamp(13px, 1.1vw, 16px);
  color: var(--ink-soft);
}
.rc-spread {
  list-style: none;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: clamp(4px, 0.6vw, 10px);
  width: 100%;
  height: clamp(60px, 10.5vh, 170px);
  margin-top: 4px;
}
.rc-spread li {
  flex: 1;
  max-width: 52px;
  height: 100%;
  display: grid;
  grid-template-rows: auto 1fr auto;
  align-items: end;
  justify-items: center;
  gap: 4px;
}
.sp-n {
  font-weight: 800;
  font-size: clamp(12px, 1vw, 16px);
  min-height: 1.2em;
}
.sp-bar {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: flex-end;
}
.sp-bar i {
  display: block;
  width: 100%;
  min-height: 3px;
  border-radius: 6px 6px 2px 2px;
  background: var(--line);
  transition: height 0.6s ease;
}
.peak .sp-bar i {
  background: var(--c2);
}
.sp-l {
  font-family: var(--font-mono);
  font-size: clamp(12px, 1vw, 15px);
  color: var(--ink-soft);
}
.peak .sp-l {
  color: var(--ink);
  font-weight: 700;
}
@keyframes rc-pop {
  from { transform: scale(0.6); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
/* A short screen (a 720p laptop driving the TV) also has the standings under this
   card at the reveal: a flatter spread keeps the whole card on the stage. */
@media (max-height: 820px) {
  .rc-spread { height: 76px; }
  .sp-n { min-height: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .rc-num { animation: none; }
  .rc-fill,
  .sp-bar i { transition: none; }
}
</style>
