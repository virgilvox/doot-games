/**
 * Turn theme tokens into CSS. The TypeScript token objects are the single
 * source of truth; `themes.css` is generated from `allThemesCss()`. The
 * `ThemeProvider` component can also apply `themeToCssVars` inline.
 */
import { readableOn } from './contrast'
import { themeList } from './registry'
import { FONT_TOKENS, TOKEN_TO_CSS_VAR, type Theme, type ThemeTokens } from './tokens'

/** The palette colours that components also print TEXT in. */
const TEXT_TOKENS = ['c1', 'c2', 'c3', 'c4', 'c5', 'primary'] as const

/**
 * `--c1-text` .. `--c5-text` and `--primary-text`: each palette colour as it should
 * be used for TEXT (see `contrast.ts`). Fills keep the raw `--c1`; a component that
 * writes a score or a label in a palette colour uses the `-text` one.
 */
export function textSafeVars(tokens: ThemeTokens, dark: boolean): Record<string, string> {
  const backgrounds = [tokens.surface, tokens.surface2, tokens.bg]
  const out: Record<string, string> = {}
  for (const key of TEXT_TOKENS) {
    out[`${TOKEN_TO_CSS_VAR[key]}-text`] = readableOn(tokens[key], backgrounds, dark)
  }
  return out
}

/** `{ '--bg': '#FBF1E4', ... }`, suitable for an inline `style` binding. `dark` says
 *  which way the text-safe palette moves (darker on a light theme, lighter on a dark). */
export function themeToCssVars(tokens: ThemeTokens, dark = false): Record<string, string> {
  const out: Record<string, string> = {}
  for (const key of Object.keys(TOKEN_TO_CSS_VAR) as Array<keyof ThemeTokens>) {
    out[TOKEN_TO_CSS_VAR[key]] = tokens[key]
  }
  return { ...out, ...textSafeVars(tokens, dark) }
}

function declarationBlock(vars: Record<string, string>): string {
  return Object.entries(vars)
    .map(([name, value]) => `  ${name}: ${value};`)
    .join('\n')
}

/** A single `[data-theme="id"] { … }` rule. */
export function themeRuleCss(theme: Theme): string {
  return `[data-theme="${theme.id}"] {\n${declarationBlock(themeToCssVars(theme.tokens, theme.dark))}\n}`
}

/** The full stylesheet: `:root` font tokens plus every theme rule. */
export function allThemesCss(): string {
  const root = `:root {\n${declarationBlock({ ...FONT_TOKENS })}\n}`
  const dark = themeList
    .filter((t) => t.dark)
    .map((t) => `[data-theme="${t.id}"] { color-scheme: dark; }`)
    .join('\n')
  return [root, ...themeList.map(themeRuleCss), dark].join('\n\n')
}
