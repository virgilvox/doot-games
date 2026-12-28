<script setup lang="ts">
import { screenRequest, type ScreenState } from '../utils/screen'

const props = defineProps<{ room: string }>()
const session = authClient.useSession()
const state = ref<ScreenState>()
const busy = ref(false)

watch(() => session.value.data?.user.id, (owner, _, cleanup) => {
  state.value = undefined
  if (!owner) return
  // The room can appear on the TV just before its first server heartbeat.
  let misses = 0
  let stopped = false
  let timer: ReturnType<typeof setTimeout>
  cleanup(() => { stopped = true; clearTimeout(timer) })
  async function poll() {
    const previous = state.value
    try {
      const result = await screenRequest('player-status', { room: props.room })
      if (stopped) return
      if (!busy.value && previous === state.value) state.value = result
      if (result.paired) misses = 0
      else if (++misses >= 3) return
    } catch {
      if (!stopped) state.value = undefined
    }
    if (!stopped) timer = setTimeout(poll, 1200)
  }
  void poll()
}, { immediate: true })

async function advance() {
  const previous = state.value
  if (!previous?.primary || busy.value) return
  busy.value = true
  try {
    const result = await screenRequest('player-input', {
      room: props.room, run: previous.run, revision: previous.revision,
    })
    if (state.value === previous) state.value = result
  } catch {
    state.value = undefined
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div v-if="state?.primary" class="host-action">
    <strong>Host</strong>
    <button class="btn btn-primary" :disabled="busy" @click="advance">{{ state.primary }}</button>
  </div>
</template>

<style scoped>
.host-action { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
</style>
