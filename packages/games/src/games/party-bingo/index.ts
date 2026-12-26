/**
 * Party Bingo — a standalone Doot game plugin: classic 90-ball UK number bingo for
 * an office party. Every player gets a UNIQUE 3x9 ticket (5 numbers + 4 blanks per
 * row) dealt from the 1-90 pool, seeded by the room code + their player id, so it
 * is deterministic and reconnect-safe; the host rolls numbers one at a time off the
 * big screen with a two-step draw (rolling tumbler + drumroll, then a number
 * reveal); players MANUALLY daub their own cells on their phones (haptics +
 * synthesized tap SFX), and the host verifies every daub and every claim by
 * re-deriving the ticket from the seed, so a tampered phone can't fake a win or a
 * fastest-daub record.
 *
 * This is a CUSTOM-FLOW game (authoring contract "Way 4"): it ships a custom
 * Host + Player that drive the deal, the draws, the daubs, and the claims over
 * the relay's custom `/x/` channels (the proven Circuit Cypher / Truth or Share
 * transport), with the parked `partybingo` round giving the engine a round to sit
 * on. All the win detection and scoring is the pure, tested logic in `logic.ts`.
 * Nothing is withheld (a card is public), so there is no answer redaction.
 *
 * This file is the plugin entry point: `index.ts` exports the `defineGame(...)`
 * result, per the authoring contract (docs/authoring-a-game.md, CLAUDE.md plugin
 * model). Drop this folder into a Doot monorepo's `packages/games/src/games/`
 * and register it (see README.md) to play.
 */
import { defineGame } from '@doot-games/sdk'
import { partyBingoBlock } from './block'
import { DEFAULT_CLUES } from './clues'
import PartyBingoHost from './Host.vue'
import PartyBingoPlayer from './Player.vue'

export const partyBingo = defineGame({
  manifest: {
    id: 'party-bingo',
    name: 'Party Bingo',
    version: '0.1.0',
    description:
      'Classic 90-ball UK bingo for the office party. Numbers roll in with a drumroll; tap your numbers when the host calls them, and race to one line, two lines, or a full house.',
    author: 'TheJamLabs',
    capabilities: [],
    minPlayers: 2,
    flagship: false,
  },
  blocks: [partyBingoBlock],
  components: { Host: PartyBingoHost, Player: PartyBingoPlayer },
  defaultConfig: {
    title: 'Party Bingo',
    rounds: [{ block: 'partybingo', content: { media: DEFAULT_CLUES } }],
  },
  // No creator deck yet; buildConfig keeps the flagship contract shape and hands
  // the same content through. The per-room draw order + the per-player cards are
  // both seeded by the room code at runtime, so each session already plays
  // differently.
  buildConfig: () => ({
    title: 'Party Bingo',
    rounds: [{ block: 'partybingo', content: { media: DEFAULT_CLUES } }],
  }),
})