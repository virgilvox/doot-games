import { isTvBrowser } from '../utils/tv-browser'

export default defineEventHandler((event) => {
  if (!useRuntimeConfig(event).public.tvMode || event.path.split('?')[0] !== '/') return
  setHeader(event, 'Vary', 'User-Agent')
  setHeader(event, 'Cache-Control', 'private, no-store')
  // A display cookie is a pairing credential, not a device classification.
  // Visiting /tv on a computer must not redirect its home page for a year.
  if (isTvBrowser(getHeader(event, 'user-agent') || '')) return sendRedirect(event, '/tv', 302)
})
