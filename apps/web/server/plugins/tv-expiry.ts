import { tvScreens } from '../utils/tv-screens'

export default defineNitroPlugin((app) => {
  const timer = setInterval(tvScreens.sweep, 60000)
  timer.unref()
  app.hooks.hook('close', () => clearInterval(timer))
})
