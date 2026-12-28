<script setup lang="ts">
import { DootLogo, GameTypeIcon, Icon } from '@doot-games/ui'
import { screenRequest, type ScreenState } from '../utils/screen'

if (!useRuntimeConfig().public.tvMode) throw createError({ statusCode: 404 })

const state = ref<ScreenState>()
const games = ref<{ id: string; title: string; pluginId: string }[]>([])
const code = ref('')
const error = ref('')
const busy = ref(false)
const confirmation = ref('')
const expanded = ref(false)
const playing = ref(false)
const picking = ref(false)
const selection = ref<{ title: string; pluginId: string; gameId?: string }>()
const canSwitch = computed(() => state.value?.room && !state.value.interrupted)
function closePicker() {
  selection.value = undefined
  picking.value = false
}
watch(() => state.value?.run, () => {
  closePicker()
  if (!state.value?.room) playing.value = false
  expanded.value = false
  confirmation.value = ''
})
function join() {
  playing.value = true
  expanded.value = false
  confirmation.value = ''
}
let disposed = false
let timer: ReturnType<typeof setTimeout>

async function act(action: string, data: Record<string, unknown> = {}) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const result = await screenRequest(action, { run: state.value?.run, ...data })
    state.value = result
    if (action === 'claim') {
      code.value = ''
      sessionStorage.removeItem('doot-pair')
    }
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode
    if (status === 401) return navigateTo('/login?redirect=/remote')
    if (status === 410) state.value = { paired: false }
    if (status === 429) {
      error.value = 'Too many requests. Wait a minute and try again.'
      return
    }
    error.value = action === 'claim' ? 'Code expired or already used. Scan the current TV code.' : 'Could not complete the action. Please try again.'
  } finally {
    busy.value = false
  }
}
async function status() {
  const previous = state.value
  try {
    const result = await screenRequest('status')
    if (!busy.value && previous === state.value) state.value = result
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode
    if (status === 401) return navigateTo('/login?redirect=/remote')
    if (status === 410 && !busy.value && previous === state.value) state.value = { paired: false }
  }
  if (!disposed) timer = setTimeout(status, state.value?.run ? 1100 : 2500)
}
onMounted(async () => {
  const scanned = location.hash.slice(1)
  if (/^[A-F0-9]{10}$/.test(scanned)) {
    sessionStorage.setItem('doot-pair', scanned)
    history.replaceState(history.state, '', location.pathname)
  }
  // The screen API already authenticates the controller. Avoid a second
  // get-session request alongside the app shell, especially on reconnect.
  try {
    state.value = await screenRequest('status')
  } catch (e) {
    const statusCode = (e as { statusCode?: number }).statusCode
    if (statusCode === 401) return navigateTo('/login?redirect=/remote')
    if (statusCode !== 410) {
      error.value = statusCode === 429
        ? 'Too many requests. Wait a minute and try again.'
        : 'Could not reach the TV service. Check your connection.'
      return
    }
    state.value = { paired: false }
  }
  code.value = sessionStorage.getItem('doot-pair') || ''
  if (code.value) await act('claim', { code: code.value })
  if (disposed) return
  void status()
  const mine = await $fetch<{ games: typeof games.value }>('/api/games?scope=mine')
  games.value = mine.games
})
onScopeDispose(() => { disposed = true; clearTimeout(timer) })
function stop(action: string) {
  if (state.value?.run && confirmation.value !== action) {
    confirmation.value = action
    return
  }
  confirmation.value = ''
  void act(action)
}
</script>

<template>
  <main v-if="state?.run" class="console">
    <!-- The player has its own viewport for fixed controls, games and canvases.
         Opening the drawer never unmounts the player or reconnects its relay. -->
    <div v-if="playing && state.room" class="player-viewport">
      <iframe
        :key="state.room"
        :src="`/play/${state.room}`"
        title="Your game"
        :inert="expanded || undefined"
      />
    </div>
    <section v-if="!playing || expanded" id="tv-controls" class="controls" aria-label="TV controls">
      <div v-if="picking" class="stack" key="picker">
        <header>
          <span class="kicker">Room {{ state.room }}</span>
          <button class="link" @click="closePicker">Cancel</button>
        </header>
        <template v-if="selection">
          <h1>Switch games?</h1>
          <div class="ticket">
            <GameTypeIcon :type="selection.pluginId" :size="68" />
            <h2>{{ selection.title }}</h2>
            <p>Everyone stays in room <b class="mono">{{ state.room }}</b>.</p>
          </div>
          <p>This ends {{ state.title || 'the current game' }} and clears its scores. You’ll start in the new lobby.</p>
          <button class="btn btn-primary" :disabled="busy || state.interrupted" @click="act('switch', selection)">Switch game</button>
          <button class="link" @click="selection = undefined">Pick a different game</button>
        </template>
        <template v-else>
          <h1>What’s next?</h1>
          <p>These games keep everyone in the room.</p>
          <TvGamePicker :games="games" :busy="busy" @choose="selection = $event" />
        </template>
      </div>
      <div v-else class="stack" key="host">
        <header>
          <DootLogo :size="32" />
          <span class="host-role"><Icon name="crown" :size="18" /> {{ playing ? 'Host & player' : 'Host' }}</span>
        </header>
        <div class="ticket">
          <GameTypeIcon v-if="state.pluginId" :type="state.pluginId" :size="54" />
          <h1>{{ state.title || 'TV controls' }}</h1>
          <p v-if="state.interrupted" role="status">TV disconnected. Reconnect or choose another game.</p>
          <p v-else>{{ state.progress || (state.room ? 'Room open' : 'Connecting to the TV…') }}</p>
          <div v-if="state.room" class="code">
            <span class="kicker">Room code</span><strong class="mono">{{ state.room }}</strong>
          </div>
        </div>
        <template v-if="!state.interrupted && state.room && !playing">
          <button class="btn btn-primary" @click="join">Join as player</button>
          <p class="hint">Or stay as host and run the game from here.</p>
        </template>
        <div v-if="confirmation" class="confirm" role="alert">
          <h2>End this room?</h2>
          <p>Everyone will need to join again. {{ confirmation === 'disconnect' ? 'You’ll also need to pair the TV again.' : 'Your TV will stay connected.' }}</p>
          <button class="btn btn-primary" :disabled="busy" @click="stop(confirmation)">End game</button>
          <button class="link" @click="confirmation = ''">Cancel</button>
        </div>
        <template v-else>
          <button v-if="canSwitch" class="btn btn-ghost" :disabled="busy" @click="picking = true">Keep group and switch</button>
          <div class="tools end">
            <button class="link" :disabled="busy" @click="stop('stop')">{{ canSwitch ? 'Start a new room' : 'Choose another game' }}</button>
            <button class="link" :disabled="busy" @click="stop('disconnect')">Disconnect TV</button>
          </div>
        </template>
      </div>
    </section>
    <aside v-if="playing || state.primary || error || (state.requirement && !picking && !state.interrupted)" aria-label="Host controls">
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-if="state.requirement && !state.interrupted && !picking" role="status">{{ state.requirement }}</p>
      <div v-if="playing || (state.primary && !picking && !confirmation)" class="bar">
        <button v-if="playing" class="btn btn-ghost" aria-controls="tv-controls" :aria-expanded="expanded"
          @click="expanded = !expanded; confirmation = ''; closePicker()">{{ expanded ? 'Back to game' : 'TV controls' }}</button>
        <strong v-else class="host-role"><Icon name="crown" :size="20" /> Host</strong>
        <button v-if="state.primary && !picking && !confirmation" class="btn btn-primary action" :disabled="busy"
          @click="act('input', { revision: state.revision })">{{ state.primary }}</button>
        <span v-else class="mono">TV · {{ state.room || '…' }}</span>
      </div>
    </aside>
  </main>
  <main v-else class="remote">
    <header>
      <DootLogo :size="34" />
      <button v-if="state?.paired" class="link" :disabled="busy" @click="stop('disconnect')">Disconnect TV</button>
      <span v-else class="kicker">TV remote</span>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <button v-if="!state && error" class="btn btn-primary" @click="reloadNuxtApp({ force: true })">Try again</button>
    <p v-else-if="!state">Connecting…</p>
    <form v-else-if="!state.paired" class="pair" @submit.prevent="act('claim', { code: code.toUpperCase().replace(/\s/g, '') })">
      <svg viewBox="0 0 132 108" width="128" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round">
        <path d="M46 7l14 14L74 7M28 94l-5 8M90 94l5 8"/>
        <rect x="4" y="21" width="110" height="73" rx="14" fill="var(--c1)"/>
        <rect x="13" y="30" width="91" height="55" rx="9" fill="var(--surface)"/>
        <path d="M42 49v5m23-5v5M44 65q10 10 20 0"/>
        <rect x="88" y="46" width="38" height="59" rx="9" fill="var(--c4)"/>
        <path d="M103 96h8"/>
      </svg>
      <h1>Connect your TV</h1>
      <p>Scan the host QR code with your camera or enter the code shown on the TV.</p>
      <label class="kicker" for="tv-code">TV pairing code</label>
      <input id="tv-code" v-model="code" required maxlength="11" placeholder="XXXXX XXXXX" spellcheck="false" autocapitalize="characters" autocomplete="off">
      <button class="btn btn-primary" :disabled="busy || code.replace(/\s/g, '').length !== 10">Connect TV</button>
    </form>
    <template v-else>
      <span class="connected">TV connected</span>
      <h1>Choose a game</h1>
      <TvGamePicker :games="games" :busy="busy" @choose="act('launch', $event)" />
    </template>
  </main>
</template>
<style scoped>
.console { position: fixed; inset: 0; z-index: 500; background: var(--bg); display: grid; grid-template-rows: minmax(0, 1fr) auto; grid-template-columns: minmax(0, 1fr); height: 100dvh; }
.player-viewport, .controls { grid-area: 1 / 1; min-height: 0; min-width: 0; }
.player-viewport { position: relative; overflow: hidden; }
iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; display: block; }
.controls { position: relative; background: var(--bg); overflow: auto; overscroll-behavior: contain; }
.stack, .remote { max-width: 560px; margin: auto; padding: max(18px, env(safe-area-inset-top)) 18px 32px; display: grid; gap: 16px; }

header, .bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; }

summary { cursor: pointer; font-weight: bold; padding: 10px 0; }
details .tools { margin-bottom: 10px; }
aside { position: relative; z-index: 1; grid-row: 2; background: var(--surface); border-top: 2px solid var(--ink); padding: 10px 12px calc(10px + env(safe-area-inset-bottom)); }
.bar { max-width: 640px; margin: auto; }
.bar button { min-height: 46px; padding: 8px 14px; white-space: normal; }
.action { flex: 1; }

.tools, form { display: flex; flex-wrap: wrap; gap: 8px; }
input { font: inherit; max-width: 100%; padding: 10px; border-radius: 12px; }
h1 { font-size: clamp(30px, 8vw, 40px); overflow-wrap: anywhere; }
p { line-height: 1.4; margin: 0; }
header { margin-bottom: 6px; }
.link { font: inherit; font-size: 14px; font-weight: 750; padding: 6px 2px; min-height: 44px; cursor: pointer; color: var(--ink); background: transparent; border: 0; text-decoration: underline; text-underline-offset: 4px; }
.kicker, .connected { font: bold 12px var(--font-mono, monospace); text-transform: uppercase; letter-spacing: .1em; }
.connected, .host-role { display: flex; align-items: center; gap: 7px; }
.connected { margin-bottom: -10px; }
.connected::before { content: ''; width: 10px; height: 10px; background: var(--c5); border: 1.5px solid var(--ink); border-radius: 50%; }
.host-role { font-size: 14px; font-weight: 800; }
.host-role :deep(svg) { background: var(--c1); border-radius: 50%; padding: 3px; width: 27px; height: 27px; color: #241910; }
.ticket, .confirm, .pair { display: grid; gap: 12px; text-align: center; background: var(--surface); padding: 22px 18px; border: 2px solid var(--ink); border-radius: 24px; box-shadow: 0 4px var(--ink); margin-bottom: 6px; }
.ticket { justify-items: center; gap: 8px; overflow-wrap: anywhere; }
.ticket h2 { font-size: 30px; }
.code { width: 100%; margin-top: 10px; padding-top: 14px; border-top: 2px dashed var(--line-soft); display: flex; align-items: center; justify-content: space-between; }
.code strong { letter-spacing: .1em; font-size: 26px; }
.hint { color: var(--ink); font-size: 14px; margin-top: -6px; text-align: center; }
.end { justify-content: space-between; border-top: 2px solid var(--line-soft); padding-top: 6px; }
.pair { margin-top: 4vh; }
.pair svg { justify-self: center; margin: 8px; }
.pair label { margin-top: 16px; text-align: left; }
.pair input { width: 100%; min-width: 0; font: bold 22px var(--font-mono, monospace); letter-spacing: .08em; color: inherit; background: var(--bg); border: 2px solid var(--ink); text-align: center; text-transform: uppercase; }
.btn { min-height: 48px; }
aside p { font-size: 14px; text-align: center; }
aside p + .bar { margin-top: 6px; }
[role=alert]:not(.confirm) { font-weight: 700; }
</style>
