import { describe, expect, it } from 'vitest'
import {
  aggregateMultiplier,
  closenessToHalf,
  liarPoints,
  pityPoints,
  revealMultiplier,
  roundMultiplier,
  speedDecay,
  splitPoints,
  sweepBonus,
  topVoted,
  truthFinderPoints,
  voteSharePoints,
  winnersOf,
} from './scoring'

describe('voteSharePoints', () => {
  it('scales points by share of the vote', () => {
    expect(voteSharePoints(3, 5, 1000)).toBe(600)
    expect(voteSharePoints(5, 5, 1000)).toBe(1000)
    expect(voteSharePoints(0, 5)).toBe(0)
    expect(voteSharePoints(2, 0)).toBe(0) // no votes cast
  })
})

describe('roundMultiplier', () => {
  it('doubles the final round only', () => {
    expect(roundMultiplier(0, 3)).toBe(1)
    expect(roundMultiplier(2, 3)).toBe(2)
    expect(roundMultiplier(0, 1)).toBe(1) // a single-round game is never doubled
  })
})

describe('aggregateMultiplier / revealMultiplier', () => {
  it('counts against the whole game, not the rounds scored so far', () => {
    // Running standings after round 2 of 3: round 2 is NOT the final round.
    expect(aggregateMultiplier(1, { rounds: [0, 1], totalRounds: 3 })).toBe(1)
    expect(aggregateMultiplier(2, { rounds: [0, 1, 2], totalRounds: 3 })).toBe(2)
    // No total given: the rounds are the whole game (the old behavior).
    expect(aggregateMultiplier(1, { rounds: [0, 1] })).toBe(2)
  })
  it('gives a reveal the same multiplier from its place in the game', () => {
    expect(revealMultiplier({ blockRound: { position: 2, count: 3 } })).toBe(2)
    expect(revealMultiplier({ blockRound: { position: 1, count: 3 } })).toBe(1)
    expect(revealMultiplier({})).toBe(1) // preview: place unknown
  })
})

describe('topVoted / winnersOf (tied winners)', () => {
  it('crowns every option level on the top count, nobody at zero votes', () => {
    expect(topVoted([{ id: 'o0', votes: 1 }, { id: 'o1', votes: 1 }, { id: 'o2', votes: 0 }])).toEqual(['o0', 'o1'])
    expect(topVoted([{ id: 'o0', votes: 3 }, { id: 'o1', votes: 1 }])).toEqual(['o0'])
    expect(topVoted([{ id: 'o0', votes: 0 }, { id: 'o1', votes: 0 }])).toEqual([])
    expect(topVoted([])).toEqual([])
  })
  it('reads winners off a reveal, falling back to an older single winnerId', () => {
    expect(winnersOf({ winnerId: 'o0', winnerIds: ['o0', 'o1'] })).toEqual(['o0', 'o1'])
    expect(winnersOf({ winnerId: 'o2' })).toEqual(['o2'])
    expect(winnersOf({ winnerId: null })).toEqual([])
    expect(winnersOf(null)).toEqual([])
  })
})

describe('sweepBonus', () => {
  it('rewards taking every vote in a contested round', () => {
    expect(sweepBonus(4, 4)).toBe(500)
    expect(sweepBonus(3, 4)).toBe(0)
    expect(sweepBonus(1, 1)).toBe(0) // a single voter is not a sweep
  })
})

describe('pityPoints', () => {
  it('floors a contributor who drew no votes', () => {
    expect(pityPoints(0)).toBe(100)
    expect(pityPoints(2)).toBe(0)
  })
})

describe('closenessToHalf / splitPoints (Split the Room)', () => {
  it('peaks at a perfect split and bottoms out at unanimous', () => {
    expect(closenessToHalf(5, 10)).toBe(1) // dead even
    expect(closenessToHalf(0, 10)).toBe(0) // unanimous
    expect(closenessToHalf(10, 10)).toBe(0)
  })
  it("rewards a closer split more (the wiki's 3/7 beats 1/7)", () => {
    expect(closenessToHalf(3, 7)).toBeGreaterThan(closenessToHalf(1, 7))
  })
  it('maps to points', () => {
    expect(splitPoints(5, 10, 1000)).toBe(1000)
    expect(splitPoints(0, 10, 1000)).toBe(0)
  })
})

describe('Fib Finder dual-axis scoring', () => {
  it('rewards finding the truth, nothing for missing it', () => {
    expect(truthFinderPoints(true, 1000)).toBe(1000)
    expect(truthFinderPoints(false, 1000)).toBe(0)
  })
  it('rewards a liar per player fooled', () => {
    expect(liarPoints(0)).toBe(0)
    expect(liarPoints(1, 500)).toBe(500)
    expect(liarPoints(3, 500)).toBe(1500)
  })
})

describe('speedDecay (Kahoot)', () => {
  it("matches Kahoot's documented values on a 30s question", () => {
    expect(speedDecay(2, 30, 1000)).toBe(967)
    expect(speedDecay(10, 30, 1000)).toBe(833)
    expect(speedDecay(20, 30, 1000)).toBe(667)
    expect(speedDecay(30, 30, 1000)).toBe(500) // never below half for a correct answer
  })
  it('gives full points with no timer', () => {
    expect(speedDecay(5, 0, 1000)).toBe(1000)
  })
})
