<script setup lang="ts">
import type { HostControl } from '@doot-games/games'
import type { ScreenState } from '../utils/screen'

defineProps<{
  game: NonNullable<ScreenState['launch']>
  run: string
  onControl: (control: HostControl) => void
}>()

const connection = useHostConnection('tv')
</script>

<template>
  <HostRoom class="tv-stage" :key="run" :connection="connection" :switching="!!game.previousRun"
    :plugin-id="game.pluginId" :config="game.config" :theme-id="game.themeId"
    :tv-drive="false" :on-control="onControl" />
</template>

<style scoped>
/* Reserve a safe margin around the display. Cast can report a 960x540 viewport. */
.tv-stage {
  padding: 3vh 3vw;
}
.tv-stage :deep(.stage-bar) { margin-bottom: 2vh; }
.tv-stage :deep(.ticket-card) { padding: 2vh 2vw; }
.tv-stage :deep(.ticket) { gap: 2vh; }
.tv-stage :deep(.ticket-qr img) { width: min(30vh, 232px); height: auto; }
@media (max-height: 640px) {
  .tv-stage :deep(.big-code) { font-size: 13vh; }
  .tv-stage :deep(.join-actions) { display: none; }
  .tv-stage :deep(.roster-card) { padding: 2vh 2vw; }
}
</style>
