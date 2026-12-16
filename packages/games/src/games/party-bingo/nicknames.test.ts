import { describe, expect, it } from 'vitest'
import { NICKNAMES, nicknameAlternates, nicknameCoverage, nicknameFor } from './nicknames'
import { NICKNAME_SFX, nicknameSfxCoverage, nicknameSfxFor } from './sfx-map'

describe('British bingo nicknames', () => {
  it('covers every number 1-75 with a canonical call', () => {
    const { missing, total } = nicknameCoverage()
    expect(missing).toEqual([])
    expect(total).toBe(75)
  })

  it('has no keys outside 1-75', () => {
    for (const key of Object.keys(NICKNAMES)) {
      const n = Number(key)
      expect(n).toBeGreaterThanOrEqual(1)
      expect(n).toBeLessThanOrEqual(75)
    }
  })

  it('returns the canonical call for known numbers', () => {
    expect(nicknameFor(1)).toBe("Kelly's eye")
    expect(nicknameFor(2)).toBe('One little duck')
    expect(nicknameFor(21)).toBe('Key of the door')
    expect(nicknameFor(22)).toBe('Two little ducks')
    expect(nicknameFor(53)).toBe('Here comes Herbie!')
    expect(nicknameFor(88)).toBe('') // out of range for 75-ball
    expect(nicknameFor('75')).toBe('Strive and strive')
  })

  it('accepts string and number inputs identically', () => {
    for (let i = 1; i <= 75; i++) {
      expect(nicknameFor(String(i))).toBe(nicknameFor(i))
    }
  })

  it('exposes alternates only where recorded', () => {
    expect(nicknameAlternates(22)).toContain('Quack, quack!')
    expect(nicknameAlternates(12)).toEqual([])
    for (const key of Object.keys(NICKNAMES)) {
      const alts = nicknameAlternates(key)
      expect(Array.isArray(alts)).toBe(true)
      for (const a of alts) expect(typeof a).toBe('string')
    }
  })

  it('every call is non-empty chantable text', () => {
    for (const [key, entry] of Object.entries(NICKNAMES)) {
      expect(entry.call.length, `call for ${key}`).toBeGreaterThanOrEqual(2)
    }
  })
})

describe('nickname sound map', () => {
  it('maps only numbers inside 1-75', () => {
    for (const key of Object.keys(NICKNAME_SFX)) {
      const n = Number(key)
      expect(n).toBeGreaterThanOrEqual(1)
      expect(n).toBeLessThanOrEqual(75)
    }
  })

  it('every mapped number has a nickname (the cue hangs off the call)', () => {
    for (const key of Object.keys(NICKNAME_SFX)) {
      expect(nicknameFor(key), `sfx key ${key}`).not.toBe('')
    }
  })

  it('the iconic calls the user asked for are mapped', () => {
    expect(nicknameSfxFor(2)).toBe('quack') // one little duck
    expect(nicknameSfxFor(22)).toBe('quack') // two little ducks
    expect(nicknameSfxFor(9)).toBe('cough') // doctor's orders
    expect(nicknameSfxFor(53)).toBe('beep') // here comes Herbie
    expect(nicknameSfxFor(4)).toBe('knock') // knock at the door
    expect(nicknameSfxFor(71)).toBe('drum') // bang on the drum
  })

  it('returns null for numbers with no iconic association', () => {
    expect(nicknameSfxFor(12)).toBeNull() // one dozen
    expect(nicknameSfxFor(75)).toBeNull() // strive and strive
    expect(nicknameSfxFor(88)).toBeNull() // out of range
  })

  it('covers a meaningful share of the pool (pin the count)', () => {
    expect(nicknameSfxCoverage()).toBeGreaterThanOrEqual(10)
    expect(nicknameSfxCoverage()).toBe(Object.keys(NICKNAME_SFX).length)
  })
})