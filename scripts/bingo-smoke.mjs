/**
 * Real-browser smoke of Bingo (the custom flow), both modes:
 *
 * WORDS mode: host + 3 phones -> start -> each phone gets a DISTINCT auto-marking
 * card -> the host calls items off the big screen -> a phone RELOADS mid-game and its
 * marks come back (reconnect-safe) -> the first to a line claims, the host VERIFIES it
 * and crowns a winner -> end -> results.
 *
 * NUMBER mode (75-ball): host + 2 phones -> Numbers mode -> rolling/called two-step
 * draws with the tumbler -> phones MANUAL-daub their called cells (haptics/SFX path)
 * -> the host tracks the fastest daub -> a phone daubs a line and claims -> the host
 * VERIFIES against its daub store -> end -> results with fastest-daub stats.
 *
 * Asserts distinct cards, reconnect keeps marks, manual daub marks + fastest-daub
 * tracking, and zero horizontal overflow at 390px (phone) and 1440px (host).
 * Run:  pnpm dev  then  node scripts/bingo-smoke.mjs
 */
import { chromium } from 'playwright'

const BASE = process.env.BASE_URL || 'http://localhost:3000'
const ok = (m) => console.log(`  ✓ ${m}`)
const step = (m) => console.log(`• ${m}`)
const errors = []

function watch(page, who) {
  page.on('console', (m) => {
    if (m.type() === 'error') {
      const t = m.text()
      if (/favicon|autoplay|not allowed to start|AudioContext|Better Auth|baseURL/i.test(t)) return
      errors.push(`[${who} console] ${t}`)
    }
  })
  page.on('pageerror', (e) => errors.push(`[${who} pageerror] ${e.message}\n${(e.stack || '').split('\n').slice(0, 4).join('\n')}`))
}

const NAMES = ['Ada', 'Boo', 'Cal']

async function joinForm(page, name) {
  await page.waitForSelector('input[placeholder="e.g. Robin"]', { timeout: 60000 })
  await page.fill('input[placeholder="e.g. Robin"]', name)
  await page.click('button:has-text("Join game")')
  // Reconnecting under the same name triggers the "that name is in this room" warning;
  // confirm "That's me, reconnect" so the player rejoins (the real, correct flow).
  const recon = page.locator('button:has-text("reconnect")')
  try { await recon.waitFor({ state: 'visible', timeout: 2500 }); await recon.click() } catch { /* fresh join, no warning */ }
}

async function noOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  if (overflow > 1) errors.push(`${label}: horizontal overflow of ${overflow}px`)
  else ok(`${label}: no horizontal overflow`)
}

async function callNext(host) {
  const b = host.locator('button:has-text("Call the"), button:has-text("Roll the")')
  if (await b.count()) await b.first().click().catch(() => {})
  await host.waitForTimeout(120)
}

/** Number mode: roll (drumroll + tumbler) then wait for the reveal to land. */
async function rollNext(host) {
  const b = host.locator('button:has-text("Roll the"), button:has-text("Reveal now")')
  if (await b.count()) await b.first().click().catch(() => {})
  // The roll runs ~1.8s; wait for the tumbler to appear then clear.
  await host.waitForTimeout(300)
  await host.locator('.tumbler').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {})
  await host.waitForTimeout(150)
}

/** Tap every daubable cell on a phone (the pulsing "tap to daub" ones). */
async function daubAll(page) {
  const cells = page.locator('.cell.daubable')
  const n = await cells.count()
  for (let i = 0; i < n; i++) {
    await cells.first().click({ force: true }).catch(() => {})
    await page.waitForTimeout(60)
  }
  return n
}

async function run() {
  const browser = await chromium.launch()
  try {
    step('Host opens Bingo')
    const host = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    watch(host, 'host')
    await host.goto(`${BASE}/host/bingo`)
    await host.waitForSelector('.code', { timeout: 60000 })
    const code = (await host.textContent('.code')).trim()
    ok(`room code = ${code}`)

    step('3 phones join (390px viewport)')
    const players = []
    for (const name of NAMES) {
      const p = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage()
      watch(p, name)
      await p.goto(`${BASE}/play/${code}`)
      await joinForm(p, name)
      await p.waitForSelector("text=You're in", { timeout: 60000 })
      players.push(p)
    }
    ok('3 players in the lobby')

    step('Host picks a 3x3 card and starts')
    await host.click('button:has-text("3 x 3")')
    await host.click('button:has-text("Start bingo")')
    await host.waitForSelector('button:has-text("Call the first item")', { timeout: 60000 })

    const cards = []
    for (const p of players) {
      await p.waitForSelector('.grid .cell', { timeout: 60000 })
      cards.push((await p.locator('.grid .cell-t').allTextContents()).join('|'))
    }
    const distinct = new Set(cards).size
    if (distinct === players.length) ok(`all ${players.length} cards are distinct`)
    else errors.push(`cards not distinct: ${distinct}/${players.length}`)

    step('Host calls 10 items; cells auto-mark (no tapping)')
    for (let i = 0; i < 10; i++) await callNext(host)
    const beforeCovered = await players[1].locator('.cell.covered').count()
    if (beforeCovered > 1) ok(`player auto-marked ${beforeCovered} cells from the calls`)
    else errors.push(`auto-mark did not cover cells (got ${beforeCovered})`)

    step('Reconnect: player reloads + rejoins by name; marks must come back')
    await players[1].reload()
    await players[1].waitForSelector('input[placeholder="e.g. Robin"], .grid .cell', { timeout: 60000 })
    if (await players[1].locator('input[placeholder="e.g. Robin"]').count()) await joinForm(players[1], NAMES[1])
    await players[1].waitForSelector('.grid .cell', { timeout: 60000 })
    let afterCovered = 0
    for (let i = 0; i < 20; i++) {
      afterCovered = await players[1].locator('.cell.covered').count()
      if (afterCovered >= beforeCovered) break
      await players[1].waitForTimeout(150)
    }
    if (afterCovered === beforeCovered) ok(`reconnect kept all ${afterCovered} covered cells (no marks lost)`)
    else errors.push(`reconnect mark loss: before=${beforeCovered} after=${afterCovered}`)

    step('Keep calling until a line completes; player claims; host verifies')
    let claimer = null
    for (let i = 0; i < 60 && !claimer; i++) {
      for (const p of players) if (await p.locator('.bingo-btn').count()) { claimer = p; break }
      if (claimer) break
      await callNext(host)
    }
    if (!claimer) {
      errors.push('no player ever reached a bingo')
    } else {
      ok('a line completed (Bingo button shown automatically)')
      await claimer.click('.bingo-btn')
      await host.waitForSelector('.winner-banner, .winners li', { timeout: 60000 })
      ok('host verified the claim and crowned a winner')
      await claimer.waitForSelector('.badge', { timeout: 60000 }).catch(() => {})
    }

    step('Overflow checks')
    await noOverflow(players[0], 'player 390px')
    await noOverflow(host, 'host 1440px')

    step('End the game -> results')
    // The game's own End game (it publishes results), not the shell header's, which
    // asks for confirmation and starts a fresh room.
    await host.locator('button:has-text("End game")').last().click()
    await host.waitForSelector('.results, .results-wrap', { timeout: 60000 })
    ok('host reached final results')

    // ── NUMBER MODE (75-ball) ────────────────────────────────────────────────
    step('Number mode: fresh room, host picks Numbers (75-ball)')
    const host2 = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    watch(host2, 'host2')
    await host2.goto(`${BASE}/host/bingo`)
    await host2.waitForSelector('.code', { timeout: 60000 })
    const code2 = (await host2.textContent('.code')).trim()
    ok(`room code = ${code2}`)
    await host2.click('button:has-text("Numbers (75-ball)")')

    const players2 = []
    for (const name of ['Dee', 'Eli']) {
      const p = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage()
      watch(p, name)
      await p.goto(`${BASE}/play/${code2}`)
      await joinForm(p, name)
      await p.waitForSelector("text=You're in", { timeout: 60000 })
      players2.push(p)
    }
    ok('2 players in the number-mode lobby')

    step('Start: 5x5 number cards dealt locally')
    await host2.click('button:has-text("Start bingo")')
    await host2.waitForSelector('button:has-text("Roll the first number")', { timeout: 60000 })
    const cards2 = []
    for (const p of players2) {
      await p.waitForSelector('.grid .cell', { timeout: 60000 })
      const cells = await p.locator('.grid .cell-t').allTextContents()
      if (cells.length !== 25) errors.push(`number card not 5x5: ${cells.length} cells`)
      cards2.push(cells.join('|'))
    }
    if (new Set(cards2).size === players2.length) ok('both 5x5 number cards are distinct')
    else errors.push('number cards not distinct')
    const colStrip = await players2[0].locator('.col-strip .col-h').count()
    if (colStrip === 5) ok('phone shows the B-I-N-G-O column strip')
    else errors.push(`column strip missing (${colStrip})`)

    step('Two-step draw: roll shows the tumbler, then the number pops')
    await rollNext(host2)
    const bigNumber = await host2.locator('.big-number .bn-digit').textContent().catch(() => null)
    if (bigNumber && /^\d+$/.test(bigNumber.trim()) && Number(bigNumber) >= 1 && Number(bigNumber) <= 75) {
      ok(`first number revealed: ${bigNumber.trim()}`)
    } else errors.push(`no valid revealed number (got ${bigNumber})`)

    step('Manual daub: phones tap their called cells; un-daubed called cells pulse')
    for (let round = 0; round < 6; round++) {
      await rollNext(host2)
      for (const p of players2) await daubAll(p)
    }
    const coveredNow = await players2[0].locator('.cell.covered').count()
    if (coveredNow > 1) ok(`daubing marked ${coveredNow} cells on player 1 (free + tapped)`)
    else errors.push(`manual daub marked nothing (got ${coveredNow})`)

    step('Fastest daub: the host tracks a per-number record')
    const fastTag = await host2.locator('.tag.fast').count()
    if (fastTag) ok('host stage shows the fastest-daub tag')
    else errors.push('no fastest-daub tag on the host stage')

    step('Keep rolling + daubing until a line completes; claim; host verifies')
    let claimer2 = null
    for (let i = 0; i < 40 && !claimer2; i++) {
      for (const p of players2) {
        await daubAll(p)
        if (await p.locator('.bingo-btn').count()) { claimer2 = p; break }
      }
      if (claimer2) break
      await rollNext(host2)
    }
    if (!claimer2) errors.push('no player reached a claimable pattern in number mode')
    else {
      ok('a win pattern completed on daubed cells')
      await claimer2.click('.bingo-btn')
      await host2.waitForSelector('.winner-banner, .winners li', { timeout: 60000 })
      ok('host verified the daub-backed claim and crowned a winner')
    }

    step('Number-mode overflow checks')
    await noOverflow(players2[0], 'number player 390px')
    await noOverflow(host2, 'number host 1440px')

    step('End the number game -> results with fastest-daub stats')
    await host2.locator('button:has-text("End game")').last().click()
    await host2.waitForSelector('.results, .results-wrap', { timeout: 60000 })
    const resultsText = await host2.locator('.results, .results-wrap').first().textContent()
    if (/Fastest daub/i.test(resultsText || '')) ok('results include the fastest-daub stat')
    else errors.push('results missing the fastest-daub stat')
    ok('host reached final results (number mode)')

    console.log('')
    if (errors.length) {
      console.log(`✗ ${errors.length} error(s):`)
      for (const e of errors.slice(0, 20)) console.log('   ' + e)
      process.exitCode = 1
    } else {
      console.log('✓ Bingo smoke passed with no console/page errors.')
    }
  } finally {
    await browser.close()
  }
}

run().catch((e) => {
  console.error('SMOKE FAILED:', e.message)
  for (const e2 of errors.slice(0, 20)) console.error('   ' + e2)
  process.exit(1)
})
