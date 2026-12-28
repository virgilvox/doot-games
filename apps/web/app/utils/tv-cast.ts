const namespace = 'urn:x-cast:games.doot.tv'
type ReceiverMessage = { senderId: string; data: { type?: string } }
type Session = {
  addMessageListener(ns: string, fn: (ns: string, data: string) => void): void
  removeMessageListener(ns: string, fn: (ns: string, data: string) => void): void
  sendMessage(ns: string, message: object): Promise<unknown>
}
type CastWindow = Window & {
  chrome?: { cast: { AutoJoinPolicy: { ORIGIN_SCOPED: string } } }
  __onGCastApiAvailable?: (ready: boolean) => void
  cast?: {
    framework?: {
      system?: { MessageType: { JSON: string } }
      CastReceiverContext?: {
        getInstance(): {
          addCustomMessageListener(ns: string, fn: (event: ReceiverMessage) => void): void
          sendCustomMessage(ns: string, senderId: string, data: object): void
          start(options: object): void
          stop(): void
        }
      }
      CastContext?: {
        getInstance(): {
          setOptions(options: object): void
          requestSession(): Promise<unknown>
          getCurrentSession(): Session | null
        }
      }
    }
  }
}

function script(src: string) {
  const tag = document.createElement('script')
  tag.src = src
  document.head.appendChild(tag)
  return tag
}

export async function receiveCast(code: () => string) {
  const win = window as CastWindow
  if (!win.cast?.framework?.CastReceiverContext) {
    await new Promise<void>((resolve, reject) => {
      const tag = script(
        'https://www.gstatic.com/cast/sdk/libs/caf_receiver/v3/cast_receiver_framework.js',
      )
      tag.onload = () => resolve()
      tag.onerror = reject
    })
  }
  const context = win.cast?.framework?.CastReceiverContext?.getInstance()
  if (!context || !win.cast?.framework?.system) throw new Error('Cast receiver unavailable')
  context.addCustomMessageListener(namespace, (event) => {
    if (event.data?.type === 'pair') {
      context.sendCustomMessage(namespace, event.senderId, { code: code() })
    }
  })
  context.start({
    disableIdleTimeout: true,
    customNamespaces: { [namespace]: win.cast.framework.system.MessageType.JSON },
  })
  return () => context.stop()
}

let senderReady: Promise<void> | undefined
export async function prepareCast(appId: string | number) {
  const win = window as CastWindow
  if (!win.cast?.framework?.CastContext) {
    senderReady ??= new Promise<void>((resolve, reject) => {
      win.__onGCastApiAvailable = (ready) =>
        ready ? resolve() : reject(new Error('Cast unavailable'))
      script('https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1').onerror =
        reject
    })
    await senderReady
  }
  const context = win.cast?.framework?.CastContext?.getInstance()
  if (!context || !win.chrome?.cast) throw new Error('Cast sender unavailable')
  context.setOptions({
    receiverApplicationId: String(appId),
    autoJoinPolicy: win.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
  })
  return async () => {
    await context.requestSession()
    const session = context.getCurrentSession()
    if (!session) throw new Error('No Cast session')
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => finish(), 15000)
      function finish(code?: string) {
        clearTimeout(timer)
        session?.removeMessageListener(namespace, onMessage)
        if (code) resolve(code)
        else reject(new Error('TV did not respond'))
      }
      function onMessage(_ns: string, data: string) {
        try {
          const value = typeof data === 'string' ? JSON.parse(data) : data
          if (/^[A-F0-9]{10}$/.test(value?.code)) finish(value.code)
        } catch {
          /* Ignore unrelated messages. */
        }
      }
      session.addMessageListener(namespace, onMessage)
      session.sendMessage(namespace, { type: 'pair' }).catch(() => finish())
    })
  }
}
