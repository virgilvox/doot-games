<script setup lang="ts">
import { gameCatalog } from '@doot-games/games/catalog'
import { computed } from 'vue'
import { playerLabel } from '../utils/playerCounts'

const props = defineProps<{ pluginId: string }>()
const label = computed(() => playerLabel(gameCatalog.find((game) => game.id === props.pluginId) ?? {}))
</script>

<template>
  <span v-if="label" class="badge player-badge">{{ label }}</span>
</template>

<style scoped>
.player-badge {
  align-self: flex-start;
  width: fit-content;
  white-space: nowrap;
}
</style>
