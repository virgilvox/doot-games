<script setup lang="ts">
import { gameCatalog, supportsSharedLobby } from '@doot-games/games/catalog'
import { GameTypeIcon } from '@doot-games/ui'

const props = defineProps<{
  games: { id: string; title: string; pluginId: string }[]
  busy: boolean
}>()
const emit = defineEmits<{
  choose: [choice: { title: string; pluginId: string; gameId?: string }]
}>()
const query = ref('')
const library = ref(true)
const saved = computed(() => props.games.filter(g => supportsSharedLobby(g.pluginId)))
const mine = computed(() => library.value && saved.value.length > 0)
const choices = computed(() => {
  const games = mine.value
    ? saved.value.map(g => ({ title: g.title, pluginId: g.pluginId, gameId: g.id }))
    : gameCatalog.filter(g => supportsSharedLobby(g.id)).map(g => ({ title: g.name, pluginId: g.id, gameId: undefined }))
  return games.filter(g => g.title.toLowerCase().includes(query.value.trim().toLowerCase()))
})
watch(() => props.games, () => {
  if (query.value) library.value = false
})
watch(mine, () => { query.value = '' })
</script>

<template>
  <div class="picker">
    <div v-if="saved.length" class="tabs">
      <button :aria-pressed="mine" @click="library = true">Your games</button>
      <button :aria-pressed="!mine" @click="library = false">Game types</button>
    </div>
    <label class="search">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
        <circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>
      </svg>
      <input v-model="query" type="search" placeholder="Search games" aria-label="Search games">
    </label>
    <div class="games">
      <button v-for="game in choices" :key="game.gameId || game.pluginId" :disabled="busy"
        class="pick" @click="emit('choose', game)">
        <GameTypeIcon :type="game.pluginId" :size="42" />
        <span>{{ game.title }}</span>
      </button>
    </div>
    <p v-if="!choices.length" role="status">No games found. Try a different name.</p>
  </div>
</template>

<style scoped>
.picker { min-width: 0; display: grid; gap: 16px; }
.tabs, .games { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.tabs { padding: 4px; background: var(--line-soft); border-radius: 24px; gap: 4px; }
button, input { font: inherit; color: inherit; border: 0; background: none; }
button { cursor: pointer; font-weight: 800; min-height: 42px; border-radius: 22px; }
button[aria-pressed=true] { background: var(--surface); box-shadow: 0 1px 3px #0002; }
.search { display: flex; align-items: center; padding: 0 14px; gap: 10px; border: 2px solid var(--line-soft); background: var(--surface); border-radius: 14px; }
.search:focus-within { border-color: var(--ink); }
input { width: 100%; min-width: 0; height: 46px; outline: none; font-size: 16px; }
.pick { display: flex; align-items: center; gap: 10px; padding: 12px 10px; text-align: left; background: var(--surface); border: 2px solid var(--ink); border-radius: 18px; box-shadow: 0 3px var(--ink); line-height: 1.15; overflow-wrap: anywhere; }
.pick:active { transform: translateY(3px); box-shadow: none; }
.pick :deep(.ti) { flex-shrink: 0; }
@media (max-width: 355px) { .games { grid-template-columns: 1fr; } }
</style>
