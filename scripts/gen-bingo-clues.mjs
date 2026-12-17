#!/usr/bin/env node
/**
 * Regenerate packages/games/src/games/party-bingo/clues.ts from the media
 * manifest (.agents/media/MEDIA-MANIFEST.json, v2 pictures-only). The manifest is
 * the source of truth for which numbers are clue numbers, their picture, and the
 * emoji fallback. Pictures are copied to apps/web/public/party-bingo/ and served
 * as static assets at /party-bingo/<number>.png.
 *
 * Usage: node scripts/gen-bingo-clues.mjs [path/to/MEDIA-MANIFEST.json]
 * Defaults to apps/web/public/party-bingo/MEDIA-MANIFEST.json (the copy shipped
 * alongside the pictures) relative to the repo root.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const manifestPath =
  process.argv[2] ??
  resolve(here, '..', 'apps', 'web', 'public', 'party-bingo', 'MEDIA-MANIFEST.json')
const outPath = resolve(here, '..', 'packages', 'games', 'src', 'games', 'party-bingo', 'clues.ts')

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
const slots = [...(manifest.media_slots ?? [])].sort((a, b) => Number(a.number) - Number(b.number))

const lines = []
lines.push('/**')
lines.push(' * Default clue pictures for Party Bingo. ~1 in 4 numbers is a "clue number" that')
lines.push(' * shows a picture on its reveal; every other number is STRAIGHT (plain coloured-ball')
lines.push(' * reveal + standard SFX, no entry here). Pictures live in apps/web/public/party-bingo/')
lines.push(' * and are served as static assets. Each slot has a primary `image` (a real photograph')
lines.push(' * from Wikimedia Commons) and an optional `fallback` picture (the generated sticker')
lines.push(' * PNG); emoji_fallback is the last resort. See docs/party-bingo-sfx-credits.md.')
lines.push(' *')
lines.push(' * Regenerate with scripts/gen-bingo-clues.mjs (reads the manifest) or edit by hand.')
lines.push(' */')
lines.push("import type { MediaSlot } from './logic'")
lines.push('')
lines.push('/** number -> picture URL (served from /party-bingo/). These are the clue numbers. */')
lines.push('export const DEFAULT_CLUES: MediaSlot[] = [')
for (const s of slots) {
  const image = s.image ?? `/party-bingo/${s.number}.jpg`
  const fallback = s.fallback ? `, fallback: '${s.fallback}'` : ''
  lines.push(`  { number: '${s.number}', image: '${image}'${fallback} },`)
}
lines.push(']')
lines.push('')
lines.push('/** number -> emoji fallback shown if the picture fails to load (Twemoji-style glyphs). */')
lines.push('export const CLUE_EMOJI: Record<string, string> = {')
for (const s of slots) {
  lines.push(`  '${s.number}': '${s.emoji_fallback}',`)
}
lines.push('}')
lines.push('')

writeFileSync(outPath, lines.join('\n'))
console.log(`Wrote ${slots.length} clue numbers to ${outPath}`)