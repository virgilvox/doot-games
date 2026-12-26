import { describe, expect, it } from 'vitest'
import { CUE_FILES, NICKNAME_FILES, SFX_BASE, cueFileUrl, nicknameFileUrl } from './sfx-files'
import { NICKNAME_SFX, nicknameSfxFor } from './sfx-map'

describe('real SFX file map (BBC Sound Effects archive)', () => {
  it('every show cue resolves to a served /party-bingo/sfx/ clip', () => {
    for (const cue of ['drumroll', 'reveal', 'fanfare', 'fullHouseFanfare', 'fastSting', 'nope']) {
      const url = cueFileUrl(cue)
      expect(url, `cue ${cue}`).toBeTruthy()
      expect(url).toMatch(/^\/party-bingo\/sfx\/[\w-]+\.mp3$/)
    }
  })

  it('cueFileUrl returns null for an unmapped cue (stays synthesized)', () => {
    expect(cueFileUrl('columnTone')).toBeNull()
    expect(cueFileUrl('daubTap')).toBeNull()
  })

  it('every real nickname kind resolves to a served clip', () => {
    for (const kind of Object.keys(NICKNAME_FILES)) {
      const url = nicknameFileUrl(kind)
      expect(url, `kind ${kind}`).toBeTruthy()
      expect(url).toMatch(/^\/party-bingo\/sfx\/[\w-]+\.mp3$/)
    }
  })

  it('nicknameFileUrl returns null for kinds with no real clip (synth fallback)', () => {
    expect(nicknameFileUrl('cough')).toBeNull()
    expect(nicknameFileUrl('drum')).toBeNull()
    expect(nicknameFileUrl('buzz')).toBeNull()
  })

  it('every real nickname kind is a valid NicknameSfxKind (no orphan files)', () => {
    const validKinds = new Set(Object.values(NICKNAME_SFX))
    for (const kind of Object.keys(NICKNAME_FILES)) {
      expect(validKinds.has(kind), `orphan kind ${kind}`).toBe(true)
    }
  })

  it('the iconic calls the user asked for keep their synthesized kind (fallback intact)', () => {
    // These still map to a kind; whether it has a real clip is a separate concern.
    expect(nicknameSfxFor(2)).toBe('quack')
    expect(nicknameSfxFor(9)).toBe('cough')
    expect(nicknameSfxFor(53)).toBe('beep')
    expect(nicknameSfxFor(4)).toBe('knock')
  })

  it('SFX_BASE is the repo public convention path', () => {
    expect(SFX_BASE).toBe('/party-bingo/sfx/')
  })
})