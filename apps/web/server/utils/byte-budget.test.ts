import { describe, expect, it } from 'vitest'
import { createByteBudget } from './byte-budget'

describe('createByteBudget', () => {
  it('lets uploads through until the window total would pass the limit', () => {
    const over = createByteBudget(100, 1000)
    expect(over('ip', 60, 0)).toBe(false)
    expect(over('ip', 30, 10)).toBe(false)
    expect(over('ip', 20, 20)).toBe(true) // 110 > 100
    expect(over('ip', 10, 30)).toBe(false) // the refused 20 was not charged
  })
  it('keeps keys apart and resets after the window', () => {
    const over = createByteBudget(100, 1000)
    expect(over('a', 100, 0)).toBe(false)
    expect(over('b', 100, 0)).toBe(false)
    expect(over('a', 1, 500)).toBe(true)
    expect(over('a', 1, 1000)).toBe(false)
  })
})
