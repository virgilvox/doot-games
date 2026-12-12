/**
 * Text-safe versions of a theme's palette colours.
 *
 * The five accents (`c1`..`c5`) and `primary` are picked to look good as FILLS: bars,
 * avatars, confetti, chips. Components also print text in them (scores, kickers, the
 * "3 of 12 got it" count), and on a light theme a pastel fill is unreadable as text:
 * Bubblegum's yellow scores were 1.1:1 on white, invisible on a TV across a room. For
 * each, `--<name>-text` is the same hue with its lightness moved toward the ink until it
 * reads at WCAG AA (4.5:1) on every surface the text can sit on. A colour that already
 * reads is returned unchanged, so a theme whose accents work as text (Cyber) is untouched.
 */

type RGB = [number, number, number]

export const TEXT_CONTRAST = 4.5

export function parseHex(hex: string): RGB | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  let h = m[1] as string
  if (h.length === 3) h = [...h].map((c) => c + c).join('')
  return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as RGB
}

function toHex([r, g, b]: RGB): string {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`.toUpperCase()
}

function luminance([r, g, b]: RGB): number {
  const f = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

export function contrast(a: RGB, b: RGB): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

function toHsl([r, g, b]: RGB): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  return [h / 6, s, l]
}

function fromHsl([h, s, l]: [number, number, number]): RGB {
  if (s === 0) return [l * 255, l * 255, l * 255]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const hue = (t: number) => {
    let x = t
    if (x < 0) x += 1
    if (x > 1) x -= 1
    if (x < 1 / 6) return p + (q - p) * 6 * x
    if (x < 1 / 2) return q
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6
    return p
  }
  return [hue(h + 1 / 3) * 255, hue(h) * 255, hue(h - 1 / 3) * 255]
}

/**
 * `color`, darkened (on a light theme) or lightened (on a dark one) in steps of 1%
 * lightness, keeping its hue and saturation, until it reaches `target` contrast
 * against every one of `backgrounds`. Returns `color` itself when it already does,
 * or when any value is not a plain hex colour (nothing to compute; leave it alone).
 */
export function readableOn(color: string, backgrounds: string[], dark: boolean, target = TEXT_CONTRAST): string {
  const fg = parseHex(color)
  const bgs = backgrounds.map(parseHex)
  if (!fg || bgs.some((b) => !b)) return color
  const worst = (c: RGB) => Math.min(...(bgs as RGB[]).map((b) => contrast(c, b)))
  if (worst(fg) >= target) return color
  const [h, s, l0] = toHsl(fg)
  let best = fg
  for (let i = 1; i <= 100; i++) {
    const l = dark ? Math.min(1, l0 + i / 100) : Math.max(0, l0 - i / 100)
    const c = fromHsl([h, s, l])
    best = c
    if (worst(c) >= target) break
  }
  return toHex(best)
}
