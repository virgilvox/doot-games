/**
 * The MCP tools, driven through `callTool` with the Nitro auto-imports stubbed: the
 * repo writes are spies, and the real `gameInputSchema`/`deckInputSchema` stand in
 * so the boundary checks are the ones production runs.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { deckInputSchema } from '../utils/decks-repo'
import { gameInputSchema } from '../utils/games-repo'

type ToolResult = { content: Array<{ type: 'text'; text: string }>; isError?: boolean }
type CallTool = (name: string, args: Record<string, unknown>, userId: string) => Promise<ToolResult>

const OWNER = 'u_owner'
const games = new Map<string, Record<string, unknown>>()
const decks = new Map<string, Record<string, unknown>>()
const createGame = vi.fn(async (_input: unknown, _owner: string) => ({ id: 'g_new' }))
const updateGame = vi.fn(async (_id: string, _owner: string, _input: unknown) => true)
const patchGameMeta = vi.fn(async (_id: string, _owner: string, _fields: unknown) => true)
const updateDeck = vi.fn(async (_id: string, _owner: string, _input: unknown) => true)

let callTool: CallTool
let user = 0
// Each test gets its own user so the per-user write throttle never trips.
const nextUser = () => `u_${++user}`

beforeAll(async () => {
  vi.stubGlobal('defineEventHandler', (h: unknown) => h)
  vi.stubGlobal('useAuth', () => ({}))
  vi.stubGlobal('gameInputSchema', gameInputSchema)
  vi.stubGlobal('deckInputSchema', deckInputSchema)
  vi.stubGlobal('suspendedMessage', async () => null)
  vi.stubGlobal('getGame', async (id: string) => games.get(id) ?? null)
  vi.stubGlobal('getDeck', async (id: string) => decks.get(id) ?? null)
  vi.stubGlobal('createGame', createGame)
  vi.stubGlobal('updateGame', updateGame)
  vi.stubGlobal('patchGameMeta', patchGameMeta)
  vi.stubGlobal('updateDeck', updateDeck)
  ;({ callTool } = (await import('./mcp')) as unknown as { callTool: CallTool })
})

beforeEach(() => {
  games.clear()
  decks.clear()
  vi.clearAllMocks()
})

const json = (r: ToolResult) => JSON.parse(r.content[0]!.text) as Record<string, unknown>
const configOf = (spy: typeof updateGame) =>
  (
    spy.mock.calls[0]![2] as {
      config: { rounds: Array<Record<string, unknown>> } & Record<string, unknown>
    }
  ).config

describe('validate_doot_game runs the save schema', () => {
  it('reports what save_game would reject (draw > 200, a long tag)', async () => {
    const md = '# G\ntags: ok, this-tag-is-far-too-long-to-keep\n## poll\nprompt: P\ndraw: 500\n- a\n- b'
    const out = json(await callTool('validate_doot_game', { markdown: md }, nextUser()))
    expect(out.ok).toBe(false)
    const errors = (out.errors as string[]).join(' | ')
    expect(errors).toMatch(/Round 1 \(poll\) draw:/)
    expect(errors).toMatch(/tags\.1:/)
    const saved = await callTool('save_game', { markdown: md }, nextUser())
    expect(saved.isError).toBe(true)
    expect(createGame).not.toHaveBeenCalled()
  })

  it('is not ok while the parser has warnings (an unmarked answer)', async () => {
    const out = json(await callTool('validate_doot_game', { markdown: '## guess\n- A\n- B' }, nextUser()))
    expect(out.ok).toBe(false)
    expect(out.errors).toEqual([])
    expect((out.warnings as string[]).join(' ')).toMatch(/\(correct\)/)
  })

  it('passes a clean spec, and the save keeps its deck fields', async () => {
    const md = '# G\n## deck d\nq\nOne\nTwo\n## poll\nprompt: P\ndraw: 2\nbind: prompt = d.q\n- a\n- b'
    expect(json(await callTool('validate_doot_game', { markdown: md }, nextUser())).ok).toBe(true)
    await callTool('save_game', { markdown: md }, nextUser())
    const input = createGame.mock.calls[0]![0] as {
      config: { rounds: Array<Record<string, unknown>> }
    }
    expect(input.config.rounds[0]).toMatchObject({
      draw: 2,
      bindings: { prompt: { deck: 'd', column: 'q' } },
    })
  })
})

describe('set_game_meta validates like the REST save', () => {
  it('rejects an oversized cover and a long tag without writing', async () => {
    const big = await callTool(
      'set_game_meta',
      { gameId: 'g1', coverImage: `data:image/png;base64,${'A'.repeat(5000)}` },
      nextUser(),
    )
    expect(big.isError).toBe(true)
    expect(big.content[0]!.text).toMatch(/coverImage/)
    const tag = await callTool('set_game_meta', { gameId: 'g1', tags: ['x'.repeat(30)] }, nextUser())
    expect(tag.isError).toBe(true)
    expect(patchGameMeta).not.toHaveBeenCalled()
  })

  it('still writes valid fields', async () => {
    const r = await callTool(
      'set_game_meta',
      { gameId: 'g1', tags: ['trivia'], coverImage: 'https://x.test/c.png' },
      nextUser(),
    )
    expect(r.isError).toBeFalsy()
    expect(patchGameMeta.mock.calls[0]![2]).toEqual({
      tags: ['trivia'],
      coverImage: 'https://x.test/c.png',
    })
  })
})

describe('update_deck', () => {
  it('keeps the stored name when none is given', async () => {
    const u = nextUser()
    decks.set('lib_1', { id: 'lib_1', ownerId: u, name: 'Capitals' })
    const r = await callTool('update_deck', { deckId: 'lib_1', csv: 'q,a\n1,2' }, u)
    expect(r.isError).toBeFalsy()
    expect(updateDeck.mock.calls[0]![2]).toMatchObject({ name: 'Capitals' })
  })

  it('refuses a deck the account does not own', async () => {
    decks.set('lib_2', {
      id: 'lib_2',
      ownerId: 'someone-else',
      name: 'Theirs',
      visibility: 'public',
    })
    const r = await callTool('update_deck', { deckId: 'lib_2', csv: 'q,a\n1,2' }, nextUser())
    expect(r.isError).toBe(true)
    expect(updateDeck).not.toHaveBeenCalled()
  })
})

describe('update_game respects the stored game', () => {
  const customGame = (owner: string) => ({
    id: 'g_c',
    pluginId: 'custom',
    title: 'Stored title',
    ownerId: owner,
    config: {
      title: 'Stored title',
      rounds: [
        { block: 'guess', content: {}, name: 'Opener', inResults: false, group: 'g1' },
        { block: 'quip', content: {}, group: 'g1' },
        { block: 'vote', content: {}, from: [1], showStandings: false, group: 'g1' },
      ],
      groups: [{ id: 'g1', name: 'Part one' }],
      settings: { timers: false, sfx: false },
      decks: { trivia: { ref: 'lib_trivia' } },
    },
  })
  const guessQuip = '## guess\n- A (correct)\n- B\n## quip\nprompt: Q'

  it('refuses a block a non-Custom game does not use, and writes nothing', async () => {
    const u = nextUser()
    games.set('g_v', {
      id: 'g_v',
      pluginId: 'votebox',
      title: 'VB',
      ownerId: u,
      config: {
        title: 'VB',
        rounds: [
          { block: 'guess', content: {} },
          { block: 'rate', content: {} },
        ],
      },
    })
    const r = await callTool('update_game', { gameId: 'g_v', markdown: '## poll\n- a\n- b' }, u)
    expect(r.isError).toBe(true)
    expect(r.content[0]!.text).toMatch(/VoteBox game.*\(guess, rate\).*adds poll/)
    expect(updateGame).not.toHaveBeenCalled()
  })

  it("keeps a remix's pool deck and type", async () => {
    const u = nextUser()
    games.set('g_b', {
      id: 'g_b',
      pluginId: 'ballpark',
      title: 'BP',
      ownerId: u,
      config: {
        title: 'BP',
        rounds: [{ block: 'ballpark', content: {} }],
        decks: { pool: { ref: 'lib_pool' } },
      },
    })
    const r = await callTool('update_game', { gameId: 'g_b', markdown: '# BP\n## ballpark\nanswer: 5' }, u)
    expect(r.isError).toBeFalsy()
    const input = updateGame.mock.calls[0]![2] as { pluginId: string; config: { decks: unknown } }
    expect(input.pluginId).toBe('ballpark')
    expect(input.config.decks).toEqual({ pool: { ref: 'lib_pool' } })
  })

  it('carries settings, decks, sections, and per-round options when the shape is unchanged', async () => {
    const u = nextUser()
    games.set('g_c', customGame(u))
    await callTool('update_game', { gameId: 'g_c', markdown: guessQuip }, u)
    const cfg = configOf(updateGame)
    expect(cfg.title).toBe('Stored title') // the spec has no "# Title" line
    expect(cfg.settings).toEqual({ timers: false, sfx: false })
    expect(cfg.decks).toEqual({ trivia: { ref: 'lib_trivia' } })
    expect(cfg.groups).toEqual([{ id: 'g1', name: 'Part one' }])
    expect(cfg.rounds.map((r) => r.block)).toEqual(['guess', 'quip', 'vote'])
    expect(cfg.rounds[0]).toMatchObject({ name: 'Opener', inResults: false, group: 'g1' })
    expect(cfg.rounds[2]).toMatchObject({ from: [1], showStandings: false, group: 'g1' })
  })

  it('drops per-round options where the block changed, and sections when the count changed', async () => {
    const u = nextUser()
    games.set('g_c', customGame(u))
    await callTool('update_game', { gameId: 'g_c', markdown: '## poll\n- a\n- b\n## quip\nprompt: Q' }, u)
    const same = configOf(updateGame)
    expect(same.rounds[0]!.name).toBeUndefined()
    expect(same.rounds[0]!.inResults).toBeUndefined()
    expect(same.rounds[2]).toMatchObject({ from: [1] }) // its source (quip) is unchanged
    updateGame.mockClear()
    await callTool('update_game', { gameId: 'g_c', markdown: `${guessQuip}\n## poll\n- a\n- b` }, u)
    const grown = configOf(updateGame)
    expect(grown.groups).toBeUndefined()
    expect(grown.rounds.every((r) => r.group === undefined)).toBe(true)
    expect(grown.rounds[0]).toMatchObject({ name: 'Opener' })
    expect(grown.settings).toEqual({ timers: false, sfx: false })
  })

  it("refuses another account's game", async () => {
    games.set('g_c', customGame('someone-else'))
    const r = await callTool('update_game', { gameId: 'g_c', markdown: guessQuip }, nextUser())
    expect(r.isError).toBe(true)
    expect(updateGame).not.toHaveBeenCalled()
  })
})
