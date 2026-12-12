/**
 * Pure Survey (Family Feud) scoring. A round has a hidden BOARD of ranked answers,
 * each worth some points. Each player submits a few guesses; for every DISTINCT
 * board answer any of their guesses matches, they earn its points. Matching uses
 * the shared P1 tolerant matcher (fold + small typo), so "ice cream" finds
 * "Ice Cream". Pure + deterministic; the block's aggregate/reveal call this.
 */
import { compactKey, matchAnswer } from '../text-match'

export interface SurveyAnswer {
  text: string
  points: number
}
export interface SurveyContent {
  prompt: string
  answers: SurveyAnswer[]
  guessCount: number
  timer: number | null
}
export interface SurveyInput {
  guesses: string[]
}

/**
 * Which board answers one player's guesses found (board indices). Only the first
 * `guessCount` distinct, non-empty guesses count, so a tampered phone can't send ten
 * guesses on a three-guess board. Exact matches are settled first, so a guess that
 * names a board answer outright gets THAT answer ("Peas" is Peas, not a typo of the
 * higher-ranked "Pears"); a typo then only claims an answer nobody's guess named.
 * Shared by the host's scoring and the phone's reveal so the two agree. Pure.
 */
export function surveyMatches(
  board: SurveyAnswer[],
  guesses: readonly (string | null | undefined)[] | undefined,
  guessCount = Number.POSITIVE_INFINITY,
): Set<number> {
  const counted: string[] = []
  const seen = new Set<string>()
  for (const raw of guesses ?? []) {
    if (counted.length >= guessCount) break
    const g = (raw ?? '').trim()
    const key = compactKey(g)
    if (!key || seen.has(key)) continue
    seen.add(key)
    counted.push(g)
  }
  const matched = new Set<number>()
  const loose: string[] = []
  for (const g of counted) {
    const idx = board.findIndex((a, i) => !matched.has(i) && matchAnswer(g, [a.text], { fuzzy: false }))
    if (idx >= 0) matched.add(idx)
    else loose.push(g)
  }
  for (const g of loose) {
    const idx = board.findIndex((a, i) => !matched.has(i) && matchAnswer(g, [a.text], { fuzzy: true }))
    if (idx >= 0) matched.add(idx)
  }
  return matched
}

/**
 * Score one survey round against `board`. Returns each player's points (sum of the
 * distinct board answers they found, see `surveyMatches`) and, per board answer, how
 * many players found it (for the "survey says" reveal). A player never double-counts
 * the same answer.
 */
export function scoreSurvey(
  board: SurveyAnswer[],
  inputs: Map<string, SurveyInput>,
  guessCount = Number.POSITIVE_INFINITY,
): { scores: Map<string, number>; hits: number[] } {
  const scores = new Map<string, number>()
  const hits = board.map(() => 0)
  for (const [pid, input] of inputs) {
    const matched = surveyMatches(board, input?.guesses, guessCount)
    let pts = 0
    for (const i of matched) {
      pts += board[i]?.points ?? 0
      hits[i] = (hits[i] ?? 0) + 1
    }
    if (pts > 0) scores.set(pid, pts)
  }
  return { scores, hits }
}

/**
 * Parse a board from a deck string like "Pepperoni:35 | Cheese:25 | Mushroom".
 * An explicit `:points` wins; a bare entry gets rank-based points (first = highest),
 * so a creator can list answers without scoring them. Returns [] for empty input.
 */
export function parseBoard(raw: string): SurveyAnswer[] {
  const segments = raw
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
  return segments
    .map((seg, i) => {
      const c = seg.lastIndexOf(':')
      const hasPts = c > 0 && /^\d+$/.test(seg.slice(c + 1).trim())
      const text = (hasPts ? seg.slice(0, c) : seg).trim()
      const points = hasPts ? Number(seg.slice(c + 1).trim()) : (segments.length - i) * 5
      return { text, points }
    })
    .filter((a) => a.text)
}
