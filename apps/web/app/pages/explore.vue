<script setup lang="ts">
import { flagshipGames, gameCatalog } from '@doot-games/games/catalog'
import { themeList } from '@doot-games/themes'
import { GameCover } from '@doot-games/ui'
import { computed, ref } from 'vue'
import { fitsGroup, rangeError } from '../utils/playerCounts'

interface SavedGameSummary {
  id: string
  pluginId: string
  title: string
  themeId: string
  visibility: 'private' | 'unlisted' | 'public'
  authorName: string | null
  authorHandle: string | null
  description: string | null
  coverImage: string | null
  createdAt: number
}
const { data: pub } = await useFetch<{ games: SavedGameSummary[] }>('/api/games')
const publicGames = computed(() => pub.value?.games ?? [])
const typeName = (id: string) => gameCatalog.find((c) => c.id === id)?.name ?? id

// ---- filters -------------------------------------------------------------
const rangeOpen = ref(false)
const rangeButton = ref<HTMLButtonElement>()
const customSize = ref(false)
const ninePlus = ref(false)
const low = ref<number | ''>('')
const high = ref<number | ''>('')
const error = computed(() => rangeError(low.value, high.value))
const rangeLabel = computed(() => {
  if (!customSize.value || error.value) return 'Range'
  if (low.value && high.value && low.value !== high.value) return `${low.value}–${high.value}`
  return String(low.value || high.value || 'Range')
})
function toggleRange() {
  if (rangeOpen.value) closeRange()
  else rangeOpen.value = true
}
function closeRange() {
  rangeOpen.value = false
  rangeButton.value?.focus()
}
function editRange() {
  ninePlus.value = false
  customSize.value = low.value !== '' || high.value !== ''
}
function selectSize(size: number | '') {
  customSize.value = false
  rangeOpen.value = false
  ninePlus.value = size === 9
  low.value = size
  high.value = ninePlus.value ? '' : size
}
function matchesPlayers(id: string) {
  const game = gameCatalog.find((g) => g.id === id)
  if (ninePlus.value) return !!game && (game.maxPlayers ?? Number.POSITIVE_INFINITY) >= 9
  return !error.value && fitsGroup(game, low.value, high.value)
}
const search = ref('')
const typeFilter = ref<string>('all')
const themeFilter = ref<string>('all')
const types = computed(() => gameCatalog.map((c) => ({ id: c.id, name: c.name })))

useDootSeo({
  title: 'Browse party games on Doot',
  description: 'Ready-to-play Games From Doot plus games made by the community. Host any of them on a big screen.',
})

const q = computed(() => search.value.trim().toLowerCase())
function textMatch(title: string, type: string) {
  return !q.value || title.toLowerCase().includes(q.value) || typeName(type).toLowerCase().includes(q.value)
}

// "Games From Doot": ready-to-play flagships, hosted directly. Listed
// alphabetically by name for a predictable, scannable grid.
const doot = computed(() =>
  flagshipGames
    .filter((g) => typeFilter.value === 'all' || g.id === typeFilter.value)
    .filter((g) => themeFilter.value === 'all') // flagships are theme-agnostic
    .filter((g) => matchesPlayers(g.id))
    .filter((g) => textMatch(g.name, g.id))
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name)),
)
// Community: public games published by others.
const community = computed(() =>
  publicGames.value
    .filter((g) => typeFilter.value === 'all' || g.pluginId === typeFilter.value)
    .filter((g) => themeFilter.value === 'all' || g.themeId === themeFilter.value)
    .filter((g) => matchesPlayers(g.pluginId))
    .filter((g) => textMatch(g.title, g.pluginId)),
)

const resultCount = computed(() => doot.value.length + community.value.length)
const featured = computed(() => doot.value.find((game) => game.id === 'retro-arcade'))
</script>

<template>
  <main>
    <div class="wrap">
      <section class="section" style="padding-top: 34px">
        <div class="section-head" style="margin-bottom: 18px">
          <div><span class="kicker">Discover</span><h2>Explore games</h2></div>
        </div>

        <div class="toolbar">
          <div class="search">
            <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
            <input v-model="search" type="search" placeholder="Search games or topics" aria-label="Search games" />
            <span class="result-count" role="status">{{ resultCount }} {{ resultCount === 1 ? 'game' : 'games' }}</span>
          </div>
          <div class="chips">
            <div class="chip-row">
              <span id="filter-type-lbl" class="filter-lbl">Type</span>
              <div class="chip-scroll" role="group" aria-labelledby="filter-type-lbl">
                <button class="chip" :class="{ on: typeFilter === 'all' }" :aria-pressed="typeFilter === 'all'" @click="typeFilter = 'all'">All</button>
                <button v-for="t in types" :key="t.id" class="chip" :class="{ on: typeFilter === t.id }" :aria-pressed="typeFilter === t.id" @click="typeFilter = t.id">{{ t.name }}</button>
              </div>
            </div>
            <div class="chip-row">
              <span id="filter-theme-lbl" class="filter-lbl">Theme</span>
              <div class="chip-scroll" role="group" aria-labelledby="filter-theme-lbl">
                <button class="chip" :class="{ on: themeFilter === 'all' }" :aria-pressed="themeFilter === 'all'" @click="themeFilter = 'all'">All</button>
                <button v-for="t in themeList" :key="t.id" class="chip" :class="{ on: themeFilter === t.id }" :aria-pressed="themeFilter === t.id" @click="themeFilter = t.id">{{ t.name }}</button>
              </div>
            </div>
            <div class="chip-row player-presets" role="group" aria-labelledby="filter-players-lbl">
              <span id="filter-players-lbl" class="filter-lbl">Players</span>
              <div class="chip-scroll">
                <button class="chip" :aria-pressed="low === '' && high === ''" @click="selectSize('')">All</button>
                <button v-for="n in 9" :key="n" class="chip" :aria-pressed="!customSize && (ninePlus ? n === 9 : low === n && high === n)" @click="selectSize(n)">
                  {{ n === 9 ? '9+' : n }}
                </button>
              </div>
              <button
                ref="rangeButton"
                class="chip range-toggle"
                :class="{ on: customSize }"
                :aria-expanded="rangeOpen"
                aria-controls="player-range"
                :aria-describedby="error ? 'range-error' : undefined"
                :aria-label="rangeLabel === 'Range' ? 'Range' : 'Player range ' + rangeLabel"
                @click="toggleRange"
                @keydown.esc="closeRange"
              >
                {{ rangeLabel }}
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                  <path d="m2 4 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" />
                </svg>
              </button>
            </div>
            <div
              v-show="rangeOpen"
              id="player-range"
              role="group"
              aria-label="Group size range"
              :aria-describedby="error ? 'range-error' : 'range-help'"
              @keydown.esc="closeRange"
            >
              <div class="range-fields">
                <label>
                  Min
                  <input
                    v-model.number="low"
                    type="number"
                    min="1"
                    inputmode="numeric"
                    :aria-invalid="!!error"
                    :aria-describedby="error ? 'range-error' : 'range-help'"
                    @input="editRange"
                  />
                </label>
                <span aria-hidden="true">–</span>
                <label>
                  Max
                  <input
                    v-model.number="high"
                    type="number"
                    min="1"
                    inputmode="numeric"
                    :aria-invalid="!!error"
                    :aria-describedby="error ? 'range-error' : 'range-help'"
                    @input="editRange"
                  />
                </label>
                <button class="clear-range" aria-label="Clear player range" @click="selectSize(''); closeRange()">Clear</button>
              </div>
              <span v-if="!error" id="range-help">{{ ninePlus ? 'Games that support 9 or more players.' : 'Enter one size or a range the game must support.' }}</span>
            </div>
            <span v-if="error" id="range-error" role="alert">{{ error }} <template v-if="!rangeOpen">Open Range to edit or select All to reset.</template></span>
          </div>
        </div>

        <!-- featured Game From Doot -->
        <NuxtLink v-if="featured" :to="`/game/${featured.id}`" class="feature">
          <div class="fcontent">
            <span class="fkick">Featured · Game From Doot</span>
            <h2>{{ featured.name }}</h2>
            <p>{{ featured.description }}</p>
            <div class="game-card-footer">
              <span class="btn btn-primary">Host now</span>
              <PlayerBadge :plugin-id="featured.id" />
            </div>
          </div>
          <div class="fart"><GameCover :title="featured.name" :type="featured.id" :height="200" /></div>
        </NuxtLink>
      </section>

      <!-- Games From Doot: ready to play -->
      <section v-if="doot.length" class="section">
        <div class="section-head"><div><span class="kicker">Ready to play</span><h2>Games From Doot</h2></div></div>
        <div class="grid">
          <NuxtLink v-for="g in doot" :key="g.id" :to="`/game/${g.id}`" class="card game-card">
            <GameCover :title="g.name" :type="g.id" />
            <div class="card-body">
              <div class="card-title">{{ g.name }}</div>
              <p class="card-desc">{{ g.description }}</p>
              <div class="game-card-footer">
                <span class="card-cta">Host now &rarr;</span>
                <PlayerBadge :plugin-id="g.id" />
              </div>
            </div>
          </NuxtLink>
        </div>
      </section>

      <!-- Community: public games -->
      <section class="section">
        <div class="section-head"><div><span class="kicker">From the community</span><h2>Public games</h2></div></div>
        <div v-if="community.length" class="grid">
          <div v-for="g in community" :key="g.id" class="card card-link game-card">
            <NuxtLink :to="`/g/${g.id}`" class="card-stretch" :aria-label="`${g.title}, view and host`" />
            <GameCover :title="g.title" :type="g.pluginId" :image="g.coverImage" />
            <div class="card-body">
              <div class="card-title">{{ g.title }}</div>
              <p v-if="g.description" class="card-desc">{{ g.description }}</p>
              <div class="card-meta">
                <span class="badge type">{{ typeName(g.pluginId) }}</span>
                <span class="badge">{{ g.themeId }}</span>
              </div>
              <NuxtLink v-if="g.authorHandle" :to="`/u/@${g.authorHandle}`" class="card-by card-by-link">by @{{ g.authorHandle }}</NuxtLink>
              <p v-else-if="g.authorName" class="card-by">by {{ g.authorName }}</p>
              <div class="game-card-footer">
                <span class="card-cta">View &amp; host &rarr;</span>
                <PlayerBadge :plugin-id="g.pluginId" />
              </div>
            </div>
          </div>
        </div>
        <p v-if="!community.length && publicGames.length" class="empty">No public games match these filters.</p>
        <p v-else-if="!publicGames.length" class="empty">
          No public games yet. <NuxtLink to="/create" class="explore-link">Build one</NuxtLink> and set it public to see it here.
        </p>
      </section>
    </div>
  </main>
</template>

<style scoped>
.toolbar {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin-bottom: 26px;
}
.search {
  display: flex;
  align-items: center;
  gap: 10px;
  background: var(--surface);
  border: var(--bd) solid var(--line);
  border-radius: 999px;
  padding: 13px 20px;
  box-shadow: var(--shadow-sm);
}
.search input {
  border: none;
  outline: none;
  background: transparent;
  font-size: 16px;
  font-weight: 600;
  width: 100%;
  min-width: 0;
  color: var(--ink);
  font-family: inherit;
}
.search input::placeholder {
  color: var(--mute);
}
.search .ic {
  flex: none;
  width: 20px;
  height: 20px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
  color: var(--ink-soft);
}
.chips {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
/* One quiet, single-line row per filter group. The chips scroll sideways rather
   than wrapping into a tall block that crowds the page. */
.chip-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.chip-scroll {
  display: flex;
  gap: 9px;
  align-items: center;
  overflow-x: auto;
  flex-wrap: nowrap;
  padding-bottom: 2px;
  scrollbar-width: thin;
  -ms-overflow-style: none;
  scroll-snap-type: x proximity;
}
.chip-scroll::-webkit-scrollbar {
  height: 5px;
}
.chip-scroll::-webkit-scrollbar-thumb {
  background: var(--line);
  border-radius: 999px;
}
.filter-lbl {
  flex: none;
  width: 68px;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--mute);
}
#filter-players-lbl {
  color: var(--ink-soft);
}
.chip {
  flex: none;
  scroll-snap-align: start;
  border: var(--bd) solid var(--line-soft);
  background: var(--surface);
  border-radius: 999px;
  padding: 8px 15px;
  font-weight: 700;
  font-size: 13px;
  color: var(--ink-soft);
  cursor: pointer;
  transition: all 0.12s;
  font-family: inherit;
}
.player-presets button:focus-visible,
#player-range :is(button, input):focus-visible {
  outline: 2px solid currentColor;
  outline-offset: -4px;
}
.player-presets .chip[aria-pressed="true"], .range-toggle.on {
  text-decoration: underline;
  text-underline-offset: 3px;
}
@media (prefers-reduced-motion: reduce) {
  .player-presets .chip { transition: none; }
}
@media (forced-colors: active) {
  .player-presets .chip[aria-pressed="true"], .range-toggle.on { border-color: Highlight; }
}
.chip:hover {
  border-color: var(--line);
  color: var(--ink);
}
.result-count {
  flex: none;
  color: var(--ink-soft);
  font-size: 13px;
  font-weight: 700;
}
.range-toggle {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  max-width: 40%;
  overflow-wrap: anywhere;
}
.range-toggle[aria-expanded="true"] {
  border-color: var(--ink);
}
.range-toggle[aria-expanded="true"] svg {
  transform: rotate(180deg);
}
#player-range {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-left: 78px;
  font-size: 13px;
  color: var(--ink-soft);
}
.range-fields,
.range-fields label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
}
.range-fields {
  background: var(--surface);
  border: var(--bd) solid var(--line-soft);
  border-radius: 24px;
  padding: 4px 14px;
  flex-wrap: wrap;
}
.range-fields input {
  width: 3.5rem;
  padding: 5px;
  font-size: 16px;
  color: var(--ink);
  background: var(--bg);
  border: 1px solid var(--ink-soft);
  border-radius: 12px;
  text-align: center;
  appearance: textfield;
}
.range-fields input::-webkit-inner-spin-button {
  appearance: none;
}
.clear-range {
  color: var(--ink);
  font: inherit;
  background: none;
  border: none;
  padding: 7px 0 7px 4px;
  cursor: pointer;
}
@media (max-width: 520px) {
  #player-range { margin-left: 0; }
  .range-fields { gap: 8px; padding-inline: 10px; }
  .range-fields label { gap: 6px; }
  .range-fields input { width: 3rem; }
}
.player-presets .chip[aria-pressed="true"],
.chip.on {
  background: var(--ink);
  color: var(--bg);
  border-color: var(--line);
}
.feature {
  display: grid;
  grid-template-columns: 1.1fr 1fr;
  background: var(--surface);
  border: var(--bd) solid var(--line);
  border-radius: var(--radius-lg);
  overflow: hidden;
  box-shadow: var(--shadow);
  text-decoration: none;
  color: inherit;
  transition: transform 0.12s, box-shadow 0.12s;
}
.feature:hover {
  transform: translate(-2px, -3px);
  box-shadow: var(--shadow), var(--glow) color-mix(in srgb, var(--primary) 30%, transparent);
}
.fcontent {
  padding: 24px 26px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
}
@media (max-width: 360px) {
  .fcontent {
    padding-inline: 14px;
  }
  .fcontent .btn {
    padding-inline: 12px;
  }
}
.fkick {
  font-family: var(--font-mono);
  font-size: 12px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--primary);
  font-weight: 500;
}
.fcontent h2 {
  font-size: clamp(24px, 3vw, 30px);
  font-weight: 800;
  margin: 8px 0 8px;
  letter-spacing: -0.02em;
}
.fcontent p {
  font-size: 15px;
  color: var(--ink-soft);
  line-height: 1.45;
  margin-bottom: 16px;
  max-width: 42ch;
}
.fart {
  position: relative;
  min-height: 150px;
}
.fart :deep(.cover) {
  height: 100% !important;
  border-bottom: none;
  border-left: var(--bd) solid var(--line);
}
.card-desc {
  font-size: 14px;
  color: var(--ink-soft);
  line-height: 1.5;
  margin: 0 0 12px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.card-by {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-soft);
}
.explore-link {
  color: var(--primary);
  font-weight: 700;
}
.empty {
  color: var(--ink-soft);
  padding: 16px 0 28px;
}
@media (max-width: 860px) {
  .feature {
    grid-template-columns: 1fr;
  }
  .fart {
    min-height: 160px;
    order: -1;
  }
  .fart :deep(.cover) {
    border-left: none;
    border-bottom: var(--bd) solid var(--line);
  }
}
</style>
