/**
 * Pure, tested logic for Party Bingo: 90-ball British-style number bingo on
 * classic 3x9 tickets (3 rows x 9 columns, 5 numbers + 4 blanks per ticket).
 * Numbers are distributed by column: column 1 holds 1-9, column 2 holds 10-19,
 * ... column 9 holds 81-90. The whole 1-90 pool is in play.
 *
 * Every player gets a UNIQUE ticket dealt from the number pool, seeded by the
 * room code + their player id, so it is deterministic and reconnect-safe: a
 * phone that drops and comes back re-derives the identical ticket with zero
 * per-player state and nothing ticket-shaped ever travels the relay. The host
 * draws numbers in a room-seeded deterministic order; players MANUALLY daub
 * their own cells (which is what makes "fastest daub" measurable); the host
 * re-derives each ticket from the seed and verifies every daub and every claim,
 * so a tampered phone can't fake a win or a record.
 *
 * Win patterns are the 90-ball standards: 1 Line (any row complete), 2 Lines,
 * and Full House (all 15 numbers). Everything that decides a win, a daub's
 * validity, or a score lives here so it can be unit-tested (plain Vitest, no
 * relay, no DOM).
 */
import { seededShuffle } from '../../runtime/derive'

// ── The 90-ball pool ─────────────────────────────────────────────────────────

/** The 90-ball pool as strings '1'..'90' (numbers ride the relay as strings). */
export const NUMBER_POOL: string[] = Array.from({ length: 90 }, (_, i) => String(i + 1))

/** A 90-ball ticket is always 3 rows x 9 columns. */
export const TICKET_ROWS = 3
export const TICKET_COLS = 9
/** Numbers per ticket (5 per row x 3 rows). */
export const NUMBERS_PER_TICKET = 15

/** The 0-based column a 1-90 number belongs to. The classic 90-ball columns are
 *  1-9, 10-19, 20-29, ..., 70-79, 80-90: the first column holds 9 numbers and
 *  the last holds 11, the middle seven hold 10 each. null for anything outside
 *  1-90 (a blank cell, or junk from a tampered client). */
export function columnOf(n: string | number): number | null {
  const v = typeof n === 'number' ? n : Number.parseInt(n, 10)
  if (!Number.isFinite(v) || v < 1 || v > 90) return null
  if (v <= 9) return 0 // 1-9
  if (v >= 80) return 8 // 80-90
  return Math.floor(v / 10) // 10-79 -> 1..7
}

/** The 1-based column number a 1-90 number belongs to (1..9), or null. */
export function columnNumber(n: string | number): number | null {
  const c = columnOf(n)
  return c === null ? null : c + 1
}

/** The inclusive number range of a column (0-based): column 0 -> [1, 9],
 *  column 8 -> [80, 90]. null for an out-of-range column index. */
export function columnRange(col: number): [number, number] | null {
  if (col < 0 || col > 8) return null
  if (col === 0) return [1, 9]
  if (col === 8) return [80, 90]
  return [col * 10, col * 10 + 9]
}

// ── Bingo-ball colours ───────────────────────────────────────────────────────

/** The shell colour of each of the 9 columns, in the classic bright bingo-ball
 *  palette (one hue per column band, so a called number reads as "its" colour at
 *  a glance). Index 0 = column 1-9 ... index 8 = column 80-90. */
export const COLUMN_COLORS: string[] = [
  '#e5484d', // 1-9    red
  '#f76b15', // 10-19  orange
  '#ffb224', // 20-29  amber
  '#46a758', // 30-39  green
  '#17a2b8', // 40-49  teal
  '#3e63dd', // 50-59  blue
  '#8e4ec6', // 60-69  violet
  '#d6409f', // 70-79  magenta
  '#00a2c7', // 80-90  cyan
]

/** The bingo-ball shell colour for a 1-90 number (or its 0-based column). Falls
 *  back to a neutral grey for anything outside 1-90. */
export function columnColor(n: string | number): string {
  const c = columnOf(n)
  if (c === null) return '#9ba1a8'
  return COLUMN_COLORS[c] ?? '#9ba1a8'
}

// ── Tickets ──────────────────────────────────────────────────────────────────

/** A dealt ticket: a flat row-major array of `TICKET_ROWS * TICKET_COLS` cells.
 *  Each cell is either a number string or '' (a blank). There is no free space
 *  on a 90-ball ticket; every number cell must be daubed to count. */
export interface BingoTicket {
  rows: number
  cols: number
  cells: string[]
}

/** The index of cell (row, col) in a row-major ticket. */
export function cellIndex(row: number, col: number): number {
  return row * TICKET_COLS + col
}

/**
 * Deal `pid`'s ticket from `pool`, seeded by room + pid so it is identical on
 * every client and on reconnect. The ticket is a classic 3x9 UK ticket:
 *
 *  - Each row holds exactly 5 numbers (and 4 blanks).
 *  - The 15 numbers are spread across the 9 columns so no column is empty and
 *    no column holds more than 2 numbers (the standard distribution).
 *  - Column 1 (numbers 1-9) appears only in rows 1-2, and column 9 (81-90)
 *    only in rows 2-3 - the classic "1 and 9" rule that makes a real ticket.
 *
 * The numbers themselves are drawn from the pool, grouped by column range, and
 * placed deterministically. If the pool is too small to fill a column's worth,
 * that column's cells are left blank (which never count as covered), so a short
 * pool can't hand out a free line.
 */
export function buildTicket(seed: string, pid: string, pool: string[]): BingoTicket {
  const cells: string[] = Array.from({ length: TICKET_ROWS * TICKET_COLS }, () => '')
  // Group the (deduped) pool by column.
  const byCol: string[][] = Array.from({ length: TICKET_COLS }, () => [])
  for (const n of [...new Set(pool)]) {
    const c = columnOf(n)
    if (c !== null) byCol[c]!.push(n)
  }
  // Shuffle each column's numbers deterministically (room+pid seeded).
  const shuffled = byCol.map((nums, c) =>
    seededShuffle(`bingo:ticket:${seed}:${pid}:col:${c}`)(nums),
  )

  // Decide which columns each row uses, then fill each row's chosen columns
  // with numbers from those columns.
  const rowCols = distributeColumns(seed, pid)
  for (let r = 0; r < TICKET_ROWS; r++) {
    for (const c of rowCols[r]!) {
      const nums = shuffled[c]!
      const n = nums.pop()
      if (n !== undefined) cells[cellIndex(r, c)] = n
    }
  }
  return { rows: TICKET_ROWS, cols: TICKET_COLS, cells }
}

/**
 * The classic UK ticket column distribution: which of the 9 columns each row
 * uses, so every row has exactly 5 numbers, the 15 numbers spread over the 9
 * columns (each column 1 or 2), column 1 only in rows 1-2, column 9 only in
 * rows 2-3. Deterministic per (seed, pid).
 *
 * Construction: columns 0 and 8 are always double (one in rows 0-1 and 1-2
 * respectively, satisfying the 1-and-9 rule); the other 3 single columns are
 * chosen from 1..7 so 6*2 + 3*1 = 15 slots exist. The 15 column-slots are then
 * dealt into 3 rows of 5 with a constraint-respecting greedy that always has a
 * feasible completion (columns 0/8 are pinned to their legal rows first).
 */
function distributeColumns(seed: string, pid: string): number[][] {
  // A valid base template (verified by the unit test): 5 columns per row, each
  // column used 1-2 times overall, column 0 only in rows 0-1, column 8 only in
  // rows 1-2 (the classic "1 and 9" rule).
  //   row 0: 0 1 3 5 7
  //   row 1: 0 2 4 6 8
  //   row 2: 1 2 3 4 5
  const base: number[][] = [
    [0, 1, 3, 5, 7],
    [0, 2, 4, 6, 8],
    [1, 2, 3, 4, 5],
  ]
  const isValid = (rows: number[][]): boolean => {
    const count = new Array<number>(TICKET_COLS).fill(0)
    for (let r = 0; r < TICKET_ROWS; r++) {
      if (rows[r]!.length !== 5) return false
      const seen = new Set<number>()
      for (const c of rows[r]!) {
        if (seen.has(c)) return false // a column twice in one row
        seen.add(c)
        count[c]!++
        if (c === 0 && r > 1) return false // "1 and 9": col 1 only top two rows
        if (c === 8 && r < 1) return false // col 9 only bottom two rows
      }
    }
    return count.every((n) => n >= 1 && n <= 2) // each column 1-2 times overall
  }

  // Rejection sampling: propose random distributions by shuffling a slot list
  // (each column appears 1-2 times, columns 0/8 always twice) and dealing the
  // slots into rows, keeping the first proposal that is valid. The valid space
  // is dense enough that a handful of tries always lands one; the base template
  // is the guaranteed fallback.
  const rng = seededShuffle(`bingo:ticket:${seed}:${pid}:cols`)
  for (let attempt = 0; attempt < 40; attempt++) {
    // Column multiplicities: 0 and 8 always double; of 1..7, three are single.
    const singles = new Set(rng([1, 2, 3, 4, 5, 6, 7]).slice(0, 3))
    const slots: number[] = []
    for (let c = 0; c < TICKET_COLS; c++) {
      const times = c === 0 || c === 8 ? 2 : singles.has(c) ? 1 : 2
      for (let t = 0; t < times; t++) slots.push(c)
    }
    // Deal the shuffled slots into rows, respecting the 1-and-9 rule and the
    // "a column at most once per row" rule.
    const rows: number[][] = [[], [], []]
    const usedInRow: Array<Set<number>> = [new Set(), new Set(), new Set()]
    let ok = true
    for (const col of rng(slots)) {
      const legalRows = col === 0 ? [0, 1] : col === 8 ? [1, 2] : [0, 1, 2]
      const target = legalRows.find(
        (r) => rows[r]!.length < 5 && !usedInRow[r]!.has(col),
      )
      if (target === undefined) {
        ok = false
        break
      }
      rows[target]!.push(col)
      usedInRow[target]!.add(col)
    }
    if (ok && isValid(rows)) return rows.map((r) => [...r].sort((a, b) => a - b))
  }
  return base.map((r) => [...r].sort((a, b) => a - b))
}

// ── Lines and coverage ───────────────────────────────────────────────────────

/** The three winning lines of a 90-ball ticket: each row, as index arrays. */
export function lines(): number[][] {
  return Array.from({ length: TICKET_ROWS }, (_, r) =>
    Array.from({ length: TICKET_COLS }, (_, c) => cellIndex(r, c)),
  )
}

/** Is cell `index` of `ticket` covered: its number must be in the covered set.
 *  A blank cell is never covered (it holds no number). */
export function isCovered(ticket: BingoTicket, index: number, covered: ReadonlySet<string>): boolean {
  const item = ticket.cells[index]
  return !!item && covered.has(item)
}

/** Is a line (row) complete: every NUMBER cell in it is covered. Blanks are
 *  ignored - a 90-ball row is 5 numbers among 9 cells, and the 4 blanks never
 *  block the line. A row with no numbers at all (a fully-blank row, only
 *  possible on a pathologically short pool) is NOT complete. */
export function isLineComplete(ticket: BingoTicket, line: number[], covered: ReadonlySet<string>): boolean {
  let numbers = 0
  for (const i of line) {
    const item = ticket.cells[i]
    if (!item) continue // blank: never blocks, never counts
    numbers++
    if (!covered.has(item)) return false
  }
  return numbers > 0
}

/** The winning lines a ticket has completed against the covered set. */
export function completedLines(ticket: BingoTicket, covered: ReadonlySet<string>): number[][] {
  return lines().filter((line) => isLineComplete(ticket, line, covered))
}

/** Does the ticket have at least one complete row (a line)? */
export function hasBingo(ticket: BingoTicket, covered: ReadonlySet<string>): boolean {
  return lines().some((line) => isLineComplete(ticket, line, covered))
}

// ── Near-line progress ───────────────────────────────────────────────────────

/** How close the ticket is to a line: the most-covered row, how many of its
 *  number cells are covered, and how many more the player needs. `need === 0`
 *  means a row is complete. Blanks in a row are skipped (they can't be daubed),
 *  so "need" counts only the missing NUMBERS in the best row. Ties break toward
 *  the row with the most covered numbers, then the earliest row (stable, so the
 *  phone's "one away" hint doesn't flicker). */
export function lineProgress(
  ticket: BingoTicket,
  covered: ReadonlySet<string>,
): { best: number; need: number; line: number[] } {
  let best = -1
  let bestLine: number[] = []
  for (const line of lines()) {
    // Count only the number cells in this row (blanks can't be covered).
    const numberCells = line.filter((i) => !!ticket.cells[i])
    let count = 0
    for (const i of numberCells) if (covered.has(ticket.cells[i]!)) count++
    if (count > best) {
      best = count
      bestLine = line
    }
  }
  const total = bestLine.filter((i) => !!ticket.cells[i]).length
  return { best, need: total - best, line: bestLine }
}

// ── Win patterns ─────────────────────────────────────────────────────────────

/** Is every number cell covered (the full house)? */
export function hasFullHouse(ticket: BingoTicket, covered: ReadonlySet<string>): boolean {
  return ticket.cells.some((c) => !!c) && ticket.cells.every((c) => !c || covered.has(c))
}

/** Are at least two distinct rows complete? */
export function hasTwoLines(ticket: BingoTicket, covered: ReadonlySet<string>): boolean {
  return completedLines(ticket, covered).length >= 2
}

export type WinPattern = 'line' | 'twoline' | 'fullhouse'
export const WIN_PATTERNS: WinPattern[] = ['line', 'twoline', 'fullhouse']
export const DEFAULT_WIN_PATTERNS: WinPattern[] = ['line', 'fullhouse']

/** Human labels for the pattern picker. */
export const WIN_PATTERN_LABELS: Record<WinPattern, string> = {
  line: '1 Line',
  twoline: '2 Lines',
  fullhouse: 'Full House',
}

/** Does the ticket complete any of `patterns` against the covered set? Returns
 *  the first matching pattern (line wins ties: it is the classic claim). */
export function completedPattern(
  ticket: BingoTicket,
  covered: ReadonlySet<string>,
  patterns: readonly WinPattern[],
): WinPattern | null {
  if (patterns.includes('line') && hasBingo(ticket, covered)) return 'line'
  if (patterns.includes('fullhouse') && hasFullHouse(ticket, covered)) return 'fullhouse'
  if (patterns.includes('twoline') && hasTwoLines(ticket, covered)) return 'twoline'
  return null
}

// ── Host-side verification ───────────────────────────────────────────────────

/** Host-side daub verification: re-derive the claimant's ticket from the seed
 *  and confirm `number` is genuinely on it AND genuinely drawn. A tampered
 *  phone can only publish daubs for numbers it (would) have, already called. */
export function verifyDaub(
  seed: string,
  pid: string,
  pool: string[],
  number: string,
  drawn: ReadonlySet<string>,
): boolean {
  // A real daub is always a 1-90 number; a blank cell and junk from a tampered
  // client never verify (a blank holds no number).
  if (columnOf(number) === null || !drawn.has(number)) return false
  const ticket = buildTicket(seed, pid, pool)
  return ticket.cells.some((c) => c === number)
}

/** Host-side claim verification: re-derive the claimant's ticket and confirm it
 *  completes one of `patterns` against the covered set (the host-verified daub
 *  set in number mode). The player's claimed pattern is advisory; this is the
 *  real condition, so a tampered client can't win. */
export function verifyPatternClaim(
  seed: string,
  pid: string,
  pool: string[],
  covered: ReadonlySet<string>,
  patterns: readonly WinPattern[],
): WinPattern | null {
  return completedPattern(buildTicket(seed, pid, pool), covered, patterns)
}

/** The deterministic order the host draws numbers in, seeded by room
 *  (reconnect-stable). */
export function callOrder(seed: string, pool: string[]): string[] {
  return seededShuffle(`bingo:calls:${seed}`)([...new Set(pool)])
}

// ── Fastest daub ─────────────────────────────────────────────────────────────

/** A verified daub event the host keeps for fastest-daub stats. */
export interface DaubEvent {
  pid: string
  name: string
  number: string
  /** Single-clock interval on the phone: tap time minus the time the number was
   *  received as called. Skew-free by construction. */
  deltaMs: number
}

/** Deltas below this are physically impossible for a human; the host clamps them
 *  up instead of trusting a tampered client's "0 ms" record. */
export const MIN_PLAUSIBLE_DAUB_MS = 50

/** Is this daub delta plausible (a real human reaction, not a forged zero)? */
export function plausibleDaubMs(deltaMs: number): boolean {
  return Number.isFinite(deltaMs) && deltaMs >= MIN_PLAUSIBLE_DAUB_MS
}

/** Per-number fastest daub: the min plausible delta for each number, in the order
 *  the numbers first set a record. Only verified daubs should be fed in. */
export function rankFastest(events: readonly DaubEvent[]): Map<string, DaubEvent> {
  const best = new Map<string, DaubEvent>()
  for (const e of events) {
    if (!plausibleDaubMs(e.deltaMs)) continue
    const cur = best.get(e.number)
    if (!cur || e.deltaMs < cur.deltaMs) best.set(e.number, e)
  }
  return best
}

/** The single fastest daub of the night across all numbers (for the results row). */
export function fastestDaub(events: readonly DaubEvent[]): DaubEvent | null {
  let best: DaubEvent | null = null
  for (const e of events) {
    if (!plausibleDaubMs(e.deltaMs)) continue
    if (!best || e.deltaMs < best.deltaMs) best = e
  }
  return best
}

// ── Scoring ──────────────────────────────────────────────────────────────────

/** Placement points: first bingo is worth the most, then a gentle drop, so a fast
 *  full-house room still rewards getting there first without shutting out everyone
 *  else. */
export function placePoints(place: number): number {
  if (place <= 1) return 100
  if (place === 2) return 60
  if (place === 3) return 40
  return 20
}

export interface Winner {
  pid: string
  name: string
  /** 1 for the first bingo, 2 for the next, ... */
  place: number
}

export interface LeaderRow {
  id: string
  name: string
  score: number
}

/** Final board: every player at 0, plus placement points for each bingo, sorted. */
export function bingoLeaderboard(
  winners: Winner[],
  roster: Array<{ id: string; name: string }>,
): LeaderRow[] {
  const score = new Map<string, number>()
  const name = new Map<string, string>()
  for (const r of roster) {
    score.set(r.id, 0)
    name.set(r.id, r.name)
  }
  for (const w of winners) {
    name.set(w.pid, w.name)
    score.set(w.pid, (score.get(w.pid) ?? 0) + placePoints(w.place))
  }
  return [...score.entries()]
    .map(([id, s]) => ({ id, name: name.get(id) ?? 'Player', score: s }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
}

// ── Media manifest ───────────────────────────────────────────────────────────

/** Per-number media manifest. Media is IMAGES ONLY: a "clue number" carries a
 *  generated picture that is shown beside the number on the reveal; the rest are
 *  straight numbers (no entry) that show just the number + its bingo call. Roughly
 *  1 in 3-4 numbers are clue numbers. URLs only - bytes never ride the relay (the
 *  64 KB frame cap applies to payloads, not to these links). v1 ships an empty
 *  manifest (every number straight); the media agent drops pictures in later. */
export interface MediaSlot {
  /** '1'..'90' */
  number: string
  /** URL/path of the clue picture for this number (primary). */
  image: string
  /**
   * Optional fallback picture URL used if `image` fails to load (e.g. the
   * generated PNG kept alongside the photo). Absent => no fallback beyond the
   * emoji glyph.
   */
  fallback?: string
}

/** Look up a number's media slot (absent entry => a straight number, no picture). */
export function mediaFor(media: readonly MediaSlot[], number: string): MediaSlot | null {
  return media.find((m) => m.number === number) ?? null
}

/** Is this number a "clue number" (has a generated picture), or a straight number? */
export function isClueNumber(media: readonly MediaSlot[], number: string): boolean {
  return mediaFor(media, number) !== null
}