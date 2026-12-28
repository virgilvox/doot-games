// Run only against the isolated TV preview with a disposable database.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium, webkit, devices } from 'playwright'

const baseURL = 'http://127.0.0.1:3175'
const engine = process.env.WEBKIT ? webkit : chromium
const browser = await engine.launch()
const phone = await browser.newContext({ ...devices['iPhone 13'], baseURL })
const tv = await browser.newContext({ baseURL })
const headers = { origin: baseURL, 'x-doot-tv': '1' }
const page = await phone.newPage()
page.setDefaultTimeout(14000)
const click = (name) => page.getByRole('button', { name, exact: true }).click()
try {
  const signup = await phone.request.post('/api/auth/sign-up/email', {
    headers,
    data: { name: 'Tester', email: `${randomUUID()}@example.com`, password: randomUUID() },
  })
  assert.equal(signup.status(), 200)
  const screen = await tv.newPage()
  await screen.goto('/tv', { waitUntil: 'domcontentloaded' })
  await screen.locator('.screen strong').waitFor()
  const display = await tv.request.post('/api/screen', { headers, data: { action: 'display' } })
  const { code } = await display.json()
  assert(code)
  await page.goto(`/remote#${code}`)
  await click('Guess')
  await click('Join as player')
  const frame = page.frameLocator('iframe[title="Your game"]')
  await frame.getByPlaceholder('e.g. Robin').fill('Robin')
  await frame.getByRole('button', { name: /join game/i }).click()
  await frame
    .getByText(/You are in/i)
    .first()
    .waitFor()
  const src = await page.locator('iframe').getAttribute('src')
  const guest = await browser.newPage({ baseURL })
  await guest.goto(src)
  await guest.getByPlaceholder('e.g. Robin').fill('Alex')
  await guest.getByRole('button', { name: /join game/i }).click()
  await screen.getByText('2 players', { exact: true }).waitFor()
  const original = page.frames().find((f) => f.url().endsWith(src))
  assert(original)
  await click('Start game')
  await click('Open voting')
  await frame.getByText('Option A', { exact: true }).click()
  await guest.getByText('Option B', { exact: true }).click()
  await click('Lock voting')
  await click('Reveal')
  await page.getByRole('button', { name: 'Next round' }).waitFor()
  await click('TV controls')
  await click('Keep group and switch')
  await click('Poll')
  await click('Switch game')
  await screen.getByText('Hot Takes', { exact: true }).first().waitFor({ timeout: 12000 })
  await screen.getByText('2 players', { exact: true }).waitFor()
  assert(!original.isDetached())
  assert.equal(await page.locator('iframe').getAttribute('src'), src)
  await click('Start game')
  await click('Open voting')
  await frame.getByText('Absolutely', { exact: true }).click()
  await guest.getByText('Never', { exact: true }).click()
  await click('Lock voting')
  await click('Reveal')
  await page.getByRole('button', { name: 'Next round' }).waitFor()
  await click('TV controls')
  await click('Keep group and switch')
  await click('Faker')
  await click('Switch game')
  await page.getByText('Waiting for 1 more to join.').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Start game' }).count(), 0)
  assert(!original.isDetached())
  console.log('Passed: Guess to Poll, unchanged room, both players voted again without rejoining')
} catch (error) {
  for (const tab of [tv.pages()[0], page]) {
    if (tab) console.error((await tab.locator('body').innerText()).slice(0, 200))
  }
  throw error
} finally {
  await browser.close()
}
