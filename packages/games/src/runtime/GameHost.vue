<script setup lang="ts">
/**
 * Generic host surface for any block-composed game: the lobby, the active round
 * (a common frame around the current block's HostDisplay), the control bar, and
 * the results. No game writes this, it delegates per round to the block.
 */
import { type RelayValue, isEligible } from '@doot-games/engine'
import { injectDootRoom } from '@doot-games/engine/vue'
import type { GameComposition, GamePlugin, RoundInstance, ScorePlayer } from '@doot-games/sdk'
import { AudioClip, ControlBar, CountdownRing, DButton, Icon, MediaFrame, RoomTicket, RosterChips, StandingsPeek, type StageSfx, createStageSfx } from '@doot-games/ui'
import type { StandardResults } from '@doot-games/sdk'
import { type Ref, computed, inject, onMounted, onUnmounted, provide, reactive, ref, shallowRef, watch } from 'vue'
import { hostControls, nextResult } from './hostControls'
import GameResults from './GameResults.vue'
import type { FilterTier } from './contentFilter'
import { type ScoreGameContext, getBlock, roundsMissingAnswerKey, scoreGame } from './derive'
import {
  type AutoAdvanceState,
  initialAutoAdvance,
  expectedCount,
  forgetPlayer,
  shouldAutoLock as shouldAutoLockNow,
  tallyRound,
  trackExpected,
} from './autoadvance'
import { scoringSummary } from './scoring-summary'
import { standingsThrough } from './standings'

// `sessionMode`: this game is one leg of a session (a "night of games"), so the
// results page hides its own "play again / pick another" controls — the session
// shell drives "next game" and shows the running session standings instead.
const props = defineProps<{ plugin: GamePlugin; sessionMode?: boolean }>()

// A game may ship a custom results view (e.g. a chain game's "unspool"); fall back
// to the generic board otherwise. Mirrors how the shell honors components.Host.
const ResultsView = computed(() => props.plugin.components?.Results ?? GameResults)
const room = injectDootRoom()

// Optional host round-count picker (provided by HostRoom for pooled flagships).
interface RoundConfig {
  min: number
  max: number
  default: number
  label: string
  value: number
}
const roundConfig = inject<RoundConfig | null>('dootRoundConfig', null)
const roundChoices = computed(() => {
  if (!roundConfig) return []
  const out: number[] = []
  for (let n = roundConfig.min; n <= roundConfig.max; n++) out.push(n)
  return out
})

// Optional soft player cap, set from the lobby. A reconnecting name still gets in.
const playerCap = inject<Ref<number | null>>('dootPlayerCap', ref(null))
// Optional "turn off timers" toggle (provided by HostRoom). Timers are ON by
// default; checking the box nulls every round's timer so nothing auto-locks and
// the host (or the driver) advances each round by hand.
const timersOff = inject<Ref<boolean>>('dootTimersOff', ref(false))
// Auto-advance: close a round the moment every eligible player has answered, so
// there's no dead air waiting on a timer (or, with timers off, no manual lock).
// On by default; the host can turn it off to control the pacing themselves. It
// only locks the round; the host/driver still chooses when to reveal and move on.
const autoAdvance = ref(true)
// Optional content filter (off / moderate / strict), provided by HostRoom. Masks
// flagged words in the derived gallery before publish. Only meaningful for games
// with free-text answers (quip/fill -> a vote gallery), so the picker is gated.
const contentFilter = inject<Ref<FilterTier>>('dootContentFilter', ref('off'))
// True when the host page restored this context's lobby choices (a reload after the
// game left the lobby): the authored settings must not overwrite what the host chose.
const lobbyRestored = inject<boolean>('dootLobbyRestored', false)
const hasFreeTextGallery = computed(() => props.plugin.blocks.some((b) => b.kind === 'quip' || b.kind === 'fill'))
function toggleCap(on: boolean) {
  playerCap.value = on ? 20 : null
}
function setCap(raw: string) {
  const n = Math.floor(Number(raw))
  playerCap.value = Number.isFinite(n) && n > 0 ? n : null
}

// Teams (lobby control). The host turns teams on and picks how many; players then
// self-pick on their phones (or the host taps Auto-balance). Ephemeral: the team
// names ride on meta, each player's team on their own relay address. Blocks never
// change; the results roll per-player scores into a team board.
const DEFAULT_TEAM_NAMES = ['Red', 'Blue', 'Green', 'Gold']
const teams = computed(() => room.meta.value?.teams ?? [])
const teamsOn = computed(() => teams.value.length > 0)
const teamCount = ref(2)
function toggleTeams(on: boolean) {
  if (on) room.host.setTeams(DEFAULT_TEAM_NAMES.slice(0, teamCount.value))
  else room.host.setTeams(null)
}
function setTeamCount(n: number) {
  teamCount.value = n
  if (teamsOn.value) room.host.setTeams(DEFAULT_TEAM_NAMES.slice(0, n))
}
function autoBalance() {
  const names = teams.value
  if (!names.length) return
  // Round-robin across the teams in roster order, so the split is even.
  room.players.value.forEach((p, i) => {
    const team = names[i % names.length]
    if (team !== undefined) room.host.assignTeam(p.id, team)
  })
}

// P4B (lobby control): "let the crowd's votes count" on scored judge rounds. Shown
// only for games that actually have a vote-tallying block, so it doesn't clutter the
// lobby of games where it would do nothing. Ephemeral, on meta (mirrors teams).
// vote/fibvote (single-choice) and split (per-scenario yes/no) all fold the crowd.
// The toggle shows only for games with one of these scored judge blocks.
const CROWD_VOTE_BLOCKS = ['vote', 'fibvote', 'split']
const hasJudgeVote = computed(() => props.plugin.blocks.some((b) => CROWD_VOTE_BLOCKS.includes(b.kind)))
const crowdOn = computed(() => !!room.meta.value?.crowdCounts)
function toggleCrowd(on: boolean) {
  room.host.setCrowdCounts(on)
}

// Host removes a disruptive player (drops them from the roster, board, and scoring).
// Confirm first, since it pulls them from the game.
function kick(pid: string) {
  const who = room.players.value.find((p) => p.id === pid)?.name ?? 'this player'
  if (typeof window !== 'undefined' && !window.confirm(`Remove ${who} from the game?`)) return
  room.host.kickPlayer(pid)
  // A kick is the one case where a shrinking roster is a fact rather than a
  // presence guess, so the round stops expecting them. DEFENSIVE today: the kick
  // control only renders in the lobby (see the roster block below), so there is no
  // open round for this to unblock. It is here so that moving that control into a
  // live round cannot silently reintroduce a round that waits forever on someone
  // who was removed. Dropping them BY ID is also why the expectation is a set: the
  // roster readable here is still the pre-kick one, because the engine refreshes
  // its snapshot on a microtask, so anything recomputing a COUNT would re-record
  // the number it meant to lower.
  autoAdvanceState.value = forgetPlayer(autoAdvanceState.value, pid)
}

// ── Stage SFX (big screen only) ─────────────────────────────────────────────
// Synthesized stage feedback for every composed game: join pop, lock-in click,
// "everyone's in" chime, countdown ticks, reveal sting, results fanfare. The
// context unlocks on a lobby tap or Start (browsers gate audio on a gesture);
// the host can mute from the lobby. Phones never play these.
const sfx = shallowRef<StageSfx | null>(null)
const sfxOn = ref(true)
function armSfx() {
  if (sfxOn.value) sfx.value?.arm()
}
function toggleSfx(on: boolean) {
  sfxOn.value = on
  sfx.value?.setMuted(!on)
  if (on) sfx.value?.arm()
}
// Starting can FAIL: a game too large for one relay frame throws a clear,
// host-facing message before it half-publishes. Uncaught, that message went to the
// console and the host saw a Start button that did nothing at all.
const startError = ref('')
function startGame() {
  armSfx()
  startError.value = ''
  try {
    room.host.start()
  } catch (e) {
    startError.value = e instanceof Error ? e.message : String(e)
  }
}

const now = ref(0)
let ticker: ReturnType<typeof setInterval> | null = null
onMounted(() => {
  sfx.value = createStageSfx()
  now.value = Date.now()
  ticker = setInterval(() => {
    now.value = Date.now()
    maybeAutoLock()
  }, 250)
})
onUnmounted(() => {
  if (ticker) clearInterval(ticker)
  sfx.value?.dispose()
})

const config = computed<GameComposition | null>(
  () => (room.config.value as unknown as GameComposition) ?? null,
)
const rounds = computed(() => config.value?.rounds ?? [])
const index = computed(() => room.round.value.index)
const state = computed(() => room.round.value.state)
// P4B: expose the current round's audience votes to the block's host view (the poll
// reads them to show a capped "crowd" bloc). provide/inject so non-poll host views
// aren't handed a prop they don't declare.
provide(
  'dootAudienceVotes',
  computed(() => room.audienceVotesFor(index.value)),
)
const instance = computed(() => rounds.value[index.value] ?? null)
const block = computed(() =>
  instance.value ? getBlock(props.plugin, instance.value.block) : undefined,
)
// The player-facing "Round X of N" counts only PLAYABLE rounds: display cards
// (slide/title) are scene-setting, not rounds, so they're excluded from both the
// number and the total. Solo rounds (tier) are real and still count. The engine's
// own round pointer still spans every round, so only the displayed string changes.
const isPlayable = (r: { block: string }) => !getBlock(props.plugin, r.block)?.display
const playableTotal = computed(() => rounds.value.filter(isPlayable).length)
// Player-facing "how scoring works" lines, composed from the game's blocks.
const scoringLines = computed(() => scoringSummary(props.plugin, config.value))
// Rounds that will score nothing because their answer key is missing (a deck
// column that never resolved, a hand-edited config). The room would play a full
// quiz and grade every answer wrong. It used to fail completely silently, which
// is how room Z2CP got to the results screen with 14 questions and no winner
// (that one was the API redacting the HOST read for non-owners, since fixed).
const unscorable = computed(() =>
  config.value ? roundsMissingAnswerKey(props.plugin, config.value) : [],
)
const playableNumber = computed(
  () => rounds.value.slice(0, index.value + 1).filter(isPlayable).length,
)
// 0-based index for the ControlBar; clamp so a leading display card reads "Round 1".
const playableIndex = computed(() => Math.max(playableNumber.value, 1) - 1)
// A two-phase round's content is derived at runtime (the vote options built from
// the prior round's submissions); overlay it on the authored content when present.
const content = computed<Record<string, unknown> | null>(
  () =>
    ((room.runtimeContentFor(index.value) ?? instance.value?.content) as Record<
      string,
      unknown
    >) ?? null,
)
const subject = computed(() => content.value?.subject as string | undefined)
const prompt = computed(() => (content.value?.prompt as string | undefined) ?? '')
// Scale the prompt down as it gets longer so a paragraph-length question still
// fits the big-screen stage rather than overflowing the answers and control bar.
const promptStyle = computed<Record<string, string> | undefined>(() => {
  const len = prompt.value.length
  if (len <= 80) return undefined
  if (len <= 160) return { fontSize: 'clamp(24px, 3.2vw, 38px)' }
  if (len <= 280) return { fontSize: 'clamp(22px, 2.5vw, 30px)' }
  return { fontSize: 'clamp(20px, 2vw, 26px)' }
})
const image = computed(() => content.value?.image as string | undefined)
// An audio clip prompt (Name That Tune): the big screen is the shared speaker, so
// the host plays it. Phones get a "listen up" hint instead, to avoid 20 phones
// echoing the same clip.
const audio = computed(() => (content.value?.audio as string | undefined) || '')
// Hide an image that fails to load rather than show a broken glyph on the big
// screen. Tracked per URL so a later round's valid image still renders.
const failedImages = reactive(new Set<string>())
const showImage = computed(() => !!image.value && !failedImages.has(image.value))
// The left column of the split stage carries the prompt/subject/media. When a round
// has none of those (e.g. a block that owns its own display like Wavelength's clue
// phase), the split grid would leave the entire left half of the big screen blank, so
// we give the block's display the full centered stage instead.
const hasPromptColumn = computed(
  () => !!(subject.value || prompt.value || showImage.value || audio.value),
)
// Only expose the answer at reveal, even on the host's own screen, so a block's
// HostDisplay can never surface it early to the room watching the big screen. The
// runtime key covers both static blocks (their authored answer) and derived
// rounds (the runtime author map).
const answer = computed(() =>
  state.value === 'reveal' ? room.answerKeyFor(index.value) : undefined,
)
// The lobby names the game the host actually saved. A saved custom game showed the
// block mixer's own name and pitch ("Custom", "Mix any blocks into one game...")
// above the room, instead of its title.
const lobbyTitle = computed(() => config.value?.title?.trim() || props.plugin.manifest.name)
const lobbyDesc = computed(() =>
  lobbyTitle.value === props.plugin.manifest.name ? props.plugin.manifest.description ?? '' : '',
)

const joinUrl = computed(() => {
  const code = room.code.value
  return typeof window === 'undefined' ? `/play/${code}` : `${window.location.origin}/play/${code}`
})
const roundTimer = computed(() =>
  block.value?.timerOf && content.value ? block.value.timerOf(content.value) : null,
)
// Does this round run a countdown (after any "turn off timers" override, which nulls
// content.timer)? An untimed round has no clock to start fairly, so we open it on
// entry rather than making the host press a button just to let people begin.
const hasTimer = computed(() => typeof roundTimer.value === 'number' && roundTimer.value > 0)
const countdown = computed(() => {
  const dl = room.round.value.deadline
  const timer = roundTimer.value
  if (!dl || !timer) return null
  return { remaining: Math.max(0, dl - now.value), total: timer * 1000 }
})
// A display block (an info slide / title card) has no player input: the room just
// reads it and the host advances with a single button.
const isDisplay = computed(() => !!block.value?.display)
// A solo block owns the whole stage and drives its own multi-step flow; the generic
// ControlBar + auto-lock are suppressed (the block advances the round itself).
const isSolo = computed(() => !!block.value?.solo)
// "Voting" only fits the judge rounds (Vote/Split); a make/standalone round
// collects answers, so label the state by what's actually happening.
const isJudge = computed(() => !!block.value?.derive)
const stateLabel = computed(() => {
  // A slide opens itself so it can advance in one tap, but nobody answers it: it
  // read "Answers open · 0 / 12 locked in" while the room looked at a title card.
  if (isDisplay.value) return 'Slide'
  const labels = {
    ready: 'Get ready',
    open: isJudge.value ? 'Voting open' : 'Answers open',
    locked: isJudge.value ? 'Voting closed' : 'Answers in',
    reveal: 'Results',
  }
  return labels[state.value] ?? state.value
})
const isLast = computed(() => index.value >= rounds.value.length - 1)

// How many answers this round is waiting for. Round-scoped high-water, so a phone
// that goes quiet cannot pull the finish line closer and close the round on its
// owner while they are still reading. See runtime/autoadvance.ts.
const autoAdvanceState = ref<AutoAdvanceState>(initialAutoAdvance)
// Live "locked in" count so the host knows when to advance: eligible players this
// round who have submitted. Shown only while the round is open/locked.
const roundTally = computed(() => {
  const inputs = room.inputsFor(index.value)
  return tallyRound(room.players.value, index.value, (id) => inputs.has(id), isEligible)
})
// The DISPLAYED denominator is the same high-water the auto-lock uses, so the big
// screen never reads "3 / 3" while the round is still waiting on a fourth phone
// that happens to be asleep.
const lockCount = computed(() => ({
  locked: roundTally.value.locked,
  total: expectedCount(autoAdvanceState.value, roundTally.value),
}))
const answering = computed(() => state.value === 'open' || state.value === 'locked')

// Auto-lock the round once every eligible player has answered (host-side; the
// host runtime is the authority even when driving is delegated). Checked on the
// host tick (like the engine's own timer auto-lock) rather than a watcher, so it
// reliably picks up roster/input changes. Fires only while the round is open and
// at least one player is in, so an empty room or a non-submitting late joiner
// can't trip it (the timer or the host still cover those). Never auto-reveals or
// advances: the host keeps the reveal beat.
function maybeAutoLock() {
  // Track the expectation on EVERY tick of every round, solo ones included: the
  // control bar renders this count, so returning early would leave a solo round
  // showing a stale total left over from the round before it. Keying on the round
  // state resets it at each beat, so the high-water only ever spans one open round.
  const tally = roundTally.value
  autoAdvanceState.value = trackExpected(autoAdvanceState.value, `${index.value}:${state.value}`, tally)
  if (isSolo.value) return // a solo block drives its own advancement
  if (state.value !== 'open') return
  if (!autoAdvance.value) return
  const inputs = room.inputsFor(index.value)
  if (!shouldAutoLockNow(autoAdvanceState.value.expected, (id) => inputs.has(id))) return
  if (room.host.can('lock')) room.host.lock()
}

// Build the inputs scoring needs (the effective config + the score context), shared
// by finish() and the between-round standings. Score against the *effective* config:
// a two-phase round is scored on its runtime-derived content (the vote options) and
// runtime answer key (the author map), not the authored placeholder. Teams roll up
// only when teams are ON (a stale pick lingers on the relay after teams are turned off).
function scoreInputs(): { effectiveCfg: GameComposition; ctx: ScoreGameContext } | null {
  const cfg = config.value
  if (!cfg) return null
  const useTeams = (room.meta.value?.teams?.length ?? 0) > 0
  const players: ScorePlayer[] = room.players.value.map((p) => ({
    id: p.id,
    name: p.name,
    joinedAtIndex: p.joinedAtIndex,
    team: useTeams ? p.team : undefined,
  }))
  const effectiveCfg: GameComposition = {
    ...cfg,
    rounds: cfg.rounds.map((inst, i) => ({
      ...inst,
      content: room.runtimeContentFor(i) ?? inst.content,
    })),
  }
  const answerKeys: Record<number, unknown> = {}
  cfg.rounds.forEach((_, i) => {
    const a = room.answerKeyFor(i)
    if (a !== undefined) answerKeys[i] = a
  })
  // P4B: only feed the audience's votes into scoring when the host turned the toggle
  // on; otherwise the blocks score player-only (the default). Gated here at the wiring
  // layer so the block code is uniform.
  const useCrowd = !!room.meta.value?.crowdCounts
  return {
    effectiveCfg,
    ctx: {
      inputsFor: (i) => room.inputsFor(i) as Map<string, unknown>,
      players,
      answerKeys,
      audienceVotesFor: useCrowd ? (i) => room.audienceVotesFor(i) as Map<string, unknown> : undefined,
    },
  }
}

function finish() {
  const s = scoreInputs()
  if (!s) return
  room.host.finish(scoreGame(props.plugin, s.effectiveCfg, s.ctx) as unknown as RelayValue)
}

// Publish the running standings after a round is revealed, so phones + the big
// screen can show a between-round leaderboard. Only for a scored game (a leaderboard
// with entries); an unscored game publishes nothing. Cheap + purely presentational.
// The author can suppress the "standings so far" peek after a given round (e.g. a
// rating round whose winner you reveal later); the final results board still shows
// everything. Default on.
const roundShowStandings = computed(
  () => (rounds.value[index.value] as RoundInstance | undefined)?.showStandings !== false,
)
function pushStandings() {
  if (!roundShowStandings.value) return
  const s = scoreInputs()
  if (!s) return
  const summary = standingsThrough(props.plugin, s.effectiveCfg, index.value, s.ctx)
  if (summary.leaderboard?.length) room.host.publishStandings(summary as unknown as RelayValue)
}
// The vote/answer reveal is a real stop (state stays 'reveal'); a make round's
// transient reveal is coalesced away by the watcher, which is fine since it scores
// nothing. Re-publishing on a no-score round would be harmless anyway.
watch(state, (s) => {
  if (s === 'reveal') {
    pushStandings()
    if (!isDisplay.value) sfx.value?.reveal()
  }
})

// ── Stage SFX triggers ──────────────────────────────────────────────────────
// Join pop in the lobby (a relay roster change, so latency is fine for a pop).
watch(
  () => room.players.value.length,
  (n, o) => {
    if (room.phase.value === 'lobby' && n > (o ?? 0)) sfx.value?.join()
  },
)
// Lock-in click per arriving answer; the "everyone's in" chime when the last
// one lands (only meaningful with 2+ players).
watch(
  () => lockCount.value.locked,
  (n, o) => {
    if (state.value !== 'open' || n <= (o ?? 0)) return
    if (n === lockCount.value.total && lockCount.value.total > 1) sfx.value?.allIn()
    else sfx.value?.lockIn()
  },
)
// Countdown ticks over the last five seconds, and a "time's up" drop at zero.
const cdSeconds = computed(() => (countdown.value ? Math.ceil(countdown.value.remaining / 1000) : null))
watch(cdSeconds, (s, prev) => {
  if (s == null || prev == null || s >= prev) return
  if (s > 0 && s <= 5) sfx.value?.tick()
  else if (s === 0) sfx.value?.timeUp()
})
// Results fanfare, once, when the game lands on the final board.
watch(
  () => room.phase.value,
  (p, prev) => {
    if (p === 'results' && prev === 'active') sfx.value?.fanfare()
  },
)

const standings = computed(() => room.standings.value as StandardResults | undefined)
// The between-round standings share the stage with the round's own reveal (the
// answer, the room's score), so they size to the screen: smaller rows, and fewer of
// them on a short one. Five full-size rows took more than half a 720p screen and the
// reveal's picture collapsed to nothing above them.
const viewH = ref(typeof window === 'undefined' ? 1080 : window.innerHeight)
function onResize() {
  viewH.value = window.innerHeight
}
onMounted(() => window.addEventListener('resize', onResize))
onUnmounted(() => window.removeEventListener('resize', onResize))
// A full room on a TV showed twelve names and half a screen of nothing; a tall
// screen holds a few more rows of them before the "+N more" chip, and a 720p
// laptop fewer, so its Start button stays on the screen.
const rosterMax = computed(() => (viewH.value >= 1000 ? 20 : viewH.value >= 820 ? 12 : 6))
const peekFit = computed(() =>
  viewH.value >= 1000 ? { max: 5, scale: 0.85 } : viewH.value >= 820 ? { max: 4, scale: 0.75 } : { max: 2, scale: 0.7 },
)
// Show the running standings on the big screen during the reveal beat of a scored
// round (not on a display/slide round, and only once there's something to show).
const showStandings = computed(
  () =>
    state.value === 'reveal' &&
    !isDisplay.value &&
    roundShowStandings.value &&
    (standings.value?.leaderboard?.length ?? 0) > 0,
)

// Results actions, provided by HostRoom (the shell that owns the game config):
// "Play again" keeps this crowd and wipes the scores (nextGame); "New room" mints a
// fresh code for a new group. Fall back to a plain reload if no host shell provided
// them (e.g. a custom mount), preserving the old behavior.
const hostPlayAgain = inject<() => void>('dootPlayAgain', () => {
  if (typeof window !== 'undefined') window.location.reload()
})
const hostNewRoom = inject<(() => void) | null>('dootNewRoom', null)
function playAgain() {
  hostPlayAgain()
}

// A "make" round is one a LATER round derives from (e.g. the quip/fill round
// before a vote/split). Its reveal step shows nothing meaningful, which reads as
// "reveal did nothing"; so on a make round we collapse lock -> reveal -> next into
// one "Start the vote" action and use clearer labels.
const isMakeRound = computed(() => {
  const next = rounds.value[index.value + 1] as RoundInstance | undefined
  if (!next) return false
  const nextBlock = getBlock(props.plugin, next.block)
  if (!nextBlock?.derive) return false
  const from = next.from ?? [index.value]
  return from.includes(index.value)
})
function startVote() {
  room.host.reveal()
  room.host.next()
}

// Auto-open a round on entry when there's no reason to hold on "Get ready":
//  - display blocks (slides/title cards): the room just reads them, advanced by one button;
//  - untimed rounds: with no countdown to start fairly, making the host press "Open
//    voting" is a pointless extra tap, so people can just start answering.
// A timed round still opens deliberately, so its clock starts when the host chooses.
// Transitions update local state synchronously, so display blocks can still chain
// through the unused open/lock/reveal beat to the next round.
watch(
  [index, state, isDisplay, hasTimer],
  () => {
    if (state.value !== 'ready' || !room.host.can('open')) return
    if (isDisplay.value || !hasTimer.value) room.host.openVoting()
  },
  { immediate: true },
)
function advanceDisplay() {
  if (room.host.can('open')) room.host.openVoting()
  if (room.host.can('lock')) room.host.lock()
  if (room.host.can('reveal')) room.host.reveal()
  if (isLast.value) {
    finish()
    return
  }
  if (room.host.can('next')) room.host.next()
}

// ── Co-host / MC delegation ────────────────────────────────────────────────
// The host can hand the advance controls to a joined player. Default on: the
// first player to join drives from their phone (handy when hosting off a TV
// where the big screen has no easy input); the host can switch back to "Just me".
const firstToJoin = ref(false)
const driverPid = computed(() => room.driverPid.value)
const driverName = computed(() => room.players.value.find((p) => p.id === driverPid.value)?.name ?? '')
function pickDriver(pid: string) {
  room.host.setDriver(pid || null)
}
watch([firstToJoin, () => room.players.value.length], () => {
  if (firstToJoin.value && !room.driverPid.value && room.players.value[0]) {
    room.host.setDriver(room.players.value[0].id)
  }
})

// ── Authored settings → seed the lobby ─────────────────────────────────────
// The game's `config.settings` are the author's play defaults. Seed every lobby
// control from them ONCE when the config first arrives, so the host opens to the
// authored setup; the host can still change anything (these controls remain). The
// injected refs (cap/timers/filter) are shared with HostRoom, so setting them here
// drives its reload/republish exactly as a manual toggle would.
let settingsSeeded = false
watch(
  config,
  (c) => {
    if (settingsSeeded || !c) return
    settingsSeeded = true
    const s = c.settings
    if (!s) return
    if (s.autoAdvance !== undefined) autoAdvance.value = s.autoAdvance
    if (s.sfx !== undefined) {
      sfxOn.value = s.sfx
      sfx.value?.setMuted(!s.sfx)
    }
    if (s.firstToJoinDrives !== undefined) firstToJoin.value = s.firstToJoinDrives
    if (s.playerCap != null) playerCap.value = s.playerCap
    // Timers + filter shape the config the engine resumes; on a reload the host's own
    // restored choice wins (seeding here flipped "timers back on" to untimed).
    if (s.timers === false && !lobbyRestored) timersOff.value = true
    if (s.contentFilter && !lobbyRestored) contentFilter.value = s.contentFilter
    if (s.teams && s.teams > 0) teamCount.value = s.teams
  },
  { immediate: true },
)
// Teams/crowd live on relay meta, so seed them through host actions once connected
// (a publish before connect would be dropped). Runs once.
let metaSeeded = false
watch(
  [() => room.connected.value, config],
  () => {
    if (metaSeeded || !room.connected.value || room.phase.value !== 'lobby') return
    const s = config.value?.settings
    if (!s) return
    metaSeeded = true
    if (s.teams && s.teams > 0 && !teamsOn.value) room.host.setTeams(DEFAULT_TEAM_NAMES.slice(0, s.teams))
    if (s.crowdVotes && !crowdOn.value) room.host.setCrowdCounts(true)
  },
  { immediate: true },
)

const publishControl = inject(hostControls, null)
const activeAction = computed(() => {
  if (room.phase.value !== 'active') return
  const phase = state.value
  if (isSolo.value && phase !== 'reveal') return
  if (isDisplay.value) return { label: isLast.value ? 'Final results' : 'Next →', apply: advanceDisplay }
  if (room.host.can('open')) return { label: isMakeRound.value ? 'Collect answers' : 'Open voting', apply: () => room.host.openVoting() }
  if (room.host.can('lock')) return { label: isMakeRound.value ? 'Lock answers' : 'Lock voting', apply: () => room.host.lock() }
  if (room.host.can('reveal')) return isMakeRound.value
    ? { label: 'Start the vote →', apply: startVote }
    : { label: 'Reveal', apply: () => room.host.reveal() }
  if (phase === 'reveal') return isLast.value
    ? { label: 'Final results', apply: finish }
    : { label: 'Next round', apply: () => room.host.next() }
})

const lobbyRequirement = computed(() => {
  if (!publishControl || room.phase.value !== 'lobby') return
  const { minPlayers, maxPlayers } = props.plugin.manifest
  const count = room.players.value.length
  const limit = Math.min(maxPlayers ?? Number.POSITIVE_INFINITY, playerCap.value ?? Number.POSITIVE_INFINITY)
  if (count > limit) return `This game supports up to ${limit} players. Choose another game or start a new room.`
  if (minPlayers && count < minPlayers) return `Waiting for ${minPlayers - count} more to join.`
})

if (publishControl) {
  const pageResults = shallowRef<() => void>()
  provide(nextResult, pageResults)
  const action = computed(() => {
    if (!room.connected.value || lobbyRequirement.value) return
    if (room.phase.value === 'lobby' && config.value) return { label: 'Start game', apply: startGame }
    if (room.phase.value === 'results' && room.results.value) {
      return pageResults.value
        ? { label: 'Next result', apply: pageResults.value }
        : { label: 'Play again', apply: playAgain }
    }
    return activeAction.value
  })
  // Read progress on each display poll without invalidating the current action.
  function progress() {
    const n = room.players.value.length
    if (room.phase.value === 'lobby') return `${n} ${n === 1 ? 'player' : 'players'} in the lobby`
    if (room.phase.value === 'results') return 'Final results'
    if (isDisplay.value) return 'Slide'
    const detail = answering.value && lockCount.value.total
      ? `${lockCount.value.locked} of ${lockCount.value.total} locked in`
      : stateLabel.value
    return `Round ${playableIndex.value + 1} of ${playableTotal.value} · ${detail}`
  }
  // Consecutive slides can have the same label. Invalidate the previous callback
  // on every round transition, including automatic transitions.
  watch([action, index, state, room.code, lobbyRequirement], () => {
    publishControl({ progress, room: room.code.value, requirement: lobbyRequirement.value, ...action.value })
  }, { immediate: true })
}

// Apply a delegated player's drive intent through the SAME handlers the host
// buttons use, so "Final results" still scores and a make round still skips its
// empty reveal. Watch the command nonce so each intent fires exactly once, and
// re-check `can()` so a stale or out-of-order intent is a safe no-op.
watch(
  () => room.command.value?.nonce,
  (nonce) => {
    const cmd = room.command.value
    if (!cmd || nonce == null) return
    const a = cmd.action
    // A display round advances as one step regardless of the underlying state.
    if (isDisplay.value && a === 'next') return advanceDisplay()
    // A solo block owns its own lock/reveal (it runs an internal item-by-item show held
    // 'open' the whole time, so can('lock') stays true); a delegated driver must not cut
    // it short. start/next/finish still flow for the normal round handoff.
    if (isSolo.value && (a === 'lock' || a === 'reveal')) return
    if (a === 'start' && room.host.can('start')) startGame()
    else if (a === 'open' && room.host.can('open')) room.host.openVoting()
    else if (a === 'lock' && room.host.can('lock')) room.host.lock()
    else if (a === 'startVote' && room.host.can('reveal') && isMakeRound.value) startVote()
    else if (a === 'reveal' && room.host.can('reveal')) room.host.reveal()
    else if (a === 'next' && room.host.can('next')) room.host.next()
    else if (a === 'finish' && state.value === 'reveal' && isLast.value) finish()
  },
)
</script>

<style scoped>
/* Cap the results to the viewport, exactly like the active `.stage` above. The
   board is a CAROUSEL: it exists so the host pages through sections instead of
   scrolling a TV nobody can scroll. Without a bound here the slide's own
   `max-height: 100%` had nothing to resolve against, so an ordinary six-player
   leaderboard grew the page, pushed the paging arrows and the stat strip past the
   fold, and put "Play again" out of reach. Bounded, a long section scrolls INSIDE
   its own panel and the frame around it stays put. `min-height: 0` is the other
   half: a flex item defaults to `auto` and would still refuse to shrink.

   The offset is the shell above this: Stage's padding (18 top + 26 bottom) plus its
   bar, measured at 108px for a single-row bar, with a few pixels of headroom so a
   slightly taller bar still fits. Over-estimating costs a sliver of board height;
   under-estimating puts the host's controls back below the fold, which is the whole
   bug. `.stage` above uses the same shape for the active round. */
.results-wrap {
  flex: 1;
  min-height: 0;
  max-height: calc(100dvh - 116px);
  display: flex;
  flex-direction: column;
}
/* The board itself takes the space left above the host's controls. The generic
   carousel manages its own height inside this (it pages rather than scrolls); a
   game's CUSTOM results view (a chain game's unspooled threads) was written when the
   whole page scrolled, so it scrolls HERE instead - which keeps its content reachable
   and, unlike page-scrolling, leaves "Play again" where the host can see it. */
.results-view {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.results-next {
  flex: none;
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  justify-content: center;
  margin-top: 18px;
}
.results-hint {
  flex-basis: 100%;
  text-align: center;
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--mute);
}
</style>

<template>
  <!-- LOBBY -->
  <div v-if="room.phase.value === 'lobby'" class="lobby" @pointerdown="armSfx">
    <section class="panel ticket-card">
      <RoomTicket :readonly="!!publishControl" :code="room.code.value" :url="joinUrl" :qr-size="viewH >= 1000 ? 232 : 168" />
    </section>
    <section class="panel roster-card">
      <div class="lobby-head">
        <h2 class="lobby-title">{{ lobbyTitle }}</h2>
        <p v-if="lobbyDesc" class="lobby-desc">{{ lobbyDesc }}</p>
        <p v-if="unscorable.length" class="lobby-warn" role="alert">
          <Icon name="flag" :size="16" />
          <span>
            <b>{{ unscorable.length }} scored round{{ unscorable.length === 1 ? '' : 's' }} {{ unscorable.length === 1 ? 'has' : 'have' }} no answer key.</b>
            Everyone will be marked wrong and the final board will read 0. This
            usually means a round pulls its answer from a deck that didn't load
            (deleted, or made private by its owner). Fix the round or its deck in
            the editor, then host again.
          </span>
        </p>
        <details v-if="scoringLines.length && !publishControl" class="lobby-scoring">
          <summary>How scoring works</summary>
          <ul>
            <li v-for="(line, i) in scoringLines" :key="i">{{ line }}</li>
          </ul>
        </details>
      </div>
      <div class="roster-head">
        <div class="kicker">In the room</div>
        <span class="count mono">
          {{ room.players.value.length }} joined<template v-if="room.audienceCount.value > 0"> · {{ room.audienceCount.value }} watching</template>
        </span>
      </div>
      <RosterChips :players="room.players.value" :teams="teams" :max="rosterMax" :kickable="!publishControl" @kick="kick" />
      <div v-if="roundConfig && !publishControl" class="round-pick">
        <span class="kicker">{{ roundConfig.label }}</span>
        <div class="round-opts" role="group" :aria-label="roundConfig.label">
          <button
            v-for="n in roundChoices"
            :key="n"
            type="button"
            class="round-opt"
            :class="{ on: roundConfig.value === n }"
            :aria-pressed="roundConfig.value === n"
            @click="roundConfig.value = n"
          >
            {{ n }}
          </button>
        </div>
      </div>
      <details v-if="!publishControl" class="lobby-advanced">
        <summary class="lobby-advanced-sum">Adjust for tonight</summary>
      <div class="cap-pick">
        <label class="cap-row">
          <input
            type="checkbox"
            :checked="playerCap != null"
            @change="toggleCap(($event.target as HTMLInputElement).checked)"
          />
          <span class="kicker">Limit how many can join</span>
        </label>
        <input
          v-if="playerCap != null"
          type="number"
          min="1"
          inputmode="numeric"
          class="cap-input"
          :value="playerCap ?? 20"
          aria-label="Maximum players"
          @input="setCap(($event.target as HTMLInputElement).value)"
        />
      </div>
      <div class="cap-pick">
        <label class="cap-row">
          <input
            type="checkbox"
            :checked="teamsOn"
            @change="toggleTeams(($event.target as HTMLInputElement).checked)"
          />
          <span class="kicker">Play in teams</span>
        </label>
        <template v-if="teamsOn">
          <div class="round-opts" role="group" aria-label="Number of teams">
            <button
              v-for="n in [2, 3, 4]"
              :key="n"
              type="button"
              class="round-opt"
              :class="{ on: teams.length === n }"
              :aria-pressed="teams.length === n"
              @click="setTeamCount(n)"
            >
              {{ n }}
            </button>
          </div>
          <button type="button" class="btn btn-ghost btn-block" @click="autoBalance">
            Auto-balance players
          </button>
          <p class="note">Players pick a team on their phones, or tap Auto-balance to split them evenly.</p>
        </template>
      </div>
      <label v-if="hasJudgeVote" class="cap-row timers-row">
        <input
          type="checkbox"
          class="crowd-toggle"
          :checked="crowdOn"
          @change="toggleCrowd(($event.target as HTMLInputElement).checked)"
        />
        <span class="kicker">Let the crowd's votes count</span>
      </label>
      <p v-if="hasJudgeVote && crowdOn" class="note">
        Spectators can vote too. The crowd counts as a capped bloc that can nudge a round, never decide it, and never joins the leaderboard.
      </p>
      <label class="cap-row timers-row">
        <input
          type="checkbox"
          :checked="timersOff"
          @change="timersOff = ($event.target as HTMLInputElement).checked"
        />
        <span class="kicker">Turn off round timers</span>
      </label>
      <label class="cap-row timers-row">
        <input
          type="checkbox"
          :checked="autoAdvance"
          @change="autoAdvance = ($event.target as HTMLInputElement).checked"
        />
        <span class="kicker">Advance as soon as everyone has answered</span>
      </label>
      <label class="cap-row timers-row">
        <input
          type="checkbox"
          :checked="sfxOn"
          @change="toggleSfx(($event.target as HTMLInputElement).checked)"
        />
        <span class="kicker">Sound effects on this screen</span>
      </label>
      <div v-if="hasFreeTextGallery" class="cohost-pick">
        <span class="kicker">Filter answers on the big screen</span>
        <select
          class="cohost-select"
          aria-label="Content filter"
          :value="contentFilter"
          @change="contentFilter = ($event.target as HTMLSelectElement).value as FilterTier"
        >
          <option value="off">Off (anything goes)</option>
          <option value="moderate">Moderate (mask strong language)</option>
          <option value="strict">Strict (family-friendly)</option>
        </select>
      </div>
      </details>
      <div v-if="!publishControl" class="cohost-pick">
        <span class="kicker">Who drives the game</span>
        <select
          class="cohost-select"
          aria-label="Who drives the game"
          :value="driverPid ?? ''"
          @change="pickDriver(($event.target as HTMLSelectElement).value)"
        >
          <option value="">Just me (host)</option>
          <option v-for="p in room.players.value" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
        <label class="cohost-first">
          <input
            type="checkbox"
            :checked="firstToJoin"
            @change="firstToJoin = ($event.target as HTMLInputElement).checked"
          />
          <span>Let the first to join drive</span>
        </label>
      </div>
      <div v-if="!publishControl" class="lobby-actions">
        <DButton variant="primary" size="lg" :disabled="!config" @click="startGame">
          Start game
        </DButton>
      </div>
      <p v-if="lobbyRequirement" role="status">{{ lobbyRequirement }}</p>
      <p v-if="startError" class="lobby-warn" role="alert">
        <Icon name="flag" :size="16" />
        <span><b>The game could not start.</b> {{ startError }}</span>
      </p>
      <p class="note">
        Players who join after you start can only play rounds from when they joined.
      </p>
    </section>
  </div>

  <!-- RESULTS -->
  <div v-else-if="room.phase.value === 'results' && room.results.value" class="results-wrap">
    <component
      :is="ResultsView"
      class="results-view"
      :results="room.results.value as any"
      :teams="teams"
      :order="config?.settings?.resultsOrder ?? []"
    />
    <!-- What next (host controls). Plain links/reload so the engine package stays
         router-free; "Play again" reloads to spin up a fresh room of this game. -->
    <div v-if="!sessionMode && !publishControl" class="results-next">
      <button type="button" class="btn btn-primary btn-lg" @click="playAgain">Play again</button>
      <button v-if="hostNewRoom" type="button" class="btn btn-ghost btn-lg" @click="hostNewRoom">New room</button>
      <a class="btn btn-ghost btn-lg" href="/explore">Pick another game</a>
      <a class="btn btn-ghost btn-lg" href="/">Home</a>
      <p v-if="hostNewRoom" class="results-hint">
        <b>Play again</b> keeps this crowd and resets scores. <b>New room</b> starts a fresh group.
      </p>
    </div>
  </div>

  <!-- ACTIVE -->
  <div v-else-if="instance && block" class="stage">
    <!-- Round content scrolls inside this region if it's taller than the stage, so
         the control bar below stays a normal-flow sibling that is never overlapped
         and never pushed off-screen (no sticky overlay, no magic offset). -->
    <div class="stage-content">
    <!-- A solo block owns the whole stage AND its controls (item-by-item tier list). -->
    <div v-if="isSolo" class="stage-full">
      <component :is="block.HostDisplay" :key="index" :content="content" :inputs="room.inputsFor(index)" :state="state" :answer="answer" />
    </div>
    <!-- A display block (slide / title card) owns the whole stage. -->
    <div v-else-if="isDisplay" class="stage-full">
      <component :is="block.HostDisplay" :key="index" :content="content" :state="state" />
    </div>
    <!-- No prompt/media for this round: let the block's display own the full stage,
         centered, instead of stranding it in the right half of a split grid. -->
    <div v-else-if="!hasPromptColumn" class="stage-full stage-blockfull">
      <component
        :is="block.HostDisplay"
        :key="index"
        :content="content"
        :inputs="room.inputsFor(index)"
        :state="state"
        :answer="answer"
      />
    </div>
    <div v-else class="stage-grid">
      <div class="left">
        <span v-if="subject" class="subject">{{ subject }}</span>
        <h1 class="prompt" :style="promptStyle">{{ prompt }}</h1>
        <MediaFrame
          v-if="showImage"
          :src="image!"
          fill
          max-h="min(58vh, 600px)"
          class="stage-image"
          @error="failedImages.add(image!)"
        />
        <AudioClip v-if="audio" :key="audio" :src="audio" class="stage-audio" :label="prompt || 'Listen'" />
      </div>
      <div class="right">
        <component
          :is="block.HostDisplay"
          :key="index"
          :content="content"
          :inputs="room.inputsFor(index)"
          :state="state"
          :answer="answer"
        />
      </div>
    </div>

    <div v-if="driverName && !publishControl" class="driving-note">
      <span class="dn-label"><Icon name="mc" :size="16" /> {{ driverName }} is driving from their phone</span>
      <button type="button" class="take-back" @click="room.host.setDriver(null)">Take back</button>
    </div>
    </div>

    <!-- The running standings sit OUTSIDE the scrolling round-content region, as a
         normal-flow sibling above the control bar, so the live score stays on screen
         during the reveal beat (the round grid scrolls within .stage-content if it is
         too tall) instead of being pushed past the scroll fold and clipped. -->
    <StandingsPeek
      v-if="showStandings && standings"
      :results="standings"
      :teams="teams"
      :max="peekFit.max"
      :scale="peekFit.scale"
      max-height="min(40vh, 420px)"
      class="host-standings"
    />

    <!-- A solo block drives its own item flow during 'open' (its ControlBar is hidden),
         then locks+reveals when done so the standard Next round / Final results button
         appears and end-of-game scoring runs over every round as usual. -->
    <ControlBar
      v-if="!isSolo || state === 'reveal'"
      class="stage-controlbar"
      :round-index="playableIndex"
      :round-count="playableTotal"
      :state-label="stateLabel"
      :locked-in="lockCount.locked"
      :total="answering && !isDisplay ? lockCount.total : 0"
    >
      <CountdownRing v-if="countdown" :remaining="countdown.remaining" :total="countdown.total" />
      <DButton v-if="!publishControl && activeAction" :variant="state === 'open' && !isDisplay ? undefined : 'primary'"
        :size="state === 'open' || (state === 'locked' && !isMakeRound) ? undefined : 'lg'"
        @click="activeAction.apply()">
        {{ activeAction.label }}
      </DButton>
    </ControlBar>
  </div>

  <div v-else class="stage"><p>This game has no rounds yet.</p></div>
</template>

<style scoped>
.lobby {
  flex: 1;
  display: grid;
  grid-template-columns: 1.1fr 0.9fr;
  gap: 18px;
  /* The two cards share one height, the taller card's (not the whole screen's): the
     join card centres its code beside a full room's roster instead of stopping
     halfway down it. */
  align-content: start;
  align-items: stretch;
}
.lobby-head {
  margin-bottom: 14px;
}
.lobby-title {
  font-size: clamp(20px, 3vw, 28px);
  font-weight: 900;
  line-height: 1.1;
}
.lobby-desc {
  margin-top: 4px;
  color: var(--ink-soft);
  font-size: 14px;
  line-height: 1.45;
}
.lobby-warn {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  margin: 12px 0 0;
  padding: 11px 13px;
  border: var(--bd) solid var(--c3, var(--line));
  border-radius: var(--radius-sm, 8px);
  background: color-mix(in srgb, var(--c3, var(--ink)) 12%, var(--surface));
  color: var(--ink);
  font-size: 13px;
  line-height: 1.45;
  text-align: left;
}
.lobby-scoring {
  margin-top: 10px;
  font-size: 14px;
}
.lobby-scoring > summary {
  cursor: pointer;
  color: var(--mute);
  font-weight: 700;
  font-size: 12px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  list-style: none;
}
.lobby-scoring > summary::-webkit-details-marker {
  display: none;
}
.lobby-scoring > summary::before {
  content: '▸ ';
}
.lobby-scoring[open] > summary::before {
  content: '▾ ';
}
.lobby-scoring ul {
  margin: 8px 0 0;
  padding-left: 18px;
  color: var(--ink-soft);
  line-height: 1.5;
}
.lobby-scoring li {
  margin: 2px 0;
}
.ticket-card {
  padding: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
}
/* A TV: the code is what the back of the room reads, so it gets the size. */
@media (min-height: 1000px) and (min-width: 1500px) {
  .ticket-card {
    --ticket-code: clamp(56px, 8.4vw, 168px);
  }
}
.roster-card {
  padding: 22px;
}
.roster-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}
.count {
  color: var(--c5-text);
  font-weight: 700;
}
.round-pick {
  margin-top: 16px;
}
.round-opts {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 6px;
}
.round-opt {
  min-width: 44px;
  padding: 9px 14px;
  border-radius: 10px;
  border: var(--bd) solid var(--line-soft);
  background: var(--surface);
  color: var(--ink);
  font-family: var(--font-display);
  font-weight: 800;
  font-size: 17px;
  cursor: pointer;
  transition: transform 0.08s, background 0.12s;
}
.round-opt:hover {
  border-color: var(--line);
}
.round-opt.on {
  background: var(--primary);
  color: var(--primary-ink);
  border-color: var(--line);
}
.cap-pick {
  margin-top: 16px;
}
.cap-row {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  cursor: pointer;
}
.timers-row {
  margin-top: 16px;
}
/* Big, easy-to-hit checkboxes + labels so the lobby works from across the room
   on a TV. */
.cap-row input[type='checkbox'],
.cohost-first input[type='checkbox'] {
  width: 26px;
  height: 26px;
  flex: none;
  accent-color: var(--primary);
  cursor: pointer;
}
.cap-row .kicker,
.cohost-pick > .kicker,
.round-pick > .kicker {
  font-size: 15px;
}
.cap-input {
  display: block;
  margin-top: 8px;
  width: 110px;
  padding: 9px 12px;
  border-radius: 10px;
  border: var(--bd) solid var(--line-soft);
  background: var(--surface);
  color: var(--ink);
  font: inherit;
  font-weight: 700;
}
.cohost-pick {
  margin-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cohost-select {
  width: 100%;
  max-width: 320px;
  padding: 13px 14px;
  border-radius: 12px;
  border: var(--bd) solid var(--line-soft);
  background: var(--surface);
  color: var(--ink);
  font: inherit;
  font-size: 17px;
  font-weight: 700;
}
.cohost-first {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  cursor: pointer;
  font-size: 17px;
  font-weight: 600;
  color: var(--ink);
}
.dn-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.host-standings {
  flex: none;
  align-self: center;
  width: min(720px, 100%);
  margin-top: 12px;
}
/* The control bar is a normal-flow sibling below the scrollable content region,
   so it is always on-screen at the bottom of the stage and never overlaps the
   round content (which scrolls within .stage-content if it is too tall). */
.stage-controlbar {
  flex: none;
}
.stage-audio {
  margin-top: 14px;
  max-width: 560px;
}
.driving-note {
  margin-top: 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 9px 14px;
  border-radius: 999px;
  border: var(--bd) solid var(--line-soft);
  background: var(--surface-2);
  font-weight: 700;
  font-size: 14px;
  color: var(--ink-soft);
}
.take-back {
  background: none;
  border: none;
  color: var(--primary);
  font: inherit;
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
  text-decoration: underline;
}
.lobby-actions {
  margin-top: 18px;
}
/* The authored defaults live here, collapsed, so the lobby stays focused on the
   join code, roster, who-drives, and Start. The host opens it only to tweak. */
.lobby-advanced {
  margin-top: 18px;
  border: var(--bd) solid var(--line-soft);
  border-radius: 12px;
  padding: 4px 14px;
  background: var(--surface);
}
.lobby-advanced[open] {
  padding-bottom: 14px;
}
.lobby-advanced-sum {
  cursor: pointer;
  padding: 10px 0;
  font-weight: 800;
  font-size: 14px;
  color: var(--ink-soft);
  list-style: none;
}
.lobby-advanced-sum::-webkit-details-marker {
  display: none;
}
.lobby-advanced-sum::before {
  content: '▸ ';
  color: var(--primary);
}
.lobby-advanced[open] .lobby-advanced-sum::before {
  content: '▾ ';
}
.note {
  margin-top: 12px;
  font-size: 13px;
  color: var(--ink-soft);
}
.stage {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  /* Cap the active stage to the viewport (minus the host bar + page padding) so its
     content region has a definite height to scroll within — without this the shell
     (min-height:100vh) would grow to fit tall content and carry the bar below the
     fold. Active-only: the lobby (.lobby) and results (.results-wrap) keep their own
     roots and page-scroll as before. The offset is a deliberate ceiling for the host
     big screen (a single-row bar); since the bar is normal-flow (not an overlay), an
     under-estimate degrades to a small scroll, never to covering content. */
  max-height: calc(100dvh - 112px);
}
/* The scrollable round-content region. flex:1 + min-height:0 means it takes the
   space left after the control bar and, because its overflow is not visible, its
   flexbox automatic minimum is 0 — so when content is taller than the stage it
   SCROLLS here instead of growing the page. The control bar (a normal-flow sibling
   below) is therefore never overlapped and never pushed off-screen, with no magic
   offset: the flex chain measures the real header height itself. The small inset
   keeps option-card shadows from being shaved at the scroll-box edge. */
.stage-content {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 2px;
}
.stage-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 22px;
  align-items: stretch;
}
/* A display block (slide / title card) takes the whole stage, not the split grid. */
.stage-full {
  flex: 1;
  min-height: 0;
  display: flex;
  padding: 8px 0;
}
/* A block that owns the full stage but renders compact content (no prompt column,
   e.g. Wavelength's clue phase): center it so it sits in the middle of the big
   screen instead of stranded in a corner. Full-bleed blocks (slides) are unaffected. */
.stage-blockfull {
  align-items: center;
  justify-content: center;
  text-align: center;
}
/* Each column fills the stage height and centers its content. The prompt font
   scales down by length (see promptStyle) so even a paragraph-length question
   fits without overflow, so we DON'T clip here: an `overflow` on either axis
   would also clip the answer cards' glow/shadow. "safe center" keeps the top of
   tall content reachable rather than centering it out of view. */
.left,
.right {
  display: flex;
  flex-direction: column;
  justify-content: safe center;
  min-height: 0;
}
.subject {
  align-self: flex-start;
  background: var(--c3);
  color: var(--primary-ink);
  border: var(--bd) solid var(--line);
  border-radius: 999px;
  padding: 5px 15px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  font-size: 14px;
}
.prompt {
  font-size: clamp(28px, 4.4vw, 52px);
  font-weight: 800;
  margin: 14px 0;
}
/* The question image is the main visual on a guess/trivia round. MediaFrame in
   fill mode grows it to fill the space left under the prompt (so it never sits
   small with empty stage around it) while still hugging the picture — no crop,
   no letterbox gap. `flex:1` gives the frame the bounded height fill needs. */
.stage-image {
  flex: 1;
  min-height: 0;
  margin-top: 6px;
}
@media (max-width: 900px) {
  .lobby,
  .stage-grid {
    grid-template-columns: 1fr;
  }
}
</style>
