import type { LoadedGame, RelayValue, RoomMeta } from '@doot-games/engine'
import type { DootRoom } from '@doot-games/engine/vue'
import {
  type FilterTier,
  buildAssignContent,
  buildDeriveContent,
  buildRevealSummary,
  buildTimerFor,
  gameAnswerKeys,
  gameRounds,
  getBlock,
  maskDerivedPublish,
  redactGameConfig,
  resolveComposition,
} from '@doot-games/games'
import type { GameComposition, GamePlugin, ScorePlayer } from '@doot-games/sdk'
import { provide, ref, watch } from 'vue'
import type { HostLobby } from './useHostSession'

/**
 * The host-side wiring every hosted game needs, shared by the single-game host
 * (HostRoom) and the session host (SessionHostRoom) so the two can't drift.
 *
 * They had drifted: the session host built its own LoadedGame and skipped the lobby
 * plumbing, so in a session the content filter, "turn off timers" and the player cap
 * were controls that did nothing, and no leg was ever resumable on a host reload.
 *
 * Provides the lobby refs GameHost injects (`dootTimersOff`, `dootContentFilter`,
 * `dootPlayerCap`, `dootLobbyRestored`) and returns `buildLoadedGame`, which turns a
 * plugin + its base composition into exactly what the engine loads.
 */
export function useHostedGame(room: DootRoom, opts: { roomCode: string; savedLobby?: HostLobby }) {
  const { roomCode, savedLobby } = opts

  // "Turn off timers": every round's timer is nulled, nothing auto-locks, and the
  // host (or the delegated driver) advances each round by hand.
  const timersOff = ref(false)
  // Content filter (off / moderate / strict): masks flagged words in derived gallery
  // text before it is published, so the room never sees them on the big screen.
  const contentFilter = ref<FilterTier>('off')
  // Optional soft player cap; changing it republishes meta so the join screen can
  // turn a new player away once the room is full.
  const playerCap = ref<number | null>(null)
  // The fingerprint of the last config built, persisted by the caller with the lobby
  // choices. Only the FIRST build after a page load is checked against the saved one.
  const fingerprint = ref('')
  let checkResume = !!savedLobby?.fingerprint

  // Restore the host's lobby choices from a prior load of THIS context BEFORE the first
  // load, so a reload rebuilds the identical config and the engine can resume.
  if (savedLobby) {
    if (typeof savedLobby.timersOff === 'boolean') timersOff.value = savedLobby.timersOff
    if (savedLobby.contentFilter) contentFilter.value = savedLobby.contentFilter as FilterTier
  }

  provide('dootTimersOff', timersOff)
  provide('dootContentFilter', contentFilter)
  provide('dootPlayerCap', playerCap)
  // Tells GameHost not to re-seed timers/filter from the game's authored settings: the
  // host already chose (the restore above), and re-seeding flipped a host who turned
  // timers back on to untimed on reload, rebuilding a different config to resume.
  provide('dootLobbyRestored', !!savedLobby)

  watch(playerCap, (cap) => {
    if (room.phase.value === 'lobby') room.host.setPlayerCap(cap)
  })

  // The roster, read lazily at derive/reveal time. Read the runtime's authoritative
  // roster rather than the reactive snapshot: derive/reveal run synchronously inside
  // host actions, and the computed can lag, dropping author names from a reveal.
  const getPlayers = (): ScorePlayer[] =>
    room.runtime.recentPlayers().map((p) => ({ id: p.id, name: p.name, joinedAtIndex: p.joinedAtIndex, team: p.team }))

  function applyTimers(config: GameComposition): GameComposition {
    if (!timersOff.value) return config
    return {
      ...config,
      rounds: config.rounds.map((r) => ({
        ...r,
        content: { ...(r.content as Record<string, unknown>), timer: null },
      })),
    }
  }

  /** Everything the engine needs for one game, from its unresolved composition. */
  function buildLoadedGame(plugin: GamePlugin, base: GameComposition, themeId: string): LoadedGame {
    // Expand any deck-backed rounds (draw/bindings/pool) into plain rounds for play.
    const config = resolveComposition(plugin, applyTimers(base), roomCode)
    // Safe to RESUME on a host reload only when every answer key is static (derivable
    // from the config). Runtime-derived / hidden-role / share-fed rounds compute their
    // key in host memory and never put it on the relay, so a reload can't rebuild them;
    // those keep the clean lobby reset.
    const staticKeys = config.rounds.every((inst) => {
      const b = getBlock(plugin, inst.block)
      return !b?.derive && !b?.assignContent && !(inst as { fromShares?: unknown }).fromShares
    })
    // A reload must rebuild the SAME game to resume it: the engine only checks that the
    // round index is in range, so a different config would grade the phones' answers to
    // the old questions against the new game's keys.
    const fp = configFingerprint(config)
    const sameGame = !checkResume || savedLobby?.fingerprint === fp
    checkResume = false
    fingerprint.value = fp
    const resumable = staticKeys && sameGame
    const baseDerive = buildDeriveContent(plugin, config, roomCode, getPlayers, (i) => room.answerKeyFor(i))
    const meta: RoomMeta = {
      pluginId: plugin.manifest.id,
      pluginVersion: plugin.manifest.version,
      title: config.title || plugin.manifest.name,
      themeId,
    }
    return {
      meta,
      config: config as unknown as RelayValue,
      publishConfig: redactGameConfig(plugin, config) as unknown as RelayValue,
      rounds: gameRounds(plugin, config),
      resumable,
      // Dynamic deadlines: a derived judge round scales its window to its gallery.
      timerFor: buildTimerFor(plugin, config) as never,
      answerKeys: gameAnswerKeys(plugin, config) as unknown as Record<number, RelayValue>,
      // Two-phase: derive a round's content from earlier inputs at runtime, run through
      // the content filter (read at derive time, so the lobby choice is current).
      deriveContent: ((index: number, inputsFor: (i: number) => Map<string, unknown>) => {
        const out = baseDerive(index, inputsFor)
        return out ? { ...out, publish: maskDerivedPublish(out.publish, contentFilter.value) } : out
      }) as never,
      assignContent: buildAssignContent(plugin, config, roomCode, getPlayers, (i) => room.answerKeyFor(i)) as never,
      revealSummary: buildRevealSummary(
        plugin,
        config,
        getPlayers,
        (i) => room.runtimeContentFor(i),
        (i) => room.answerKeyFor(i),
        // P4B: fold the crowd into the published reveal tally only when the toggle is
        // on, so the big screen + phones match the scored result.
        (i) => (room.meta.value?.crowdCounts ? (room.audienceVotesFor(i) as Map<string, unknown>) : new Map()),
      ) as never,
    }
  }

  return { timersOff, contentFilter, playerCap, fingerprint, getPlayers, buildLoadedGame }
}

/** A short, stable fingerprint of a resolved config (FNV-1a over its JSON). */
export function configFingerprint(config: unknown): string {
  const text = JSON.stringify(config) ?? ''
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return `${(h >>> 0).toString(36)}.${text.length.toString(36)}`
}
