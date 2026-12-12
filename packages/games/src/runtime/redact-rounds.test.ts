import type { GameComposition } from '@doot-games/sdk'
import { describe, expect, it } from 'vitest'
import { guessBlock } from '../blocks/guess/block'
import { pollBlock, pollLeaders } from '../blocks/poll/block'
import { redactGameConfig } from './derive'

const plugin = {
  manifest: { id: 't', name: 'T', version: '0', author: 'x', capabilities: [] },
  blocks: [guessBlock, pollBlock],
  defaultConfig: { title: 'T', rounds: [] },
} as never

describe('redactGameConfig: what phones learn about each round', () => {
  const config: GameComposition = {
    title: 'Night',
    rounds: [
      {
        block: 'guess',
        name: 'Subject one',
        group: 'grp_1',
        content: { prompt: 'Who?', options: [{ label: 'A' }, { label: 'B' }], correct: 1, timer: null },
      },
      {
        block: 'poll',
        name: 'Subject one',
        group: 'grp_1',
        inResults: false,
        showStandings: false,
        content: { prompt: 'Read it?', options: [{ label: 'Yes' }, { label: 'Not yet' }], timer: null },
      },
    ],
  } as never

  it('tells phones a round hides the standings, so they hide them too', () => {
    const out = redactGameConfig(plugin, config)
    // The phone gated its "standings so far" on this flag, but the published config
    // dropped every round field but block + content, so phones showed the previous
    // round's board on every poll the author had set to show none.
    expect(out.rounds[1]).toMatchObject({ block: 'poll', showStandings: false })
    expect(out.rounds[0]).not.toHaveProperty('showStandings')
  })

  it('still keeps the rest of the round (and the answer) off the relay', () => {
    const out = redactGameConfig(plugin, config)
    for (const r of out.rounds) {
      expect(r).not.toHaveProperty('name')
      expect(r).not.toHaveProperty('group')
      expect(r).not.toHaveProperty('inResults')
    }
    expect((out.rounds[0]?.content as { correct?: number }).correct).not.toBe(1)
  })
})

describe('pollLeaders', () => {
  it('names the single most-picked option', () => {
    expect(pollLeaders([2, 5, 1])).toEqual([1])
  })
  it('names EVERY option in a tie, so the phone can say the room was split', () => {
    expect(pollLeaders([4, 4])).toEqual([0, 1])
    expect(pollLeaders([3, 1, 3, 3])).toEqual([0, 2, 3])
  })
  it('names none when nobody voted', () => {
    expect(pollLeaders([0, 0])).toEqual([])
    expect(pollLeaders([])).toEqual([])
  })
})
