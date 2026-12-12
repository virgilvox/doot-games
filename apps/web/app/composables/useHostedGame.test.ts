import { getPlugin } from '@doot-games/games'
import type { GameComposition } from '@doot-games/sdk'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { configFingerprint, useHostedGame } from './useHostedGame'

// provide() outside a component only warns; the wiring under test doesn't need it.
vi.mock('vue', async (orig) => ({ ...(await orig<typeof import('vue')>()), provide: () => {} }))

const room = {
  phase: ref('lobby'),
  meta: ref(null),
  host: { setPlayerCap: () => {} },
  runtime: { recentPlayers: () => [] },
  answerKeyFor: () => undefined,
  runtimeContentFor: () => undefined,
  audienceVotesFor: () => new Map(),
} as never

const plugin = getPlugin('votebox')!
const base = plugin.defaultConfig as GameComposition
const other: GameComposition = { ...base, title: 'Something else' }

describe('configFingerprint', () => {
  it('is stable for the same config and differs for another', () => {
    expect(configFingerprint(base)).toBe(configFingerprint(JSON.parse(JSON.stringify(base))))
    expect(configFingerprint(base)).not.toBe(configFingerprint(other))
  })
})

describe('useHostedGame resume check', () => {
  it('resumes a reload that rebuilds the same game', () => {
    const first = useHostedGame(room, { roomCode: 'ABCD' })
    first.buildLoadedGame(plugin, base, 'doot')
    const saved = first.fingerprint.value
    const reload = useHostedGame(room, { roomCode: 'ABCD', savedLobby: { fingerprint: saved } })
    expect(reload.buildLoadedGame(plugin, base, 'doot').resumable).toBe(true)
  })

  it('refuses to resume when the reload builds a different game', () => {
    const first = useHostedGame(room, { roomCode: 'ABCD' })
    first.buildLoadedGame(plugin, base, 'doot')
    const reload = useHostedGame(room, {
      roomCode: 'ABCD',
      savedLobby: { fingerprint: first.fingerprint.value },
    })
    expect(reload.buildLoadedGame(plugin, other, 'doot').resumable).toBe(false)
    // Only the first build after a page load is checked (Play again builds new games).
    expect(reload.buildLoadedGame(plugin, other, 'doot').resumable).toBe(true)
  })
})
