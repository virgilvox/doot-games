import { describe, it, expect, vi } from 'vitest'
import {
  availableAction,
  createScreens,
  nativeShow,
  reportControl,
  requestAction,
} from './tv-screens'

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Expected a value')
  return value
}

describe('TV screen sessions', () => {
  it('only offers player controls for a unique room owned by the signed-in host', () => {
    const sessions = createScreens()
    for (const id of ['one', 'two']) {
      const screen = required(sessions.open(id))
      sessions.claim(required(screen.code), 'host')
      const show = nativeShow({ pluginId: 'guess' })
      sessions.play(screen, show)
      reportControl(show, { room: 'ABCD', revision: 1, label: 'Start game' })
      expect(sessions.ownedRoom('guest', 'ABCD')).toBeUndefined()
      expect(sessions.ownedRoom('host', undefined)).toBeUndefined()
      expect(sessions.ownedRoom('host', 'ABCD')).toBe(id === 'one' ? screen : undefined)
    }
  })
  it('rejects duplicate taps, stale phases and requests after the TV goes offline', () => {
    vi.useFakeTimers()
    try {
      const show = nativeShow({ pluginId: 'guess' })
      const open = { room: 'ABCD', revision: 1, label: 'Lock voting' }
      reportControl(show, open)
      expect(availableAction(show)).toBe('Lock voting')
      expect(requestAction(show, 1)).toBe(true)
      expect(requestAction(show, 1)).toBe(false)
      expect(availableAction(show)).toBeUndefined()
      expect(reportControl(show, open)).toBe(1)
      // Auto-lock raced the request. Never apply the old tap to Reveal.
      expect(reportControl(show, { ...open, revision: 2, label: 'Reveal' })).toBeUndefined()
      expect(reportControl(show, open)).toBeUndefined()
      expect(requestAction(show, 1)).toBe(false)
      expect(availableAction(show)).toBe('Reveal')
      vi.advanceTimersByTime(5100)
      expect(requestAction(show, 2)).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
  it('hands a native run to one display load and clears pending launches on revocation', () => {
    const sessions = createScreens()
    const screen = required(sessions.open('tv'))
    sessions.claim(required(screen.code), 'host')
    const first = nativeShow({ pluginId: 'guess' })
    expect(sessions.play(screen, first)).toBe(true)
    expect(first.take?.()).toEqual({ pluginId: 'guess' })
    expect(sessions.open('tv')?.show?.take?.()).toBeUndefined()
    const next = nativeShow({ pluginId: 'faker' })
    expect(sessions.play(screen, next)).toBe(true)
    sessions.disconnect(screen)
    expect(next.take?.()).toBeUndefined()
  })
  it('retains the same pairing across display reloads and isolates the controller', () => {
    const sessions = createScreens()
    const { code } = required(sessions.open('display'))
    const screen = required(sessions.claim(required(code), 'host'))
    expect(sessions.claim(required(code), 'other')).toBeUndefined()
    expect(sessions.control('display', 'host')).toBeUndefined()
    expect(sessions.control(required(screen.controller), 'other')).toBeUndefined()
    expect(sessions.control(required(screen.controller), 'host')).toBe(screen)
    const show = { ...nativeShow({ pluginId: 'guess' }), close: vi.fn() }
    expect(sessions.play(screen, show)).toBe(true)
    expect(sessions.open('display')?.show).toBe(show)
    expect(sessions.open('other')?.show).toBeUndefined()
    sessions.disconnect(screen)
    expect(show.close).toHaveBeenCalledOnce()
    expect(sessions.open('display')?.code).toBeTruthy()
    expect(sessions.control(required(screen.controller), 'host')).toBeUndefined()
  })
  it('expires challenges and idle connections even if the screen keeps polling', () => {
    vi.useFakeTimers()
    try {
      const sessions = createScreens(1)
      const first = required(sessions.open('screen'))
      expect(sessions.open('other')).toBeUndefined()
      vi.advanceTimersByTime(120000)
      expect(sessions.claim(required(first.code), 'host')).toBeUndefined()
      const screen = required(
        sessions.claim(required(required(sessions.open('screen')).code), 'host'),
      )
      vi.advanceTimersByTime(11 * 3600000)
      expect(sessions.open('screen')).toBe(screen)
      vi.advanceTimersByTime(3600000)
      expect(sessions.open('screen')?.owner).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })
})
