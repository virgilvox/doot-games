import { afterEach, expect, it, vi } from 'vitest'
import { prepareCast, receiveCast } from './tv-cast'

afterEach(() => vi.unstubAllGlobals())

it('exchanges only the current screen code over the Cast namespace', async () => {
  const ns = 'urn:x-cast:games.doot.tv'
  const receiver = {
    addCustomMessageListener: vi.fn(),
    sendCustomMessage: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  }
  const session = {
    addMessageListener: vi.fn(),
    removeMessageListener: vi.fn(),
    sendMessage: vi.fn().mockResolvedValue(null),
  }
  const sender = {
    requestSession: vi.fn().mockResolvedValue(null),
    getCurrentSession: () => session,
    setOptions: vi.fn(),
  }
  vi.stubGlobal('window', {
    cast: {
      framework: {
        system: { MessageType: { JSON: 'json' } },
        CastReceiverContext: { getInstance: () => receiver },
        CastContext: { getInstance: () => sender },
      },
    },
    chrome: { cast: { AutoJoinPolicy: { ORIGIN_SCOPED: 'origin' } } },
  })
  let code = '0000000000'
  const stop = await receiveCast(() => code)
  const request = await prepareCast(12345678)
  expect(sender.setOptions).toHaveBeenCalledWith(
    expect.objectContaining({ receiverApplicationId: '12345678' }),
  )
  const result = request()
  await Promise.resolve()
  expect(session.sendMessage).toHaveBeenCalledWith(ns, { type: 'pair' })
  code = 'ABCDEF0123'
  receiver.addCustomMessageListener.mock.calls[0]?.[1]({
    senderId: 'phone',
    data: { type: 'pair' },
  })
  expect(receiver.sendCustomMessage).toHaveBeenCalledWith(ns, 'phone', { code })
  const listener = session.addMessageListener.mock.calls[0]?.[1]
  listener(ns, 'invalid')
  listener(ns, JSON.stringify({ code }))
  await expect(result).resolves.toBe(code)
  expect(session.removeMessageListener).toHaveBeenCalledWith(ns, listener)
  stop()
  expect(receiver.stop).toHaveBeenCalledOnce()
})

it('loads CAF when the TV already exposes cast without framework', async () => {
  const script = { src: '', onload: () => {} }
  const start = vi.fn()
  vi.stubGlobal('window', { cast: {} })
  vi.stubGlobal('document', {
    createElement: () => script,
    head: { appendChild: vi.fn() },
  })
  const pending = receiveCast(() => 'ABCDEF0123')
  expect(script.src).toContain('/caf_receiver/v3/cast_receiver_framework.js')
  Object.assign(window, {
    cast: {
      framework: {
        system: { MessageType: { JSON: 'json' } },
        CastReceiverContext: {
          getInstance: () => ({ addCustomMessageListener: vi.fn(), start, stop: vi.fn() }),
        },
      },
    },
  })
  script.onload()
  const stop = await pending
  expect(start).toHaveBeenCalledOnce()
  stop()
})
