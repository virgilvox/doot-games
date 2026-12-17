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
lines.push(' * Default clue pictures for Party Bingo, generated from .agents/media/MEDIA-MANIFEST.json')
lines.push(' * (v2, pictures-only). ~1 in 4 numbers is a "clue number" that shows a generated picture')
lines.push(' * on its reveal; every other number is STRAIGHT (plain coloured-ball reveal + standard')
lines.push(' * synthesized SFX, no entry here). Pictures live in apps/web/public/party-bingo/ and are')
lines.push(' * served as static assets. emoji_fallback is the graceful degradation if a PNG fails to load.')
lines.push(' *')
lines.push(' * Regenerate with scripts/gen-bingo-clues.mjs (reads the manifest) or edit by hand.')
lines.push(' */')
lines.push("import type { MediaSlot } from './logic'")
lines.push('')
lines.push('/** number -> picture URL (served from /party-bingo/). These are the clue numbers. */')
lines.push('export const DEFAULT_CLUES: MediaSlot[] = [')
for (const s of slots) {
  lines.push(`  { number: '${s.number}', image: '/party-bingo/${s.number}.png' },`)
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