<script setup lang="ts">
/**
 * Phone reveal: which drawing won (shown on your screen, not just the big one),
 * and whether you voted for it. A tie shows every winner.
 */
import { DrawThumb } from '@doot-games/ui'
import { computed } from 'vue'
import { winnersOf } from '../scoring'
import type { DrawVoteContent, DrawVoteInput, DrawVoteRevealSummary } from './block'

const props = defineProps<{
  content: DrawVoteContent
  myInput?: DrawVoteInput | null
  reveal?: DrawVoteRevealSummary | null
}>()

// Only crown a winner when one actually drew votes (none at 0 votes), so the phone
// never shows a "winner" the host screen doesn't; a tie crowns every drawing in it.
const SHOWN = 4
const winners = computed(() => {
  const ids = winnersOf(props.reveal)
  return (props.reveal?.tallies ?? []).filter((t) => ids.includes(t.id))
})
const shown = computed(() => winners.value.slice(0, SHOWN))
const moreTied = computed(() => Math.max(0, winners.value.length - SHOWN))
const votedWinner = computed(() => winners.value.some((w) => w.id === props.myInput?.choice))
</script>

<template>
  <div class="dv-reveal big" role="status" aria-live="polite">
    <div v-if="winners.length" class="winner">
      <div class="kicker">{{ winners.length > 1 ? 'Tied for the win' : 'Winning drawing' }}</div>
      <div class="wins" :class="{ many: winners.length > 1 }">
        <figure v-for="w in shown" :key="w.id" class="win">
          <div class="thumb"><DrawThumb :value="w.drawing" :aspect="content.aspect" /></div>
          <figcaption class="wauthor">by {{ w.author }} &middot; {{ w.votes }} vote{{ w.votes === 1 ? '' : 's' }}</figcaption>
        </figure>
      </div>
      <p v-if="moreTied" class="wauthor">and {{ moreTied }} more tied</p>
    </div>
    <p v-if="votedWinner" class="myvote good">You picked {{ winners.length > 1 ? 'a' : 'the' }} winner!</p>
    <p v-else-if="myInput?.choice" class="myvote">Your pick didn't take it this time.</p>
    <p v-else class="myvote muted">Results are up. Check the big screen!</p>
  </div>
</template>

<style scoped>
.dv-reveal {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 14px;
}
.kicker {
  font-size: 12px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--mute);
  font-weight: 800;
}
.winner {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.wins {
  width: 100%;
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 12px;
}
.win {
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  width: 70%;
  max-width: 260px;
}
.wins.many .win {
  width: calc(50% - 6px);
  max-width: 160px;
}
.thumb {
  width: 100%;
}
.wauthor {
  color: var(--c2-text);
  font-weight: 700;
}
.myvote {
  color: var(--ink-soft);
  font-weight: 600;
}
.myvote.good {
  color: var(--ok, var(--c5));
  font-weight: 800;
}
.myvote.muted {
  color: var(--mute);
}
</style>
