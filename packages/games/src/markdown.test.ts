import { describe, expect, it } from 'vitest'
import { accuseBlock } from './blocks/accuse/block'
import { answerBlock } from './blocks/answer/block'
import { categoriesBlock } from './blocks/categories/block'
import { spectrumBlock } from './blocks/spectrum/block'
import { surveyBlock } from './blocks/survey/block'
import { wagerBlock } from './blocks/wager/block'
import { ballparkBlock } from './blocks/ballpark/block'
import { buzzerBlock } from './blocks/buzzer/block'
import { drawBlock } from './blocks/draw/block'
import { drawVoteBlock } from './blocks/drawvote/block'
import { fakerBlock } from './blocks/faker/block'
import { fibBlock } from './blocks/fibvote/block'
import { fillBlock } from './blocks/fill/block'
import { guessBlock } from './blocks/guess/block'
import { hivemindBlock } from './blocks/hivemind/block'
import { mostLikelyBlock } from './blocks/mostlikely/block'
import { pollBlock } from './blocks/poll/block'
import { quipBlock } from './blocks/quip/block'
import { rankBlock } from './blocks/rank/block'
import { rateBlock } from './blocks/rate/block'
import { splitBlock } from './blocks/split/block'
import { tierBlock } from './blocks/tier/block'
import { voteBlock } from './blocks/vote/block'
import { parseMarkdownGame } from './markdown'
import { resolveComposition } from './runtime/decks'

const NO_BLOCKS_PLUGIN = { manifest: { id: 't', name: 'T', version: '0', author: 'x', capabilities: [] }, blocks: [], defaultConfig: { title: 'T', rounds: [] } } as never

const SCHEMAS: Record<string, { safeParse: (c: unknown) => { success: boolean } }> = {
  guess: guessBlock.contentSchema,
  answer: answerBlock.contentSchema,
  categories: categoriesBlock.contentSchema,
  survey: surveyBlock.contentSchema,
  spectrum: spectrumBlock.contentSchema,
  wager: wagerBlock.contentSchema,
  rate: rateBlock.contentSchema,
  poll: pollBlock.contentSchema,
  rank: rankBlock.contentSchema,
  tier: tierBlock.contentSchema,
  draw: drawBlock.contentSchema,
  drawvote: drawVoteBlock.contentSchema,
  hivemind: hivemindBlock.contentSchema,
  mostlikely: mostLikelyBlock.contentSchema,
  ballpark: ballparkBlock.contentSchema,
  buzzer: buzzerBlock.contentSchema,
  quip: quipBlock.contentSchema,
  vote: voteBlock.contentSchema,
  fibvote: fibBlock.contentSchema,
  fill: fillBlock.contentSchema,
  split: splitBlock.contentSchema,
  faker: fakerBlock.contentSchema,
  accuse: accuseBlock.contentSchema,
}

const SAMPLE = `# Movie Night
theme: cyber

## guess
subject: Round 1
prompt: Who directed Inception?
image: https://example.com/x.jpg
timer: 25
- Christopher Nolan (correct)
- Steven Spielberg
- Quentin Tarantino

## rate
prompt: Rate the popcorn
categories: Flavor, Crunch
scale: 1-5

## poll
prompt: Best snack?
- Popcorn
- Candy
- Nachos

## rank
prompt: Rank these movies
- Inception
- The Matrix
- Interstellar

## draw
prompt: Draw the villain
timer: none
`

describe('parseMarkdownGame', () => {
  it('parses title, theme, and one round per heading', () => {
    const game = parseMarkdownGame(SAMPLE)
    expect(game.title).toBe('Movie Night')
    expect(game.themeId).toBe('cyber')
    expect(game.rounds.map((r) => r.block)).toEqual(['guess', 'rate', 'poll', 'rank', 'draw'])
    expect(game.warnings).toEqual([])
  })

  it('produces content that validates against every block schema', () => {
    const game = parseMarkdownGame(SAMPLE)
    for (const round of game.rounds) {
      const result = SCHEMAS[round.block]!.safeParse(round.content)
      expect(result.success, `${round.block} content should validate`).toBe(true)
    }
  })

  it('reads guess options, the correct flag, and the timer', () => {
    const { rounds } = parseMarkdownGame(SAMPLE)
    const guess = rounds[0]!.content as { options: Array<{ label: string }>; correct: number; timer: number | null }
    expect(guess.options.map((o) => o.label)).toEqual(['Christopher Nolan', 'Steven Spielberg', 'Quentin Tarantino'])
    expect(guess.correct).toBe(0)
    expect(guess.timer).toBe(25)
  })

  it('reads rate categories and a numeric scale; "none" timer becomes null', () => {
    const { rounds } = parseMarkdownGame(SAMPLE)
    const rate = rounds[1]!.content as { categories: Array<{ label: string }>; scale: { kind: string; min?: number; max?: number } }
    expect(rate.categories.map((c) => c.label)).toEqual(['Flavor', 'Crunch'])
    expect(rate.scale).toMatchObject({ kind: 'numeric', min: 1, max: 5 })
    const draw = rounds[4]!.content as { timer: number | null }
    expect(draw.timer).toBeNull()
  })

  it('parses a letter-grade scale into ordered levels', () => {
    const { rounds } = parseMarkdownGame('## rate\nprompt: Grade it\ncategories: Overall\nscale: F, D, C, B, A')
    const rate = rounds[0]!.content as { scale: { kind: string; levels?: Array<{ label: string; value: number }> } }
    expect(rate.scale.kind).toBe('levels')
    expect(rate.scale.levels?.map((l) => l.label)).toEqual(['F', 'D', 'C', 'B', 'A'])
  })

  it('expands a draw round with vote:true into draw + drawvote', () => {
    const { rounds, warnings } = parseMarkdownGame(
      '## draw\nprompt: Draw your nemesis\nvote: true\nvotetimer: 25',
    )
    expect(rounds.map((r) => r.block)).toEqual(['draw', 'drawvote'])
    // The draw round hides its live gallery so the vote gallery is a surprise.
    expect((rounds[0]!.content as { liveGallery: boolean }).liveGallery).toBe(false)
    // The drawvote derives from the prior round (no explicit `from` needed).
    expect(rounds[1]!.from).toBeUndefined()
    expect((rounds[1]!.content as { timer: number | null }).timer).toBe(25)
    // Both rounds validate against their block schemas.
    expect(drawBlock.contentSchema.safeParse(rounds[0]!.content).success).toBe(true)
    expect(drawVoteBlock.contentSchema.safeParse(rounds[1]!.content).success).toBe(true)
    expect(warnings).toEqual([])
  })

  it('leaves a plain draw round (no vote) with its live gallery on', () => {
    const { rounds } = parseMarkdownGame('## draw\nprompt: Draw a cat')
    expect(rounds.map((r) => r.block)).toEqual(['draw'])
    expect((rounds[0]!.content as { liveGallery: boolean }).liveGallery).toBe(true)
  })

  it('parses the new standalone blocks (hivemind, mostlikely, ballpark)', () => {
    const { rounds, warnings } = parseMarkdownGame(
      [
        '# Mixed',
        '## hivemind',
        'prompt: Name a fruit',
        'timer: 25',
        '## most likely', // multi-word heading normalizes to the mostlikely block
        'prompt: Most likely to oversleep',
        '## ballpark',
        'prompt: How many bones in the body?',
        'unit: bones',
        'answer: 206',
      ].join('\n'),
    )
    expect(rounds.map((r) => r.block)).toEqual(['hivemind', 'mostlikely', 'ballpark'])
    expect(warnings).toEqual([])
    // Each validates against its block schema.
    for (const round of rounds) expect(SCHEMAS[round.block]!.safeParse(round.content).success).toBe(true)
    expect((rounds[0]!.content as { timer: number | null }).timer).toBe(25)
    const bp = rounds[2]!.content as { answer: number; unit: string }
    expect(bp.answer).toBe(206)
    expect(bp.unit).toBe('bones')
  })

  it('parses a buzzer round with points and the correct flag', () => {
    const { rounds, warnings } = parseMarkdownGame(
      '## buzzer\nprompt: Closest planet to the Sun?\npoints: 200\n- Mercury (correct)\n- Venus',
    )
    expect(rounds.map((r) => r.block)).toEqual(['buzzer'])
    const c = rounds[0]!.content as { points: number; correct: number; options: Array<{ label: string }> }
    expect(c.points).toBe(200)
    expect(c.correct).toBe(0)
    expect(c.options.map((o) => o.label)).toEqual(['Mercury', 'Venus'])
    expect(SCHEMAS.buzzer!.safeParse(rounds[0]!.content).success).toBe(true)
    expect(warnings).toEqual([])
  })

  it('expands quip into quip + vote (Write & Vote)', () => {
    const { rounds, warnings } = parseMarkdownGame('## quip\nprompt: Worst boat name\nvoteprompt: Pick the winner')
    expect(rounds.map((r) => r.block)).toEqual(['quip', 'vote'])
    expect((rounds[1]!.content as { prompt: string }).prompt).toBe('Pick the winner')
    expect(rounds[1]!.from).toBeUndefined() // derives from the prior round
    for (const r of rounds) expect(SCHEMAS[r.block]!.safeParse(r.content).success).toBe(true)
    expect(warnings).toEqual([])
  })

  it('carries an image on a quip make round (Caption This)', () => {
    const { rounds } = parseMarkdownGame('## quip\nprompt: Caption this\nimage: https://example.com/meme.jpg\nvoteprompt: Funniest wins')
    expect(rounds.map((r) => r.block)).toEqual(['quip', 'vote'])
    expect((rounds[0]!.content as { image: string }).image).toBe('https://example.com/meme.jpg')
    for (const r of rounds) expect(SCHEMAS[r.block]!.safeParse(r.content).success).toBe(true)
  })

  it('expands quip with truth into quip + fibvote (Lie Detector)', () => {
    const { rounds } = parseMarkdownGame('## quip\nprompt: How tall is the Eiffel Tower?\ntruth: 330 metres')
    expect(rounds.map((r) => r.block)).toEqual(['quip', 'fibvote'])
    expect((rounds[1]!.content as { truth: string }).truth).toBe('330 metres')
    for (const r of rounds) expect(SCHEMAS[r.block]!.safeParse(r.content).success).toBe(true)
  })

  it('expands fill into fill + vote with blanks auto-extracted from the template', () => {
    const { rounds, warnings } = parseMarkdownGame(
      '## fill\ntemplate: The {animal} learned to {verb}.\n- animal: an animal',
    )
    expect(rounds.map((r) => r.block)).toEqual(['fill', 'vote'])
    const fill = rounds[0]!.content as { blanks: Array<{ id: string; label: string }>; showTemplate: boolean }
    expect(fill.blanks.map((b) => b.id)).toEqual(['animal', 'verb'])
    expect(fill.blanks[0]!.label).toBe('an animal') // from the hint line
    expect(fill.blanks[1]!.label).toBe('Verb') // auto-prettified
    expect(fill.showTemplate).toBe(false) // Mad Libs is blind
    for (const r of rounds) expect(SCHEMAS[r.block]!.safeParse(r.content).success).toBe(true)
    expect(warnings).toEqual([])
  })

  it('expands fill with split:true into fill + split (Would You & Split)', () => {
    const { rounds } = parseMarkdownGame('## fill\nsplit: true\ntemplate: Would you {action} for {amount}?')
    expect(rounds.map((r) => r.block)).toEqual(['fill', 'split'])
    expect((rounds[0]!.content as { showTemplate: boolean }).showTemplate).toBe(true) // visible dilemma
    for (const r of rounds) expect(SCHEMAS[r.block]!.safeParse(r.content).success).toBe(true)
  })

  it('parses game-level metadata from the spec header', () => {
    const g = parseMarkdownGame(
      [
        '# My Party',
        'theme: cyber',
        'description: A wild night.',
        'visibility: public',
        'remixable: yes',
        'cover: https://img.example/c.jpg',
        'tags: trivia, party, mixed',
        '## poll',
        'prompt: P',
        '- A',
        '- B',
      ].join('\n'),
    )
    expect(g.themeId).toBe('cyber')
    expect(g.description).toBe('A wild night.')
    expect(g.visibility).toBe('public')
    expect(g.forkable).toBe(true)
    expect(g.coverImage).toBe('https://img.example/c.jpg')
    expect(g.tags).toEqual(['trivia', 'party', 'mixed'])
  })

  it('maps "published: yes" to public and leaves visibility unset when absent', () => {
    expect(parseMarkdownGame('# G\npublished: yes\n## poll\nprompt: P\n- A\n- B').visibility).toBe('public')
    expect(parseMarkdownGame('# G\n## poll\nprompt: P\n- A\n- B').visibility).toBeUndefined()
  })

  it('expands ## faker into faker + accuse (Hidden Faker), withholding the word from the public config', () => {
    const { rounds } = parseMarkdownGame('## faker\ncategory: In the kitchen\nword: Toaster')
    expect(rounds.map((r) => r.block)).toEqual(['faker', 'accuse'])
    const faker = rounds[0]!.content as { category: string; word: string }
    expect(faker).toMatchObject({ category: 'In the kitchen', word: 'Toaster' })
    for (const r of rounds) expect(SCHEMAS[r.block]!.safeParse(r.content).success).toBe(true)
  })

  it('parses a "## deck" block into config decks (header + rows via parseSheet)', () => {
    const g = parseMarkdownGame('# T\n## deck capitals\ncountry, capital\nFrance, Paris\nJapan, Tokyo\n## poll\nprompt: P\n- a\n- b')
    const d = (g.decks?.capitals as { inline: { columns: Array<{ key: string }>; rows: unknown[] } }).inline
    expect(d.columns.map((c) => c.key)).toEqual(['country', 'capital'])
    expect(d.rows).toEqual([
      { country: 'France', capital: 'Paris' },
      { country: 'Japan', capital: 'Tokyo' },
    ])
  })

  it('parses a "## deck" block with a "link:" line into a library reference', () => {
    const g = parseMarkdownGame('# T\n## deck trivia\nlink: lib_ab12cd34ef56\n## guess\nprompt: Q\ndraw: 3\nbind: prompt = trivia.question')
    expect(g.decks?.trivia).toEqual({ ref: 'lib_ab12cd34ef56' })
    // The round still carries its draw/bindings; the ref resolves to inline at serve.
    expect(g.rounds[0]!.draw).toBe(3)
  })

  it('parses round draw/bind into the round additions', () => {
    const g = parseMarkdownGame('## deck d\nx\nv1\nv2\n## poll\nprompt: P\ndraw: 2\nbind: prompt = d.x\n- a\n- b')
    const r = g.rounds[0]!
    expect(r.draw).toBe(2)
    expect(r.bindings).toEqual({ prompt: { deck: 'd', column: 'x' } })
  })

  it('resolves a deck-backed markdown game end to end (parse -> resolveComposition)', () => {
    const g = parseMarkdownGame('## deck d\ncity\nParis\nTokyo\n## poll\nprompt: placeholder\ndraw: 2\nbind: prompt = d.city\n- yes\n- no')
    const out = resolveComposition(NO_BLOCKS_PLUGIN, { title: g.title, rounds: g.rounds, decks: g.decks }, 'seed')
    expect(out.rounds).toHaveLength(2)
    const prompts = out.rounds.map((r) => (r.content as { prompt: string }).prompt)
    expect([...prompts].sort()).toEqual(['Paris', 'Tokyo']) // both cities drawn, distinct
    // the authored options are preserved on each drawn round
    expect((out.rounds[0]!.content as { options: Array<{ label: string }> }).options.map((o) => o.label)).toEqual(['yes', 'no'])
  })

  it('warns when deck fields are used on a two-phase block (unsupported for now)', () => {
    const g = parseMarkdownGame('## deck d\nx\nv1\n## quip\nprompt: P\ndraw: 2\nbind: prompt = d.x')
    expect(g.warnings.join(' ')).toMatch(/single-round blocks/)
  })

  it('carries an audio clip URL on guess and answer rounds (Name That Tune)', () => {
    const g = parseMarkdownGame('## guess\nprompt: Name that tune\naudio: https://example.com/clip.mp3\n- Song A (correct)\n- Song B')
    expect((g.rounds[0]!.content as { audio: string }).audio).toBe('https://example.com/clip.mp3')
    expect(SCHEMAS.guess!.safeParse(g.rounds[0]!.content).success).toBe(true)
    const a = parseMarkdownGame('## answer\nprompt: Name that tune\naudio: https://example.com/clip.mp3\nanswers: Song A')
    expect((a.rounds[0]!.content as { audio: string }).audio).toBe('https://example.com/clip.mp3')
    expect(SCHEMAS.answer!.safeParse(a.rounds[0]!.content).success).toBe(true)
  })

  it('parses a ## answer round, accepting synonyms and a fuzzy flag', () => {
    const fromLine = parseMarkdownGame('## answer\nprompt: Biggest US city?\nanswers: New York City | NYC')
    const c = fromLine.rounds[0]!.content as { prompt: string; answers: string[]; fuzzy: boolean }
    expect(fromLine.rounds[0]!.block).toBe('answer')
    expect(c.answers).toEqual(['New York City', 'NYC'])
    expect(c.fuzzy).toBe(true)
    expect(SCHEMAS.answer!.safeParse(c).success).toBe(true)
    // Single answer via list item + fuzzy off.
    const fromItem = parseMarkdownGame('## answer\nprompt: Capital of Japan?\nfuzzy: no\n- Tokyo')
    const c2 = fromItem.rounds[0]!.content as { answers: string[]; fuzzy: boolean }
    expect(c2.answers).toEqual(['Tokyo'])
    expect(c2.fuzzy).toBe(false)
    // No answer -> a warning, but still parses to a valid (placeholder) round.
    const empty = parseMarkdownGame('## answer\nprompt: ?')
    expect(empty.warnings.join(' ')).toMatch(/needs an answer/)
  })

  it('parses a ## survey round, reading the board with optional points', () => {
    const { rounds } = parseMarkdownGame('## survey\nprompt: Name a fruit\n- Apple:30\n- Banana:25\n- Orange')
    const c = rounds[0]!.content as { answers: Array<{ text: string; points: number }> }
    expect(rounds[0]!.block).toBe('survey')
    expect(c.answers).toEqual([
      { text: 'Apple', points: 30 },
      { text: 'Banana', points: 25 },
      { text: 'Orange', points: 5 }, // rank-scored (3rd of 3 -> (3-2)*5)
    ])
    expect(SCHEMAS.survey!.safeParse(c).success).toBe(true)
  })

  it('parses a ## wager round with options and a correct answer', () => {
    const { rounds } = parseMarkdownGame('## wager\nprompt: Capital of Australia?\n- Sydney\n- Canberra (correct)\n- Perth')
    const c = rounds[0]!.content as { options: Array<{ label: string }>; correct: number }
    expect(rounds[0]!.block).toBe('wager')
    expect(c.options.map((o) => o.label)).toEqual(['Sydney', 'Canberra', 'Perth'])
    expect(c.correct).toBe(1)
    expect(SCHEMAS.wager!.safeParse(c).success).toBe(true)
  })

  it('parses a ## spectrum round with two dial poles', () => {
    const { rounds } = parseMarkdownGame('## spectrum\nprompt: Pineapple on pizza\nleft: Disgusting\nright: Delicious')
    const c = rounds[0]!.content as { prompt: string; leftLabel: string; rightLabel: string }
    expect(rounds[0]!.block).toBe('spectrum')
    expect(c).toMatchObject({ prompt: 'Pineapple on pizza', leftLabel: 'Disgusting', rightLabel: 'Delicious' })
    expect(SCHEMAS.spectrum!.safeParse(c).success).toBe(true)
  })

  it('parses a ## tier round with items and custom band labels', () => {
    const { rounds, warnings } = parseMarkdownGame(
      '## tier\nprompt: Tier these snacks\ntiers: S | A | B | C | D\nscored: yes\n- Pizza\n- Tacos\n- Pineapple on pizza\n- Kale',
    )
    expect(warnings).toEqual([])
    const c = rounds[0]!.content as {
      prompt: string
      tiers: Array<{ label: string; color: string }>
      items: Array<{ id: string; label: string }>
      scored: boolean
    }
    expect(rounds[0]!.block).toBe('tier')
    expect(c.prompt).toBe('Tier these snacks')
    expect(c.tiers.map((t) => t.label)).toEqual(['S', 'A', 'B', 'C', 'D'])
    expect(c.items.map((i) => i.label)).toEqual(['Pizza', 'Tacos', 'Pineapple on pizza', 'Kale'])
    expect(c.scored).toBe(true)
    // ids are unique (placements key by id)
    expect(new Set(c.items.map((i) => i.id)).size).toBe(c.items.length)
    expect(SCHEMAS.tier!.safeParse(c).success).toBe(true)
  })

  it('defaults a ## tier round to the S-D bands when none are given', () => {
    const { rounds } = parseMarkdownGame('## tier\nprompt: Rank the seasons\n- Summer\n- Winter')
    const c = rounds[0]!.content as { tiers: Array<{ label: string }>; liveConsensus: boolean }
    expect(c.tiers.length).toBeGreaterThanOrEqual(5)
    expect(c.liveConsensus).toBe(true) // shown live unless hideboard: yes
    expect(SCHEMAS.tier!.safeParse(c).success).toBe(true)
  })

  it('parses a ## categories round with a letter and category list', () => {
    const { rounds } = parseMarkdownGame('## categories\nletter: B\n- An animal\n- A food\n- A city')
    const c = rounds[0]!.content as { letter: string; categories: Array<{ id: string; label: string }> }
    expect(rounds[0]!.block).toBe('categories')
    expect(c.letter).toBe('B')
    expect(c.categories.map((x) => x.label)).toEqual(['An animal', 'A food', 'A city'])
    expect(SCHEMAS.categories!.safeParse(c).success).toBe(true)
  })

  it('warns on unknown blocks and empty input', () => {
    expect(parseMarkdownGame('## bogus\nprompt: x').warnings.join(' ')).toMatch(/Unknown block/)
    expect(parseMarkdownGame('# Just a title').warnings.join(' ')).toMatch(/No rounds/)
  })

  it('parses safety: into a quip/fill safety pool (pipe-separated, comma-safe)', () => {
    const q = parseMarkdownGame('## quip\nprompt: P\nsafety: oops, nothing | I plead the fifth')
    expect((q.rounds[0]!.content as { safetyAnswers: string[] }).safetyAnswers).toEqual(['oops, nothing', 'I plead the fifth'])
    const f = parseMarkdownGame('## fill\ntemplate: The {a} sat.\nsafety: a full story | another one')
    expect((f.rounds[0]!.content as { safetyAnswers: string[] }).safetyAnswers).toEqual(['a full story', 'another one'])
    for (const r of [...q.rounds, ...f.rounds]) expect(SCHEMAS[r.block]?.safeParse(r.content).success ?? true).toBe(true)
  })

  it('gives a rank/tier item its own picture with `- Label | <url>`', () => {
    const { rounds } = parseMarkdownGame(
      '## rank\nprompt: Rank the snacks\n- Tacos | https://cdn.test/tacos.png\n- Pizza\n- Sushi | /uploads/sushi.jpg',
    )
    const c = rounds[0]!.content as { items: Array<{ label: string; image: string }> }
    expect(c.items.map((i) => i.label)).toEqual(['Tacos', 'Pizza', 'Sushi'])
    expect(c.items.map((i) => i.image)).toEqual(['https://cdn.test/tacos.png', '', '/uploads/sushi.jpg'])
    expect(SCHEMAS.rank!.safeParse(c).success).toBe(true)

    const t = parseMarkdownGame('## tier\nprompt: Tier them\n- Pizza | https://cdn.test/p.png\n- Kale')
    const tc = t.rounds[0]!.content as { items: Array<{ label: string; image: string }> }
    expect(tc.items.map((i) => [i.label, i.image])).toEqual([
      ['Pizza', 'https://cdn.test/p.png'],
      ['Kale', ''],
    ])
    expect(SCHEMAS.tier!.safeParse(tc).success).toBe(true)
  })

  it('keeps a pipe that is part of the label (only a real image URL becomes a picture)', () => {
    const { rounds } = parseMarkdownGame(
      '## rank\nprompt: P\n- Rock | Paper\n- Pricing page | /pricing\n- Ask me | later\n- Scissors',
    )
    const c = rounds[0]!.content as { items: Array<{ label: string; image: string }> }
    // A bare site path with no file name reads as prose, not a picture.
    expect(c.items.map((i) => i.label)).toEqual([
      'Rock | Paper',
      'Pricing page | /pricing',
      'Ask me | later',
      'Scissors',
    ])
    expect(c.items.every((i) => i.image === '')).toBe(true)
  })

  it('rejects the docs placeholder form, so a copied `<url>` is never taken as an image', () => {
    const { rounds } = parseMarkdownGame('## rank\nprompt: P\n- Tacos | <url>\n- Pizza')
    const c = rounds[0]!.content as { items: Array<{ label: string; image: string }> }
    expect(c.items[0]).toMatchObject({ label: 'Tacos | <url>', image: '' })
  })

  it('leaves every OTHER block\'s list items alone, URL tail and all', () => {
    // The picture syntax belongs to rank/tier. A guess option or a survey answer that
    // happens to end in a URL must keep its full text, not be silently truncated.
    const g = parseMarkdownGame('## guess\nprompt: Where?\n- See https://example.com/a (correct)\n- Nowhere')
    const gc = g.rounds[0]!.content as { options: Array<{ label: string }> }
    expect(gc.options.map((o) => o.label)).toEqual(['See https://example.com/a', 'Nowhere'])

    const p = parseMarkdownGame('## poll\nprompt: P\n- Read the docs | https://example.com/docs\n- No')
    const pc = p.rounds[0]!.content as { options: Array<{ label: string }> }
    expect(pc.options[0]!.label).toBe('Read the docs | https://example.com/docs')

    const s2 = parseMarkdownGame('## survey\nprompt: S\n- Pepperoni:35\n- Cheese:20')
    expect(SCHEMAS.survey!.safeParse(s2.rounds[0]!.content).success).toBe(true)
  })

  it('clamps a runaway prompt to PROMPT_MAX and warns, so the host stage cannot overflow', () => {
    const long = 'x'.repeat(900)
    const { rounds, warnings } = parseMarkdownGame(`## poll\nprompt: ${long}\n- A\n- B`)
    const prompt = (rounds[0]!.content as { prompt: string }).prompt
    expect(prompt.length).toBe(400)
    expect(warnings.join(' ')).toMatch(/shortened to 400 characters/)
    expect(SCHEMAS.poll!.safeParse(rounds[0]!.content).success).toBe(true)
  })
})

type Choice = { options: Array<{ label: string }>; correct: number }
const choiceOf = (md: string) => {
  const g = parseMarkdownGame(md)
  return { ...(g.rounds[0]!.content as Choice), warnings: g.warnings, block: g.rounds[0]!.block, content: g.rounds[0]!.content }
}

describe('parseMarkdownGame: deck blocks', () => {
  it('a bare "## deck" heading warns about the missing id instead of throwing', () => {
    const g = parseMarkdownGame('# T\n## deck\nq, a\n1, 2\n## poll\nprompt: P\n- x\n- y')
    expect(g.warnings.join(' ')).toMatch(/needs an id/)
    expect(g.decks).toBeUndefined()
    expect(g.rounds.map((r) => r.block)).toEqual(['poll'])
  })

  it('keeps an empty first TSV cell in its column (rows are not trimmed)', () => {
    const g = parseMarkdownGame('## deck d\nname\tcity\tnote\n\tParis\tx\nAda\t\t\n## poll\n- a\n- b')
    const d = (g.decks?.d as { inline: { rows: Array<Record<string, unknown>> } }).inline
    expect(d.rows).toEqual([
      { name: '', city: 'Paris', note: 'x' },
      { name: 'Ada', city: '', note: '' },
    ])
    expect(g.warnings).not.toContainEqual(expect.stringMatching(/cells, expected/))
  })

  it('treats a "# " line inside a deck as data, not a new game title', () => {
    const g = parseMarkdownGame('# Real Title\n## deck d\ntag, n\n# hashtag, 1\nplain, 2\n## poll\n- a\n- b')
    expect(g.title).toBe('Real Title')
    const d = (g.decks?.d as { inline: { rows: Array<Record<string, unknown>> } }).inline
    expect(d.rows).toEqual([
      { tag: '# hashtag', n: 1 },
      { tag: 'plain', n: 2 },
    ])
  })
})

describe('parseMarkdownGame: answer keys', () => {
  it('only strips a real flag, so other trailing parentheses stay in the label', () => {
    const c = choiceOf('## guess\n- Leonardo da Vinci (1452)\n- Michelangelo (correct)')
    expect(c.options.map((o) => o.label)).toEqual(['Leonardo da Vinci (1452)', 'Michelangelo'])
    expect(c.correct).toBe(1)
    expect(c.warnings).toEqual([])
  })

  it('keeps a "(none)" option and indexes (correct) on the final option list', () => {
    const c = choiceOf('## guess\n- (none)\n- A\n- B (correct)')
    expect(c.options.map((o) => o.label)).toEqual(['(none)', 'A', 'B'])
    expect(c.correct).toBe(2)
    expect(SCHEMAS.guess!.safeParse(c.content).success).toBe(true)
    // A blank item is dropped before the index is taken.
    const blank = choiceOf('## buzzer\n- (correct)\n- A\n- B (correct)')
    expect(blank.options.map((o) => o.label)).toEqual(['A', 'B'])
    expect(blank.correct).toBe(1)
  })

  it('warns when no option is marked (correct) and uses the first', () => {
    for (const kind of ['guess', 'wager', 'buzzer']) {
      const c = choiceOf(`## ${kind}\n- A\n- B`)
      expect(c.correct).toBe(0)
      expect(c.warnings.join(' ')).toMatch(/marked "\(correct\)"/)
    }
  })

  it('warns when two options are marked (correct) and uses the first', () => {
    const c = choiceOf('## wager\n- A\n- B (correct)\n- C (correct)')
    expect(c.correct).toBe(1)
    expect(c.warnings.join(' ')).toMatch(/marks 2 options/)
  })

  it('keeps a lone option as the answer and pads with a placeholder, with a warning', () => {
    const c = choiceOf('## guess\n- Paris (correct)')
    expect(c.options.map((o) => o.label)).toEqual(['Paris', 'Option B'])
    expect(c.correct).toBe(0)
    expect(c.warnings.join(' ')).toMatch(/at least 2/)
    expect(SCHEMAS.guess!.safeParse(c.content).success).toBe(true)
  })

  it('skips the (correct) warning when a deck fills the answer', () => {
    const c = choiceOf('## deck d\nq, a\nQ1, B\n## guess\ndraw: 1\nbind: correct = d.a\n- A\n- B')
    expect(c.warnings).toEqual([])
  })

  it('reads a ballpark answer with thousands separators, and warns on a missing or unreadable one', () => {
    const ok = parseMarkdownGame('## ballpark\nprompt: How tall is Everest (m)?\nanswer: 8,849')
    expect((ok.rounds[0]!.content as { answer: number }).answer).toBe(8849)
    expect(ok.warnings).toEqual([])
    const bad = parseMarkdownGame('## ballpark\nanswer: about 9000')
    expect((bad.rounds[0]!.content as { answer: number }).answer).toBe(0)
    expect(bad.warnings.join(' ')).toMatch(/Could not read "answer: about 9000"/)
    expect(parseMarkdownGame('## ballpark\nprompt: P').warnings.join(' ')).toMatch(/needs "answer:"/)
  })

  it('reads m:ss and "30s" timers, and warns on an unreadable one instead of taking its first digits', () => {
    expect(choiceOf('## guess\ntimer: 1:30\n- A (correct)\n- B').content).toMatchObject({ timer: 90 })
    expect(choiceOf('## guess\ntimer: 30s\n- A (correct)\n- B').content).toMatchObject({ timer: 30 })
    const bad = choiceOf('## guess\ntimer: 2.5 min\n- A (correct)\n- B')
    expect(bad.content).toMatchObject({ timer: 20 })
    expect(bad.warnings.join(' ')).toMatch(/Could not read "timer: 2.5 min"/)
    const vote = parseMarkdownGame('## quip\nprompt: P\nvotetimer: 0:45')
    expect((vote.rounds[1]!.content as { timer: number }).timer).toBe(45)
  })
})

describe('parseMarkdownGame: content the block schemas accept', () => {
  it('clamps quip, hivemind, and fill maxlength to the schema caps, with warnings', () => {
    const q = parseMarkdownGame('## quip\nprompt: P\nmaxlength: 500')
    expect((q.rounds[0]!.content as { maxLength: number }).maxLength).toBe(280)
    const h = parseMarkdownGame('## hivemind\nprompt: P\nmaxlength: 500')
    expect((h.rounds[0]!.content as { maxLength: number }).maxLength).toBe(120)
    const f = parseMarkdownGame('## fill\ntemplate: The {a} sat.\nmaxlength: 100')
    expect((f.rounds[0]!.content as { maxLength: number }).maxLength).toBe(60)
    for (const g of [q, h, f]) {
      expect(g.warnings.join(' ')).toMatch(/over the limit/)
      for (const r of g.rounds) expect(SCHEMAS[r.block]!.safeParse(r.content).success).toBe(true)
    }
  })

  it('shortens long tier item and band labels, with warnings', () => {
    const long = 'x'.repeat(70)
    const g = parseMarkdownGame(`## tier\ntiers: ${'S'.repeat(30)} | A\n- ${long}\n- B`)
    const c = g.rounds[0]!.content as { items: Array<{ label: string }>; tiers: Array<{ label: string }> }
    expect(c.items[0]!.label).toHaveLength(60)
    expect(c.tiers[0]!.label).toHaveLength(18)
    expect(g.warnings.join(' ')).toMatch(/tier item .* shortened to 60/)
    expect(SCHEMAS.tier!.safeParse(c).success).toBe(true)
  })

  it('falls back to a default for an empty spectrum pole, with a warning', () => {
    const g = parseMarkdownGame('## spectrum\nprompt: P\nleft:\nright: Yes')
    expect(g.rounds[0]!.content).toMatchObject({ leftLabel: 'Disagree', rightLabel: 'Yes' })
    expect(g.warnings.join(' ')).toMatch(/"left:" on "## spectrum" is empty/)
    expect(SCHEMAS.spectrum!.safeParse(g.rounds[0]!.content).success).toBe(true)
  })

  it('emits only schema-valid rounds for a spec full of out-of-range values', () => {
    const g = parseMarkdownGame(
      [
        '## guess', '- (correct)', '## wager', '- Only one', '## buzzer', 'points: 12.7', '- A', '- B (correct)',
        '## survey', 'guesses: 50', '- A', '## spectrum', 'left:', 'right:', '## hivemind', 'maxlength: 9999',
        '## quip', 'maxlength: 9999', 'truth: T', '## fill', 'maxlength: 0.5', '## tier', `- ${'y'.repeat(99)}`,
        '- z', '## ballpark', 'answer: 1,234.5', '## draw', 'vote: yes', 'timer: 9:99',
      ].join('\n'),
    )
    expect(g.rounds.length).toBeGreaterThan(10)
    for (const r of g.rounds) {
      const res = SCHEMAS[r.block]!.safeParse(r.content)
      expect(res.success, `${r.block}: ${JSON.stringify((res as { error?: unknown }).error)}`).toBe(true)
    }
  })
})

describe('choice block schemas', () => {
  const blocks = { guess: guessBlock, wager: wagerBlock, buzzer: buzzerBlock }
  for (const [kind, block] of Object.entries(blocks)) {
    it(`${kind}: rejects an answer index past the last option, keeps -1 (redacted) and the defaults valid`, () => {
      const base = block.defaultContent() as Choice
      expect(block.contentSchema.safeParse(base).success).toBe(true)
      const past = block.contentSchema.safeParse({ ...base, correct: base.options.length })
      expect(past.success).toBe(false)
      expect(past.error?.issues[0]?.path).toEqual(['correct'])
      expect(block.contentSchema.safeParse({ ...base, correct: -1 }).success).toBe(true)
    })
  }
})
