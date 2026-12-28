import { createClaspRelay } from '@doot-games/engine'
import { useDootRoom } from '@doot-games/engine/vue'
import { onScopeDispose } from 'vue'

// Scope the socket to the evening for TV, or to one host page for desktop.
export function useHostConnection(sessionContext: string) {
  const runtime = useRuntimeConfig()
  const {
    room: roomCode,
    token: hostToken,
    lobby: savedLobby,
  } = useHostSession({ context: sessionContext })
  const relay = createClaspRelay(
    runtime.public.relayUrl as string,
    { name: 'doot-host' },
    { assets: createEphemeralAssets(roomCode) },
  )
  const room = useDootRoom({
    relay,
    room: roomCode,
    role: 'host',
    hostToken,
    nameFilter: playerNameFilter,
  })
  // Close the socket (and stop the reconnect supervisor) when this host unmounts.
  onScopeDispose(() => relay.close())
  return { room, roomCode, savedLobby }
}
