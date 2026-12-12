import { describe, expect, it } from 'vitest'
import { drawBlock, fillBlock, getBlock, getPlugin, guessBlock, quipBlock, voteBlock } from '@doot-games/games'
import { judgeSourceError } from './judge-source'

const collectBlock = getBlock(getPlugin('custom')!, 'collect')!
const src = (block: { defaultContent: () => unknown }) => ({
  block: block as never,
  content: block.defaultContent(),
})

describe('judgeSourceError', () => {
  it('accepts the recipe pairs', () => {
    expect(judgeSourceError('vote', src(quipBlock))).toBe('')
    expect(judgeSourceError('vote', src(fillBlock))).toBe('')
    expect(judgeSourceError('split', src(fillBlock))).toBe('')
    expect(judgeSourceError('drawvote', src(drawBlock))).toBe('')
    expect(judgeSourceError('photovote', src(collectBlock))).toBe('')
  })

  it('flags a vote left on a Guess after its writing round was deleted', () => {
    expect(judgeSourceError('vote', src(guessBlock))).toMatch(/no written answers/)
  })

  it('flags a judge built on another judge, and a gallery on the wrong kind', () => {
    expect(judgeSourceError('vote', src(voteBlock))).toMatch(/another voting round/)
    expect(judgeSourceError('drawvote', src(quipBlock))).toMatch(/drawing/)
    expect(
      judgeSourceError('photovote', {
        block: collectBlock as never,
        content: { kind: 'text', prompt: '' },
      }),
    ).toMatch(/photo/)
  })

  it('never flags a judge kind it does not know', () => {
    expect(judgeSourceError('wavelength', src(guessBlock))).toBe('')
  })
})
