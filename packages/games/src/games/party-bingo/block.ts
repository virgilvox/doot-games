/**
 * The parked round for the Party Bingo custom-flow game, modeled on the platform's
 * `bingo` block (packages/games/src/blocks/bingo/block.ts in virgilvox/doot-games).
 *
 * Like Circuit Cypher's bars round or Truth or Share's spotlight, it gives the
 * engine a single round to sit on while the game drives the whole live show (the
 * deal, the draws, the daubs, the claims) over custom relay channels
 * (`/x/setup`, `/x/draws`, `/x/daub/*`, `/x/fast`, `/x/claim/*`, `/x/result`).
 * The game overrides `components`, so this block's own views are never mounted in
 * a real game; they are minimal stubs that satisfy the block contract and give an
 * editor preview a meaningful card.
 *
 * The content is the show config: the media manifest (empty in v1 - everything is
 * synthesized; real per-number clips drop in later as URLs). Tickets are always the
 * classic 90-ball 3x9 UK format, so there is no card size to configure. Nothing is
 * withheld at this layer: a bingo ticket is public by nature (the fun is the race),
 * it is dealt deterministically per player from the room seed, and it never travels
 * the relay, so there is no answer key to redact.
 */
import { type ResultsFragment, defineBlock, z } from '@doot-games/sdk'
import { type PropType, defineComponent, h } from 'vue'
import { DEFAULT_CLUES } from './clues'

const mediaSlotSchema = z.object({
  number: z.string().describe("The number this slot is for, '1'..'90'."),
  image: z.string().describe('URL/path of the generated clue picture shown on this number\u2019s reveal.'),
})

export const partyBingoContentSchema = z.object({
  media: z.array(mediaSlotSchema).default([]).describe('Per-number clue manifest (images only); a number with an entry is a clue number, the rest are straight. Empty = all straight.'),
})
export type PartyBingoContent = z.infer<typeof partyBingoContentSchema>

/** No per-round input: the game collects daubs and claims over custom channels,
 *  not as a normal round submission. */
export type PartyBingoInput = Record<string, never>

const cell =
  'aspect-ratio:1;display:flex;align-items:center;justify-content:center;border-radius:6px;font-weight:800;font-size:11px;background:var(--surface-2);border:var(--bd) solid var(--line-soft)'
const blankCell =
  'aspect-ratio:1;display:flex;align-items:center;justify-content:center;border-radius:6px;border:var(--bd) dashed var(--line-soft);opacity:.4'

// A representative 3x9 ticket for the editor preview: 5 numbers + 4 blanks per
// row, the classic UK layout (blanks shown as dashed empty cells).
const PREVIEW_ROWS = [
  ['7', '', '18', '', '34', '', '52', '', '81'],
  ['', '12', '', '45', '', '63', '', '77', ''],
  ['3', '', '29', '', '58', '71', '', '', '90'],
]

const PartyBingoPreview = defineComponent({
  name: 'PartyBingoPreview',
  props: { content: { type: Object as PropType<PartyBingoContent>, default: () => ({}) } },
  setup() {
    return () =>
      h(
        'div',
        { style: 'display:flex;flex-direction:column;gap:14px;text-align:center;align-items:center' },
        [
          h(
            'div',
            {
              style:
                'font-weight:800;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--mute)',
            },
            'Party Bingo',
          ),
          h(
            'p',
            {
              style:
                'margin:0;font-size:15px;line-height:1.5;color:var(--ink-soft);max-width:34ch',
            },
            'Classic 90-ball UK bingo. Everyone gets a unique 3x9 ticket. Numbers roll in with a drumroll; tap your numbers when the host calls them, and claim BINGO.',
          ),
          h(
            'div',
            { style: 'display:grid;grid-template-columns:repeat(9,1fr);gap:4px;width:min(340px,92%)' },
            PREVIEW_ROWS.flatMap((row) =>
              row.map((n) =>
                h('span', { style: n ? cell : blankCell }, n),
              ),
            ),
          ),
        ],
      )
  },
})

export const partyBingoBlock = defineBlock<PartyBingoContent, PartyBingoInput>({
  kind: 'partybingo',
  name: 'Party Bingo',
  contentSchema: partyBingoContentSchema,
  // Seed the built-in clue pictures (~1 in 4 numbers) so a fresh block already
  // shows clue reveals; hosts can still paste their own manifest to override.
  defaultContent: () => ({ media: DEFAULT_CLUES }),
  defaultTimer: null,
  timerOf: () => null,
  emptyInput: () => ({}),
  isComplete: () => true,
  PlayerInput: PartyBingoPreview,
  HostDisplay: PartyBingoPreview,
  // The game computes its own results (room.host.finish); no aggregate needed.
  // A tiny stat keeps it non-empty if ever scored generically.
  aggregate: (): ResultsFragment => ({ stats: [] }),
})