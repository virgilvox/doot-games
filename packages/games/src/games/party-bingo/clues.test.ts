import { describe, expect, it } from 'vitest'
import { CLUE_EMOJI, DEFAULT_CLUES } from './clues'
import { NUMBER_POOL, isClueNumber, mediaFor } from './logic'

describe('clues manifest', () => {
  it('DEFAULT_CLUES are well-formed MediaSlots with served picture paths', () => {
    expect(DEFAULT_CLUES.length).toBeGreaterThan(0)
    for (const slot of DEFAULT_CLUES) {
      expect(NUMBER_POOL).toContain(slot.number) // every clue is a real 1-90 number
      // primary is a served photo (jpg) with the generated PNG as fallback
      expect(slot.image).toMatch(/^\/party-bingo\/\d+\.jpg$/)
      expect(slot.fallback).toMatch(/^\/party-bingo\/\d+\.png$/)
    }
    // numbers are unique
    expect(new Set(DEFAULT_CLUES.map((s) => s.number)).size).toBe(DEFAULT_CLUES.length)
  })

  it('clue numbers are roughly 1 in 3-4 of the pool (the pacing decision)', () => {
    const ratio = DEFAULT_CLUES.length / NUMBER_POOL.length
    expect(ratio).toBeGreaterThan(1 / 5) // not too many
    expect(ratio).toBeLessThan(1 / 2) // not too few
  })

  it('every clue number resolves via mediaFor and isClueNumber', () => {
    for (const slot of DEFAULT_CLUES) {
      expect(isClueNumber(DEFAULT_CLUES, slot.number)).toBe(true)
      expect(mediaFor(DEFAULT_CLUES, slot.number)?.image).toBe(slot.image)
    }
  })

  it('non-clue numbers are straight (no media, not a clue)', () => {
    const clueSet = new Set(DEFAULT_CLUES.map((s) => s.number))
    const straights = NUMBER_POOL.filter((n) => !clueSet.has(n))
    expect(straights.length).toBeGreaterThan(0)
    for (const n of straights) {
      expect(isClueNumber(DEFAULT_CLUES, n)).toBe(false)
      expect(mediaFor(DEFAULT_CLUES, n)).toBeNull()
    }
  })

  it('CLUE_EMOJI has a fallback for every clue number (graceful degradation)', () => {
    for (const slot of DEFAULT_CLUES) {
      expect(CLUE_EMOJI[slot.number]).toBeTruthy()
    }
  })
})