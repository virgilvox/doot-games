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
 * The content is the show config: the card size (5, the canonical BINGO card) and
 * the media manifest (empty in v1 - everything is synthesized; real per-number
 * clips drop in later as URLs). Nothing is withheld at this layer: a bingo card is
 * public by nature (the fun is the race), it is dealt deterministically per player
 * from the room seed, and it never travels the relay, so there is no answer key to
 * redact.
 */
import { type ResultsFragment, defineBlock, z } from '@doot-games/sdk'
import { type PropType, defineComponent, h } from 'vue'

const mediaSlotSchema = z.object({
  number: z.string().describe("The number this slot is for, '1'..'75'."),
  sfx: z.string().optional().describe('URL: replaces the synthesized reveal SFX for this number.'),
  videoUrl: z.string().optional().describe('URL: clip played on the host stage beside the number.'),
  musicUrl: z.string().optional().describe('URL: bed played during this number\u2019s draw.'),
})

export const partyBingoContentSchema = z.object({
  size: z.number().int().min(3).max(5).default(5).describe('Card size (5 is the canonical BINGO card).'),
  media: z.array(mediaSlotSchema).default([]).describe('Per-number media manifest (URLs only); empty = all synthesized.'),
})
export type PartyBingoContent = z.infer<typeof partyBingoContentSchema>

/** No per-round input: the game collects daubs and claims over custom channels,
 *  not as a normal round submission. */
export type PartyBingoInput = Record<string, never>

const cell =
  'aspect-ratio:1;display:flex;align-items:center;justify-content:center;border-radius:8px;font-weight:800;font-size:12px;background:var(--surface-2);border:var(--bd) solid var(--line-soft)'

const PartyBingoPreview = defineComponent({
  name: 'PartyBingoPreview',
  props: { content: { type: Object as PropType<PartyBingoContent>, default: () => ({}) } },
  setup(props) {
    return () => {
      const size = props.content?.size ?? 5
      return h(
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
            `75-ball number bingo. Everyone gets a unique ${size} by ${size} card. Numbers roll in with a drumroll; tap your cells when the host calls them, and claim BINGO.`,
          ),
          h(
            'div',
            { style: `display:grid;grid-template-columns:repeat(${size},1fr);gap:6px;width:min(220px,80%)` },
            Array.from({ length: size * size }, (_, i) =>
              h(
                'span',
                { style: cell },
                i === Math.floor((size * size) / 2) && size % 2 === 1 ? 'FREE' : '',
              ),
            ),
          ),
        ],
      )
    }
  },
})

export const partyBingoBlock = defineBlock<PartyBingoContent, PartyBingoInput>({
  kind: 'partybingo',
  name: 'Party Bingo',
  contentSchema: partyBingoContentSchema,
  defaultContent: () => ({ size: 5, media: [] }),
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