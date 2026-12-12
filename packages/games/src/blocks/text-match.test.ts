import { describe, expect, it } from 'vitest'
import { autoMaxEdits, compactKey, editDistance, foldDiacritics, matchAnswer, matchKey, normalizeAnswer } from './text-match'

describe('normalizeAnswer', () => {
  it('is case/space/punctuation-insensitive and drops a leading article', () => {
    expect(normalizeAnswer('  The Beach! ')).toBe('beach')
    expect(normalizeAnswer('an Orange.')).toBe('orange')
    expect(normalizeAnswer('A apple')).toBe('apple')
  })
  it('keeps digits and inner words', () => {
    expect(normalizeAnswer('Apollo 11')).toBe('apollo 11')
    expect(normalizeAnswer('1984')).toBe('1984')
  })
  it('is empty for punctuation-only input', () => {
    expect(normalizeAnswer('!?.')).toBe('')
    expect(normalizeAnswer('')).toBe('')
  })
})

describe('foldDiacritics', () => {
  it('strips accents but keeps the base letters', () => {
    expect(foldDiacritics('Beyoncé')).toBe('Beyonce')
    expect(foldDiacritics('Pelé')).toBe('Pele')
    expect(foldDiacritics('naïve résumé')).toBe('naive resume')
  })
})

describe('matchKey', () => {
  it('folds accents then normalizes', () => {
    expect(matchKey('  Café! ')).toBe('cafe')
    expect(matchKey('The Pelé')).toBe('pele')
  })
})

describe('editDistance', () => {
  it('counts single edits', () => {
    expect(editDistance('einstein', 'einstien')).toBe(2) // transposition = 2 substitutions
    expect(editDistance('color', 'colour')).toBe(1)
    expect(editDistance('cat', 'cat')).toBe(0)
  })
  it('bails out past the budget with max+1', () => {
    expect(editDistance('abcdef', 'uvwxyz', 1)).toBe(2)
    expect(editDistance('a', 'aaaaaa', 1)).toBe(2) // length gap alone exceeds budget
  })
})

describe('autoMaxEdits', () => {
  it('forgives more typos on longer answers, none on very short ones', () => {
    expect(autoMaxEdits(3)).toBe(0)
    expect(autoMaxEdits(4)).toBe(0) // Iraq / Iran
    expect(autoMaxEdits(6)).toBe(1)
    expect(autoMaxEdits(9)).toBe(1)
    expect(autoMaxEdits(12)).toBe(2)
  })
})

describe('normalizeAnswer: in-word marks and numbers', () => {
  it('deletes dots, apostrophes and hyphens instead of splitting the word', () => {
    expect(normalizeAnswer('U.S.A.')).toBe('usa')
    expect(normalizeAnswer('A.I.')).toBe('ai')
    expect(normalizeAnswer('The A-Team')).toBe('ateam') // no lone "a" for the article strip to eat
    expect(normalizeAnswer("O'Brien")).toBe('obrien')
    expect(normalizeAnswer('McDonald\u2019s')).toBe('mcdonalds') // a phone's curly apostrophe
  })
  it('drops a thousands comma but keeps a decimal point', () => {
    expect(normalizeAnswer('1,000,000')).toBe('1000000')
    expect(normalizeAnswer('3.14')).toBe('3.14')
    expect(normalizeAnswer('St. Louis')).toBe('st louis')
  })
})

describe('compactKey', () => {
  it('is one key for the same answer written with or without spaces, marks, accents', () => {
    expect(compactKey('ice cream')).toBe('icecream')
    expect(compactKey('Ice-Cream')).toBe('icecream')
    expect(compactKey('Café')).toBe(compactKey('cafe'))
  })
})

describe('matchAnswer', () => {
  it('matches exact answers ignoring case/space/punctuation/article', () => {
    expect(matchAnswer('the moon', ['Moon'])).toBe(true)
    expect(matchAnswer('  PARIS! ', ['paris'])).toBe(true)
  })
  it('matches any synonym in the accepted list', () => {
    expect(matchAnswer('NYC', ['New York City', 'NYC'])).toBe(true)
    expect(matchAnswer('new york city', ['New York City', 'NYC'])).toBe(true)
  })
  it('folds accents', () => {
    expect(matchAnswer('Beyonce', ['Beyoncé'])).toBe(true)
  })
  it('forgives a small typo on a long answer when fuzzy', () => {
    expect(matchAnswer('einsten', ['Einstein'])).toBe(true) // 1 deletion, shorter key 7 -> budget 1
    expect(matchAnswer('colour', ['color'])).toBe(true) // len 5 -> budget 1
  })
  it('does not fuzzy-match short, genuinely different answers', () => {
    expect(matchAnswer('cat', ['bat'])).toBe(false) // len 3 -> budget 0
    expect(matchAnswer('dog', ['cat'])).toBe(false)
  })
  it('respects fuzzy:false and a custom maxEdits', () => {
    expect(matchAnswer('colour', ['color'], { fuzzy: false })).toBe(false)
    expect(matchAnswer('einstein', ['einstien'], { maxEdits: 1 })).toBe(false) // distance 2 > 1
  })
  it('matches abbreviations and hyphenated names written either way', () => {
    expect(matchAnswer('USA', ['U.S.A.'])).toBe(true)
    expect(matchAnswer('AI', ['A.I.'])).toBe(true)
    expect(matchAnswer('The A-Team', ['A-Team'])).toBe(true)
    expect(matchAnswer('A-Team', ['The A-Team'])).toBe(true)
    expect(matchAnswer('aha', ['A-ha'])).toBe(true)
    expect(matchAnswer('Spider Man', ['Spider-Man'])).toBe(true) // spaceless fallback
    expect(matchAnswer('1000', ['1,000'])).toBe(true)
  })
  it('never fuzzes a number: a wrong year or amount is wrong', () => {
    expect(matchAnswer('1944', ['1945'])).toBe(false)
    expect(matchAnswer('1,000', ['2,000'])).toBe(false)
    expect(matchAnswer('314', ['3.14'])).toBe(false)
    expect(matchAnswer('Apollo 13', ['Apollo 11'])).toBe(false)
  })
  it('does not fuzz short names or stretch a short name into a longer one', () => {
    expect(matchAnswer('Iraq', ['Iran'])).toBe(false)
    expect(matchAnswer('Mali', ['Bali'])).toBe(false)
    expect(matchAnswer('Bear', ['Beer'])).toBe(false)
    expect(matchAnswer('Austria', ['Australia'])).toBe(false)
    expect(matchAnswer('Australia', ['Austria'])).toBe(false)
    expect(matchAnswer('Slovakia', ['Slovenia'])).toBe(false)
  })
  it('never treats a different first letter as a typo', () => {
    expect(matchAnswer('Zambia', ['Gambia'])).toBe(false)
  })
  it('counts one swapped pair of letters as a single typo', () => {
    expect(matchAnswer('einstien', ['Einstein'])).toBe(true)
    expect(matchAnswer('Austrailia', ['Australia'])).toBe(true) // still forgives a real typo
  })
  it('is false for an empty guess or empty accepted list', () => {
    expect(matchAnswer('', ['moon'])).toBe(false)
    expect(matchAnswer('moon', [])).toBe(false)
    expect(matchAnswer('!?', ['moon'])).toBe(false)
  })
})
