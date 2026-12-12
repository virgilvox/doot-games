import { describe, expect, it } from 'vitest'
import { surveyBlock } from './block'
import { type SurveyAnswer, type SurveyInput, parseBoard, scoreSurvey, surveyMatches } from './logic'

const board: SurveyAnswer[] = [
  { text: 'Pepperoni', points: 35 },
  { text: 'Cheese', points: 25 },
  { text: 'Mushroom', points: 15 },
]

describe('scoreSurvey', () => {
  it('awards the points of each distinct board answer a player finds', () => {
    const inputs = new Map<string, SurveyInput>([
      ['A', { guesses: ['Pepperoni', 'Cheese'] }], // 35 + 25
      ['B', { guesses: ['mushroom'] }], // 15 (folded match)
      ['C', { guesses: ['Pineapple'] }], // not on the board -> 0
    ])
    const { scores, hits } = scoreSurvey(board, inputs)
    expect(scores.get('A')).toBe(60)
    expect(scores.get('B')).toBe(15)
    expect(scores.get('C')).toBeUndefined()
    expect(hits).toEqual([1, 1, 1]) // each found once
  })

  it('never double-counts the same board answer from two guesses', () => {
    const inputs = new Map<string, SurveyInput>([['A', { guesses: ['Cheese', 'cheese', 'CHEESE'] }]])
    const { scores, hits } = scoreSurvey(board, inputs)
    expect(scores.get('A')).toBe(25)
    expect(hits[1]).toBe(1)
  })

  it('forgives a small typo via the shared fuzzy matcher', () => {
    const inputs = new Map<string, SurveyInput>([['A', { guesses: ['Peperoni'] }]]) // 1 typo
    expect(scoreSurvey(board, inputs).scores.get('A')).toBe(35)
  })

  it('ignores empty guesses', () => {
    const inputs = new Map<string, SurveyInput>([['A', { guesses: ['', '  ', 'Cheese'] }]])
    expect(scoreSurvey(board, inputs).scores.get('A')).toBe(25)
  })
})

describe('scoreSurvey: which board answer a guess gets', () => {
  const produce: SurveyAnswer[] = [
    { text: 'Pears', points: 30 },
    { text: 'Peas', points: 20 },
  ]

  it('credits the exact answer, not a higher-ranked near miss', () => {
    // "Peas" is one letter from "Pears"; it used to score 30 as Pears.
    const r = scoreSurvey(produce, new Map([['A', { guesses: ['Peas'] }]]))
    expect(r.scores.get('A')).toBe(20)
    expect(r.hits).toEqual([0, 1])
  })

  it('credits both when both are named (it used to score 30, not 50)', () => {
    const r = scoreSurvey(produce, new Map([['A', { guesses: ['Pears', 'Peas'] }]]))
    expect(r.scores.get('A')).toBe(50)
    expect(r.hits).toEqual([1, 1])
  })

  it('lets a typo claim only an answer nobody named exactly', () => {
    expect([...surveyMatches(produce, ['Peas', 'Pearz'])].sort()).toEqual([0, 1])
    expect([...surveyMatches(produce, ['Peas', 'Peas'])]).toEqual([1])
  })

  it('counts only the first guessCount distinct guesses', () => {
    const board4: SurveyAnswer[] = [
      { text: 'Apple', points: 10 },
      { text: 'Banana', points: 10 },
      { text: 'Cherry', points: 10 },
      { text: 'Date', points: 10 },
    ]
    const ten = ['Apple', 'Banana', 'Cherry', 'Date', 'x', 'y', 'z', 'w', 'v', 'u']
    expect(scoreSurvey(board4, new Map([['A', { guesses: ten }]]), 3).scores.get('A')).toBe(30)
    // A repeat or a blank does not use up a guess.
    expect(scoreSurvey(board4, new Map([['A', { guesses: ['apple', 'Apple', '', 'Date'] }]]), 2).scores.get('A')).toBe(20)
  })
})

describe('parseBoard', () => {
  it('reads explicit points and falls back to rank-based points', () => {
    expect(parseBoard('Pepperoni:35 | Cheese:25')).toEqual([
      { text: 'Pepperoni', points: 35 },
      { text: 'Cheese', points: 25 },
    ])
    // Bare entries get descending rank points (first = highest).
    const ranked = parseBoard('A | B | C')
    expect(ranked.map((a) => a.points)).toEqual([15, 10, 5])
  })
  it('handles a colon inside the answer text (uses the LAST colon for points)', () => {
    expect(parseBoard('Ratio 1:1:10')).toEqual([{ text: 'Ratio 1:1', points: 10 }])
  })
  it('is empty for empty input', () => {
    expect(parseBoard('')).toEqual([])
  })
})

describe('survey block enforces the guess limit', () => {
  it('scores only guessCount guesses in the aggregate and the reveal', () => {
    const content = { ...surveyBlock.defaultContent(), guessCount: 1 }
    const inputs = new Map<string, SurveyInput>([['A', { guesses: ['Pepperoni', 'Cheese'] }]])
    const players = [{ id: 'A', name: 'Ada', joinedAtIndex: 0 }]
    const frag = surveyBlock.aggregate!({
      rounds: [{ index: 0, content }],
      inputsFor: () => inputs,
      answerFor: () => ({ answers: content.answers }),
      players,
    })
    expect(frag.leaderboard?.[0]?.score).toBe(35)
    const reveal = surveyBlock.revealSummary!({ content, inputs, answer: { answers: content.answers }, players }) as {
      hits: number[]
    }
    expect(reveal.hits.slice(0, 2)).toEqual([1, 0])
  })
})
