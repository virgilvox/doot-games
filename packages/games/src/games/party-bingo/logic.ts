/**
 * Pure, tested logic for Party Bingo: 75-ball US-style number bingo on canonical
 * 5x5 cards (columns B-1-15 / I-16-30 / N-31-45 / G-46-60 / O-61-75, free center).
 *
 * Every player gets a UNIQUE card dealt from the number pool, seeded by the room
 * code + their player id, so it is deterministic and reconnect-safe: a phone that
 * drops and comes back re-derives the identical card with zero per-player state
 * and nothing card-shaped ever travels the relay. The host draws numbers in a
 * room-seeded deterministic order; players MANUALLY daub their own cells (which
 * is what makes "fastest daub" measurable); the host re-derives each card from
 * the seed and verifies every daub and every claim, so a tampered phone can't
 * fake a win or a record.
 *
 * Everything that decides a win, a daub's validity, or a score lives here so it
 * can be unit-tested (plain Vitest, no relay, no DOM).
 */
import { seededShuffle } from '../../runtime/derive'

// ── The 75-ball pool ─────────────────────────────────────────────────────────

/** The 75-ball pool as strings '1'..'75' (numbers ride the relay as strings). */
export const NUMBER_POOL: string[] = Array.from({ length: 75 }, (_, i) => String(i + 1))

/** Party Bingo ships the canonical 5x5 card only. */
export const NUMBER_SIZE = 5

export const BINGO_COLUMNS = ['B', 'I', 'N', 'G', 'O'] as const
export type BingoColumn = (typeof BINGO_COLUMNS)[number]

/** The column letter a 1-75 number belongs to ('B-12' style). null for anything
 *  outside 1-75 (a blank cell, or junk from a tampered client). */
export function columnOf(n: string | number): BingoColumn | null {
  const v = typeof n === 'number' ? n : Number.parseInt(n, 10)
  if (!Number.isFinite(v) || v < 1 || v > 75) return null
  return BINGO_COLUMNS[Math.floor((v - 1) / 15)] ?? null
}

// ── Cards ────────────────────────────────────────────────────────────────────

/** A dealt card: a flat row-major array of `size * size` cells. The free center
 *  (odd sizes) is the empty string at `freeIndex`; every other cell is a number. */
export interface BingoCard {
  size: number
  free: boolean
  cells: string[]
}

/** The center index of an odd-sized card (the free space), else null. */
export function freeIndex(size: number): number | null {
  return size % 2 === 1 ? Math.floor((size * size) / 2) : null
}

/** How many distinct pool items a card of this size needs (minus the free center). */
export function cellsNeeded(size: number): number {
  return size * size - (size % 2 === 1 ? 1 : 0)
}

/**
 * Deal `pid`'s card from `pool`, seeded by room + pid so it is identical on every
 * client and on reconnect. Duplicates in the pool are dropped first. If the pool is
 * too small to fill the card, the leftover cells are empty strings, which never count
 * as covered (only the free center does), so a short pool can't hand out a free line.
 */
export function buildCard(seed: string, pid: string, pool: string[], size: number): BingoCard {
  const free = size % 2 === 1
  const fi = freeIndex(size)
  const picks = seededShuffle(`bingo:card:${seed}:${pid}`)([...new Set(pool)]).slice(
    0,
    cellsNeeded(size),
  )
  const cells: string[] = []
  let p = 0
  for (let i = 0; i < size * size; i++) cells.push(i === fi ? '' : (picks[p++] ?? ''))
  return { size, free, cells }
}

// ── Lines and coverage ───────────────────────────────────────────────────────

/** Every winning line (each row, each column, both diagonals) as index arrays. */
export function lines(size: number): number[][] {
  const out: number[][] = []
  for (let r = 0; r < size; r++) out.push(Array.from({ length: size }, (_, c) => r * size + c))
  for (let c = 0; c < size; c++) out.push(Array.from({ length: size }, (_, r) => r * size + c))
  out.push(Array.from({ length: size }, (_, i) => i * size + i))
  out.push(Array.from({ length: size }, (_, i) => i * size + (size - 1 - i)))
  return out
}

/** Is cell `index` of `card` covered: the free center always, else its number must
 *  be in the covered set. An empty non-free cell (short pool) is never covered. */
export function isCovered(card: BingoCard, index: number, covered: ReadonlySet<string>): boolean {
  if (card.free && index === freeIndex(card.size)) return true
  const item = card.cells[index]
  return !!item && covered.has(item)
}

/** The winning lines a card has completed against the covered set (usually 0 or 1). */
export function completedLines(card: BingoCard, covered: ReadonlySet<string>): number[][] {
  return lines(card.size).filter((line) => line.every((i) => isCovered(card, i, covered)))
}

/** Does the card have at least one complete line? */
export function hasBingo(card: BingoCard, covered: ReadonlySet<string>): boolean {
  return lines(card.size).some((line) => line.every((i) => isCovered(card, i, covered)))
}

// ── Near-line progress ───────────────────────────────────────────────────────

/** How close the card is to a line: the most-covered line, how many of its cells
 *  are covered, and how many more the player needs. `need === 0` means a line is
 *  complete. Ties break toward the line with the most covered cells, then the
 *  earliest line (stable, so the phone's "2 from line" hint doesn't flicker). */
export function lineProgress(
  card: BingoCard,
  covered: ReadonlySet<string>,
): { best: number; need: number; line: number[] } {
  let best = -1
  let bestLine: number[] = []
  for (const line of lines(card.size)) {
    let count = 0
    for (const i of line) if (isCovered(card, i, covered)) count++
    if (count > best) {
      best = count
      bestLine = line
    }
  }
  return { best, need: card.size - best, line: bestLine }
}

// ── Win patterns ─────────────────────────────────────────────────────────────

/** The four corner cell indices of a size x size card. */
export function cornerIndices(size: number): number[] {
  return [0, size - 1, size * (size - 1), size * size - 1]
}

/** Are all four corners covered? (The free center is never a corner, so this is
 *  purely about the four corner cells.) */
export function hasCorners(card: BingoCard, covered: ReadonlySet<string>): boolean {
  return cornerIndices(card.size).every((i) => isCovered(card, i, covered))
}

/** Is every cell covered (the free center counts)? Blackout / full house. */
export function hasFullHouse(card: BingoCard, covered: ReadonlySet<string>): boolean {
  return card.cells.every((_, i) => isCovered(card, i, covered))
}

export type WinPattern = 'line' | 'corners' | 'fullhouse' | 'twoline' | 'plus'
export const WIN_PATTERNS: WinPattern[] = ['line', 'twoline', 'corners', 'plus', 'fullhouse']
export const DEFAULT_WIN_PATTERNS: WinPattern[] = ['line', 'fullhouse']

/** Human labels for the pattern picker. */
export const WIN_PATTERN_LABELS: Record<WinPattern, string> = {
  line: 'Line',
  twoline: 'Two lines',
  corners: 'Corners',
  plus: 'Plus (X)',
  fullhouse: 'Full house',
}

/** The two main diagonals (the "plus"/X shape on a square card). */
export function plusIndices(size: number): number[] {
  const out: number[] = []
  for (let i = 0; i < size; i++) {
    out.push(i * size + i)
    out.push(i * size + (size - 1 - i))
  }
  return out
}

/** Are both main diagonals covered? The free center counts for both. */
export function hasPlus(card: BingoCard, covered: ReadonlySet<string>): boolean {
  const free = freeIndex(card.size)
  const diag = (i: number): boolean =>
    free !== null && i === free ? true : isCovered(card, i, covered)
  for (let r = 0; r < card.size; r++) {
    if (!diag(r * card.size + r)) return false
    if (!diag(r * card.size + (card.size - 1 - r))) return false
  }
  return true
}

/** Are at least two distinct winning lines covered? */
export function hasTwoLines(card: BingoCard, covered: ReadonlySet<string>): boolean {
  return completedLines(card, covered).length >= 2
}

/** Does the card complete any of `patterns` against the covered set? Returns the
 *  first matching pattern (line wins ties: it is the classic claim). */
export function completedPattern(
  card: BingoCard,
  covered: ReadonlySet<string>,
  patterns: readonly WinPattern[],
): WinPattern | null {
  if (patterns.includes('line') && hasBingo(card, covered)) return 'line'
  if (patterns.includes('fullhouse') && hasFullHouse(card, covered)) return 'fullhouse'
  if (patterns.includes('twoline') && hasTwoLines(card, covered)) return 'twoline'
  if (patterns.includes('corners') && hasCorners(card, covered)) return 'corners'
  if (patterns.includes('plus') && hasPlus(card, covered)) return 'plus'
  return null
}

// ── Host-side verification ───────────────────────────────────────────────────

/** Host-side daub verification: re-derive the claimant's card from the seed and
 *  confirm `number` is genuinely on it AND genuinely drawn. A tampered phone can
 *  only publish daubs for numbers it (would) have, already called. */
export function verifyDaub(
  seed: string,
  pid: string,
  pool: string[],
  size: number,
  number: string,
  drawn: ReadonlySet<string>,
): boolean {
  // A real daub is always a 1-75 number; the free center's empty string and junk
  // from a tampered client never verify (an empty cell holds no number).
  if (!columnOf(number) || !drawn.has(number)) return false
  const card = buildCard(seed, pid, pool, size)
  return card.cells.some((c) => c === number)
}

/** Host-side claim verification: re-derive the claimant's card and confirm it
 *  completes one of `patterns` against the covered set (the host-verified daub
 *  set in number mode). The player's claimed pattern is advisory; this is the
 *  real condition, so a tampered client can't win. */
export function verifyPatternClaim(
  seed: string,
  pid: string,
  pool: string[],
  size: number,
  covered: ReadonlySet<string>,
  patterns: readonly WinPattern[],
): WinPattern | null {
  return completedPattern(buildCard(seed, pid, pool, size), covered, patterns)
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

/** Per-number media manifest: real clips drop in later per number; v1 ships an
 *  empty manifest and everything is synthesized. URLs only - bytes never ride the
 *  relay (the 64 KB frame cap applies to payloads, not to these links). */
export interface MediaSlot {
  /** '1'..'75' */
  number: string
  /** URL: replaces the synthesized reveal SFX for this number. */
  sfx?: string
  /** URL: clip played on the host stage beside the number. */
  videoUrl?: string
  /** URL: bed played during this number's draw. */
  musicUrl?: string
}

/** Look up a number's media slot (absent entry => synthesized fallback). */
export function mediaFor(media: readonly MediaSlot[], number: string): MediaSlot | null {
  return media.find((m) => m.number === number) ?? null
}