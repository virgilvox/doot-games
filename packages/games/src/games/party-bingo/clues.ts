/**
 * Default clue pictures for Party Bingo, generated from .agents/media/MEDIA-MANIFEST.json
 * (v2, pictures-only). ~1 in 4 numbers is a "clue number" that shows a generated picture
 * on its reveal; every other number is STRAIGHT (plain coloured-ball reveal + standard
 * synthesized SFX, no entry here). Pictures live in apps/web/public/party-bingo/ and are
 * served as static assets. emoji_fallback is the graceful degradation if a PNG fails to load.
 *
 * Regenerate with scripts/gen-bingo-clues.mjs (reads the manifest) or edit by hand.
 */
import type { MediaSlot } from './logic'

/** number -> picture URL (served from /party-bingo/). These are the clue numbers. */
export const DEFAULT_CLUES: MediaSlot[] = [
  { number: '2', image: '/party-bingo/2.png' },
  { number: '3', image: '/party-bingo/3.png' },
  { number: '4', image: '/party-bingo/4.png' },
  { number: '5', image: '/party-bingo/5.png' },
  { number: '7', image: '/party-bingo/7.png' },
  { number: '8', image: '/party-bingo/8.png' },
  { number: '9', image: '/party-bingo/9.png' },
  { number: '13', image: '/party-bingo/13.png' },
  { number: '17', image: '/party-bingo/17.png' },
  { number: '22', image: '/party-bingo/22.png' },
  { number: '25', image: '/party-bingo/25.png' },
  { number: '27', image: '/party-bingo/27.png' },
  { number: '39', image: '/party-bingo/39.png' },
  { number: '42', image: '/party-bingo/42.png' },
  { number: '50', image: '/party-bingo/50.png' },
  { number: '53', image: '/party-bingo/53.png' },
  { number: '66', image: '/party-bingo/66.png' },
  { number: '67', image: '/party-bingo/67.png' },
  { number: '71', image: '/party-bingo/71.png' },
  { number: '85', image: '/party-bingo/85.png' },
  { number: '90', image: '/party-bingo/90.png' },
]

/** number -> emoji fallback shown if the picture fails to load (Twemoji-style glyphs). */
export const CLUE_EMOJI: Record<string, string> = {
  '2': '🦆',
  '3': '☕',
  '4': '🚪',
  '5': '✋',
  '7': '🍀',
  '8': '⛄',
  '9': '💊',
  '13': '🐈‍⬛',
  '17': '💃',
  '22': '🦆🦆🦆🦆',
  '25': '🦆💨',
  '27': '🦆🩼',
  '39': '🪜',
  '42': '🐻🍯',
  '50': '🎯',
  '53': '🚗',
  '66': '👠',
  '67': '☁️🪜',
  '71': '🥁',
  '85': '🕺',
  '90': '🏪🎉',
}
