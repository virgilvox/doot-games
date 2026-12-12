<script setup lang="ts">
/**
 * Multiple-choice options. Works as a player input (clickable, emits `select`)
 * and as a host display (pass `counts` for live tallies, `revealed`+`correct`
 * to mark the answer). Correctness is shown with a check mark as well as color,
 * so it does not rely on color alone.
 */
import { computed, ref } from 'vue'

interface Opt {
  label: string
  sublabel?: string
  image?: string
}
const props = withDefaults(
  defineProps<{
    options: Opt[]
    selected?: number | null
    counts?: number[] | null
    correct?: number | null
    revealed?: boolean
    disabled?: boolean
    /** Show the A/B/C/D letter chip. Off gives a cleaner, picture-led row and the
     *  option picture grows to fill the reclaimed space. */
    showLetters?: boolean
  }>(),
  { selected: null, counts: null, correct: null, revealed: false, disabled: false, showLetters: true },
)
const emit = defineEmits<{ select: [index: number] }>()

const total = computed(() =>
  props.counts ? Math.max(1, props.counts.reduce((a, b) => a + b, 0)) : 0,
)
const letter = (i: number) => String.fromCharCode(65 + i)
const pct = (i: number) => (props.counts ? ((props.counts[i] ?? 0) / total.value) * 100 : 0)
// A picture that will not load (a hotlinked image that died, a CDN that turns this
// browser away) drops out of the row instead of leaving a broken-image glyph where
// the player was meant to recognise someone. The label still says who it is.
const broken = ref(new Set<string>())
function markBroken(src?: string) {
  if (!src || broken.value.has(src)) return
  broken.value = new Set(broken.value).add(src)
}
const pictureOf = (o: Opt) => (o.image && !broken.value.has(o.image) ? o.image : '')
</script>

<template>
  <div class="opt-grid" :class="{ 'no-letters': !showLetters }">
    <button
      v-for="(o, i) in options"
      :key="i"
      type="button"
      class="opt"
      :class="{
        sel: selected === i,
        correct: revealed && correct === i,
        dim: revealed && correct != null && correct !== i,
      }"
      :disabled="disabled"
      :aria-pressed="selected === i"
      @click="emit('select', i)"
    >
      <span v-if="counts" class="fill" :style="{ width: `${pct(i)}%` }" />
      <span v-if="showLetters" class="letter">{{ letter(i) }}</span>
      <img v-if="pictureOf(o)" :src="pictureOf(o)" alt="" class="othumb" @error="markBroken(o.image)" />
      <span class="olabel">
        <span class="otext">{{ o.label || `Option ${letter(i)}` }}</span>
        <span v-if="o.sublabel" class="osub">{{ o.sublabel }}</span>
      </span>
      <span v-if="revealed && correct === i" class="mark" aria-label="correct">✓</span>
      <span v-if="counts" class="ocount mono">{{ counts[i] ?? 0 }}</span>
    </button>
  </div>
</template>

<style scoped>
.opt-grid {
  display: grid;
  gap: 11px;
}
.opt {
  position: relative;
  display: flex;
  align-items: center;
  gap: 13px;
  width: 100%;
  text-align: left;
  background: var(--surface-2);
  border: var(--bd) solid var(--line-soft);
  border-radius: var(--radius);
  padding: 13px;
  box-shadow: var(--shadow-sm);
  color: var(--ink);
  overflow: hidden;
  transition: transform 0.08s, border-color 0.12s, background 0.12s;
}
.opt:not(:disabled):active {
  transform: translate(2px, 2px);
}
.opt .fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: 0;
  background: color-mix(in srgb, var(--primary) 18%, transparent);
  border-right: 2px solid var(--primary);
  transition: width 0.6s cubic-bezier(0.2, 0.8, 0.2, 1);
  z-index: 0;
}
.opt > :not(.fill) {
  position: relative;
  z-index: 1;
}
.letter {
  width: 38px;
  height: 38px;
  flex: none;
  border-radius: 11px;
  background: var(--surface);
  border: var(--bd) solid var(--line-soft);
  display: grid;
  place-items: center;
  font-family: var(--font-display);
  font-weight: 800;
  font-size: 18px;
}
.othumb {
  width: 56px;
  height: 56px;
  flex: none;
  border-radius: 10px;
  object-fit: cover;
  border: var(--bd) solid var(--line-soft);
}
/* With letters off the row is picture-led: give the thumbnail the reclaimed space. */
.opt-grid.no-letters .othumb {
  width: 72px;
  height: 72px;
  border-radius: 12px;
}
.olabel {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-weight: 700;
  font-size: clamp(15px, 2vw, 20px);
  flex: 1;
  min-width: 0;
  /* A long unbroken token (e.g. a no-space quip answer voted on through this
     grid) must wrap instead of forcing horizontal scroll on a narrow phone. */
  overflow-wrap: anywhere;
}
.osub {
  font-size: 12px;
  font-weight: 600;
  color: var(--mute);
  line-height: 1.25;
}
.ocount {
  font-weight: 700;
  font-size: 17px;
  color: var(--ink-soft);
  min-width: 2ch;
  text-align: right;
}
.mark {
  font-weight: 800;
  color: var(--c5-text);
}
.opt.sel {
  background: var(--primary);
  color: var(--primary-ink);
  border-color: var(--line);
}
.opt.sel .letter {
  background: var(--primary-ink);
  color: var(--primary);
}
.opt.correct {
  border-color: var(--c5);
  background: color-mix(in srgb, var(--c5) 16%, var(--surface));
}
.opt.dim {
  opacity: 0.5;
}
</style>
