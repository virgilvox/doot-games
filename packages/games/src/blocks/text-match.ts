/**
 * Free-text answer matching, the shared primitive (expansion plan P1). Pure and
 * game-agnostic: turn a free-text submission into a tolerant yes/no against a list
 * of accepted answers, so a typed-answer trivia round forgives case, spacing,
 * punctuation, accents, a leading article, and a small typo, while a synonym list
 * lets one question accept several phrasings ("NYC" / "New York City").
 *
 * `normalizeAnswer` is the aggressive fold lifted out of the hivemind block (which
 * now re-exports it, so its existing tests lock the behavior). NOTE: this is NOT
 * `fibvote`'s gentler `norm` (which keeps articles + internal punctuation to test a
 * lie for equality against an exact truth) nor `faker`'s one-word `normalizeClue`;
 * both of those stay as they are on purpose.
 */

/** Normalize an answer for matching: lowercase, trim, collapse whitespace, drop a
 *  leading article. In-word marks (apostrophes, hyphens, dots) are DELETED so
 *  "U.S.A." is "usa", "A-Team" is "ateam" and "O'Brien" is "obrien"; turning them into
 *  spaces split the word and then let the article strip eat a lone "a" ("The A-Team"
 *  became "team"). A thousands comma goes ("1,000" is "1000") and a decimal point
 *  between digits stays ("3.14" is not "314"). Every other mark becomes a space. Pure. */
export function normalizeAnswer(raw: string): string {
  let s = (raw ?? '').toLowerCase().trim()
  s = s.replace(/(\p{N}),(?=\p{N}{3}(?!\p{N}))/gu, '$1')
  s = s.replace(/[-\u2010\u2011'\u2018\u2019\u02bc`]/gu, '')
  s = s.replace(/(?<!\p{N})\.|\.(?!\p{N})/gu, '')
  s = s.replace(/[^\p{L}\p{N}\s.]/gu, ' ').replace(/\s+/g, ' ').trim()
  s = s.replace(/^(the|a|an)\s+/u, '')
  return s
}

/** Strip diacritics so "Beyoncé" matches "Beyonce" and "Pelé" matches "Pele". Pure. */
export function foldDiacritics(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

/** The full matching key: diacritics-folded, then normalized. Empty when the input
 *  has no alphanumeric content. Pure. */
export function matchKey(raw: string): string {
  return normalizeAnswer(foldDiacritics(raw ?? ''))
}

/** `matchKey` with the spaces dropped: the identity two answers share when they are
 *  the same answer written differently ("ice cream", "ice-cream", "Icecream"). Use it
 *  to group or de-duplicate answers. Pure. */
export function compactKey(raw: string): string {
  return matchKey(raw).replace(/ /g, '')
}

/**
 * Levenshtein edit distance, bounded: returns the true distance, or `max + 1` once
 * it is certain the distance exceeds `max` (so callers that only care about a small
 * tolerance never pay for a far-apart pair). Pure.
 */
export function editDistance(a: string, b: string, max = Number.POSITIVE_INFINITY): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > max) return max + 1
  const al = a.length
  const bl = b.length
  if (al === 0) return bl
  if (bl === 0) return al
  let prev = Array.from({ length: bl + 1 }, (_, i) => i)
  let cur = new Array<number>(bl + 1)
  for (let i = 1; i <= al; i++) {
    cur[0] = i
    let rowMin = cur[0]
    for (let j = 1; j <= bl; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost)
      if (cur[j]! < rowMin) rowMin = cur[j]!
    }
    // Whole remaining rows can only grow this row's minimum, so bail early.
    if (rowMin > max) return max + 1
    ;[prev, cur] = [cur, prev]
  }
  return prev[bl]!
}

/** How many typos to forgive for a key of length `len` when fuzzy matching is on:
 *  none up to 4 letters (so "Iraq" never matches "Iran", nor "cat" "bat"), one up to
 *  9, two beyond. Conservative on purpose; a block can override via `maxEdits`. */
export function autoMaxEdits(len: number): number {
  if (len <= 4) return 0
  if (len <= 9) return 1
  return 2
}

/** Whether `a` and `b` differ by exactly one swap of two neighboring letters
 *  ("einstien" for "einstein"). Pure. */
function isAdjacentSwap(a: string, b: string): boolean {
  if (a.length !== b.length || a === b) return false
  let i = 0
  while (a[i] === b[i]) i++
  return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)
}

/**
 * Whether two compact keys are a small typo apart. Never for numbers ("1944" is not
 * "1945", "1,000" is not "2,000"), never across a different first letter ("Gambia" is
 * not "Zambia"), and the budget comes from the SHORTER key, so a short name never
 * stretches into a longer different one ("Austria" is not "Australia"). With the
 * automatic budget one swapped pair of letters also counts as a single typo; an
 * explicit `maxEdits` is a strict edit-distance budget. Pure.
 */
function typoApart(a: string, b: string, maxEdits?: number): boolean {
  if (/\p{N}/u.test(a) || /\p{N}/u.test(b)) return false
  if (a[0] !== b[0]) return false
  const budget = maxEdits ?? autoMaxEdits(Math.min(a.length, b.length))
  if (budget <= 0) return false
  if (editDistance(a, b, budget) <= budget) return true
  return maxEdits === undefined && isAdjacentSwap(a, b)
}

export interface MatchOptions {
  /** Forgive a small typo via bounded edit distance (default true). */
  fuzzy?: boolean
  /** Override the per-length typo budget (default `autoMaxEdits`). */
  maxEdits?: number
}

/**
 * Whether `guess` matches any of the `accepted` answers (the synonym list). Folds
 * accents + normalizes both sides; an exact match counts, with or without spaces
 * ("ice cream" / "icecream"), and with `fuzzy` on a small typo is forgiven (see
 * `typoApart` for what is never treated as a typo). Returns false for an empty guess
 * or an empty accepted list. Pure.
 */
export function matchAnswer(guess: string, accepted: string[], opts: MatchOptions = {}): boolean {
  const gk = matchKey(guess)
  if (!gk) return false
  const gc = gk.replace(/ /g, '')
  const fuzzy = opts.fuzzy ?? true
  for (const a of accepted) {
    const ak = matchKey(a)
    if (!ak) continue
    const ac = ak.replace(/ /g, '')
    if (gk === ak || gc === ac) return true
    if (fuzzy && typoApart(gc, ac, opts.maxEdits)) return true
  }
  return false
}
