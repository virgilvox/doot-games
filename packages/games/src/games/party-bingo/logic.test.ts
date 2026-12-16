import { describe, expect, it } from 'vitest'
import {
  BINGO_COLUMNS,
  DEFAULT_WIN_PATTERNS,
  NUMBER_POOL,
  NUMBER_SIZE,
  type BingoCard,
  type WinPattern,
  bingoLeaderboard,
  buildCard,
  callOrder,
  cellsNeeded,
  columnOf,
  completedLines,
  completedPattern,
  cornerIndices,
  fastestDaub,
  freeIndex,
  hasBingo,
  hasCorners,
  hasFullHouse,
  hasPlus,
  hasTwoLines,
  isCovered,
  lineProgress,
  lines,
  mediaFor,
  placePoints,
  plausibleDaubMs,
  plusIndices,
  rankFastest,
  verifyDaub,
  verifyPatternClaim,
} from './logic'

const POOL = Array.from({ length: 40 }, (_, i) => `item-${i}`)

describe('buildCard', () => {
  it('is deterministic and reconnect-safe: same room + pid re-deals the identical card', () => {
    const a = buildCard('ROOM', 'p_alice', POOL, 5)
    const b = buildCard('ROOM', 'p_alice', POOL, 5)
    expect(b).toEqual(a)
  })

  it('deals different players different cards in the same room', () => {
    const a = buildCard('ROOM', 'p_alice', POOL, 5)
    const b = buildCard('ROOM', 'p_bob', POOL, 5)
    expect(a.cells).not.toEqual(b.cells)
  })

  it('changes with the room seed (a new room re-shuffles)', () => {
    const a = buildCard('ROOM', 'p_alice', POOL, 5)
    const b = buildCard('XYZ9', 'p_alice', POOL, 5)
    expect(a.cells).not.toEqual(b.cells)
  })

  it('fills size*size cells with a free center on odd sizes', () => {
    for (const size of [3, 5] as const) {
      const c = buildCard('ROOM', 'p_a', POOL, size)
      expect(c.cells).toHaveLength(size * size)
      expect(c.free).toBe(true)
      expect(c.cells[freeIndex(size)!]).toBe('')
    }
  })

  it('has no free center on even sizes and fills every cell', () => {
    const c = buildCard('ROOM', 'p_a', POOL, 4)
    expect(c.free).toBe(false)
    expect(c.cells.every((x) => x !== '')).toBe(true)
    expect(c.cells).toHaveLength(16)
  })

  it('deals only distinct items (no repeats on a card)', () => {
    const c = buildCard('ROOM', 'p_a', POOL, 5)
    const items = c.cells.filter((x) => x !== '')
    expect(new Set(items).size).toBe(items.length)
    expect(items.length).toBe(cellsNeeded(5))
  })
})

describe('lines + coverage', () => {
  it('produces 2*size + 2 winning lines', () => {
    expect(lines(5)).toHaveLength(12)
    expect(lines(3)).toHaveLength(8)
  })

  it('treats the free center as covered, an uncovered cell as not', () => {
    const c = buildCard('ROOM', 'p_a', POOL, 5)
    expect(isCovered(c, freeIndex(5)!, new Set())).toBe(true)
    const firstItemCell = c.cells.findIndex((x) => x !== '')
    expect(isCovered(c, firstItemCell, new Set())).toBe(false)
    expect(isCovered(c, firstItemCell, new Set([c.cells[firstItemCell]!]))).toBe(true)
  })

  it('never treats a short-pool empty cell as covered, even if the blank is "called"', () => {
    // A 5x5 needs 24 items; give it 5 so most cells are empty placeholders.
    const c = buildCard('ROOM', 'p_a', ['a', 'b', 'c', 'd', 'e'], 5)
    const empties = c.cells
      .map((x, i) => ({ x, i }))
      .filter(({ x, i }) => x === '' && i !== freeIndex(5))
    expect(empties.length).toBeGreaterThan(0)
    // Calling the empty string must never cover an empty cell, so a short pool can't
    // gift a line through blanks.
    const calledWithBlank = new Set(['a', 'b', 'c', 'd', 'e', ''])
    for (const e of empties) expect(isCovered(c, e.i, calledWithBlank)).toBe(false)
  })
})

describe('hasBingo / completedLines', () => {
  // A hand-built 3x3 card (free center) to exercise win detection precisely.
  const card3: BingoCard = {
    size: 3,
    free: true,
    cells: ['a', 'b', 'c', 'd', '', 'e', 'f', 'g', 'h'],
  }

  it('detects a completed top row', () => {
    expect(hasBingo(card3, new Set(['a', 'b', 'c']))).toBe(true)
    expect(completedLines(card3, new Set(['a', 'b', 'c']))[0]).toEqual([0, 1, 2])
  })

  it('detects a completed middle column through the free center', () => {
    expect(hasBingo(card3, new Set(['b', 'g']))).toBe(true) // b (top), free, g (bottom)
  })

  it('detects a diagonal through the free center', () => {
    expect(hasBingo(card3, new Set(['a', 'h']))).toBe(true) // a, free, h
  })

  it('does not false-positive on a scattered, non-aligned set', () => {
    // a (corner) + e (mid-right); no row/col/diagonal is completed by these alone.
    expect(hasBingo(card3, new Set(['a', 'e']))).toBe(false)
  })
})

describe('lineProgress', () => {
  const card3: BingoCard = {
    size: 3,
    free: true,
    cells: ['a', 'b', 'c', 'd', '', 'e', 'f', 'g', 'h'],
  }

  it('reports need === 0 when a line is complete', () => {
    const p = lineProgress(card3, new Set(['a', 'b', 'c']))
    expect(p.need).toBe(0)
    expect(p.best).toBe(3)
    expect(p.line).toEqual([0, 1, 2])
  })

  it('counts the free center toward near-line progress', () => {
    // Diagonal a (top-left), free (center), h (bottom-right): with a + h covered
    // the diagonal is complete THROUGH the free center, so progress is 0 away.
    const p = lineProgress(card3, new Set(['a', 'h']))
    expect(p.need).toBe(0)
    expect(p.best).toBe(3)
  })

  it('reports the most-covered line and how many cells are missing', () => {
    // Top row has 2 of 3 (a, b); no line is complete yet.
    const p = lineProgress(card3, new Set(['a', 'b']))
    expect(p.need).toBe(1)
    expect(p.best).toBe(2)
  })

  it('never treats a short-pool empty cell as covered progress', () => {
    const c = buildCard('ROOM', 'p_a', ['a', 'b', 'c', 'd', 'e'], 5)
    const p = lineProgress(c, new Set())
    // Only the free center is covered, so the best line has exactly 1 covered cell.
    expect(p.best).toBe(1)
    expect(p.need).toBe(4)
  })
})

describe('callOrder', () => {
  it('is a deterministic permutation of the distinct pool', () => {
    const a = callOrder('ROOM', POOL)
    const b = callOrder('ROOM', POOL)
    expect(b).toEqual(a)
    expect(new Set(a)).toEqual(new Set(POOL))
    expect(callOrder('XYZ9', POOL)).not.toEqual(a)
  })

  it('is a deterministic permutation of the 75 numbers', () => {
    const a = callOrder('ROOM', NUMBER_POOL)
    expect(a).toHaveLength(75)
    expect(new Set(a)).toEqual(new Set(NUMBER_POOL))
    expect(callOrder('ROOM', NUMBER_POOL)).toEqual(a)
  })
})

describe('scoring', () => {
  it('places points by finishing order', () => {
    expect(placePoints(1)).toBe(100)
    expect(placePoints(2)).toBe(60)
    expect(placePoints(3)).toBe(40)
    expect(placePoints(7)).toBe(20)
  })

  it('builds a board: winners scored by place, everyone else at 0', () => {
    const roster = [
      { id: 'p1', name: 'Ann' },
      { id: 'p2', name: 'Bo' },
      { id: 'p3', name: 'Cy' },
    ]
    const board = bingoLeaderboard(
      [
        { pid: 'p2', name: 'Bo', place: 1 },
        { pid: 'p3', name: 'Cy', place: 2 },
      ],
      roster,
    )
    expect(board[0]).toEqual({ id: 'p2', name: 'Bo', score: 100 })
    expect(board[1]).toEqual({ id: 'p3', name: 'Cy', score: 60 })
    expect(board[2]).toEqual({ id: 'p1', name: 'Ann', score: 0 })
  })
})

describe('the 75-ball pool + columns', () => {
  it('NUMBER_POOL is exactly 1..75 as strings', () => {
    expect(NUMBER_POOL).toHaveLength(75)
    expect(NUMBER_POOL[0]).toBe('1')
    expect(NUMBER_POOL[74]).toBe('75')
    expect(new Set(NUMBER_POOL).size).toBe(75)
  })

  it('NUMBER_SIZE is the canonical 5x5', () => {
    expect(NUMBER_SIZE).toBe(5)
  })

  it('columnOf maps 1-75 onto B/I/N/G/O in 15-number bands', () => {
    expect(columnOf('1')).toBe('B')
    expect(columnOf('15')).toBe('B')
    expect(columnOf('16')).toBe('I')
    expect(columnOf('30')).toBe('I')
    expect(columnOf('31')).toBe('N')
    expect(columnOf('45')).toBe('N')
    expect(columnOf('46')).toBe('G')
    expect(columnOf('60')).toBe('G')
    expect(columnOf('61')).toBe('O')
    expect(columnOf('75')).toBe('O')
    expect(columnOf(12)).toBe('B')
    expect(columnOf(48)).toBe('G')
  })

  it('columnOf rejects out-of-range and junk', () => {
    expect(columnOf('0')).toBeNull()
    expect(columnOf('76')).toBeNull()
    expect(columnOf('abc')).toBeNull()
    expect(columnOf('')).toBeNull()
  })

  it('deals a 5x5 number card whose cells are all valid 1-75 numbers', () => {
    const card = buildCard('ROOM', 'p_a', NUMBER_POOL, NUMBER_SIZE)
    expect(card.free).toBe(true)
    expect(card.cells[freeIndex(5)]).toBe('')
    for (const c of card.cells) {
      if (c === '') continue
      expect(Number.parseInt(c, 10)).toBeGreaterThanOrEqual(1)
      expect(Number.parseInt(c, 10)).toBeLessThanOrEqual(75)
      expect(columnOf(c)).not.toBeNull()
    }
  })

  it('every column letter appears exactly 15 times across the 75 numbers', () => {
    for (const letter of BINGO_COLUMNS) {
      expect(NUMBER_POOL.filter((n) => columnOf(n) === letter)).toHaveLength(15)
    }
  })
})

describe('corners + full house', () => {
  const card3: BingoCard = {
    size: 3,
    free: true,
    cells: ['a', 'b', 'c', 'd', '', 'e', 'f', 'g', 'h'],
  }

  it('cornerIndices picks the four corners', () => {
    expect(cornerIndices(3)).toEqual([0, 2, 6, 8])
    expect(cornerIndices(5)).toEqual([0, 4, 20, 24])
  })

  it('hasCorners needs all four corners covered', () => {
    expect(hasCorners(card3, new Set(['a', 'c', 'f', 'h']))).toBe(true)
    expect(hasCorners(card3, new Set(['a', 'c', 'f']))).toBe(false)
    // The free center is never a corner: it can't stand in for one.
    expect(hasCorners(card3, new Set(['a', 'c', 'f', '']))).toBe(false)
  })

  it('hasFullHouse needs every cell covered, free center included', () => {
    expect(hasFullHouse(card3, new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']))).toBe(true)
    expect(hasFullHouse(card3, new Set(['a', 'b', 'c', 'd', 'f', 'g', 'h']))).toBe(false)
    expect(hasFullHouse(card3, new Set())).toBe(false)
  })
})
describe('two lines + plus (X)', () => {
  const card3: BingoCard = {
    size: 3,
    free: true,
    cells: ['a', 'b', 'c', 'd', '', 'e', 'f', 'g', 'h'],
  }

  it('plusIndices is both diagonals', () => {
    expect(plusIndices(3)).toEqual([0, 2, 4, 4, 8, 6])
    expect(plusIndices(5)).toEqual([0, 4, 6, 8, 12, 12, 18, 16, 24, 20])
  })

  it('hasPlus needs both diagonals covered (free center counts)', () => {
    // Main diag a,e,h; anti-diag c,e,g (f is the free center) -> covered {a,c,e,f,g,h}.
    expect(hasPlus(card3, new Set(['a', 'c', 'e', 'f', 'g', 'h']))).toBe(true)
    expect(hasPlus(card3, new Set(['a', 'g', 'h']))).toBe(false)
    expect(hasPlus(card3, new Set(['b', 'd', 'f', 'g']))).toBe(false)
  })

  it('hasTwoLines needs two distinct complete lines', () => {
    // Top row + middle row share the free center: two distinct lines.
    expect(hasTwoLines(card3, new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']))).toBe(true)
    // One row only.
    expect(hasTwoLines(card3, new Set(['a', 'b', 'c']))).toBe(false)
    // Diagonals only (no full row/col): not two LINES.
    expect(hasTwoLines(card3, new Set(['a', 'c', 'g', 'h']))).toBe(false)
  })

  it('completedPattern detects twoline and plus', () => {
    expect(completedPattern(card3, new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']), ['twoline'])).toBe('twoline')
    expect(completedPattern(card3, new Set(['a', 'c', 'e', 'f', 'g', 'h']), ['plus'])).toBe('plus')
    expect(completedPattern(card3, new Set(['a', 'c', 'e', 'g', 'h']), ['line'])).toBe('line')
  })

  it('verifyPatternClaim re-derives and verifies twoline/plus claims', () => {
    const card = buildCard('ROOM', 'p_a', POOL, 3)
    const covered = new Set(card.cells.filter((c) => c !== ''))
    expect(verifyPatternClaim('ROOM', 'p_a', POOL, 3, covered, ['twoline'])).toBe('twoline')
    expect(verifyPatternClaim('ROOM', 'p_b', POOL, 3, covered, ['plus'])).toBeNull()
  })
})

describe('completedPattern', () => {
  const card3: BingoCard = {
    size: 3,
    free: true,
    cells: ['a', 'b', 'c', 'd', '', 'e', 'f', 'g', 'h'],
  }
  const all: readonly WinPattern[] = ['line', 'corners', 'fullhouse']

  it('returns null when no enabled pattern is complete', () => {
    expect(completedPattern(card3, new Set(['a', 'b']), all)).toBeNull()
  })

  it('detects a line through the free center', () => {
    expect(completedPattern(card3, new Set(['b', 'g']), all)).toBe('line')
  })

  it('detects corners (with line/fullhouse disabled)', () => {
    expect(completedPattern(card3, new Set(['a', 'c', 'f', 'h']), ['corners'])).toBe('corners')
  })

  it('detects full house (with line disabled)', () => {
    expect(
      completedPattern(card3, new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']), ['fullhouse']),
    ).toBe('fullhouse')
  })

  it('respects the enabled pattern list', () => {
    // Three corners + the free center DO complete the anti-diagonal, so the
    // corners-only set claims 'line' when line is enabled and nothing when it
    // is not - the enabled list decides, not the pattern detection.
    expect(completedPattern(card3, new Set(['a', 'c', 'f', 'h']), ['line'])).toBe('line')
    expect(completedPattern(card3, new Set(['a', 'c', 'f', 'h']), ['corners'])).toBe('corners')
    expect(completedPattern(card3, new Set(['a', 'b', 'c', 'e']), ['corners'])).toBeNull()
    // Default patterns are line + fullhouse.
    expect(completedPattern(card3, new Set(['a', 'c', 'f', 'h']), DEFAULT_WIN_PATTERNS)).toBe(
      'line',
    )
  })

  it('prefers line when both line and fullhouse are complete', () => {
    const covered = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'])
    expect(completedPattern(card3, covered, all)).toBe('line')
  })
})

describe('verifyDaub (host-side recompute)', () => {
  it('confirms a daub only when the number is on the card AND drawn', () => {
    const pid = 'p_zoe'
    const card = buildCard('ROOM', pid, NUMBER_POOL, 5)
    const onCard = card.cells.find((c) => c !== '')!
    const notOnCard = NUMBER_POOL.find((n) => !card.cells.includes(n))!
    const drawn = new Set([onCard, notOnCard])
    expect(verifyDaub('ROOM', pid, NUMBER_POOL, 5, onCard, drawn)).toBe(true)
    // On the card but not drawn yet -> rejected.
    expect(verifyDaub('ROOM', pid, NUMBER_POOL, 5, notOnCard, new Set([onCard]))).toBe(false)
    // A different player's card doesn't have it -> rejected even when drawn.
    expect(verifyDaub('ROOM', 'p_other', NUMBER_POOL, 5, onCard, drawn)).toBe(false)
  })

  it('rejects junk numbers from a tampered client', () => {
    expect(verifyDaub('ROOM', 'p_a', NUMBER_POOL, 5, '999', new Set(['999']))).toBe(false)
    expect(verifyDaub('ROOM', 'p_a', NUMBER_POOL, 5, '', new Set(['']))).toBe(false)
    // The free center is never daubable: an empty-string cell holds no number.
    expect(verifyDaub('ROOM', 'p_a', NUMBER_POOL, 5, '0', new Set(['0']))).toBe(false)
  })
})

describe('verifyPatternClaim (host-side recompute)', () => {
  it('confirms a real pattern on the re-derived card and rejects a bogus one', () => {
    const pid = 'p_zoe'
    const card = buildCard('ROOM', pid, NUMBER_POOL, 5)
    // Cover exactly the top row of zoe's actual card -> a real line.
    const topRow = new Set(card.cells.slice(0, 5))
    expect(verifyPatternClaim('ROOM', pid, NUMBER_POOL, 5, topRow, ['line'])).toBe('line')
    // Nothing covered -> no pattern (the free center alone is not a line on 5x5).
    expect(verifyPatternClaim('ROOM', pid, NUMBER_POOL, 5, new Set(), ['line'])).toBeNull()
    // A different player's id recomputes a different card -> the same set doesn't win.
    expect(verifyPatternClaim('ROOM', 'p_other', NUMBER_POOL, 5, topRow, ['line'])).toBeNull()
  })

  it('returns the matching pattern, honoring the enabled list', () => {
    const pid = 'p_zoe'
    const card = buildCard('ROOM', pid, NUMBER_POOL, 5)
    const corners = new Set(cornerIndices(5).map((i) => card.cells[i]))
    expect(verifyPatternClaim('ROOM', pid, NUMBER_POOL, 5, corners, ['corners'])).toBe('corners')
    expect(verifyPatternClaim('ROOM', pid, NUMBER_POOL, 5, corners, ['line'])).toBeNull()
  })
})

describe('fastest-daub ranking', () => {
  const ev = (pid: string, number: string, deltaMs: number) => ({
    pid,
    name: pid,
    number,
    deltaMs,
  })

  it('plausibleDaubMs rejects sub-50ms and non-finite deltas', () => {
    expect(plausibleDaubMs(49)).toBe(false)
    expect(plausibleDaubMs(50)).toBe(true)
    expect(plausibleDaubMs(420)).toBe(true)
    expect(plausibleDaubMs(Number.NaN)).toBe(false)
    expect(plausibleDaubMs(Number.POSITIVE_INFINITY)).toBe(false)
    expect(plausibleDaubMs(-5)).toBe(false)
  })

  it('rankFastest keeps the min plausible delta per number', () => {
    const best = rankFastest([
      ev('p_a', '12', 900),
      ev('p_b', '12', 420),
      ev('p_c', '12', 1500),
      ev('p_a', '23', 700),
    ])
    expect(best.get('12')?.pid).toBe('p_b')
    expect(best.get('12')?.deltaMs).toBe(420)
    expect(best.get('23')?.pid).toBe('p_a')
    expect(best.size).toBe(2)
  })

  it('rankFastest ignores forged sub-50ms deltas', () => {
    const best = rankFastest([ev('p_bot', '12', 0), ev('p_real', '12', 600)])
    expect(best.get('12')?.pid).toBe('p_real')
  })

  it('fastestDaub finds the single fastest daub of the night', () => {
    const events = [ev('p_a', '12', 900), ev('p_b', '23', 300), ev('p_c', '34', 120)]
    expect(fastestDaub(events)?.pid).toBe('p_c')
    expect(fastestDaub([])).toBeNull()
    expect(fastestDaub([ev('p_bot', '12', 1)])).toBeNull()
  })
})

describe('media manifest', () => {
  it('mediaFor finds a slot by number and falls back to null', () => {
    const media = [
      { number: '12', sfx: 'https://x/12.mp3' },
      { number: '48', videoUrl: 'https://x/48.mp4' },
    ]
    expect(mediaFor(media, '12')?.sfx).toBe('https://x/12.mp3')
    expect(mediaFor(media, '48')?.videoUrl).toBe('https://x/48.mp4')
    expect(mediaFor(media, '75')).toBeNull()
    expect(mediaFor([], '12')).toBeNull()
  })
})