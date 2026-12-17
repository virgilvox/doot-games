/**
 * Default clue pictures for Party Bingo. ~1 in 4 numbers is a "clue number" that
 * shows a picture on its reveal; every other number is STRAIGHT (plain coloured-ball
 * reveal + standard SFX, no entry here). Pictures live in apps/web/public/party-bingo/
 * and are served as static assets. Each slot has a primary `image` (a real photograph
 * from Wikimedia Commons) and an optional `fallback` picture (the generated sticker
 * PNG); emoji_fallback is the last resort. See docs/party-bingo-sfx-credits.md.
 *
 * Regenerate with scripts/gen-bingo-clues.mjs (reads the manifest) or edit by hand.
 */
import type { MediaSlot } from './logic'

/** number -> picture URL (served from /party-bingo/). These are the clue numbers. */
export const DEFAULT_CLUES: MediaSlot[] = [
  { number: '2', image: '/party-bingo/2.jpg', fallback: '/party-bingo/2.png' },
  { number: '3', image: '/party-bingo/3.jpg', fallback: '/party-bingo/3.png' },
  { number: '4', image: '/party-bingo/4.jpg', fallback: '/party-bingo/4.png' },
  { number: '5', image: '/party-bingo/5.jpg', fallback: '/party-bingo/5.png' },
  { number: '7', image: '/party-bingo/7.jpg', fallback: '/party-bingo/7.png' },
  { number: '8', image: '/party-bingo/8.jpg', fallback: '/party-bingo/8.png' },
  { number: '9', image: '/party-bingo/9.jpg', fallback: '/party-bingo/9.png' },
  { number: '13', image: '/party-bingo/13.jpg', fallback: '/party-bingo/13.png' },
  { number: '17', image: '/party-bingo/17.jpg', fallback: '/party-bingo/17.png' },
  { number: '22', image: '/party-bingo/22.jpg', fallback: '/party-bingo/22.png' },
  { number: '25', image: '/party-bingo/25.jpg', fallback: '/party-bingo/25.png' },
  { number: '27', image: '/party-bingo/27.jpg', fallback: '/party-bingo/27.png' },
  { number: '39', image: '/party-bingo/39.jpg', fallback: '/party-bingo/39.png' },
  { number: '42', image: '/party-bingo/42.jpg', fallback: '/party-bingo/42.png' },
  { number: '50', image: '/party-bingo/50.jpg', fallback: '/party-bingo/50.png' },
  { number: '53', image: '/party-bingo/53.jpg', fallback: '/party-bingo/53.png' },
  { number: '66', image: '/party-bingo/66.jpg', fallback: '/party-bingo/66.png' },
  { number: '67', image: '/party-bingo/67.jpg', fallback: '/party-bingo/67.png' },
  { number: '71', image: '/party-bingo/71.jpg', fallback: '/party-bingo/71.png' },
  { number: '85', image: '/party-bingo/85.jpg', fallback: '/party-bingo/85.png' },
  { number: '90', image: '/party-bingo/90.jpg', fallback: '/party-bingo/90.png' },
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
