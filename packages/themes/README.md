# @doot-games/themes

The design system as data: six theme token packs and CSS generation.

**Public surface**
- `themes`, `themeList`, `getTheme`, `isThemeId`, `DEFAULT_THEME_ID` - the packs
  (`doot`, `cutesie`, `bubblegum`, `cyber`, `professional`, `playful`), each `{ id, name,
  description, dark, tokens }`.
- `ThemeTokens` - the CSS custom-property contract every component reads.
- `allThemesCss()` / per-theme CSS generation (injected so there's no FOUC).
- Text-safe palette: every theme also emits `--c1-text`..`--c5-text` and
  `--primary-text`, the same hue moved until it reads at 4.5:1 on the theme's
  surfaces (`contrast.ts`, `readableOn`). Print TEXT in the `-text` token; use the raw
  `--c1` for fills (bars, avatars, chips). A pastel accent is a fine fill and an
  unreadable score.
- `@doot-games/themes/base.css` - the base stylesheet.

Ported from `doot-mockup.html`, the canonical design source.
