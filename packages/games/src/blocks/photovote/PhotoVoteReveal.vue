<script setup lang="ts">
/** Phone reveal: which photo won (on your screen, not just the big one), and whether
 *  you voted for it. A tie shows every winner. */
import { computed } from 'vue'
import { winnersOf } from '../scoring'
import type { PhotoVoteContent, PhotoVoteInput, PhotoVoteRevealSummary } from './block'

const props = defineProps<{
  content: PhotoVoteContent
  myInput?: PhotoVoteInput | null
  reveal?: PhotoVoteRevealSummary | null
}>()

// Only crown a winner when one actually drew votes (none at 0 votes); a tie crowns
// every photo in it, as the big screen does.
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
  <div class="pv-reveal big" role="status" aria-live="polite">
    <div v-if="winners.length" class="winner">
      <div class="kicker">{{ winners.length > 1 ? 'Tied for the win' : 'Winning photo' }}</div>
      <div class="wins" :class="{ many: winners.length > 1 }">
        <figure v-for="w in shown" :key="w.id" class="win">
          <div class="thumb"><img :src="w.media" :alt="`Winning photo by ${w.author}`" class="photo" /></div>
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
.pv-reveal {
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
.photo {
  width: 100%;
  border-radius: 12px;
  display: block;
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
