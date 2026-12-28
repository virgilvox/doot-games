import { randomBytes } from 'node:crypto'

interface Launch {
  previousRun?: string
  pluginId: string
  themeId?: string
  config?: unknown
}

// Consume the payload once. A reload must never start another copy of a live game.
export function nativeShow(launch: Launch): TvShow {
  let pending: Launch | undefined = launch
  return {
    id: tvSecret(),
    sequence: 0,
    take() {
      const payload = pending
      pending = undefined
      return payload
    },
    close() {
      pending = undefined
    },
  }
}

// A revision authorizes exactly one primary action. Keep it pending until the
// display acknowledges with a newer revision, including after a lost response.
export function reportControl(show: TvShow, report: Record<string, unknown>) {
  const { revision, room, label } = report
  if (
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < show.sequence ||
    revision < 1 ||
    typeof room !== 'string' ||
    !/^[A-Z0-9]{4}$/.test(room)
  )
    return
  if (revision > show.sequence) {
    show.sequence = revision
    show.room = room
    show.requirement =
      typeof report.requirement === 'string' ? report.requirement.slice(0, 128) : undefined
    show.primary = typeof label === 'string' && label.length <= 64 ? label : undefined
    show.pendingUntil = undefined
  }
  show.progress = typeof report.progress === 'string' ? report.progress.slice(0, 100) : undefined
  show.lastReport = Date.now()
  if (show.pendingUntil && show.pendingUntil > Date.now()) return revision
}

export function availableAction(show: TvShow) {
  if (
    !show.lastReport ||
    Date.now() - show.lastReport > 5000 ||
    (show.pendingUntil ?? 0) > Date.now()
  )
    return
  return show.primary
}

export function requestAction(show: TvShow, revision: unknown) {
  if (revision !== show.sequence || !availableAction(show)) return false
  show.pendingUntil = Date.now() + 5000
  return true
}

export interface TvShow {
  lastReport?: number
  pendingUntil?: number
  take: () => Launch | undefined
  id: string
  close: () => void
  sequence: number
  room?: string
  title?: string
  pluginId?: string
  progress?: string
  primary?: string
  requirement?: string
}

export interface TvScreen {
  expires: number
  code?: string
  owner?: string
  controller?: string
  show?: TvShow
}

export const tvSecret = () => randomBytes(32).toString('hex')
const idle = 12 * 60 * 60 * 1000

// A display token never grants controller rights. Only an authenticated controller
// action extends a lease. An unattended TV polling for commands cannot keep it alive.
export function createScreens(limit = 256) {
  const screens = new Map<string, TvScreen>()
  function sweep() {
    for (const [id, screen] of screens) {
      if (screen.expires <= Date.now()) {
        screens.delete(id)
        screen.show?.close()
      }
    }
  }
  function lookup(id: string) {
    sweep()
    return screens.get(id)
  }
  function disconnect(screen: TvScreen) {
    screen.show?.close()
    screen.expires = 0
    screen.show = undefined
    sweep()
  }
  return {
    sweep,
    lookup,
    disconnect,
    open(id: string) {
      const current = lookup(id)
      if (current) return current
      if (screens.size >= limit) return
      const screen: TvScreen = {
        code: randomBytes(5).toString('hex').toUpperCase(),
        expires: Date.now() + 120000,
      }
      screens.set(id, screen)
      return screen
    },
    claim(code: string, owner: string) {
      sweep()
      if (!/^[A-F0-9]{10}$/.test(code)) return
      for (const screen of screens.values()) {
        if (screen.code !== code) continue
        screen.code = undefined
        screen.owner = owner
        screen.controller = tvSecret()
        screen.expires = Date.now() + idle
        return screen
      }
    },
    // A second signed-in device can advance its owner's native game. A public
    // room code alone never grants control or access to the launch payload.
    ownedRoom(owner: string, room: unknown) {
      sweep()
      if (!owner || typeof room !== 'string' || !/^[A-Z0-9]{4}$/.test(room)) return
      const matches = [...screens.values()].filter(
        (screen) => screen.owner === owner && screen.show?.room === room,
      )
      return matches.length === 1 ? matches[0] : undefined
    },
    control(token: string, owner: string, active = false) {
      sweep()
      if (!token || !owner) return
      for (const screen of screens.values()) {
        if (screen.controller === token && screen.owner === owner) {
          if (active) screen.expires = Date.now() + idle
          return screen
        }
      }
    },
    play(screen: TvScreen, show: TvShow) {
      sweep()
      if (!screen.owner || screen.expires <= Date.now()) return false
      screen.show?.close()
      screen.show = show
      return true
    },
  }
}
export const tvScreens = createScreens()
