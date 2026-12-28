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
  const playerBox = await page.locator('iframe').boundingBox()
  const barBox = await page.getByRole('complementary', { name: 'Host controls' }).boundingBox()
  assert(playerBox && barBox && playerBox.y + playerBox.height <= barBox.y + 1)
  assert.equal(
    await screen.getByRole('button', { name: /Start game|New room|Copy link/i }).count(),
    0,
  )
  await click('Start game')
  await click('Open voting')
  const answer = frame.getByText('Option A', { exact: true })
  await answer.click()
  await click('TV controls')
  await click('Back to game')
  await frame.locator('button[aria-pressed=true]').filter({ hasText: 'Option A' }).waitFor()
  assert.equal(phone.pages().length, 1)
  if (process.env.TV_SMOKE_IMAGE) await page.screenshot({ path: process.env.TV_SMOKE_IMAGE })
  await click('Lock voting')
  await click('Reveal')
  await page.getByRole('button', { name: 'Next round' }).waitFor()
  assert.equal(phone.pages().length, 1)
  {
    const room = await page.locator('iframe').getAttribute('src')
    for (let round = 2; round <= 3; round++) {
      await click('Next round')
      await click('Open voting')
      await click('Lock voting')
      await click('Reveal')
    }
    await click('Final results')
    const result = page.getByRole('button', { name: /^(Next result|Play again)$/ })
    for (let i = 0; i < 12; i++) {
      await result.waitFor()
      if ((await result.innerText()).trim() === 'Play again') break
      await click('Next result')
    }
    await click('Play again')
    await page.getByRole('button', { name: 'Open voting' }).waitFor()
    await screen.getByText('1 player', { exact: true }).first().waitFor()
    assert.equal(await page.locator('iframe').getAttribute('src'), room)
    console.log('Passed: three rounds, final results and replay with the same player')
  }
  console.log('Passed: joined, started, selected, retained answer, locked, revealed in one tab')
} catch (error) {
  if (process.env.TV_SMOKE_IMAGE) await page.screenshot({ path: process.env.TV_SMOKE_IMAGE })
  console.error(
    (
      await page
        .locator('main')
        .first()
        .innerText()
        .catch(() => '')
    ).slice(0, 350),
  )
  console.error(
    await page
      .frameLocator('iframe')
      .locator('body')
      .innerText({ timeout: 800 })
      .catch(() => 'No player'),
  )
  throw error
} finally {
  await phone.request
    .post('/api/screen', { headers, data: { action: 'disconnect' } })
    .catch(() => {})
  await browser.close()
}
