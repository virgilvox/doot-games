import type { GameComposition } from '@doot-games/sdk'
import { describe, expect, it } from 'vitest'
import { redactDecks } from '../catalog'
import {
  answerRowFromRow,
  ballparkFromRow,
  binaryFromRow,
  cellarQuestionFromRow,
  cellarRowFromRow,
  choiceFromRow,
  coerceBound,
  deckMatchesPool,
  spotlightRowFromRow,
  factFromRow,
  frameFromRow,
  inlineDecks,
  overUnderFromRow,
  poolRowsFor,
  poolStarter,
  promptFromRow,
  resolveComposition,
  secretFromRow,
  storyFromRow,
  surveyFromRow,
} from './decks'

// Mode-1 binding never calls getBlock, so a blocks-free plugin is fine for those.
const plugin = { manifest: { id: 't', name: 'T', version: '0', author: 'x', capabilities: [] }, blocks: [], defaultConfig: { title: 'T', rounds: [] } } as never

const triviaDeck = {
  columns: [
    { key: 'q', label: 'Question', type: 'text' as const },
    { key: 'pic', label: 'Image', type: 'image' as const },
    { key: 'a', label: 'Answer', type: 'text' as const },
  ],
  rows: [
    { q: 'Q1', pic: 'https://img/1.png', a: 'A1' },
    { q: 'Q2', pic: 'https://img/2.png', a: 'A2' },
    { q: 'Q3', pic: 'https://img/3.png', a: 'A3' },
  ],
}
const cfg = (rounds: GameComposition['rounds'], decks?: GameComposition['decks']): GameComposition => ({ title: 'T', rounds, decks })

describe('inlineDecks', () => {
  it('keeps inline decks and drops references', () => {
    const out = inlineDecks({ a: { inline: triviaDeck }, b: { ref: 'lib_1' } })
    expect(Object.keys(out)).toEqual(['a'])
    expect(out.a).toBe(triviaDeck)
  })
})

describe('promptFromRow (Prompt Deck row -> a single-prompt pool row)', () => {
  it('reads the prompt column, else the first non-empty text cell; null when no text', () => {
    expect(promptFromRow({ prompt: 'hi' })).toEqual({ prompt: 'hi' })
    expect(promptFromRow({ question: 'Q', n: 3 })).toEqual({ prompt: 'Q' }) // any one text column
    expect(promptFromRow({ prompt: '   ', other: 'x' })).toEqual({ prompt: 'x' }) // blank prompt -> first text
    expect(promptFromRow({ n: 5 })).toBeNull()
    expect(promptFromRow({})).toBeNull()
  })
})

describe('typed-pool row mappers (creator deck row -> a game pool row)', () => {
  it('frameFromRow: reads/normalizes a dividing frame, always with an {x} blank', () => {
    expect(frameFromRow({ frame: 'Would you {x} for $1M?' })).toEqual({ frame: 'Would you {x} for $1M?' })
    expect(frameFromRow({ prompt: 'Is it ok to {y}?' })).toEqual({ frame: 'Is it ok to {x}?' }) // other placeholder normalized
    expect(frameFromRow({ dilemma: 'Skydive naked' })).toEqual({ frame: 'Skydive naked {x}' }) // no blank -> appended
    expect(frameFromRow({ n: 3 })).toBeNull()
  })

  it('secretFromRow: a public category + the secret word', () => {
    expect(secretFromRow({ category: 'Animals', word: 'Otter' })).toEqual({ category: 'Animals', word: 'Otter' })
    expect(secretFromRow({ topic: 'Food', secret: 'Bagel' })).toEqual({ category: 'Food', word: 'Bagel' }) // synonyms
    expect(secretFromRow({ a: 'Sports', b: 'Curling' })).toEqual({ category: 'Sports', word: 'Curling' }) // positional fallback
    expect(secretFromRow({ category: 'Only one' })).toBeNull()
  })

  it('factFromRow: a question + its true answer', () => {
    expect(factFromRow({ question: 'A group of owls is a ___', truth: 'parliament' })).toEqual({ question: 'A group of owls is a ___', truth: 'parliament' })
    expect(factFromRow({ q: 'Capital?', a: 'Paris' })).toEqual({ question: 'Capital?', truth: 'Paris' })
    expect(factFromRow({ question: 'no answer' })).toBeNull()
  })

  it('ballparkFromRow: a numeric answer, tolerant of commas, skips non-numbers', () => {
    expect(ballparkFromRow({ prompt: 'How far to the Moon?', answer: '384,400', unit: 'km' })).toEqual({ prompt: 'How far to the Moon?', answer: 384400, unit: 'km', subject: '' })
    expect(ballparkFromRow({ prompt: 'Bones?', answer: 206 })).toEqual({ prompt: 'Bones?', answer: 206, unit: '', subject: '' })
    expect(ballparkFromRow({ prompt: 'No number', answer: 'lots' })).toBeNull()
    expect(ballparkFromRow({ prompt: 'Missing' })).toBeNull()
  })

  it('choiceFromRow: options from a delimited column or numbered columns; correct as index or text', () => {
    expect(choiceFromRow({ prompt: 'Pick', options: 'A|B|C', correct: 2 })).toEqual({ prompt: 'Pick', options: 'A|B|C', correct: 1 }) // 1-based -> 0-based
    expect(choiceFromRow({ question: 'Pick', option1: 'A', option2: 'B', option3: 'C', correct: 'B' })).toEqual({ prompt: 'Pick', options: 'A|B|C', correct: 1 }) // by text
    expect(choiceFromRow({ prompt: 'Pick', options: 'A, B, C', answer: 'C' })).toEqual({ prompt: 'Pick', options: 'A|B|C', correct: 2 }) // comma split + answer synonym
    expect(choiceFromRow({ prompt: 'Pick', options: 'A|B', correct: 9 })).toEqual({ prompt: 'Pick', options: 'A|B', correct: 0 }) // out of range -> 0
    expect(choiceFromRow({ prompt: 'only one', options: 'A' })).toBeNull() // needs >= 2 options
    // A pipe-separated option may itself contain a comma; it must NOT be split apart.
    expect(choiceFromRow({ prompt: 'Pick', options: 'Salt, pepper|Just salt|Neither', correct: 1 })).toEqual({ prompt: 'Pick', options: 'Salt, pepper|Just salt|Neither', correct: 0 })
  })

  it('spotlightRowFromRow: a Truth or Share prompt tagged by kind/tier (defaults truth/mild)', () => {
    expect(spotlightRowFromRow({ prompt: 'Spill it' })).toEqual({ kind: 'truth', tier: 'mild', prompt: 'Spill it' })
    expect(spotlightRowFromRow({ prompt: 'Show a photo', kind: 'share', tier: 'spicy' })).toEqual({ kind: 'share', tier: 'spicy', prompt: 'Show a photo' })
    expect(spotlightRowFromRow({ text: 'Dare', type: 'Photo', spice: 'hot' })).toEqual({ kind: 'share', tier: 'spicy', prompt: 'Dare' })
    expect(spotlightRowFromRow({ kind: 'truth' })).toBeNull()
  })

  it('cellarQuestionFromRow: a Quiz or Die trivia row, with an optional lurid category', () => {
    expect(cellarQuestionFromRow({ category: 'DOOM', question: 'Pick one', options: 'A|B|C', correct: 2 })).toEqual({ cat: 'DOOM', question: 'Pick one', options: 'A|B|C', correct: 1 })
    // A plain Quiz Deck (no category) still works; cat is empty.
    expect(cellarQuestionFromRow({ prompt: 'Pick one', options: 'A|B', correct: 1 })).toEqual({ cat: '', question: 'Pick one', options: 'A|B', correct: 0 })
    expect(cellarQuestionFromRow({ category: 'no question' })).toBeNull()
  })

  it('cellarRowFromRow: routes a `belong`-bearing row to the finale, others to questions', () => {
    // A question row (no belong) maps like a quiz question.
    expect(cellarRowFromRow({ category: 'DOOM', question: 'Pick', options: 'A|B|C', correct: 2 })).toEqual({ cat: 'DOOM', question: 'Pick', options: 'A|B|C', correct: 1 })
    // A finale row (has belong) maps to category + options + the (secret) belong list.
    expect(cellarRowFromRow({ category: 'PLANETS', options: 'Mars|Pluto|Venus', belong: 'Mars|Venus' })).toEqual({ cat: 'PLANETS', options: 'Mars|Pluto|Venus', belong: 'Mars|Venus' })
    expect(cellarRowFromRow({ category: 'X', belong: 'a' })).toBeNull() // finale needs >= 2 options
  })

  it('storyFromRow: keeps a blanks JSON column, else leaves blanks empty for derivation', () => {
    expect(storyFromRow({ template: 'A {x} and a {y}' })).toEqual({ template: 'A {x} and a {y}', blanks: '' })
    expect(storyFromRow({ template: 'A {x}', blanks: '[{"id":"x","label":"A thing"}]' })).toEqual({ template: 'A {x}', blanks: '[{"id":"x","label":"A thing"}]' })
    expect(storyFromRow({ template: 'no blanks here' })).toBeNull()
  })
})

describe('quick-win + new-block row mappers', () => {
  it('answerRowFromRow: a question + its accepted answer(s)', () => {
    expect(answerRowFromRow({ question: 'Capital of Japan?', answers: 'Tokyo' })).toEqual({ prompt: 'Capital of Japan?', answers: 'Tokyo' })
    expect(answerRowFromRow({ prompt: 'X', answer: 'Y' })).toEqual({ prompt: 'X', answers: 'Y' }) // `answer` synonym
    expect(answerRowFromRow({ q: 'Q', extra: 'A' })).toEqual({ prompt: 'Q', answers: 'A' }) // positional fallback
    expect(answerRowFromRow({ question: 'no answer here' })).toBeNull()
  })

  it('binaryFromRow: two distinct choices, by column or position', () => {
    expect(binaryFromRow({ a: 'Fly', b: 'Be invisible' })).toEqual({ a: 'Fly', b: 'Be invisible' })
    expect(binaryFromRow({ left: 'Coffee', right: 'Tea' })).toEqual({ a: 'Coffee', b: 'Tea' })
    expect(binaryFromRow({ one: 'P', two: 'Q' })).toEqual({ a: 'P', b: 'Q' }) // positional
    expect(binaryFromRow({ a: 'Only one' })).toBeNull() // needs two
    expect(binaryFromRow({ a: 'Same', b: 'Same' })).toBeNull() // must differ
  })

  it('overUnderFromRow: an explicit side, a 0/1 index, or computed from threshold + actual', () => {
    expect(overUnderFromRow({ prompt: 'Tall?', correct: 'over' })).toEqual({ prompt: 'Tall?', correct: 0 })
    expect(overUnderFromRow({ question: 'Tall?', answer: 'Under' })).toEqual({ prompt: 'Tall?', correct: 1 })
    expect(overUnderFromRow({ prompt: 'Tall?', correct: 0 })).toEqual({ prompt: 'Tall?', correct: 0 }) // numeric index
    expect(overUnderFromRow({ prompt: 'Pop?', threshold: '30', actual: '37' })).toEqual({ prompt: 'Pop?', correct: 0 }) // 37 > 30 -> over
    expect(overUnderFromRow({ prompt: 'Pop?', threshold: '100', actual: '50' })).toEqual({ prompt: 'Pop?', correct: 1 }) // 50 < 100 -> under
    expect(overUnderFromRow({ prompt: 'Pop?', threshold: '1,000', actual: '2,500' })).toEqual({ prompt: 'Pop?', correct: 0 }) // commas tolerated
    expect(overUnderFromRow({})).toBeNull() // no prompt, no side
    expect(overUnderFromRow({ prompt: 'no side given' })).toBeNull() // a prompt but no resolvable side
  })

  it('surveyFromRow: a question + its board string', () => {
    expect(surveyFromRow({ prompt: 'Name a fruit', answers: 'Apple:30|Banana:25' })).toEqual({ prompt: 'Name a fruit', answers: 'Apple:30|Banana:25' })
    expect(surveyFromRow({ question: 'X', board: 'A|B' })).toEqual({ prompt: 'X', answers: 'A|B' }) // `board` synonym
    expect(surveyFromRow({ prompt: 'no board' })).toBeNull()
  })
})

describe('deckMatchesPool (remix picker compatibility)', () => {
  const optionPool = { defaultRows: [], deckKind: 'quiz' as const, fromRow: choiceFromRow, requires: [['question', 'prompt'], ['options', 'choices', 'a']] }
  const shortAnswer = { defaultRows: [], deckKind: 'quiz' as const, fromRow: factFromRow, requires: [['question', 'prompt'], ['truth', 'answer']] }
  const promptPool = { defaultRows: [], deckKind: 'prompt' as const, fromRow: promptFromRow }
  it('accepts any deck for a pool with no requires (prompt games)', () => {
    expect(deckMatchesPool(['anything'], promptPool)).toBe(true)
    expect(deckMatchesPool([], promptPool)).toBe(true)
  })
  it('requires every column group to be satisfied (by synonym), case-insensitive', () => {
    expect(deckMatchesPool(['Question', 'Options', 'correct'], optionPool)).toBe(true)
    expect(deckMatchesPool(['prompt', 'a', 'b'], optionPool)).toBe(true) // 'a' is an options synonym
    expect(deckMatchesPool(['question', 'truth'], optionPool)).toBe(false) // a short-answer deck: no options
  })
  it('keeps a multiple-choice deck out of a short-answer game and vice versa', () => {
    expect(deckMatchesPool(['question', 'options', 'correct'], shortAnswer)).toBe(false) // no truth/answer
    expect(deckMatchesPool(['question', 'truth'], shortAnswer)).toBe(true)
  })
})

describe('poolStarter (a small editable starter from the official pool)', () => {
  it('returns the primary text column and first n values for a single-column prompt pool', () => {
    const pool = { defaultRows: [{ prompt: 'A' }, { prompt: 'B' }, { prompt: 'C' }], deckKind: 'prompt' as const, fromRow: promptFromRow }
    const s = poolStarter(pool, 2)
    expect(s).toEqual({ single: true, key: 'prompt', values: ['A', 'B'] })
  })
  it('treats a Mad-Libs-style {template, blanks} pool as single (blanks is a derived helper)', () => {
    const pool = { defaultRows: [{ template: 'A {x}', blanks: '[]' }, { template: 'B {y}', blanks: '[]' }], deckKind: 'generic' as const, fromRow: storyFromRow }
    const s = poolStarter(pool, 5)
    expect(s.single).toBe(true)
    expect(s.key).toBe('template')
    expect(s.values).toEqual(['A {x}', 'B {y}'])
  })
  it('reports a multi-column (quiz) pool as not single, so the UI routes to the picker', () => {
    const pool = { defaultRows: [{ prompt: 'Q', options: 'A|B', correct: 0 }], deckKind: 'quiz' as const, fromRow: choiceFromRow }
    expect(poolStarter(pool).single).toBe(false)
  })
  it('dedupes and skips empties', () => {
    const pool = { defaultRows: [{ prompt: 'A' }, { prompt: 'A' }, { prompt: '  ' }, { prompt: 'B' }], deckKind: 'prompt' as const, fromRow: promptFromRow }
    expect(poolStarter(pool, 6).values).toEqual(['A', 'B'])
  })
})

describe('poolRowsFor (creator deck -> pool game rows)', () => {
  const pool = { defaultRows: [{ prompt: 'D1' }, { prompt: 'D2' }], deckKind: 'prompt' as const, fromRow: promptFromRow }
  const deck = (rows: Array<Record<string, string | number>>) => ({ columns: [{ key: 'prompt', label: 'P', type: 'text' as const }], rows })
  it('replaces the built-in pool by default', () => {
    expect(poolRowsFor(pool, deck([{ prompt: 'A' }, { prompt: 'B' }]))).toEqual([{ prompt: 'A' }, { prompt: 'B' }])
  })
  it('appends to the built-in pool when merge=append', () => {
    expect(poolRowsFor({ ...pool, merge: 'append' }, deck([{ prompt: 'A' }]))).toEqual([{ prompt: 'D1' }, { prompt: 'D2' }, { prompt: 'A' }])
  })
  it('falls back to defaultRows when the deck maps to nothing (garbage or empty)', () => {
    expect(poolRowsFor(pool, deck([{ n: 1 }]))).toEqual(pool.defaultRows)
    expect(poolRowsFor(pool, deck([]))).toEqual(pool.defaultRows)
  })
})

describe('resolveComposition', () => {
  it('passes plain rounds through unchanged (no-op)', () => {
    const config = cfg([{ block: 'poll', content: { prompt: 'P', options: [] } }])
    const out = resolveComposition(plugin, config, 'seed')
    expect(out.rounds).toEqual(config.rounds)
    expect((out as { decks?: unknown }).decks).toBeUndefined() // decks resolved away
  })

  it('preserves config groups/settings and round metadata (passthrough round)', () => {
    const config: GameComposition = {
      title: 'T',
      rounds: [{ block: 'rate', content: { prompt: 'A' }, name: 'My round', group: 'g1', inResults: false, showStandings: false }],
      groups: [{ id: 'g1', name: 'Section', combineRatings: true }],
      settings: { timers: false, resultsOrder: ['awards', 'leaderboard'] },
    }
    const out = resolveComposition(plugin, config, 'seed')
    expect(out.groups).toEqual(config.groups)
    expect(out.settings).toEqual(config.settings)
    expect(out.rounds[0]).toMatchObject({ name: 'My round', group: 'g1', inResults: false, showStandings: false })
  })

  it('remaps from / fromShares.from past a drawn round to the last copy of their source', () => {
    const d = { d: { inline: triviaDeck } }
    const config = cfg(
      [
        { block: 'quip', content: { prompt: '' }, bindings: { prompt: { deck: 'd', column: 'q' } }, draw: 3 }, // 0 -> 0..2
        { block: 'collect', content: { prompt: 'Snap' } }, // 1 -> 3
        { block: 'vote', content: {}, from: [0] }, // 2 -> 4, judges the last quip copy
        { block: 'rate', content: { prompt: '' }, fromShares: { from: 1, field: 'image' } }, // 3 -> 5
        { block: 'poll', content: {}, from: [9] }, // out of range: left alone
      ],
      d,
    )
    const out = resolveComposition(plugin, config, 'seed').rounds
    expect(out).toHaveLength(7)
    expect(out[4]?.from).toEqual([2])
    expect(out[5]?.fromShares).toMatchObject({ from: 3, field: 'image' })
    expect(out[6]?.from).toEqual([9])
    // Static copies gain no `from` of their own.
    expect(out[1]?.from).toBeUndefined()
    // The authored config is not mutated.
    expect(config.rounds[2]?.from).toEqual([0])
  })

  it('preserves round metadata on a deck-expanded round', () => {
    const config: GameComposition = {
      title: 'T',
      rounds: [
        {
          block: 'guess',
          content: { prompt: '', options: [], timer: 20 },
          bindings: { prompt: { deck: 'd', column: 'q' } },
          group: 'g1',
          inResults: false,
        },
      ],
      decks: { d: { inline: triviaDeck } },
      groups: [{ id: 'g1', name: 'Section' }],
    }
    const out = resolveComposition(plugin, config, 'seed')
    expect(out.rounds[0]).toMatchObject({ group: 'g1', inResults: false })
    expect(out.groups).toEqual(config.groups)
    // The deck binding still applied, so metadata didn't clobber resolution.
    expect(['Q1', 'Q2', 'Q3']).toContain((out.rounds[0]!.content as { prompt: string }).prompt)
  })

  it('binds a single field from a drawn row', () => {
    const config = cfg(
      [{ block: 'guess', content: { prompt: '', options: [], timer: 20 }, bindings: { prompt: { deck: 'd', column: 'q' } } }],
      { d: { inline: triviaDeck } },
    )
    const out = resolveComposition(plugin, config, 'seed')
    expect(out.rounds).toHaveLength(1)
    expect(['Q1', 'Q2', 'Q3']).toContain((out.rounds[0]!.content as { prompt: string }).prompt)
    // The authored timer (a non-bound field) is preserved.
    expect((out.rounds[0]!.content as { timer: number }).timer).toBe(20)
  })

  it('keeps fields bound to the same deck correlated to ONE row', () => {
    const config = cfg(
      [
        {
          block: 'guess',
          content: { prompt: '', image: '', subject: '', options: [] },
          bindings: { prompt: { deck: 'd', column: 'q' }, image: { deck: 'd', column: 'pic' }, subject: { deck: 'd', column: 'a' } },
        },
      ],
      { d: { inline: triviaDeck } },
    )
    const c = resolveComposition(plugin, config, 'seed').rounds[0]!.content as { prompt: string; image: string; subject: string }
    // The three filled fields must come from the SAME row (correlation), not a mix.
    expect(triviaDeck.rows).toContainEqual({ q: c.prompt, pic: c.image, a: c.subject })
  })

  it('draws N distinct rows into N rounds (and is deterministic by seed)', () => {
    const config = cfg(
      [{ block: 'guess', content: { prompt: '', options: [] }, draw: 3, bindings: { prompt: { deck: 'd', column: 'q' } } }],
      { d: { inline: triviaDeck } },
    )
    const prompts = () => resolveComposition(plugin, config, 'room-A').rounds.map((r) => (r.content as { prompt: string }).prompt)
    expect(prompts()).toHaveLength(3)
    expect([...prompts()].sort()).toEqual(['Q1', 'Q2', 'Q3']) // all three, distinct
    expect(prompts()).toEqual(prompts()) // deterministic
  })

  it('cycles rows when draw exceeds the deck size, and clamps to 50 rounds', () => {
    const small = { columns: [{ key: 'q', label: 'Q', type: 'text' as const }], rows: [{ q: 'only' }] }
    const config = cfg(
      [{ block: 'poll', content: { prompt: '' }, draw: 60, bindings: { prompt: { deck: 'd', column: 'q' } } }],
      { d: { inline: small } },
    )
    const out = resolveComposition(plugin, config, 'seed')
    expect(out.rounds).toHaveLength(50) // clamped
    expect((out.rounds[0]!.content as { prompt: string }).prompt).toBe('only') // cycled
  })

  it('leaves an authored value when the deck or column is missing', () => {
    const config = cfg(
      [{ block: 'poll', content: { prompt: 'authored' }, bindings: { prompt: { deck: 'nope', column: 'q' } } }],
      { d: { inline: triviaDeck } },
    )
    expect((resolveComposition(plugin, config, 'seed').rounds[0]!.content as { prompt: string }).prompt).toBe('authored')
  })

  it('sets a nested dotted path (e.g. options.0.label)', () => {
    const config = cfg(
      [{ block: 'guess', content: { prompt: 'P', options: [{ id: 'o0', label: '' }, { id: 'o1', label: 'b' }] }, bindings: { 'options.0.label': { deck: 'd', column: 'q' } } }],
      { d: { inline: triviaDeck } },
    )
    const opts = (resolveComposition(plugin, config, 'seed').rounds[0]!.content as { options: Array<{ label: string }> }).options
    expect(['Q1', 'Q2', 'Q3']).toContain(opts[0]!.label)
    expect(opts[1]!.label).toBe('b') // untouched
  })

  it('redaction → resolution: an answer-bound column is the real value for the owner but null after redactDecks (invariant #3)', () => {
    // A guess round whose `correct` answer is pulled from a deck column.
    const answerDeck = {
      columns: [
        { key: 'q', label: 'Q', type: 'text' as const },
        { key: 'ans', label: 'Answer', type: 'text' as const },
      ],
      rows: [{ q: 'Capital of France?', ans: 'Paris' }],
    }
    const rounds = [
      {
        block: 'guess',
        content: { prompt: '', correct: 0, options: [{ label: 'Rome' }, { label: 'Paris' }] },
        bindings: { prompt: { deck: 'd', column: 'q' }, correct: { deck: 'd', column: 'ans' } },
      },
    ]
    // Owner sees the real answer (so the host can withhold it, then reveal it).
    const owner = resolveComposition(plugin, cfg(rounds, { d: { inline: answerDeck } }), 'seed')
    // (coerced to the option index: a raw "Paris" in `correct` scored nobody).
    expect((owner.rounds[0]!.content as { correct: number }).correct).toBe(1)

    // A non-owner gets the redacted decks; the answer column is nulled, so the
    // resolved round carries no answer. The prompt (a non-answer column) survives.
    const redacted = redactDecks(rounds as never, { d: { inline: answerDeck } } as never)
    const viewer = resolveComposition(plugin, cfg(rounds, redacted as never), 'seed')
    expect((viewer.rounds[0]!.content as { correct: string | null }).correct).toBeNull()
    expect((viewer.rounds[0]!.content as { prompt: string }).prompt).toBe('Capital of France?')
  })

  it('mode 2: builds whole content from a row via the block pool descriptor', () => {
    const poolBlock = {
      kind: 'q',
      name: 'Q',
      contentSchema: {} as never,
      defaultContent: () => ({}),
      emptyInput: () => ({}),
      PlayerInput: {} as never,
      HostDisplay: {} as never,
      pool: { fromRow: (row: Record<string, string | number>, s: { timer?: number }) => ({ prompt: row.q, answer: row.a, timer: s.timer ?? 30 }) },
    } as never
    const poolPlugin = { manifest: { id: 'p', name: 'P', version: '0', author: 'x', capabilities: [] }, blocks: [poolBlock], defaultConfig: { title: 'P', rounds: [] } } as never
    const config = cfg([{ block: 'q', content: { timer: 45 }, draw: 2, pool: { deck: 'd' } }], { d: { inline: triviaDeck } })
    const out = resolveComposition(poolPlugin, config, 'seed')
    expect(out.rounds).toHaveLength(2)
    for (const r of out.rounds) {
      const c = r.content as { prompt: string; answer: string; timer: number }
      expect(triviaDeck.rows).toContainEqual({ q: c.prompt, pic: expect.any(String), a: c.answer }) // prompt+answer from one row
      expect(c.timer).toBe(45) // shared setting merged
    }
  })
})

// A bound deck cell used to be copied raw, so `correct: "Paris"` reached the answer
// key: the reveal read "The answer was ." and nobody scored. And the Decks by Doot
// "Correct (1 = first option)" column shifted every answer one option late.
describe('bound answer fields are coerced to the field type', () => {
  const guess = (correct: string | number) => {
    const config = {
      title: 'T',
      rounds: [
        {
          block: 'guess',
          content: { prompt: 'Capital?', options: [{ label: 'Paris' }, { label: 'Tokyo' }, { label: 'Berlin' }], correct: 0 },
          bindings: { correct: { deck: 'd', column: 'ans' } },
        },
      ],
      decks: { d: { inline: { columns: [{ key: 'ans', label: 'Ans', type: 'text' }], rows: [{ ans: correct }] } } },
    } as unknown as GameComposition
    return (resolveComposition(plugin, config, 'seed').rounds[0]!.content as { correct: unknown }).correct
  }

  it('matches an option label, case-insensitively', () => {
    expect(guess('tokyo')).toBe(1)
  })
  it('reads a number as 1-based, the deck convention', () => {
    expect(guess(3)).toBe(2)
    expect(guess('1')).toBe(0)
  })
  it('reads a number before a label, like the pool path (choiceFromRow)', () => {
    const numeric = (correct: string) =>
      (
        resolveComposition(
          plugin,
          {
            title: 'T',
            rounds: [
              {
                block: 'guess',
                content: { prompt: 'Q', options: ['0', '1', '2', '3'].map((label) => ({ label })), correct: 0 },
                bindings: { correct: { deck: 'd', column: 'ans' } },
              },
            ],
            decks: { d: { inline: { columns: [], rows: [{ ans: correct }] } } },
          } as unknown as GameComposition,
          'seed',
        ).rounds[0]!.content as { correct: unknown }
      ).correct
    // "3" is the third option (1-based), not the option labelled "3".
    expect(numeric('3')).toBe(2)
    expect(choiceFromRow({ prompt: 'Q', options: '0|1|2|3', correct: '3' })?.correct).toBe(2)
  })
  it('leaves an unresolvable answer missing (so the lobby warns) instead of grading option A', () => {
    expect(guess('Pariss')).toBe(-1)
    expect(guess(9)).toBe(-1)
  })
  it('sees options bound from the same row', () => {
    const config = {
      title: 'T',
      rounds: [
        {
          block: 'guess',
          content: { prompt: 'Q', options: [{ label: '' }, { label: '' }], correct: 0 },
          bindings: {
            correct: { deck: 'd', column: 'ans' },
            'options.0.label': { deck: 'd', column: 'a' },
            'options.1.label': { deck: 'd', column: 'b' },
          },
        },
      ],
      decks: { d: { inline: { columns: [], rows: [{ a: 'Red', b: 'Blue', ans: 'blue' }] } } },
    } as unknown as GameComposition
    expect((resolveComposition(plugin, config, 'seed').rounds[0]!.content as { correct: number }).correct).toBe(1)
  })
  it('turns a numeric text cell into a number for a numeric field, keeping the authored one if it is not', () => {
    expect(coerceBound({ answer: 0 }, 'answer', 0, '1,234')).toBe(1234)
    expect(coerceBound({ answer: 0 }, 'answer', 7, 'lots')).toBe(7)
    // An answer key with a blank: unreadable means missing, not the authored default.
    expect(coerceBound({ answer: 0 }, 'answer', 0, 'lots', null)).toBe(null)
    expect(coerceBound({ prompt: '' }, 'prompt', '', 'France')).toBe('France')
  })
})
