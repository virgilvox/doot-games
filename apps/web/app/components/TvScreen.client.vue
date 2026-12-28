<script setup lang="ts">
import type { HostControl } from '@doot-games/games'
import { DootLogo, QrCode } from '@doot-games/ui'
import { screenRequest, type ScreenState } from '../utils/screen'

import { receiveCast } from '../utils/tv-cast'

const props = defineProps<{ castMode?: boolean }>()
let stopCast: (() => void) | undefined
const origin = useRuntimeConfig().public.baseUrl || location.origin
const state = ref<ScreenState>()
const game = shallowRef<ScreenState['launch']>()
const evening = ref(0)
const offline = ref(false)
let timer: ReturnType<typeof setTimeout>
let disposed = false
let revision = 0
let control: HostControl | undefined
function onControl(next: HostControl) {
  revision++
  control = next
}
let displayKey = ''
try { displayKey = localStorage.getItem('doot-display') || '' } catch { /* Storage disabled */ }
async function sync() {
  try {
    const result = await screenRequest('display', {
      retry: true, displayKey, run: state.value?.run,
      revision, progress: control?.progress?.(), room: control?.room, label: control?.label, requirement: control?.requirement,
    })
    if (result.displayKey !== displayKey) {
      displayKey = result.displayKey || ''
      try {
        if (displayKey) localStorage.setItem('doot-display', displayKey)
        else localStorage.removeItem('doot-display')
      } catch { /* Keep the display key in memory for this page. */ }
    }
    if (disposed) return
    if (result.run !== state.value?.run) {
      control = undefined
      game.value = undefined
      if (result.launch) {
        if (!result.launch.previousRun || result.launch.previousRun !== state.value?.run) {
          resetHostSession('tv')
          evening.value++
        }
        game.value = result.launch
      }
    }
    if (result.command === revision && control?.apply) {
      // Consume before executing. A retry or an auto-lock cannot advance twice.
      revision++
      control.apply()
    }
    state.value = result
    offline.value = false
    if (props.castMode && !stopCast) {
      stopCast = await receiveCast(() => state.value?.code || '')
      if (disposed) stopCast()
    }
  } catch {
    offline.value = true
  }
  if (!disposed) timer = setTimeout(sync, control ? 500 : 1200)
}
onMounted(async () => {
  // Probe before showing a QR, so a failed Set-Cookie never strands a scan.
  if (!displayKey) await screenRequest('display').catch(() => {})
  if (!disposed) void sync()
})
onScopeDispose(() => { disposed = true; clearTimeout(timer); stopCast?.() })
</script>
<template>
  <TvEvening v-if="game && state?.run" :key="evening" :run="state.run" :game="game" :on-control="onControl" />
  <main v-else class="screen">
    <p v-if="offline">Reconnecting…</p>
    <p v-else-if="state?.run">Choose another game on your phone to start fresh.</p>
    <template v-else>
      <DootLogo :size="52" />
      <template v-if="state?.code">
        <h1>Scan to host a game</h1>
        <QrCode :key="state.code" :value="origin + '/remote#' + state.code" :size="640" alt="Scan to connect your phone" />
        <p>Or visit {{ origin.replace(/^https?:\/\//, '') }}/remote</p>
        <strong>{{ state.code.slice(0,5) }} {{ state.code.slice(5) }}</strong>
      </template>
      <template v-else-if="state?.paired">
        <h1>Phone connected</h1>
        <p>Choose a game on your phone.</p>
      </template>
      <p v-else>Connecting…</p>
    </template>
  </main>
</template>
<style scoped>
.screen { height: 100vh; display: grid; align-content: center; justify-items: center; gap: 1.8vh; font-size: 3.5vh; text-align: center; }
.screen :deep(.qr) { width: 43vh; height: 43vh; padding: 3vh; }
.screen strong { font: bold 7vh monospace; letter-spacing: .06em; }
.screen h1, .screen p { margin: 0; }
</style>
