import { describe, expect, it } from 'vitest'
import {
  COLUMN_COLORS,
  DEFAULT_WIN_PATTERNS,
  NUMBER_POOL,
  NUMBERS_PER_TICKET,
  TICKET_COLS,
  TICKET_ROWS,
  type BingoTicket,
  bingoLeaderboard,
  buildTicket,
  callOrder,
  cellIndex,
  columnColor,
  columnNumber,
  columnOf,
  columnRange,
  completedLines,
  completedPattern,
  fastestDaub,
  hasBingo,
  hasFullHouse,
  hasTwoLines,
  isClueNumber,
  isCovered,
  lineProgress,
  lines,
  mediaFor,
  placePoints,
  plausibleDaubMs,
  rankFastest,
  verifyDaub,
  verifyPatternClaim,
} from './logic'

describe('buildTicket', () => {
  it('is deterministic and reconnect-safe: same room + pid re-deals the identical ticket', () => {
    const a = buildTicket('ROOM', 'p_alice', NUMBER_POOL)
    const b = buildTicket('ROOM', 'p_alice', NUMBER_POOL)
    expect(b).toEqual(a)
  })

  it('deals different players different tickets in the same room', () => {
    const a = buildTicket('ROOM', 'p_alice', NUMBER_POOL)
    const b = buildTicket('ROOM', 'p_bob', NUMBER_POOL)
    expect(a.cells).not.toEqual(b.cells)
  })

  it('changes with the room seed (a new room re-shuffles)', () => {
    const a = buildTicket('ROOM', 'p_alice', NUMBER_POOL)
    const b = buildTicket('XYZ9', 'p_alice', NUMBER_POOL)
    expect(a.cells).not.toEqual(b.cells)
  })

  it('is a 3x9 ticket with exactly 15 numbers and 5 per row', () => {
    const t = buildTicket('ROOM', 'p_a', NUMBER_POOL)
    expect(t.rows).toBe(TICKET_ROWS)
    expect(t.cols).toBe(TICKET_COLS)
    expect(t.cells).toHaveLength(TICKET_ROWS * TICKET_COLS)
    expect(t.cells.filter(Boolean)).toHaveLength(NUMBERS_PER_TICKET)
    for (let r = 0; r < TICKET_ROWS; r++) {
      let count = 0
      for (let c = 0; c < TICKET_COLS; c++) if (t.cells[cellIndex(r, c)]) count++
      expect(count, `row ${r}`).toBe(5)
    }
  })

  it('distributes numbers by column: each number sits in its column-range cell', () => {
    const t = buildTicket('ROOM', 'p_a', NUMBER_POOL)
    for (let r = 0; r < TICKET_ROWS; r++) {
      for (let c = 0; c < TICKET_COLS; c++) {
        const n = t.cells[cellIndex(r, c)]
        if (!n) continue
        expect(columnOf(n), `cell(${r},${c})=${n}`).toBe(c)
      }
    }
  })

  it('honors the classic "1 and 9" rule: col 1 only top two rows, col 9 only bottom two', () => {
    for (let i = 0; i < 200; i++) {
      const t = buildTicket(`ROOM${i}`, 'p_a', NUMBER_POOL)
      for (let r = 0; r < TICKET_ROWS; r++) {
        for (let c = 0; c < TICKET_COLS; c++) {
          if (!t.cells[cellIndex(r, c)]) continue
          if (c === 0) expect(r).toBeLessThanOrEqual(1)
          if (c === 8) expect(r).toBeGreaterThanOrEqual(1)
        }
      }
    }
  })

  it('uses each column 1-2 times across the ticket (balanced distribution)', () => {
    for (let i = 0; i < 200; i++) {
      const t = buildTicket(`ROOM${i}`, 'p_a', NUMBER_POOL)
      const colCount = Array.from({ length: TICKET_COLS }, () => 0)
      for (let r = 0; r < TICKET_ROWS; r++)
        for (let c = 0; c < TICKET_COLS; c++) if (t.cells[cellIndex(r, c)]) colCount[c]!++
      for (let c = 0; c < TICKET_COLS; c++) {
        expect(colCount[c], `seed ${i} col ${c}`).toBeGreaterThanOrEqual(1)
        expect(colCount[c], `seed ${i} col ${c}`).toBeLessThanOrEqual(2)
      }
    }
  })

  it('deals only distinct numbers (no repeats on a ticket)', () => {
    const t = buildTicket('ROOM', 'p_a', NUMBER_POOL)
    const items = t.cells.filter(Boolean)
    expect(new Set(items).size).toBe(items.length)
  })
})

describe('the 90-ball pool + columns', () => {
  it('NUMBER_POOL is exactly 1..90 as strings', () => {
    expect(NUMBER_POOL).toHaveLength(90)
    expect(NUMBER_POOL[0]).toBe('1')
    expect(NUMBER_POOL[89]).toBe('90')
    expect(new Set(NUMBER_POOL).size).toBe(90)
  })

  it('columnOf maps 1-90 onto the classic 90-ball column bands', () => {
    // 1-9 -> col 0, 10-19 -> col 1, ..., 70-79 -> col 7, 80-90 -> col 8.
    expect(columnOf('1')).toBe(0)
    expect(columnOf('9')).toBe(0)
    expect(columnOf('10')).toBe(1)
    expect(columnOf('19')).toBe(1)
    expect(columnOf('79')).toBe(7)
    expect(columnOf('80')).toBe(8)
    expect(columnOf('90')).toBe(8)
    expect(columnOf(12)).toBe(1)
    expect(columnOf(88)).toBe(8)
  })

  it('columnNumber is the 1-based column', () => {
    expect(columnNumber('1')).toBe(1)
    expect(columnNumber('90')).toBe(9)
    expect(columnNumber('0')).toBeNull()
    expect(columnNumber('91')).toBeNull()
  })

  it('columnRange gives the inclusive number range of a column', () => {
    expect(columnRange(0)).toEqual([1, 9])
    expect(columnRange(1)).toEqual([10, 19])
    expect(columnRange(8)).toEqual([80, 90])
    expect(columnRange(-1)).toBeNull()
    expect(columnRange(9)).toBeNull()
  })

  it('columnColor gives each column band a distinct ball colour', () => {
    expect(COLUMN_COLORS).toHaveLength(9)
    expect(new Set(COLUMN_COLORS).size).toBe(9) // all distinct
    expect(columnColor('1')).toBe(COLUMN_COLORS[0])
    expect(columnColor('90')).toBe(COLUMN_COLORS[8])
    expect(columnColor('46')).toBe(COLUMN_COLORS[4])
    expect(columnColor('0')).toBe('#9ba1a8') // out of range -> neutral
    expect(columnColor('abc')).toBe('#9ba1a8')
  })

  it('columnOf rejects out-of-range and junk', () => {
    expect(columnOf('0')).toBeNull()
    expect(columnOf('91')).toBeNull()
    expect(columnOf('abc')).toBeNull()
    expect(columnOf('')).toBeNull()
  })

  it('deals a ticket whose cells are all valid 1-90 numbers', () => {
    const t = buildTicket('ROOM', 'p_a', NUMBER_POOL)
    for (const c of t.cells) {
      if (c === '') continue
      expect(Number.parseInt(c, 10)).toBeGreaterThanOrEqual(1)
      expect(Number.parseInt(c, 10)).toBeLessThanOrEqual(90)
      expect(columnOf(c)).not.toBeNull()
    }
  })
})

describe('lines + coverage', () => {
  it('produces 3 winning lines (the three rows)', () => {
    expect(lines()).toHaveLength(3)
  })

  it('treats a covered number cell as covered, an uncovered one as not', () => {
    const t = buildTicket('ROOM', 'p_a', NUMBER_POOL)
    const firstNumberCell = t.cells.findIndex((x) => x !== '')
    expect(isCovered(t, firstNumberCell, new Set())).toBe(false)
    expect(isCovered(t, firstNumberCell, new Set([t.cells[firstNumberCell]!]))).toBe(true)
  })

  it('never treats a blank cell as covered, even if the blank is "called"', () => {
    const t = buildTicket('ROOM', 'p_a', NUMBER_POOL)
    const blanks = t.cells.map((x, i) => ({ x, i })).filter(({ x }) => x === '')
    expect(blanks.length).toBeGreaterThan(0)
    const calledWithBlank = new Set([...NUMBER_POOL, ''])
    for (const b of blanks) expect(isCovered(t, b.i, calledWithBlank)).toBe(false)
  })
})

describe('hasBingo / completedLines', () => {
  // A hand-built 3x9 ticket: row 0 = a b c d e (cols 0-4) + 4 blanks, rows 1-2 blank.
  const ticket: BingoTicket = {
    rows: 3,
    cols: 9,
    cells: ['a', 'b', 'c', 'd', 'e', '', '', '', '', '', '', '', '', '', '', '', '', ''],
  }

  it('detects a completed top row', () => {
    expect(hasBingo(ticket, new Set(['a', 'b', 'c', 'd', 'e']))).toBe(true)
    // The completed line is the full row (all 9 cell indices); blanks don't block it.
    expect(completedLines(ticket, new Set(['a', 'b', 'c', 'd', 'e']))[0]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('does not false-positive on a partial row', () => {
    expect(hasBingo(ticket, new Set(['a', 'b', 'c']))).toBe(false)
  })

  it('does not false-positive on a scattered set', () => {
    expect(hasBingo(ticket, new Set(['a', 'c', 'e']))).toBe(false)
  })
})

describe('lineProgress', () => {
  const ticket: BingoTicket = {
    rows: 3,
    cols: 9,
    cells: ['a', 'b', 'c', 'd', 'e', '', '', '', '', '', '', '', '', '', '', '', '', ''],
  }

  it('reports need === 0 when a row is complete', () => {
    const p = lineProgress(ticket, new Set(['a', 'b', 'c', 'd', 'e']))
    expect(p.need).toBe(0)
    expect(p.best).toBe(5)
  })

  it('reports the most-covered row and how many numbers are missing', () => {
    // Top row has 3 of 5; no row is complete yet.
    const p = lineProgress(ticket, new Set(['a', 'b', 'c']))
    expect(p.need).toBe(2)
    expect(p.best).toBe(3)
  })

  it('counts only number cells (blanks are not progress)', () => {
    // A row with 2 numbers + 3 blanks: covering both numbers = need 0 for that row.
    const t: BingoTicket = {
      rows: 3,
      cols: 9,
      cells: ['a', 'b', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
    }
    const p = lineProgress(t, new Set(['a', 'b']))
    expect(p.need).toBe(0)
    expect(p.best).toBe(2)
  })
})

describe('callOrder', () => {
  it('is a deterministic permutation of the distinct pool', () => {
    const a = callOrder('ROOM', NUMBER_POOL)
    const b = callOrder('ROOM', NUMBER_POOL)
    expect(b).toEqual(a)
    expect(new Set(a)).toEqual(new Set(NUMBER_POOL))
    expect(callOrder('XYZ9', NUMBER_POOL)).not.toEqual(a)
  })

  it('is a deterministic permutation of the 90 numbers', () => {
    const a = callOrder('ROOM', NUMBER_POOL)
    expect(a).toHaveLength(90)
    expect(new Set(a)).toEqual(new Set(NUMBER_POOL))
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

describe('win patterns (90-ball)', () => {
  // A proper 3x9 ticket: 5 numbers per row, 4 blanks per row.
  //   row 0: a b c d e . . . .
  //   row 1: . . f g h i j . .
  //   row 2: . . . k l m n o .
  const ticket: BingoTicket = {
    rows: 3,
    cols: 9,
    cells: [
      'a', 'b', 'c', 'd', 'e', '', '', '', '', // row 0
      '', '', 'f', 'g', 'h', 'i', 'j', '', '', // row 1
      '', '', '', 'k', 'l', 'm', 'n', 'o', '', // row 2
    ],
  }
  const row0 = new Set(['a', 'b', 'c', 'd', 'e'])
  const row01 = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'])
  const all = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o'])

  it('hasBingo detects one complete row', () => {
    expect(hasBingo(ticket, row0)).toBe(true)
    expect(hasBingo(ticket, new Set(['a', 'b', 'c']))).toBe(false)
  })

  it('hasTwoLines needs two distinct complete rows', () => {
    expect(hasTwoLines(ticket, row01)).toBe(true)
    expect(hasTwoLines(ticket, row0)).toBe(false)
  })

  it('hasFullHouse needs every number covered', () => {
    expect(hasFullHouse(ticket, all)).toBe(true)
    expect(hasFullHouse(ticket, row01)).toBe(false)
    expect(hasFullHouse(ticket, new Set())).toBe(false)
  })

  it('completedPattern detects line / twoline / fullhouse', () => {
    expect(completedPattern(ticket, row0, ['line'])).toBe('line')
    expect(completedPattern(ticket, row01, ['twoline'])).toBe('twoline')
    expect(completedPattern(ticket, all, ['fullhouse'])).toBe('fullhouse')
  })

  it('completedPattern returns null when no enabled pattern is complete', () => {
    expect(completedPattern(ticket, new Set(['a', 'b']), ['line', 'twoline', 'fullhouse'])).toBeNull()
  })

  it('prefers line when both line and fullhouse are complete', () => {
    expect(completedPattern(ticket, all, ['line', 'fullhouse'])).toBe('line')
  })

  it('respects the enabled pattern list', () => {
    // Two rows complete: 'twoline' when enabled, but only 'line' when twoline is off.
    expect(completedPattern(ticket, row01, ['twoline'])).toBe('twoline')
    expect(completedPattern(ticket, row01, ['line'])).toBe('line')
    expect(completedPattern(ticket, row01, ['fullhouse'])).toBeNull()
    // Default patterns are line + fullhouse.
    expect(DEFAULT_WIN_PATTERNS).toContain('line')
    expect(DEFAULT_WIN_PATTERNS).toContain('fullhouse')
  })
})

describe('verifyDaub (host-side recompute)', () => {
  it('confirms a daub only when the number is on the ticket AND drawn', () => {
    const pid = 'p_zoe'
    const t = buildTicket('ROOM', pid, NUMBER_POOL)
    const onTicket = t.cells.find((c) => c !== '')!
    const notOnTicket = NUMBER_POOL.find((n) => !t.cells.includes(n))!
    const drawn = new Set([onTicket, notOnTicket])
    expect(verifyDaub('ROOM', pid, NUMBER_POOL, onTicket, drawn)).toBe(true)
    // On the ticket but not drawn yet -> rejected.
    expect(verifyDaub('ROOM', pid, NUMBER_POOL, notOnTicket, new Set([onTicket]))).toBe(false)
    // A different player's ticket doesn't have it -> rejected even when drawn.
    expect(verifyDaub('ROOM', 'p_other', NUMBER_POOL, onTicket, drawn)).toBe(false)
  })

  it('rejects junk numbers from a tampered client', () => {
    expect(verifyDaub('ROOM', 'p_a', NUMBER_POOL, '999', new Set(['999']))).toBe(false)
    expect(verifyDaub('ROOM', 'p_a', NUMBER_POOL, '', new Set(['']))).toBe(false)
    expect(verifyDaub('ROOM', 'p_a', NUMBER_POOL, '0', new Set(['0']))).toBe(false)
    expect(verifyDaub('ROOM', 'p_a', NUMBER_POOL, '91', new Set(['91']))).toBe(false)
  })
})

describe('verifyPatternClaim (host-side recompute)', () => {
  it('confirms a real pattern on the re-derived ticket and rejects a bogus one', () => {
    const pid = 'p_zoe'
    const t = buildTicket('ROOM', pid, NUMBER_POOL)
    // Cover exactly the first row of zoe's actual ticket -> a real line.
    const firstRow = new Set(
      t.cells.slice(0, TICKET_COLS).filter((c) => c !== ''),
    )
    expect(verifyPatternClaim('ROOM', pid, NUMBER_POOL, firstRow, ['line'])).toBe('line')
    // Nothing covered -> no pattern.
    expect(verifyPatternClaim('ROOM', pid, NUMBER_POOL, new Set(), ['line'])).toBeNull()
    // A different player's id recomputes a different ticket -> the same set doesn't win.
    expect(verifyPatternClaim('ROOM', 'p_other', NUMBER_POOL, firstRow, ['line'])).toBeNull()
  })

  it('returns the matching pattern, honoring the enabled list', () => {
    const pid = 'p_zoe'
    const t = buildTicket('ROOM', pid, NUMBER_POOL)
    const all = new Set(t.cells.filter((c) => c !== ''))
    expect(verifyPatternClaim('ROOM', pid, NUMBER_POOL, all, ['fullhouse'])).toBe('fullhouse')
    expect(verifyPatternClaim('ROOM', pid, NUMBER_POOL, all, ['line'])).toBe('line')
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
  it('mediaFor finds a clue slot by number and falls back to null', () => {
    const media = [
      { number: '12', image: 'https://x/12.png' },
      { number: '48', image: 'https://x/48.png' },
    ]
    expect(mediaFor(media, '12')?.image).toBe('https://x/12.png')
    expect(mediaFor(media, '48')?.image).toBe('https://x/48.png')
    expect(mediaFor(media, '90')).toBeNull()
    expect(mediaFor([], '12')).toBeNull()
  })

  it('isClueNumber is true only for numbers with a picture', () => {
    const media = [{ number: '12', image: 'https://x/12.png' }]
    expect(isClueNumber(media, '12')).toBe(true)
    expect(isClueNumber(media, '48')).toBe(false)
    expect(isClueNumber([], '12')).toBe(false)
  })
})

