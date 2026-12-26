<script setup lang="ts">
/**
 * A single bingo ball: the classic sphere look - a coloured shell (the column's
 * hue) with the number on a white circular patch, plus a soft 3D highlight/shadow
 * so it reads as a ball, not a flat disc. Pure CSS (radial gradients + inset
 * shadows), no assets, reduced-motion safe (the shine is static, no animation).
 *
 * Used everywhere a called number appears: the host stage reveal, the big-screen
 * display, the phone's current-call hero, and as small chips on the called board.
 * The `size` prop scales the whole ball; `chip` is a compact variant for boards.
 */
import { computed } from 'vue'
import { columnColor, columnNumber } from './logic'

const props = defineProps<{
  /** The number '1'..'90' to render on the ball. */
  number: string
  /** Visual size: 'sm' (board chip), 'md' (phone hero), 'lg' (host stage). */
  size?: 'sm' | 'md' | 'lg'
  /** Compact chip variant (smaller patch, tighter shadow) for called boards. */
  chip?: boolean
}>()

const shell = computed(() => columnColor(props.number))
const col = computed(() => columnNumber(props.number))
</script>

<template>
  <span
    class="ball"
    :class="[`ball--${size ?? 'md'}`, { 'ball--chip': chip }]"
    :style="{ '--shell': shell }"
    role="img"
    :aria-label="`Bingo ball ${number}${col ? `, column ${col}` : ''}`"
  >
    <span class="ball__patch">
      <span class="ball__num">{{ number }}</span>
    </span>
    <span class="ball__shine" aria-hidden="true" />
  </span>
</template>

<style scoped>
.ball {
  --d: 64px;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--d);
  height: var(--d);
  border-radius: 50%;
  /* The shell: a radial gradient lit from the top-left so it reads as a sphere. */
  background:
    radial-gradient(circle at 32% 28%, color-mix(in srgb, var(--shell) 55%, white) 0%, var(--shell) 46%, color-mix(in srgb, var(--shell) 72%, black) 100%);
  box-shadow:
    inset 0 calc(var(--d) * -0.06) calc(var(--d) * 0.12) color-mix(in srgb, var(--shell) 60%, black),
    inset 0 calc(var(--d) * 0.05) calc(var(--d) * 0.1) color-mix(in srgb, white 40%, transparent),
    0 calc(var(--d) * 0.08) calc(var(--d) * 0.16) rgb(0 0 0 / 0.28);
  flex: none;
}
.ball--sm { --d: 34px; }
.ball--md { --d: 64px; }
.ball--lg { --d: 120px; }
.ball--chip { --d: 30px; box-shadow:
    inset 0 -1px 3px color-mix(in srgb, var(--shell) 60%, black),
    0 1px 3px rgb(0 0 0 / 0.25); }

/* The white circular patch the number sits on. */
.ball__patch {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 62%;
  height: 62%;
  border-radius: 50%;
  background: radial-gradient(circle at 40% 34%, #ffffff 0%, #f4f4f2 70%, #e2e2de 100%);
  box-shadow: inset 0 1px 2px rgb(0 0 0 / 0.18);
}
.ball--chip .ball__patch { width: 68%; height: 68%; }

.ball__num {
  font-weight: 900;
  line-height: 1;
  color: #1c1c1c;
  font-variant-numeric: tabular-nums;
  font-size: calc(var(--d) * 0.34);
  letter-spacing: -0.02em;
}
.ball--chip .ball__num { font-size: calc(var(--d) * 0.42); }

/* A soft specular highlight, top-left, to sell the 3D sphere. */
.ball__shine {
  position: absolute;
  top: 12%;
  left: 18%;
  width: 30%;
  height: 22%;
  border-radius: 50%;
  background: linear-gradient(160deg, rgb(255 255 255 / 0.85), rgb(255 255 255 / 0));
  filter: blur(0.5px);
  pointer-events: none;
}
</style>