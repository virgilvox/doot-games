import { z } from '@doot-games/sdk'
import { gameCatalog, supportsSharedLobby } from '@doot-games/games/catalog'
import {
  availableAction,
  reportControl,
  requestAction,
  nativeShow,
  tvScreens,
  tvSecret,
} from '../../utils/tv-screens'

const screenMessage = z.object({
  action: z.enum([
    'display',
    'claim',
    'status',
    'disconnect',
    'stop',
    'launch',
    'switch',
    'input',
    'player-status',
    'player-input',
  ]),
  code: z
    .string()
    .regex(/^[A-F0-9]{10}$/)
    .optional(),
  run: z.string().max(64).optional(),
  displayKey: z.string().max(64).optional(),
  retry: z.boolean().optional(),
  revision: z.number().int().nonnegative().optional(),
  room: z.string().max(16).optional(),
  progress: z.string().max(1024).optional(),
  requirement: z.string().max(1024).optional(),
  label: z.string().max(128).optional(),
  pluginId: z.string().max(128).optional(),
  gameId: z.string().max(128).optional(),
})

export default defineEventHandler(async (event) => {
  const { tvMode } = useRuntimeConfig(event).public
  if (!tvMode) throw createError({ statusCode: 404 })
  setHeader(event, 'Cache-Control', 'private, no-store')
  if (
    getHeader(event, 'x-doot-tv') !== '1' ||
    (process.env.PUBLIC_BASE_URL &&
      getHeader(event, 'origin') !== new URL(process.env.PUBLIC_BASE_URL).origin)
  ) {
    throw createError({ statusCode: 403 })
  }
  const cookie = (key: string, value: string) =>
    setCookie(event, key, value, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.PUBLIC_BASE_URL?.startsWith('https:'),
      maxAge: key === 'doot-tv' ? 31536000 : 43200,
    })
  const body = await readValidatedBody(event, (value) => screenMessage.parse(value))
  const action = body.action
  if (action === 'display') {
    const displayCookie = getCookie(event, 'doot-tv')
    // Some TV WebViews omit cookies on fetch. Only mint a separate, read-only
    // grant after a cookie round trip failed. Never expose the HttpOnly value.
    const fallback = !displayCookie && body.retry === true
    let id =
      displayCookie ||
      (fallback && typeof body.displayKey === 'string' ? body.displayKey : undefined)
    if (!id || !tvScreens.lookup(id)) {
      id = tvSecret()
      if (!fallback) cookie('doot-tv', id)
    }
    const screen = tvScreens.open(id)
    if (!screen) throw createError({ statusCode: 429 })
    return {
      displayKey: fallback ? id : undefined,
      code: screen.code,
      paired: !!screen.owner,
      command:
        screen.show && body.run === screen.show.id ? reportControl(screen.show, body) : undefined,
      launch: body.retry === true ? screen.show?.take() : undefined,
      run: screen.show?.id,
    }
  }
  const user = await requireUser(event)
  if (action === 'player-status' || action === 'player-input') {
    const screen = tvScreens.ownedRoom(user.id, body.room)
    const show = screen?.show
    if (!screen || !show) return { paired: false }
    if (action === 'player-input') {
      if (body.run !== show.id || !requestAction(show, body.revision))
        throw createError({ statusCode: 409 })
      if (screen.controller) tvScreens.control(screen.controller, user.id, true)
    }
    return { paired: true, run: show.id, revision: show.sequence, primary: availableAction(show) }
  }
  const token = getCookie(event, 'doot-remote') || ''
  const current = tvScreens.control(token, user.id)
  if (action === 'claim') {
    const claimed = typeof body.code === 'string' && tvScreens.claim(body.code, user.id)
    if (!claimed || !claimed.controller) throw createError({ statusCode: 409 })
    if (current) tvScreens.disconnect(current)
    cookie('doot-remote', claimed.controller)
    return { paired: true }
  }
  if (!current) throw createError({ statusCode: 410 })
  function snapshot() {
    return {
      paired: true,
      run: current?.show?.id,
      room: current?.show?.room,
      title: current?.show?.title,
      pluginId: current?.show?.pluginId,
      progress: current?.show?.progress,
      interrupted: !!current?.show?.lastReport && Date.now() - current.show.lastReport > 5000,
      primary: current?.show && availableAction(current.show),
      revision: current?.show?.sequence,
      requirement: current?.show?.requirement,
    }
  }
  if (action === 'status') return snapshot()
  if (action === 'disconnect') {
    tvScreens.disconnect(current)
    deleteCookie(event, 'doot-remote', { path: '/' })
    return { paired: false }
  }
  if (body.run !== current.show?.id) throw createError({ statusCode: 409 })
  tvScreens.control(token, user.id, true)
  cookie('doot-remote', token)
  if (action === 'input' && current.show) {
    if (!requestAction(current.show, body.revision)) throw createError({ statusCode: 409 })
    return snapshot()
  }
  if (action === 'stop') {
    current.show?.close()
    current.show = undefined
    return { paired: true }
  }
  const previous = current.show
  const switching = action === 'switch' && previous?.room
  if (!switching && (action !== 'launch' || previous)) throw createError({ statusCode: 400 })
  let title: string | undefined
  let launch: { pluginId: string; themeId?: string; config?: unknown }
  if (typeof body.gameId === 'string') {
    const game = await getGame(body.gameId, user.id)
    if (!game || game.ownerId !== user.id) throw createError({ statusCode: 404 })
    title = game.title
    launch = {
      pluginId: game.pluginId,
      themeId: game.themeId,
      config: await resolveDeckRefs(game.config, user.id),
    }
  } else {
    if (!body.pluginId || !gameCatalog.some((g) => g.id === body.pluginId))
      throw createError({ statusCode: 400 })
    launch = { pluginId: body.pluginId }
  }
  if (current.show !== previous || tvScreens.control(token, user.id) !== current)
    throw createError({ statusCode: 409 })
  if (switching && (!previous?.lastReport || Date.now() - previous.lastReport > 5000))
    throw createError({ statusCode: 409 })
  if (!supportsSharedLobby(launch.pluginId)) throw createError({ statusCode: 400 })
  const show = nativeShow({ ...launch, previousRun: previous?.id })
  show.pluginId = launch.pluginId
  show.title = title ?? gameCatalog.find((g) => g.id === launch.pluginId)?.name
  // Keep the host's player iframe mounted until the new lobby reports back.
  if (switching) show.room = previous?.room
  if (!tvScreens.play(current, show)) {
    show.close()
    throw createError({ statusCode: 429 })
  }
  return snapshot()
})
