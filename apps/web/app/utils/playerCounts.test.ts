import { describe, expect, it } from 'vitest'
import { fitsGroup, lobbyCount, playerLabel, rangeError } from './playerCounts'

describe('player counts', () => {
  const game = { minPlayers: 2, maxPlayers: 8 }
  it('labels bounded and open games', () => {
    expect(playerLabel(game)).toBe('2–8 players')
    expect(playerLabel({ minPlayers: 3 })).toBe('3+ players')
    expect(playerLabel({})).toBe('')
  })
  it('requires the entire inclusive range', () => {
    expect(fitsGroup(game, 2, 8)).toBe(true)
    expect(fitsGroup(game, 1, 4)).toBe(false)
    expect(fitsGroup(game, 4, 9)).toBe(false)
    expect(fitsGroup(game, 6, '')).toBe(true)
    expect(fitsGroup(game, '', 9)).toBe(false)
    expect(fitsGroup({ minPlayers: 3 }, 3, 150)).toBe(true)
    expect(fitsGroup(undefined, '', '')).toBe(true)
    expect(fitsGroup(undefined, 2, 3)).toBe(false)
  })
  it('rejects impossible ranges', () => {
    for (const n of [0, -1, 2.5, Number.POSITIVE_INFINITY]) expect(rangeError(n, '')).toBeTruthy()
    expect(rangeError(8, 4)).toBeTruthy()
    expect(rangeError(4, 8)).toBe('')
  })
  it('shows lobby progress without changing start rules', () => {
    expect(lobbyCount(0, game)).toBe('0 players · 2 more needed')
    expect(lobbyCount(1, game)).toBe('1 player · 1 more needed')
    expect(lobbyCount(2, game)).toContain('Minimum met')
    expect(lobbyCount(9, game)).toContain('Max 8')
    expect(lobbyCount(3)).toBe('3 players')
  })
})
