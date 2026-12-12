import { describe, expect, it } from 'vitest'
import { TEXT_CONTRAST, contrast, parseHex, readableOn } from './contrast'
import { allThemesCss, themeToCssVars } from './css'
import { themeList, themes } from './registry'

const rgb = (hex: string) => {
  const c = parseHex(hex)
  if (!c) throw new Error(`not a hex colour: ${hex}`)
  return c
}

describe('readableOn', () => {
  it('leaves a colour that already reads untouched', () => {
    expect(readableOn('#2D5BFF', ['#FFFFFF'], false)).toBe('#2D5BFF')
  })
  it('darkens a pastel on a light theme until it reads, keeping it a yellow', () => {
    const out = readableOn('#FFE3A3', ['#FFFFFF', '#FFF1F8', '#FDEEF6'], false)
    expect(out).not.toBe('#FFE3A3')
    for (const bg of ['#FFFFFF', '#FFF1F8', '#FDEEF6']) {
      expect(contrast(rgb(out), rgb(bg))).toBeGreaterThanOrEqual(TEXT_CONTRAST)
    }
    const [r, g, b] = rgb(out)
    expect(r).toBeGreaterThan(b) // still warm, not grey or purple
    expect(g).toBeGreaterThan(b)
  })
  it('lightens on a dark theme instead', () => {
    const out = readableOn('#5A3CC0', ['#0B0B14'], true)
    expect(contrast(rgb(out), rgb('#0B0B14'))).toBeGreaterThanOrEqual(TEXT_CONTRAST)
    expect(rgb(out)[0] + rgb(out)[1] + rgb(out)[2]).toBeGreaterThan(0x5a + 0x3c + 0xc0)
  })
  it('passes through anything that is not a plain hex colour', () => {
    expect(readableOn('rgb(1 2 3)', ['#FFFFFF'], false)).toBe('rgb(1 2 3)')
    expect(readableOn('#FFE3A3', ['transparent'], false)).toBe('#FFE3A3')
  })
})

describe('text-safe palette tokens', () => {
  it('every theme gives every palette colour a -text twin that reads on its surfaces', () => {
    for (const t of themeList) {
      const vars = themeToCssVars(t.tokens, t.dark)
      for (const key of ['c1', 'c2', 'c3', 'c4', 'c5', 'primary'] as const) {
        const name = `--${key}-text`
        const v = vars[name]
        expect(v, `${t.id} ${name}`).toBeTruthy()
        for (const bg of [t.tokens.surface, t.tokens.surface2, t.tokens.bg]) {
          expect(contrast(rgb(v as string), rgb(bg)), `${t.id} ${name} on ${bg}`).toBeGreaterThanOrEqual(TEXT_CONTRAST)
        }
      }
    }
  })
  it('the stylesheet carries them, and the raw fills are unchanged', () => {
    const css = allThemesCss()
    expect(css).toContain('--c5-text:')
    expect(themeToCssVars(themes.bubblegum.tokens)['--c5']).toBe(themes.bubblegum.tokens.c5)
  })
})
