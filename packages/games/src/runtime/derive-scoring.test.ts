/**
 * How scoreGame combines boards in different units (a wager bankroll, most-likely
 * nominations) with real points, and what a team rolls up. Regression locks for the
 * scoring audit: bankrolls summed per team (headcount won), a mixed game dropping the
 * wager points the phones announced, two own-scale boards added together, and a
 * Most Likely To game crowning a team for being nominated.
 */
import type { GameComposition, GamePlugin, ResultsFragment, ScorePlayer } from '@doot-games/sdk'
import { describe, expect, it } from 'vitest'
import { guessBlock } from '../blocks/guess/block'
import { mostLikelyBlock } from '../blocks/mostlikely/block'
import { splitBlock } from '../blocks/split/block'
import { wagerBlock } from '../blocks/wager/block'
import { blockRoundOf, buildRevealSummary, mergeLeaderboards, scoreGame, teamBasis } from './derive'

const pluginOf = (blocks: GamePlugin['blocks']) =>
  ({
    manifest: { id: 't', name: 'T', version: '0', author: 'x', capabilities: [] },
    blocks,
    defaultConfig: { title: 'T', rounds: [] },
  }) as unknown as GamePlugin

const wagerQ = { ...wagerBlock.defaultContent(), correct: 0 }
const guessQ = { ...guessBlock.defaultContent(), correct: 0 }
const scores = (board?: Array<{ id?: string; score: number }>) =>
  Object.fromEntries((board ?? []).map((e) => [e.id, e.score]))

describe('wager in teams: roll up what was won, not the bankroll', () => {
  it('a solo player who won beats a team of three who never bet', () => {
    const config: GameComposition = {
      title: 'T',
      rounds: [
        { block: 'wager', content: wagerQ },
        { block: 'wager', content: wagerQ },
      ],
    }
    const players: ScorePlayer[] = [
      { id: 'a', name: 'Ann', joinedAtIndex: 0, team: 'Red' },
      { id: 'b', name: 'Bo', joinedAtIndex: 0, team: 'Blue' },
      { id: 'c', name: 'Cy', joinedAtIndex: 0, team: 'Blue' },
      { id: 'd', name: 'Di', joinedAtIndex: 0, team: 'Blue' },
    ]
    const inputs = new Map([['a', { bet: 500, choice: 0 }]])
    const res = scoreGame(pluginOf([wagerBlock]), config, {
      inputsFor: () => inputs,
      players,
      answerKeys: { 0: { correct: 0 }, 1: { correct: 0 } },
    })
    // Blue used to total 3000 (three idle 1000 bankrolls) to Red's 2000.
    expect(res.teamLeaderboard).toEqual([
      { team: 'Red', score: 1000, members: 1 },
      { team: 'Blue', score: 0, members: 3 },
    ])
    expect(res.headline).toBe('Red wins')
    // The per-player board still reads in bankroll.
    expect(scores(res.leaderboard)).toEqual({ a: 2000, b: 1000, c: 1000, d: 1000 })
  })
})

describe('wager mixed with scored rounds adds its net', () => {
  it('counts the +500 / -500 the phones showed', () => {
    const config: GameComposition = {
      title: 'T',
      rounds: [
        { block: 'guess', content: guessQ },
        { block: 'wager', content: wagerQ },
      ],
    }
    const players: ScorePlayer[] = [
      { id: 'a', name: 'Ann', joinedAtIndex: 0 },
      { id: 'b', name: 'Bo', joinedAtIndex: 0 },
    ]
    const inputs: Record<number, Map<string, unknown>> = {
      0: new Map([['a', { choice: 1 }], ['b', { choice: 0 }]]),
      1: new Map([['a', { bet: 500, choice: 0 }], ['b', { bet: 500, choice: 1 }]]),
    }
    const res = scoreGame(pluginOf([guessBlock, wagerBlock]), config, {
      inputsFor: (i) => inputs[i] ?? new Map(),
      players,
      answerKeys: { 0: { correct: 0 }, 1: { correct: 0 } },
    })
    // Bo: 1 guess point - 500 on bets. Ann: 0 + 500. The wager used to vanish.
    expect(scores(res.leaderboard)).toEqual({ a: 500, b: -499 })
    expect(res.leaderboard?.find((e) => e.id === 'a')?.detail).toBe('0 / 1 · +500 on bets')
  })
})

describe('two own-scale boards are never added together', () => {
  it('most-likely nominations do not join a wager bankroll', () => {
    const config: GameComposition = {
      title: 'T',
      rounds: [
        { block: 'mostlikely', content: mostLikelyBlock.defaultContent() },
        { block: 'wager', content: wagerQ },
      ],
    }
    const players: ScorePlayer[] = [
      { id: 'a', name: 'Ann', joinedAtIndex: 0 },
      { id: 'b', name: 'Bo', joinedAtIndex: 0 },
    ]
    const inputs: Record<number, Map<string, unknown>> = {
      0: new Map([['a', { choice: 'b', name: 'Bo' }], ['b', { choice: 'b', name: 'Bo' }]]),
      1: new Map(),
    }
    const res = scoreGame(pluginOf([mostLikelyBlock, wagerBlock]), config, {
      inputsFor: (i) => inputs[i] ?? new Map(),
      players,
      answerKeys: { 1: { correct: 0 } },
    })
    // Bo used to read 1002 (two nods + a 1000 bankroll).
    expect(scores(res.leaderboard)).toEqual({ a: 1000, b: 1000 })
  })

  it('merges the points readings when two convertible boards meet', () => {
    const a: ResultsFragment = {
      leaderboard: [{ id: 'x', name: 'X', score: 1500 }],
      leaderboardOwnScale: true,
      pointsLeaderboard: [{ id: 'x', name: 'X', score: 500 }],
    }
    const b: ResultsFragment = {
      leaderboard: [{ id: 'x', name: 'X', score: 700 }],
      leaderboardOwnScale: true,
      pointsLeaderboard: [{ id: 'x', name: 'X', score: -300 }],
    }
    expect(mergeLeaderboards([a, b])).toEqual([{ id: 'x', name: 'X', score: 200 }])
  })
})

describe('Most Likely To in teams', () => {
  it('crowns no team for being nominated', () => {
    const config: GameComposition = {
      title: 'T',
      rounds: [{ block: 'mostlikely', content: mostLikelyBlock.defaultContent() }],
    }
    const players: ScorePlayer[] = [
      { id: 'a', name: 'Ann', joinedAtIndex: 0, team: 'Red' },
      { id: 'b', name: 'Bo', joinedAtIndex: 0, team: 'Blue' },
    ]
    const res = scoreGame(pluginOf([mostLikelyBlock]), config, {
      inputsFor: () => new Map([['a', { choice: 'b' }], ['b', { choice: 'b' }]]),
      players,
      answerKeys: {},
    })
    expect(res.teamLeaderboard).toBeUndefined()
    expect(res.headline).not.toBe('Blue wins')
    expect(teamBasis([{ leaderboard: [{ id: 'b', name: 'Bo', score: 2 }], leaderboardOwnScale: true }])).toBeUndefined()
  })
})

describe('blockRoundOf', () => {
  const config: GameComposition = {
    title: 'T',
    rounds: [
      { block: 'fill', content: {} },
      { block: 'split', content: {} },
      { block: 'fill', content: {} },
      { block: 'split', content: {} },
      { block: 'split', content: {}, inResults: false },
    ],
  }
  it("is a round's place among the game's scored rounds of its block", () => {
    expect(blockRoundOf(config, 1)).toEqual({ position: 0, count: 2 })
    expect(blockRoundOf(config, 3)).toEqual({ position: 1, count: 2 })
    expect(blockRoundOf(config, 4)).toBeUndefined() // kept out of the results
  })
})

describe('split reveal shows the points the round actually scores', () => {
  const players: ScorePlayer[] = [
    { id: 'A', name: 'Ada', joinedAtIndex: 0 },
    { id: 'B', name: 'Bea', joinedAtIndex: 0 },
    { id: 'C', name: 'Cy', joinedAtIndex: 0 },
  ]
  // Two split rounds; the second (index 1) is the final one, so it scores double.
  const splitContent = {
    prompt: 'Would you?',
    scenarios: [
      { id: 's0', text: 'Eat a bug' },
      { id: 's1', text: 'Sing in public' },
    ],
    timer: 40,
  }
  const config: GameComposition = {
    title: 'T',
    rounds: [
      { block: 'split', content: splitContent },
      { block: 'split', content: splitContent },
    ],
  }
  // A wrote s0, B wrote s1 (an auto-filled safety dilemma). s0 gets 1 yes (B) and
  // 1 no (C), a perfect split; s1 the same (A yes, C no). Authors' own votes are dropped.
  const answer = { authors: { s0: 'A', s1: 'B' }, names: { A: 'Ada', B: 'Bea' }, safety: ['s1'] }
  const votes = new Map([
    ['A', { votes: { s1: 'yes' } }],
    ['B', { votes: { s0: 'yes' } }],
    ['C', { votes: { s0: 'no', s1: 'no' } }],
  ])
  const reveal = buildRevealSummary(
    pluginOf([splitBlock]),
    config,
    () => players,
    () => undefined,
    () => answer,
  )
  const pointsOf = (index: number) =>
    Object.fromEntries(
      ((reveal(index, () => votes) as { results: Array<{ id: string; points: number }> }).results ?? []).map((r) => [
        r.id,
        r.points,
      ]),
    )

  it('doubles the final round and halves a safety dilemma, like the board', () => {
    expect(pointsOf(0)).toEqual({ s0: 1000, s1: 500 })
    expect(pointsOf(1)).toEqual({ s0: 2000, s1: 1000 })
    const res = scoreGame(pluginOf([splitBlock]), config, {
      inputsFor: () => votes,
      players,
      answerKeys: { 0: answer, 1: answer },
    })
    // The board is the two reveals added up.
    expect(scores(res.leaderboard)).toEqual({ A: 3000, B: 1500, C: 0 })
  })
})
