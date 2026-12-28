<script setup lang="ts">
import { screenRequest } from '../utils/screen'
import { prepareCast } from '../utils/tv-cast'

const props = defineProps<{ gameId: string }>()
const appId = useRuntimeConfig().public.castAppId
const busy = ref(false)
const status = ref('')
const cast = shallowRef<() => Promise<string>>()
onMounted(async () => {
  if (!appId) return
  try {
    cast.value = await prepareCast(appId)
  } catch {
    // Pairing from the TV browser remains available without the Cast SDK.
  }
})

async function launch() {
  if (busy.value || !cast.value) return
  busy.value = true
  status.value = ''
  try {
    const code = await cast.value()
    await screenRequest('claim', { code })
    try {
      await screenRequest('launch', { gameId: props.gameId })
    } catch {
      status.value = 'Connected. Open TV remote to choose a game.'
      return
    }
    await navigateTo('/remote')
  } catch {
    status.value = 'Could not pair. Reconnect your screen and try again.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <NuxtLink to="/remote" class="btn btn-ghost">TV remote</NuxtLink>
  <button v-if="cast" class="btn btn-primary" type="button" :disabled="busy" @click="launch">
    {{ busy ? 'Connecting…' : 'Cast to TV' }}
  </button>
  <span v-if="status" role="status">{{ status }}</span>
</template>
