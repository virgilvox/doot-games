import type { GameComposition } from '@doot-games/sdk'

export interface ScreenState {
  revision?: number
  command?: number
  interrupted?: boolean
  launch?: { previousRun?: string; pluginId: string; themeId?: string; config?: GameComposition }
  displayKey?: string
  code?: string
  paired: boolean
  run?: string
  room?: string
  title?: string
  pluginId?: string
  progress?: string
  primary?: string
  requirement?: string
}
export function screenRequest(action: string, data: Record<string, unknown> = {}) {
  return $fetch<ScreenState>('/api/screen', {
    method: 'POST',
    credentials: 'include',
    headers: { 'x-doot-tv': '1' },
    body: { action, ...data },
    timeout: 10000,
  })
}
