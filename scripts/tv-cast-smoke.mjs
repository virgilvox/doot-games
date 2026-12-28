// Run against a local native TV server with CAST_APP_ID set. Only the Cast SDK is simulated.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium, devices } from 'playwright'

const baseURL = 'http://127.0.0.1:3175'
const headers = { origin: baseURL }
const browser = await chromium.launch()
const mac = await browser.newPage({ baseURL })
const tv = await browser.newPage({ baseURL, viewport: { width: 960, height: 540 } })
try {
  const signup = await mac.request.post('/api/auth/sign-up/email', {
    headers,
    data: { name: 'Tester', email: `${randomUUID()}@example.com`, password: randomUUID() },
  })
  assert.equal(signup.status(), 200)
  const phone = await browser.newPage({
    ...devices['iPhone 13'],
    baseURL,
    storageState: await mac.context().storageState(),
  })
  const saved = await mac.request.post('/api/games', {
    headers,
    data: {
      pluginId: 'custom',
      visibility: 'private',
      config: {
        title: 'Custom Game',
        rounds: [
          {
            block: 'guess',
            content: { prompt: 'Who?', options: [{ label: 'A' }, { label: 'B' }], correct: 0 },
          },
        ],
      },
    },
  })
  assert.equal(saved.status(), 201)
  await tv.addInitScript(() => {
    window.cast = {
      framework: {
        system: { MessageType: { JSON: 'json' } },
        CastReceiverContext: {
          getInstance: () => ({
            addCustomMessageListener(ns, fn) {
              window.receive = fn
            },
            sendCustomMessage(ns, id, data) {
              window.reply = data
            },
            start() {},
            stop() {},
          }),
        },
      },
    }
  })
  await tv.goto('/tv?cast=1')
  await tv.waitForFunction(() => !!window.receive)
  await mac.exposeFunction('sendToDisplay', (data) =>
    tv.evaluate((data) => {
      window.receive({ senderId: 'mac', data })
      return window.reply
    }, data),
  )
  await mac.addInitScript(() => {
    window.chrome ??= {}
    window.chrome.cast = { AutoJoinPolicy: { ORIGIN_SCOPED: 'origin' } }
    window.cast = {
      framework: {
        CastContext: {
          getInstance: () => ({
            setOptions(options) {
              window.appId = options.receiverApplicationId
            },
            async requestSession() {},
            getCurrentSession: () => ({
              addMessageListener(ns, fn) {
                window.listener = fn
              },
              removeMessageListener() {},
              async sendMessage(ns, data) {
                window.listener(ns, await window.sendToDisplay(data))
              },
            }),
          }),
        },
      },
    }
  })
  await mac.goto(`/g/${(await saved.json()).id}`)
  await mac.getByRole('button', { name: 'Cast to TV' }).click()
  assert.equal(await mac.evaluate(() => typeof window.appId), 'string')
  await mac.waitForURL('**/remote')
  const ticket = tv.locator('.big-code')
  const room = (await ticket.innerText()).trim()
  await phone.goto(`/play/${room}`)
  await phone.getByPlaceholder('e.g. Robin').fill('Robin')
  await phone.getByRole('button', { name: /join game/i }).click()
  const start = (page) => page.getByRole('button', { name: 'Start game', exact: true })
  await start(mac).waitFor()
  await start(phone).waitFor()
  const guest = await browser.newPage({ baseURL, ...devices['iPhone 13'] })
  await guest.goto(`/play/${room}`)
  await guest.getByPlaceholder('e.g. Robin').fill('Guest')
  await guest.getByRole('button', { name: /join game/i }).click()
  await guest.getByText('You are in!').first().waitFor()
  assert.equal(await start(guest).count(), 0)
  assert.equal(await tv.getByRole('button', { name: /Start game|New room|Copy link/i }).count(), 0)
  for (const height of [540, 720, 1080]) {
    await tv.setViewportSize({ width: (height * 16) / 9, height })
    const qr = await tv.locator('.ticket-qr img').boundingBox()
    assert(qr && qr.y + qr.height <= height * 0.98, JSON.stringify(qr))
    assert(await tv.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1))
  }
  await start(phone).click()
  await mac.getByRole('button', { name: 'Open voting' }).waitFor()
  console.log('Cast, native lobby, desktop remote and phone start passed')
} catch (error) {
  for (const page of browser.contexts().flatMap((c) => c.pages()))
    console.error(page.url(), (await page.locator('body').innerText()).slice(0, 480))
  throw error
} finally {
  await browser.close()
}
