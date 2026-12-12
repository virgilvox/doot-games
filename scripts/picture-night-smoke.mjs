/**
 * Picture-night playtest: a long saved custom game of picture guess -> poll -> rate
 * triples (the shape of a "guess who, then rate them" party night), played end to
 * end on a TV-sized host, real phones, a desktop player and headless bots.
 *
 * Feed it a real game's config with CONFIG=<path to a JSON file holding the config
 * object> and every picture is swapped for a labelled placeholder of the SAME aspect
 * ratio (DIMS=<path to a {url: [w, h]} map>), so the layout is exercised exactly as
 * the real night would lay out without the run needing the real pictures. With no
 * CONFIG it builds a synthetic night of the same shape.
 *
 *   pnpm dev   then   node_modules/.bin/jiti scripts/picture-night-smoke.mjs
 *   BASE_URL=http://localhost:3000 SHOTS=1 SHOT_DIR=/tmp/picture-night BOTS=8
 *
 * Asserts: every round advances, every phone gets an input and a reveal, the guess
 * reveal shows the right answer on the phone, nothing overflows sideways, the host
 * round content fits the screen without scrolling, and the results page renders
 * the leaderboard as ONE list and the room's ranking as ONE section on the phone.
 * Also: a slide's control bar does not claim answers are open, a rating's score
 * stays off the TV until the reveal, and a round whose author hid the standings
 * shows none on any phone.
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { chromium, devices } from 'playwright'
import { createClaspRelay, createRoom } from '@doot-games/engine'

const _log = console.log.bind(console)
console.log = (...a) => {
  if (typeof a[0] === 'string' && a[0].startsWith('CLASP ')) return
  _log(...a)
}

const BASE = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '')
const RELAY = process.env.RELAY_URL || 'wss://relay.clasp.to'
const BOTS = Number(process.env.BOTS ?? 8)
const SHOTS = process.env.SHOTS === '1'
const SHOT_DIR = process.env.SHOT_DIR || '/tmp/picture-night'
const HOST_W = Number(process.env.HOST_W ?? 1920)
const HOST_H = Number(process.env.HOST_H ?? 1080)
/** Rounds to screenshot on every surface (others get a host reveal shot only). */
const FULL_SHOT_ROUNDS = new Set((process.env.FULL_SHOTS ?? '0,1,2,3,4,5,40,41,42,43').split(',').map(Number))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const fails = []
let currentIndex = 0
const answered = new Set()
const ok = (c, m) => {
  console.log(`  ${c ? '✓' : '✗'} ${m}`)
  if (!c) fails.push(m)
}

const PALETTE = ['#e8590c', '#2f9e44', '#1971c2', '#9c36b5', '#c2255c', '#0c8599', '#e67700', '#5f3dc4']
function placeholder(w, h, label, n) {
  const W = Math.max(40, Math.round(w))
  const H = Math.max(40, Math.round(h))
  const fs = Math.round(Math.min(W, H) / 6)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${PALETTE[n % PALETTE.length]}"/><text x="${W / 2}" y="${H / 2 + fs / 3}" font-size="${fs}" font-family="sans-serif" font-weight="bold" fill="#fff" text-anchor="middle">${label}</text></svg>`
  // Served by URL, like a real night's pictures: inline data URLs would bloat the
  // config past what one relay frame can carry (which the host now reports).
  const key = `${served.size}.svg`
  served.set(key, svg)
  return `${PIC_BASE}/${key}`
}
const served = new Map()
let PIC_BASE = ''
async function startPictureServer() {
  const srv = createServer((req, res) => {
    const svg = served.get((req.url || '').replace(/^\//, ''))
    if (!svg) {
      res.writeHead(404)
      res.end()
      return
    }
    res.writeHead(200, { 'content-type': 'image/svg+xml', 'access-control-allow-origin': '*', 'cache-control': 'max-age=3600' })
    res.end(svg)
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  PIC_BASE = `http://127.0.0.1:${srv.address().port}`
  return srv
}

/** Swap every picture URL for a same-shape placeholder; keep KEEP_BROKEN ones as-is. */
function sanitize(config, dims) {
  let n = 0
  const keepBroken = (process.env.KEEP_BROKEN ?? '').split(',').filter(Boolean)
  const walk = (o, label) => {
    if (Array.isArray(o)) return o.map((x, i) => walk(x, `${label}${String.fromCharCode(65 + i)}`))
    if (o && typeof o === 'object') {
      const out = {}
      for (const [k, v] of Object.entries(o)) {
        if (typeof v === 'string' && /^https?:\/\//.test(v)) {
          if (keepBroken.some((b) => v.includes(b))) out[k] = v
          else {
            const d = Array.isArray(dims?.[v]) ? dims[v] : [800, 600]
            out[k] = placeholder(d[0], d[1], label || 'IMG', n++)
          }
        } else out[k] = walk(v, label)
      }
      return out
    }
    return o
  }
  return {
    ...config,
    rounds: config.rounds.map((r, i) => ({ ...r, content: walk(r.content, `R${i}`) })),
  }
}

function syntheticConfig() {
  const rounds = [
    { block: 'slide', content: { heading: 'Picture night', body: 'Guess who, say if you know them, then rate them 1 to 10.', image: placeholder(800, 600, 'TITLE', 0) } },
  ]
  for (let k = 0; k < 6; k++) {
    rounds.push({
      block: 'guess',
      name: `Subject ${k + 1}`,
      content: {
        subject: '', prompt: 'WHO IS IT?', image: placeholder(840, 1120, `Q${k}`, k), audio: '', timer: null, hideUntilReveal: true,
        options: [0, 1, 2, 3].map((o) => ({ label: `Name ${k}${o}`, sublabel: `Series ${o}`, image: placeholder(600, 600, `${k}${o}`, o) })),
        correct: k % 4, optionLayout: 'auto', showLetters: false, revealImage: '',
      },
    })
    rounds.push({ block: 'poll', name: `Subject ${k + 1}`, inResults: false, showStandings: false, content: { prompt: `Have you read Series ${k}?`, image: placeholder(800, 600, `P${k}`, k), timer: null, options: [{ label: 'Yes' }, { label: 'Not yet' }] } })
    rounds.push({ block: 'rate', name: `Subject ${k + 1}`, content: { subject: `Series ${k}`, prompt: `Name ${k}`, image: placeholder(840, 1120, `R${k}`, k), timer: null, categories: [{ id: 'craft', label: 'RATE IT' }], scale: { kind: 'numeric', min: 1, max: 10, step: 1 } } })
  }
  return { title: 'Picture Night Smoke', rounds, settings: { timers: true, resultsOrder: ['awards', 'leaderboard', 'teams', 'breakdowns'] } }
}

async function saveGame(config) {
  const email = `picnight_${Date.now()}@doot.dev`
  const su = await fetch(`${BASE}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE },
    body: JSON.stringify({ email, password: 'supersecret123', name: 'picnight' }),
  })
  const cookie = (su.headers.get('set-cookie') || '').split(';')[0]
  if (!cookie) throw new Error(`signup gave no cookie (status ${su.status})`)
  const res = await fetch(`${BASE}/api/games`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE, cookie },
    body: JSON.stringify({ pluginId: 'custom', themeId: process.env.THEME || 'bubblegum', visibility: 'unlisted', config }),
  })
  if (!res.ok) throw new Error(`save failed ${res.status}: ${(await res.text()).slice(0, 300)}`)
  return (await res.json()).id
}

function makeBot(code, name, relays, rounds) {
  const relay = createClaspRelay(RELAY)
  relays.push(relay)
  const p = createRoom({ relay, room: code, role: 'player', name })
  const done = new Set()
  const off = p.onChange(() => {
    const s = p.getSnapshot()
    if (s.phase !== 'active' || s.round?.state !== 'open') return
    const i = s.round.index
    if (done.has(i)) return
    const r = rounds[i]
    if (!r) return
    let input = null
    if (r.block === 'guess') input = { choice: Math.floor(Math.random() * r.content.options.length) }
    else if (r.block === 'poll') input = { choice: Math.floor(Math.random() * r.content.options.length) }
    else if (r.block === 'rate') {
      const ratings = {}
      for (const c of r.content.categories) ratings[c.id] = 1 + Math.floor(Math.random() * 10)
      input = { ratings }
    }
    if (!input) return
    done.add(i)
    setTimeout(() => {
      p.submit(input)
      record(i, name, input)
    }, 200 + Math.random() * 1200)
  })
  return { p, off }
}

/** Every answer every player sent, by round: round index -> Map(name -> input). The
 *  TV's tallies are checked against this, so a lost or double-counted answer fails. */
const ledger = new Map()
let roomSize = 0
function record(i, name, input) {
  if (!ledger.has(i)) ledger.set(i, new Map())
  ledger.get(i).set(name, input)
}

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png`, fullPage: false }).catch(() => {})
}
async function fullShot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png`, fullPage: true }).catch(() => {})
}

async function hOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
}
/** How far the host's round content runs past its own box (it scrolls inside). */
async function hostClip(page) {
  return page.evaluate(() => {
    const out = {}
    for (const sel of ['.stage-content', '.slide', '.results-view', '.stage']) {
      const el = document.querySelector(sel)
      if (el) out[sel] = el.scrollHeight - el.clientHeight
    }
    out.doc = document.documentElement.scrollHeight - document.documentElement.clientHeight
    return out
  })
}

/** The TV's numbers at a reveal must be exactly what the ledger says was sent. */
async function checkTally(host, round, i, tag) {
  const answers = [...(ledger.get(i)?.values() ?? [])]
  if (round.block === 'guess') {
    const correct = round.content.correct ?? 0
    const want = answers.filter((a) => a.choice === correct).length
    const text = ((await host.textContent('.ac-num').catch(() => '')) ?? '').trim()
    const line = ((await host.locator('.ac-num').locator('..').textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ')
    const of = Number(line.match(/of\s+(\d+)/)?.[1])
    ok(Number(text) === want && of === answers.length, `${tag}: TV says ${text} of ${of} got it; the ledger says ${want} of ${answers.length}`)
  } else if (round.block === 'poll') {
    const want = round.content.options.map((_, k) => answers.filter((a) => a.choice === k).length)
    const got = (await host.locator('.ocount').allTextContents()).map((t) => Number(t.trim()))
    ok(JSON.stringify(got) === JSON.stringify(want), `${tag}: poll counts ${JSON.stringify(got)} match the votes sent ${JSON.stringify(want)}`)
  } else if (round.block === 'rate') {
    const cat = round.content.categories[0].id
    const vals = answers.map((a) => a.ratings[cat])
    const mean = vals.reduce((x, y) => x + y, 0) / vals.length
    const n = ((await host.textContent('.rc-n').catch(() => '')) ?? '').trim()
    const num = ((await host.textContent('.rc-num').catch(() => '')) ?? '').trim()
    ok(n === `${vals.length} ratings` && num === mean.toFixed(1), `${tag}: TV shows ${num} from "${n}"; the ledger says ${mean.toFixed(1)} from ${vals.length}`)
    const steps = await host.locator('.rc-spread .sp-n').allTextContents()
    if (steps.length) {
      const min = round.content.scale?.min ?? 1
      const want = steps.map((_, k) => vals.filter((v) => v === min + k).length)
      const got = steps.map((t) => Number(t.trim() || 0))
      ok(JSON.stringify(got) === JSON.stringify(want), `${tag}: histogram ${JSON.stringify(got)} matches ${JSON.stringify(want)}`)
    }
  }
}

/** Answer whatever the phone is showing; returns what it did. */
async function answerOnPhone(page, round, pick) {
  const lock = page.locator('button:has-text("Lock it in")')
  await lock.waitFor({ timeout: 30000 })
  if (round.block === 'guess' || round.block === 'poll') {
    await page.locator('.opt').nth(pick).click()
  } else if (round.block === 'rate') {
    await page.locator('.rdot').nth(pick).click()
  }
  await lock.click()
  await page.waitForSelector('text=Locked in', { timeout: 20000 })
}

;(async () => {
  const picServer = await startPictureServer()
  let config
  if (process.env.CONFIG) {
    const raw = JSON.parse(readFileSync(process.env.CONFIG, 'utf8'))
    const dims = process.env.DIMS ? JSON.parse(readFileSync(process.env.DIMS, 'utf8')) : {}
    config = sanitize(raw, dims)
  } else config = syntheticConfig()
  const rounds = config.rounds
  const id = await saveGame(config)
  console.log(`saved game ${id}: ${rounds.length} rounds`)

  const browser = await chromium.launch()
  const relays = []
  const errs = []
  try {
    const host = await (await browser.newContext({ viewport: { width: HOST_W, height: HOST_H } })).newPage()
    host.on('pageerror', (e) => errs.push(`host: ${String(e).slice(0, 200)}`))
    await host.goto(`${BASE}/host/g/${id}`)
    await host.waitForSelector('.code', { timeout: 60000 })
    const code = (await host.textContent('.code')).trim()
    console.log(`room ${code}`)
    await shot(host, 'host-00-lobby-empty')

    // Real devices: two iPhones, a small Android, and someone on a laptop.
    const surfaces = [
      { name: 'iphone', ctx: devices['iPhone 13'] },
      { name: 'iphone-se', ctx: devices['iPhone SE'] },
      { name: 'android', ctx: devices['Pixel 5'] },
      { name: 'desktop', ctx: { viewport: { width: 1440, height: 900 } } },
    ]
    const phones = []
    const names = ['Peach', 'Ewan', 'Coco', 'Jo']
    for (const [i, s] of surfaces.entries()) {
      const page = await (await browser.newContext({ ...s.ctx, deviceScaleFactor: 1 })).newPage()
      page.on('pageerror', (e) => errs.push(`${s.name}: ${String(e).slice(0, 200)}`))
      await page.goto(`${BASE}/play/${code}`)
      await page.waitForSelector('input', { timeout: 60000 })
      await page.locator('input').last().fill(names[i])
      await page.click('button:has-text("Join")')
      await page.waitForSelector('text=You are in', { timeout: 60000 })
      phones.push({ ...s, page, name: names[i] })
    }
    ok(true, `${phones.length} real players joined`)

    const bots = []
    for (let i = 0; i < BOTS; i++) bots.push(makeBot(code, `Bot${i + 1}`, relays, rounds))
    // In batches: a hundred sockets opened at once from one machine time out a few,
    // which is the test rig's limit, not the room's.
    for (let i = 0; i < bots.length; i += 24) {
      await Promise.all(bots.slice(i, i + 24).map((b) => b.p.connect().catch((e) => fails.push(`bot: ${e.message}`))))
    }
    await sleep(1500)
    roomSize = phones.length + bots.length - fails.filter((f) => f.startsWith('bot:')).length
    await shot(host, 'host-01-lobby-full')
    await shot(phones[0].page, 'iphone-00-lobby')

    await host.click('button:has-text("Start game")')

    let guard = 0
    let finished = false
    const clipReport = []
    while (!finished && guard++ < rounds.length * 6 + 20) {
      const btn = await host
        .locator('button:has-text("Next →"), button:has-text("Open voting"), button:has-text("Lock voting"), button:has-text("Reveal"), button:has-text("Next round"), button:has-text("Final results")')
        .first()
      try {
        await btn.waitFor({ timeout: 40000 })
      } catch (e) {
        await shot(host, `STUCK-r${currentIndex}`)
        const texts = await host.locator('button').allTextContents()
        throw new Error(`host stuck at round ${currentIndex}; buttons: ${texts.map((t) => t.trim()).join(' | ')}`)
      }
      const label = (await btn.textContent()).trim()
      if (label.startsWith('Next →')) {
        // A slide (display round): one button steps past it.
        const ri = currentIndex
        if (FULL_SHOT_ROUNDS.has(ri)) {
          await sleep(500)
          await shot(host, `r${String(ri).padStart(2, '0')}-slide-host`)
          for (const p of phones) await shot(p.page, `r${String(ri).padStart(2, '0')}-slide-${p.name}`)
        }
        clipReport.push({ r: ri, s: 'slide', clip: await hostClip(host) })
        const bar = await host.textContent('.stage-controlbar').catch(() => '')
        ok(!/answers open|locked in/i.test(bar ?? ''), `r${String(ri).padStart(2, '0')}-slide: control bar does not ask for answers ("${(bar ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)}")`)
        await btn.click()
        currentIndex++
        continue
      }
      const round = rounds[currentIndex]
      const tag = `r${String(currentIndex).padStart(2, '0')}-${round?.block}`
      if (label === 'Open voting') {
        // A round can open itself; when it waits for the host, shoot the ready beat.
        if (FULL_SHOT_ROUNDS.has(currentIndex)) {
          await sleep(400)
          await shot(host, `${tag}-ready-host`)
        }
        await btn.click()
        continue
      }
      if (label === 'Lock voting') {
        if (!answered.has(currentIndex)) {
          answered.add(currentIndex)
          await sleep(600)
          if (FULL_SHOT_ROUNDS.has(currentIndex)) {
            await shot(host, `${tag}-open-host`)
            for (const p of phones) await shot(p.page, `${tag}-open-${p.name}`)
          }
          // Every real player answers. The first phone always picks the right answer
          // (the smoke knows it from the authored config; the room never published it).
          for (const [pi, p] of phones.entries()) {
            let pick = 0
            if (round.block === 'guess') pick = pi === 0 ? (round.content.correct ?? 0) : (pi + currentIndex) % round.content.options.length
            else if (round.block === 'poll') pick = pi % round.content.options.length
            else if (round.block === 'rate') pick = (3 + pi * 2 + currentIndex) % 10
            try {
              await answerOnPhone(p.page, round, pick)
              if (round.block === 'rate') {
                const ratings = {}
                for (const c of round.content.categories) ratings[c.id] = (round.content.scale?.min ?? 1) + pick
                record(currentIndex, p.name, { ratings })
              } else record(currentIndex, p.name, { choice: pick })
            } catch (e) {
              ok(false, `${tag}: ${p.name} could not answer (${e.message.split('\n')[0]})`)
              await shot(p.page, `${tag}-FAIL-${p.name}`)
            }
          }
          await sleep(1500)
          // Every answer reached the TV: its live "locked in" count must reach the
          // number of answers actually sent, and that must be the whole room.
          {
            const want = ledger.get(currentIndex)?.size ?? 0
            let got = ''
            for (let t = 0; t < 20; t++) {
              got = ((await host.textContent('.lcount').catch(() => '')) ?? '').replace(/\s+/g, ' ').trim()
              const m = got.match(/(\d+)\s*\/\s*(\d+)/)
              if (m && Number(m[1]) === want) break
              await sleep(500)
            }
            const m = got.match(/(\d+)\s*\/\s*(\d+)/)
            ok(!!m && Number(m[1]) === want && want === roomSize, `${tag}: TV counts ${m?.[1]} of ${m?.[2]} locked in; ${want} answers were sent by ${roomSize} players`)
          }
          if (round.block === 'rate' && round.content.hideUntilReveal !== false) {
            const early = await host.locator('.rc-num, .bars').count()
            ok(early === 0, `${tag}: the room's score stays off the TV until the reveal`)
          }
          if (FULL_SHOT_ROUNDS.has(currentIndex)) {
            await shot(host, `${tag}-answered-host`)
            await shot(phones[0].page, `${tag}-lockedin-Peach`)
          }
          continue
        }
        await btn.click().catch(() => {})
        continue
      }
      if (label === 'Reveal') {
        await btn.click()
        await sleep(1800)
        const c = await hostClip(host)
        clipReport.push({ r: currentIndex, s: 'reveal', clip: c })
        await shot(host, `${tag}-reveal-host`)
        if (FULL_SHOT_ROUNDS.has(currentIndex)) {
          for (const p of phones) await shot(p.page, `${tag}-reveal-${p.name}`)
        }
        if (round.block === 'rate') {
          const score = (await host.textContent('.rc-num').catch(() => '')) ?? ''
          ok(/\d/.test(score), `${tag}: the TV shows the room's score at the reveal ("${score.trim()}")`)
        }
        await checkTally(host, round, currentIndex, tag)
        // Every phone follows the host to this reveal (a phone on another round or
        // state is the desync the relay's reordering caused).
        for (const p of phones) {
          const t = (await p.page.textContent('body').catch(() => '')) ?? ''
          ok(!/get ready|lock it in/i.test(t), `${tag}: ${p.name} is on the reveal, not a stale screen`)
          if (round.showStandings === false) {
            ok(!/standings so far/i.test(t), `${tag}: ${p.name} shows no standings (the author hid them)`)
          }
        }
        // The phone that picked the right answer must be told so.
        if (round.block === 'guess') {
          const t = await phones[0].page.textContent('body')
          ok(/correct!|you got it|nailed it/i.test(t), `${tag}: right-answer phone is told it was right`)
        }
        for (const p of phones) {
          const o = await hOverflow(p.page)
          if (o > 0) ok(false, `${tag}: ${p.name} has ${o}px sideways overflow at reveal`)
        }
        continue
      }
      if (label === 'Next round') {
        await btn.click()
        currentIndex++
        await sleep(300)
        continue
      }
      if (label === 'Final results') {
        await btn.click()
        finished = true
      }
    }
    ok(finished, 'reached the final results')
    // What every player should have scored: one point per right guess.
    const expected = new Map()
    for (const [i, answers] of ledger) {
      const r = rounds[i]
      if (r?.block !== 'guess') continue
      for (const [name, input] of answers) {
        expected.set(name, (expected.get(name) ?? 0) + (input.choice === (r.content.correct ?? 0) ? 1 : 0))
      }
    }

    await host.waitForSelector('.results', { timeout: 40000 })
    await sleep(2500)
    // Page through every results section on the host.
    const nSlides = await host.locator('.cdot').count()
    for (let i = 0; i < Math.max(1, nSlides); i++) {
      if (nSlides) await host.locator('.cdot').nth(i).click()
      await sleep(700)
      const label = (await host.textContent('.cpill-label').catch(() => '')).trim()
      const clip = await hostClip(host)
      clipReport.push({ r: 'results', s: label, clip })
      await shot(host, `results-host-${String(i + 1).padStart(2, '0')}`)
      if (label === 'Leaderboard') {
        const rows = await host.$$eval('.lb-row', (els) =>
          els.map((e) => ({ name: (e.querySelector('.nm')?.firstChild?.textContent ?? '').trim(), score: Number(e.querySelector('.sc')?.textContent) })),
        )
        const wrong = rows.filter((r) => expected.get(r.name) !== r.score)
        ok(rows.length > 0 && wrong.length === 0, `results leaderboard: ${rows.length} shown scores match the answers sent${wrong.length ? ` (wrong: ${wrong.map((w) => `${w.name} ${w.score} vs ${expected.get(w.name)}`).join(', ')})` : ''}`)
        const top = Math.max(...expected.values())
        ok(rows[0]?.score === top, `results leaderboard: the top score is ${top} (shown ${rows[0]?.score})`)
      }
      ok((clip['.slide'] ?? 0) <= 2, `results host "${label}": fits without scrolling (${clip['.slide'] ?? 0}px over)`)
    }
    for (const p of phones) {
      await p.page.waitForSelector('.results', { timeout: 40000 })
      await sleep(800)
      await fullShot(p.page, `results-${p.name}`)
      const parts = await p.page.locator('.results h3', { hasText: /continued/i }).count()
      ok(parts === 0, `${p.name} results: no "continued" sections (${parts})`)
      const o = await hOverflow(p.page)
      ok(o <= 0, `${p.name} results: ${o}px sideways overflow`)
    }
    console.log('\nhost clip report (px past the box; >0 means it scrolls inside):')
    for (const c of clipReport) {
      const bad = Object.entries(c.clip).filter(([, v]) => v > 2)
      if (bad.length) console.log(`  r${c.r} ${c.s}: ${bad.map(([k, v]) => `${k}=${v}`).join(' ')}`)
    }
    ok(errs.length === 0, `no page errors${errs.length ? `: ${errs.slice(0, 5).join(' | ')}` : ''}`)
  } finally {
    for (const r of relays) {
      try {
        r.close?.()
      } catch {}
    }
    await browser.close()
    picServer.close()
  }
  if (fails.length) {
    console.log(`\nFAIL (${fails.length}):\n  ${fails.join('\n  ')}`)
    process.exit(1)
  }
  console.log('\nPASS: picture-night-smoke')
  process.exit(0)
})().catch((e) => {
  console.error('\nFAIL:', e)
  process.exit(1)
})

