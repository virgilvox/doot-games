<script setup lang="ts">
/**
 * Generic player surface for any block-composed game: waiting/lobby/results
 * states are shared; the open-round input delegates to the current block's
 * PlayerInput. No game writes this.
 */
import type { ControlAction } from '@doot-games/engine'
import { injectDootRoom } from '@doot-games/engine/vue'
import type { GameComposition, GamePlugin, StandardResults } from '@doot-games/sdk'
import { CountdownRing, Icon, MediaFrame, StandingsPeek, teamColor } from '@doot-games/ui'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import GameResults from './GameResults.vue'
import ReportButton from './ReportButton.vue'
import { getBlock, ownMakeText } from './derive'
import { canSubmitInput, inputNeedsRebuild } from './submit'

const props = defineProps<{ plugin: GamePlugin }>()
const room = injectDootRoom()

// A game may ship a custom results view (e.g. a chain game's "unspool"); fall back
// to the generic board otherwise. Mirrors how the shell honors components.Player.
const ResultsView = computed(() => props.plugin.components?.Results ?? GameResults)

// Teams (when the host turned them on): the names to pick from, and this player's
// current pick. Shown in the lobby; the player taps to join a team.
const teams = computed(() => room.meta.value?.teams ?? [])

// Running standings (P3): the host publishes a between-round leaderboard; show it on
// the phone during the lull (locked / reveal) so the player watches their rank.
const standings = computed(() => room.standings.value as StandardResults | undefined)
const showStandings = computed(
  () =>
    // Only during active play (between rounds), never on the final results page
    // where the full leaderboard already shows (the round state lingers on 'reveal'
    // after the game ends, so gate on the phase too).
    room.phase.value === 'active' &&
    (state.value === 'reveal' || state.value === 'locked') &&
    // The same rule the big screen follows: a round its author set to keep the
    // standings hidden (a poll, a rating whose winner comes later) shows none here
    // either, and a slide has none. Phones used to show the LAST round's standings
    // on those, which read as a stale board.
    !block.value?.display &&
    (rounds.value[index.value] as { showStandings?: boolean } | undefined)?.showStandings !== false &&
    (standings.value?.leaderboard?.length ?? 0) > 0,
)

const config = computed<GameComposition | null>(
  () => (room.config.value as unknown as GameComposition) ?? null,
)
const rounds = computed(() => config.value?.rounds ?? [])
const index = computed(() => room.round.value.index)
const state = computed(() => room.round.value.state)
// A reveal view grades itself off the round's published summary, which can land a beat
// after the state flips. Answer-keyed blocks always publish one, so they wait for it;
// any other block with a summary waits a few seconds at most (some publish none).
const revealWaitOver = ref(false)
let revealWaitTimer: ReturnType<typeof setTimeout> | null = null
watch(
  [state, index],
  ([s]) => {
    if (revealWaitTimer) clearTimeout(revealWaitTimer)
    revealWaitTimer = null
    revealWaitOver.value = false
    if (s === 'reveal') revealWaitTimer = setTimeout(() => (revealWaitOver.value = true), 3000)
  },
  { immediate: true },
)
const awaitingReveal = computed(
  () =>
    state.value === 'reveal' &&
    !!block.value?.PlayerReveal &&
    !!block.value.revealSummary &&
    room.roundRevealFor(index.value) === undefined &&
    (!!block.value.answerOf || !revealWaitOver.value),
)
const instance = computed(() => rounds.value[index.value] ?? null)
const block = computed(() =>
  instance.value ? getBlock(props.plugin, instance.value.block) : undefined,
)
// "Round X of N" counts only PLAYABLE rounds (display cards like slide/title are
// scene-setting, not rounds); solo rounds still count. Matches GameHost so the
// phone and the big screen agree.
const isPlayable = (r: { block: string }) => !getBlock(props.plugin, r.block)?.display
const playableTotal = computed(() => rounds.value.filter(isPlayable).length)
const playableNumber = computed(() =>
  Math.max(rounds.value.slice(0, index.value + 1).filter(isPlayable).length, 1),
)
// A solo block owns the whole active player view (it drives its own flow + submit);
// the generic prompt/input/"Lock it in" scaffolding is suppressed for it.
const isSolo = computed(() => !!block.value?.solo)
// A two-phase round's content (the vote options) arrives at runtime via the
// relay; overlay it on the authored content when present. A hidden-role round
// delivers SECRET per-player content to this player's own address, which takes
// precedence over everything else (this is THIS player's view of the round).
const content = computed(
  () =>
    room.perPlayerContentFor(index.value) ??
    room.runtimeContentFor(index.value) ??
    instance.value?.content ??
    null,
)
// A display block (slide/title) mirrors to phones unless the author turned it off
// for this card, in which case phones show a plain "watch the big screen" notice.
const mirrorDisplay = computed(
  () => (content.value as { showOnPhone?: boolean } | null)?.showOnPhone !== false,
)
const prompt = computed(() => (content.value as { prompt?: string } | null)?.prompt ?? '')
// Show the prompt image on the phone too (not only the host screen), so players
// who can't see the big screen still get the question. Hide it if it 404s.
const image = computed(() => (content.value as { image?: string } | null)?.image ?? '')
const failedImage = ref(false)
watch(image, () => {
  failedImage.value = false
})
const showImage = computed(() => !!image.value && !failedImage.value)
// An audio clip prompt plays on the big screen (the shared speaker); the phone
// shows a hint rather than echoing it from every device.
const hasAudio = computed(() => !!((content.value as { audio?: string } | null)?.audio))
const submitted = computed(() => room.inputFor(index.value) !== undefined)
const eligible = computed(() => index.value >= room.joinedAtIndex.value)

// Show the same countdown on the phone the host shows on the big screen WHEN the
// round is timed; an untimed round has no deadline, so nothing shows (the timer
// setting reads the same on both screens). A light local tick drives the ring.
const now = ref(0)
let cdTimer: ReturnType<typeof setInterval> | null = null
onMounted(() => {
  now.value = Date.now()
  cdTimer = setInterval(() => {
    now.value = Date.now()
  }, 500)
})
onUnmounted(() => {
  if (cdTimer) clearInterval(cdTimer)
  if (revealWaitTimer) clearTimeout(revealWaitTimer)
})
const roundTimer = computed(() =>
  block.value?.timerOf && content.value ? block.value.timerOf(content.value) : null,
)
const countdown = computed(() => {
  const dl = room.round.value.deadline
  const t = roundTimer.value
  if (!dl || !t) return null
  return { remaining: Math.max(0, dl - now.value), total: t * 1000 }
})

// On a judge round (vote/split/...), the votable text built from THIS player's own
// make submission, so the judge view can hide their own option and they can't vote
// for themselves. Empty for non-judge rounds. Computed locally from the player's
// own input, so the public gallery never carries author info (stays anonymous).
const myMakeText = computed(() =>
  config.value && block.value?.derive
    ? ownMakeText(props.plugin, config.value, index.value, (i) => room.inputFor(i))
    : '',
)

// ── Co-host / MC drive controls ────────────────────────────────────────────
// When the host has delegated driving to this player, mirror the host's "what's
// next" button on their phone. Tapping publishes an intent; the host applies it.
const roundCount = computed(() => rounds.value.length)
const isLast = computed(() => index.value >= roundCount.value - 1)
const isMakeRound = computed(() => {
  const next = rounds.value[index.value + 1]
  if (!next) return false
  const nextBlock = getBlock(props.plugin, next.block)
  if (!nextBlock?.derive) return false
  return (next.from ?? [index.value]).includes(index.value)
})
const driverAction = computed<{ type: ControlAction; label: string } | null>(() => {
  if (!room.isDriver.value || room.phase.value !== 'active') return null
  // A display round (slide / title card) advances as one step (the host collapses
  // the open/lock/reveal beat), so the driver gets a single button.
  if (block.value?.display) {
    return { type: 'next', label: isLast.value ? 'Final results' : 'Next slide →' }
  }
  // A solo block runs its OWN item-by-item show and drives its own lock/reveal; the
  // driver must not lock/reveal it mid-show (that would cut the show short). They only
  // step the round ON once the block has finished and parked it at 'reveal'.
  if (block.value?.solo) {
    if (state.value !== 'reveal') return null
    return isLast.value ? { type: 'finish', label: 'Final results' } : { type: 'next', label: 'Next round' }
  }
  switch (state.value) {
    case 'ready':
      return { type: 'open', label: isMakeRound.value ? 'Collect answers' : 'Open voting' }
    case 'open':
      return { type: 'lock', label: isMakeRound.value ? 'Lock answers' : 'Lock voting' }
    case 'locked':
      return isMakeRound.value
        ? { type: 'startVote', label: 'Start the vote' }
        : { type: 'reveal', label: 'Reveal' }
    case 'reveal':
      return isLast.value
        ? { type: 'finish', label: 'Final results' }
        : { type: 'next', label: 'Next round' }
    default:
      return null
  }
})

const value = ref<unknown>(null)
// Re-initialize when the round changes AND when the block/content first become
// available, relay messages arrive in separate emits and any order, so content
// can land after the round is already 'open' without changing index/state.
watch(
  () => `${index.value}:${state.value}:${block.value?.kind ?? ''}:${content.value ? 1 : 0}`,
  () => {
    value.value = block.value && content.value ? block.value.emptyInput(content.value) : null
  },
  { immediate: true },
)
// Content can change shape UNDER the player mid-round: a hidden-role round
// delivers secret per-player content to its own address, and it arrives after
// the shared content. Blocks that branch `emptyInput` on that (doodle on mode,
// wavelength on phase) would otherwise be left holding an input of the wrong
// shape, whose isComplete never passes -- another permanently greyed button.
// Keys-only comparison, so a redelivered value never wipes work in progress.
watch([content, block], () => {
  if (inputNeedsRebuild(block.value, content.value, value.value)) {
    value.value = block.value && content.value ? block.value.emptyInput(content.value) : null
  }
})
// Whether "Lock it in" is tappable. Deliberately NOT gated on host presence: an
// input is a publish the relay retains, so the host reads it whenever it next
// looks. Gating it here disagreed with the close-round fallback below (which
// submits with no such check) and greyed the button out for a whole room the one
// time a venue laptop's clock drifted. See runtime/submit.ts.
const canSubmit = computed(() => canSubmitInput(block.value, content.value, value.value))
// The host screen being away is still worth telling the player about, since the
// big screen will not advance until it is back. It just does not stop them
// answering.
const hostAway = computed(() => room.ready.value && !room.hostPresent.value)
function submit() {
  if (!canSubmit.value) return
  room.submit(value.value as never)
}

// ── Capture an un-locked pick when the round closes ─────────────────────────
// Players select, then tap "Lock it in" to submit. If the round closes — the host
// locks it, or the timer runs out — while a player has a complete selection they
// never locked in, submit it for them so their pick still counts. The engine
// accepts this late input (submit isn't gated on round state) and it lands before
// the host's separate reveal step, so it's scored. `value` is reset on every state
// change, so we mirror the latest OPEN-round pick into `pendingPick` while open.
const pendingPick = ref<unknown>(null)
watch([value, state, submitted], () => {
  if (state.value === 'open' && !submitted.value) pendingPick.value = value.value
})
watch(index, () => {
  pendingPick.value = null
})
watch(state, (s, prev) => {
  // Fire once, as the round leaves 'open' for 'locked' (host lock or timer) or a
  // collapsed 'reveal'. Skip solo/display blocks (they own their own submit / take
  // no input) and anyone already in or not eligible.
  if (prev !== 'open' || (s !== 'locked' && s !== 'reveal')) return
  if (isSolo.value || block.value?.display) return
  if (submitted.value || !eligible.value) return
  const pick = pendingPick.value
  const complete =
    !!block.value &&
    !!content.value &&
    (block.value.isComplete ? block.value.isComplete(content.value, pick as never) : pick != null)
  if (complete) room.submit(pick as never)
})

// One PERSISTENT status line for screen readers. The surface below swaps whole
// subtrees per stage (v-if), which a live region cannot announce (the region
// itself is unmounted, not mutated); this line always exists and only its TEXT
// changes, so every stage transition is announced. Visually hidden: the sighted
// player sees the same information in the swapped views.
const stageStatus = computed(() => {
  if (!room.ready.value) return 'Joining the room.'
  if (room.phase.value === 'lobby') return "You're in. Waiting for the host to start."
  if (room.phase.value === 'results') return 'Final results are up.'
  const r = playableTotal.value > 1 ? `Round ${playableNumber.value} of ${playableTotal.value}: ` : ''
  if (state.value === 'ready') return `${r}get ready.`
  if (state.value === 'open') return submitted.value ? `${r}locked in, waiting for everyone else.` : `${r}answers open.`
  if (state.value === 'locked') return `${r}answers are locked.`
  if (state.value === 'reveal') return `${r}results are up.`
  return `${r}in progress.`
})

// The config names this round's block, but this client doesn't have it. That
// almost always means the page was loaded before this game type shipped a new
// round kind (a stale tab on a phone) - so a reload pulls the current code.
// Without this, the player would silently stall on a "getting ready" screen.
const unknownBlock = computed(() => !!instance.value && !block.value)
function reloadPage() {
  if (typeof window !== 'undefined') window.location.reload()
}
</script>

<template>
  <div class="player">
    <!-- The one persistent live region (see stageStatus): announces every stage
         change to screen readers while the visual surface below swaps subtrees. -->
    <p class="sr-status" role="status">{{ stageStatus }}</p>
    <!-- MC controls: the host delegated driving to this player. -->
    <div v-if="driverAction" class="drive-bar">
      <span class="drive-tag"><Icon name="mc" :size="15" /> You're the MC · {{ playableNumber }}/{{ playableTotal }}</span>
      <button class="btn btn-primary drive-go" @click="room.sendControl(driverAction.type)">
        {{ driverAction.label }} →
      </button>
    </div>

    <div v-if="!room.ready.value" class="big">Joining…</div>

    <div v-else-if="room.phase.value === 'lobby'" class="big">
      <h2>You are in!</h2>
      <div v-if="teams.length" class="team-pick">
        <p class="team-pick-label">{{ room.myTeam.value ? 'Your team' : 'Pick your team' }}</p>
        <div class="team-opts" role="group" aria-label="Pick your team">
          <button
            v-for="(t, i) in teams"
            :key="t"
            type="button"
            class="team-opt"
            :class="{ on: room.myTeam.value === t }"
            :aria-pressed="room.myTeam.value === t"
            :style="{ '--team': teamColor(i) }"
            @click="room.setTeam(t)"
          >
            {{ t }}
          </button>
        </div>
      </div>
      <template v-if="room.isDriver.value">
        <p><Icon name="mc" :size="15" /> You're the MC. Kick it off when everyone's in.</p>
        <button class="btn btn-primary btn-block" @click="room.sendControl('start')">Start game →</button>
      </template>
      <p v-else>Waiting for the host to start. Keep this page open.</p>
    </div>

    <template v-else-if="room.phase.value === 'results' && room.results.value">
      <!-- The player's ID, not their name: names are not unique in a room and the
           roster name can be masked by the profanity filter, either of which would
           stop a player from being shown their own row. -->
      <component
        :is="ResultsView"
        :results="room.results.value as any"
        :me="room.me.value.id"
        :teams="teams"
        :order="config?.settings?.resultsOrder ?? []"
        compact
      />
      <a class="btn btn-ghost btn-block" href="/">Back to start</a>
      <ReportButton
        class="results-report"
        :room-code="room.code.value"
        :game-title="room.meta.value?.title"
        :plugin-id="room.meta.value?.pluginId"
      />
    </template>

    <div v-else-if="unknownBlock" class="big">
      <h2>Tap to catch up</h2>
      <p>The host started a round this page hasn't loaded yet. Reload to jump in, your spot is saved.</p>
      <button class="btn btn-primary btn-lg" @click="reloadPage">Reload</button>
    </div>

    <div v-else-if="!instance || !block" class="big">Getting the next round…</div>

    <!-- A solo block (e.g. the item-by-item tier list) owns the whole active player
         view across its own internal phases; it injects the room and submits itself. -->
    <!-- Keyed by round, so one tier round's pending picks never carry into the next.
         Its reveal falls through to the block's PlayerReveal below. -->
    <component
      v-else-if="isSolo && block.PlayerInput && content && !(state === 'reveal' && block.PlayerReveal)"
      :is="block.PlayerInput"
      :key="index"
      :content="content"
      :model-value="value"
      @update:model-value="value = $event"
    />

    <!-- Display block (slide / title card): mirror it to phones unless the author
         turned that off for this slide (then phones just point at the big screen). -->
    <div v-else-if="block.display && content && mirrorDisplay" class="slide-mirror">
      <component :is="block.PlayerInput" :content="content" />
      <p class="slide-foot">Watch the big screen.</p>
    </div>
    <div v-else-if="block.display" class="big">
      <h2>Watch the big screen</h2>
      <p>Nothing to do here right now. Keep this page open.</p>
    </div>

    <div v-else-if="!eligible" class="big">
      <h2>You joined mid-game</h2>
      <p>You can play this round and the ones after it. Watch the big screen!</p>
    </div>

    <div v-else-if="state === 'ready'" class="big">
      <div v-if="playableTotal > 1" class="round-progress">Round {{ playableNumber }} of {{ playableTotal }}</div>
      <h2>{{ prompt || block.name }}</h2>
      <p>Get ready, this round opens in a moment.</p>
    </div>

    <template v-else-if="state === 'open' && !submitted && value != null">
      <div class="kicker-row">
        <div class="kicker">{{ block.name }}<template v-if="playableTotal > 1"> · Round {{ playableNumber }} of {{ playableTotal }}</template></div>
        <CountdownRing v-if="countdown" :remaining="countdown.remaining" :total="countdown.total" class="player-cd" />
      </div>
      <h2 class="prompt">{{ prompt }}</h2>
      <MediaFrame v-if="showImage" :src="image" class="player-img" max-h="38vh" @error="failedImage = true" />
      <p v-if="hasAudio" class="audio-hint"><Icon name="mic" :size="16" /> Listen to the big screen</p>
      <component
        :is="block.PlayerInput"
        :key="index"
        :content="content"
        :my-make-text="block.derive ? myMakeText : undefined"
        :my-option-ids="block.derive ? room.ownOptionsFor(index) : undefined"
        v-model="value"
      />
      <button class="btn btn-primary btn-block btn-lg" :disabled="!canSubmit" @click="submit">
        Lock it in
      </button>
      <p v-if="hostAway" class="host-away" role="status">
        The big screen isn't responding. Your answer is still saved.
      </p>
    </template>

    <div v-else-if="state === 'open' && submitted" class="big">
      <span class="lock-check" aria-hidden="true"></span>
      <h2>Locked in</h2>
      <p>Waiting for everyone else…</p>
    </div>
    <div v-else-if="state === 'locked'" class="big">
      <h2>Time!</h2>
      <p>That's locked in. Watch the big screen for what's next.</p>
    </div>
    <!-- An answer-keyed reveal grades itself off the published summary. That
         summary can land a beat after the state flips (a big room's summary
         offloads), and until it does the view read "Not quite. The answer was ." -->
    <div v-else-if="content && awaitingReveal" class="big" role="status">
      <h2>Revealing…</h2>
      <p>Eyes on the big screen.</p>
    </div>
    <component
      :is="block.PlayerReveal"
      v-else-if="state === 'reveal' && block.PlayerReveal && content"
      :key="index"
      :content="content"
      :my-input="room.inputFor(index)"
      :reveal="room.roundRevealFor(index)"
    />
    <div v-else class="big">
      <h2>Results are up!</h2>
      <p>Check the big screen.</p>
    </div>

    <StandingsPeek
      v-if="showStandings && standings"
      :results="standings"
      :me="room.me.value.id"
      :teams="teams"
      class="player-standings"
    />
  </div>
</template>

<style scoped>
.host-away {
  margin-top: 10px;
  text-align: center;
  font-size: 13px;
  color: var(--ink-soft);
}

/* Prompt kicker + the countdown sit on one row, so a timed round shows its clock
   on the phone without pushing the input down. */
.kicker-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.player-cd {
  flex: none;
  transform: scale(0.72);
  transform-origin: right center;
  margin: -8px 0;
}
.player {
  display: flex;
  flex-direction: column;
  gap: 16px;
  flex: 1;
}
/* The persistent screen-reader status line: present in the layout (so the live
   region is never unmounted) but visually hidden. */
.sr-status {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.round-progress {
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--ink-soft);
}
/* The "your answer is in" confirmation: a drawn check (CSS, no emoji) that pops
   once when the locked state lands; the pop is skipped under reduced motion. */
.lock-check {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--primary) 16%, var(--surface));
  border: 3px solid var(--primary);
  position: relative;
  animation: lock-pop 0.35s cubic-bezier(0.2, 1.4, 0.4, 1);
}
.lock-check::after {
  content: '';
  position: absolute;
  left: 18px;
  top: 12px;
  width: 14px;
  height: 24px;
  border-right: 4px solid var(--primary);
  border-bottom: 4px solid var(--primary);
  transform: rotate(45deg);
}
@keyframes lock-pop {
  from {
    transform: scale(0.4);
    opacity: 0;
  }
  to {
    transform: scale(1);
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .lock-check {
    animation: none;
  }
}
.drive-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border-radius: 12px;
  border: var(--bd) solid var(--primary);
  background: color-mix(in srgb, var(--primary) 10%, var(--surface));
}
.drive-tag {
  font-weight: 800;
  font-size: 13px;
  color: var(--ink-soft);
}
.drive-go {
  flex: none;
}
.big {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 10px;
}
.big h2 {
  font-size: clamp(28px, 8vw, 40px);
  font-weight: 800;
}
.big p {
  color: var(--ink-soft);
  max-width: 30ch;
  line-height: 1.45;
}
.prompt {
  font-size: clamp(22px, 6vw, 32px);
  font-weight: 800;
}
/* The prompt picture on the phone hugs the image (MediaFrame), so a portrait or
   square never shows letterbox bands inside a full-width bordered box. */
.player-img {
  align-self: center;
  max-width: 100%;
}
/* A mirrored slide / title card on the phone: fills the space and centers. */
.slide-mirror {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.slide-foot {
  text-align: center;
  color: var(--mute);
  font-size: 13px;
  font-weight: 600;
}
.player-standings {
  flex: none;
}
.results-report {
  margin-top: 4px;
}
.audio-hint {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  align-self: center;
  font-weight: 700;
  color: var(--ink-soft);
  background: var(--surface-2);
  border: var(--bd) solid var(--line-soft);
  border-radius: 999px;
  padding: 8px 16px;
}
/* Team picker (lobby) */
.team-pick {
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: center;
}
.team-pick-label {
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  font-size: 13px;
  color: var(--ink-soft);
}
.team-opts {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  justify-content: center;
}
.team-opt {
  font: inherit;
  font-weight: 800;
  font-size: 17px;
  color: var(--ink);
  background: var(--surface-2);
  border: 2px solid var(--line-soft);
  border-radius: 999px;
  padding: 10px 22px;
  cursor: pointer;
  transition: transform 0.1s, border-color 0.1s, background 0.1s;
}
.team-opt:hover {
  transform: translateY(-1px);
  border-color: var(--team);
}
.team-opt.on {
  border-color: var(--team);
  background: color-mix(in srgb, var(--team) 20%, var(--surface));
  color: var(--team);
}
</style>
