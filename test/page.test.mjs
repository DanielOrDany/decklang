// Tests for community.js in a real browser, with the real functions and a pretend base.
// They need Node 22 and a Chromium: CHROME, an installed Chrome, or one that Playwright has downloaded. Without them they are skipped
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import * as downloads from '../api/downloads.mjs'
import * as feedback from '../api/feedback.mjs'
import { backend } from './backend.mjs'

const root = path.join(import.meta.dirname, '..')
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }
const PAGES = { en: ['index', 'editor'], uk: ['uk', 'editor-uk'], es: ['es', 'editor-es'], fr: ['fr', 'editor-fr'], de: ['de', 'editor-de'] }

function findChrome() {
  const known = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe']
  const cache = path.join(os.homedir(), 'Library/Caches/ms-playwright')
  if (fs.existsSync(cache)) for (const d of fs.readdirSync(cache).filter(d => d.startsWith('chromium_headless_shell'))) for (const s of fs.readdirSync(path.join(cache, d))) known.splice(1, 0, path.join(cache, d, s, 'chrome-headless-shell'))
  return known.find(f => f && fs.existsSync(f))
}
const chrome = findChrome()
const skip = !globalThis.WebSocket ? 'needs Node 22' : !chrome ? 'no Chromium: set CHROME' : false

let b, server, base, proc, ws, dir, real, next = 0
const waiting = new Map(), heard = []
const call = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++next, { ok, no }); ws.send(JSON.stringify({ id: next, method, params, sessionId })) })

before(async () => {
  if (skip) return
  Object.assign(process.env, { SUPABASE_URL: 'https://base.test', SUPABASE_SECRET_KEY: 'only-for-tests' })
  console.error = () => {}
  server = http.createServer(async (req, res) => {
    const url = new URL(req.url, base), fn = { '/api/downloads': downloads, '/api/feedback': feedback }[url.pathname]
    if (fn) {
      const parts = []
      for await (const p of req) parts.push(p)
      const r = await fn[req.method](new Request(url, { method: req.method, headers: { ...req.headers, 'x-real-ip': '192.0.2.1' }, body: req.method === 'POST' ? Buffer.concat(parts) : undefined }))
      res.writeHead(r.status, { 'content-type': 'application/json' })
      return res.end(await r.text())
    }
    const file = path.join(root, url.pathname)
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end()
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' })
    res.end(fs.readFileSync(file))
  })
  await new Promise(ok => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${server.address().port}`
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-page-'))
  proc = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-sandbox', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  const address = await new Promise((ok, no) => {
    let all = ''
    proc.stderr.on('data', d => { const m = /ws:\/\/\S+/.exec(all += d); if (m) ok(m[0]) })
    proc.on('error', no)
    setTimeout(() => no(new Error('Chromium did not start')), 20000).unref()
  })
  ws = new WebSocket(address)
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data), w = waiting.get(m.id)
    if (!w) return void heard.push(m)
    waiting.delete(m.id)
    if (m.error) w.no(new Error(m.error.message)); else w.ok(m.result)
  }
  await new Promise(ok => { ws.onopen = ok })
  real = globalThis.fetch
})
after(async () => {
  if (skip) return
  globalThis.fetch = real
  ws.close(); server.closeAllConnections(); server.close()
  await new Promise(ok => { proc.on('exit', ok); proc.kill() })
  // The helpers of Chrome may still write here. A folder left in the temporary place says nothing about the pages
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) } catch {}
})

async function open(t, page, { js = true, width = 1280 } = {}) {
  const { browserContextId } = await call('Target.createBrowserContext')
  const { targetId } = await call('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true })
  const say = (m, p) => call(m, p, sessionId)
  t.after(() => call('Target.disposeBrowserContext', { browserContextId }))
  const files = fs.mkdtempSync(path.join(dir, 'files-'))
  await call('Browser.setDownloadBehavior', { behavior: 'allow', browserContextId, downloadPath: files })
  await say('Network.enable'); await say('Runtime.enable'); await say('Page.enable')
  await say('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 })
  if (!js) await say('Emulation.setScriptExecutionDisabled', { value: true })
  const evaluate = async expression => {
    const r = await say('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
    return r.result.value
  }
  const wait = async what => { for (let i = 0; i < 200; i++) { if (await evaluate(what)) return; await new Promise(ok => setTimeout(ok, 25)) } throw new Error(`Waited for ${what}`) }
  const go = async () => { await say('Page.navigate', { url: `${base}/${page}.html` }); await wait('document.readyState === "complete"') }
  await go()
  const urls = () => heard.filter(m => m.sessionId === sessionId && m.method === 'Network.requestWillBeSent').map(m => m.params.request.url)
  const errors = () => heard.filter(m => m.sessionId === sessionId && m.method === 'Runtime.exceptionThrown').length
  const got = async name => { for (let i = 0; i < 200; i++) { if (fs.existsSync(path.join(files, name))) return true; await new Promise(ok => setTimeout(ok, 25)) } return false }
  const shot = async (file, sel) => { const c = await evaluate(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return { x: 0, y: r.top + scrollY, width: innerWidth, height: r.height, scale: 1 } })()`); fs.writeFileSync(file, Buffer.from((await say('Page.captureScreenshot', { captureBeyondViewport: true, clip: c })).data, 'base64')) }
  return { evaluate, wait, go, urls, errors, got, shot }
}
function start() { b = backend(); globalThis.fetch = (url, o) => String(url).startsWith('http://127.') ? real(url, o) : b.fetch(url, o) }
const row = (o = {}) => ({ id: b.rows.length + 1, product: 'deck', name: null, text: 'It helps me a lot', status: 'published', created_at: '2027-01-02T10:00:00Z', ...o })
const release = n => [{ tag_name: 'editor-v0.0.1', assets: [{ download_count: n }] }]
const number = '(() => { const c = document.querySelector("[data-downloads]"); return c.hidden ? null : c.querySelector("strong").textContent.replace(/\\D/g, "") })()'
const fill = (text, name = '') => `(() => { const f = document.querySelector('form'); f.elements.text.value = ${JSON.stringify(text)}; f.elements.name.value = ${JSON.stringify(name)}; f.requestSubmit() })()`
const status = 'document.querySelector("form [role=status]").textContent'

// @deck COMMUNITY.E1
test('every language shows each number at its product, and nothing goes sideways', { skip }, async t => {
  start(); b.deck = 1234; b.releases = release(5678)
  for (const [main, editor] of Object.values(PAGES)) {
    for (const [page, n] of [[main, '1234'], [editor, '5678']]) {
      const p = await open(t, page, { width: 375 })
      await p.wait(`${number} !== null && !document.querySelector('.first').hidden`)
      assert.deepEqual([await p.evaluate(number), await p.evaluate('document.documentElement.scrollWidth <= innerWidth'), p.errors()], [n, true, 0], page)
      if (process.env.SHOTS) await p.shot(path.join(process.env.SHOTS, `fb-${page}.png`), '#feedback')
    }
  }
})

// @deck COMMUNITY.E4, COMMUNITY.E5
test('when nothing answers, there is no number and no error, and the file downloads', { skip }, async t => {
  start(); b.down = true
  const p = await open(t, 'index')
  await new Promise(ok => setTimeout(ok, 300))
  assert.deepEqual([await p.evaluate(number), p.errors(), await p.evaluate('document.querySelector(".first").hidden')], [null, 0, true])
  await p.evaluate('document.querySelector("a[href=\'deck-starter.zip\']").click()')
  assert.equal(await p.got('deck-starter.zip'), true)
})

// @deck COMMUNITY.E2
test('a click downloads the file and the number grows by one', { skip }, async t => {
  start(); b.deck = 150
  const p = await open(t, 'index')
  await p.wait(`${number} === '150'`)
  await p.evaluate('document.querySelector("a[href=\'deck-starter.zip\']").click()')
  await p.wait(`${number} === '151'`)
  assert.equal(await p.got('deck-starter.zip'), true)
})

// @deck COMMUNITY.E10
test('code and links in a feedback are plain text', { skip }, async t => {
  start(); b.rows.push(row({ name: '<b>x</b>', text: '<script>alert(1)</script> <img src=x onerror=alert(1)> https://spam.test' }))
  const p = await open(t, 'index')
  await p.wait('!document.querySelector(".voices").hidden')
  assert.deepEqual(await p.evaluate('[document.querySelector(".voices p").textContent, document.querySelectorAll(".voices :is(script, img, a)").length]'), ['<script>alert(1)</script> <img src=x onerror=alert(1)> https://spam.test', 0])
})

// @deck COMMUNITY.E8
test('a sent feedback waits for a person, and the page says so', { skip }, async t => {
  start()
  const p = await open(t, 'editor')
  await p.evaluate(fill('It helps me a lot', 'Olha'))
  await p.wait(`${status} !== ''`)
  assert.deepEqual([await p.evaluate(status), b.rows.length, b.rows[0].product], ['Thank you. We read every feedback before it appears here.', 1, 'editor'])
  await p.go()
  await p.wait('!document.querySelector(".first").hidden')
  assert.equal(await p.evaluate('document.querySelectorAll(".voices li").length'), 0)
})

// @deck COMMUNITY.E11, COMMUNITY.E12
test('a refused feedback says why, and the text stays', { skip }, async t => {
  start()
  const p = await open(t, 'index'), text = 'document.querySelector("form").elements.text.value'
  b.down = true
  await p.evaluate(fill('It helps me a lot'))
  await p.wait(`${status}.startsWith('It was not sent')`)
  assert.equal(await p.evaluate(text), 'It helps me a lot')
  b.down = false
  for (let i = 0; i < 3; i++) { await p.evaluate(fill('It helps me a lot')); await p.wait(`${status}.startsWith('Thank')`) }
  await p.evaluate(fill('One more feedback'))
  await p.wait(`${status}.startsWith('That is three')`)
  assert.equal(await p.evaluate(text), 'One more feedback')
  await p.evaluate(fill('            1'))
  await p.evaluate('document.querySelector("form").noValidate = true'); await p.evaluate(fill('            1'))
  await p.wait(`${status}.startsWith('Write from')`)
})

// @deck COMMUNITY.E13, COMMUNITY.E15
test('the browser asks only the site itself and gets no cookies', { skip }, async t => {
  start(); b.deck = 150; b.rows.push(row())
  const p = await open(t, 'index')
  await p.wait('!document.querySelector(".voices").hidden')
  assert.deepEqual([p.urls().filter(u => !u.startsWith(base) && !u.startsWith('data:')), await p.evaluate('document.cookie')], [[], ''])
})

// The same for SITE.E34: the design of the site is still a draft
test('without JavaScript the page reads, has no dead form, and keeps its download links', { skip }, async t => {
  start()
  const p = await open(t, 'index', { js: false })
  assert.deepEqual(await p.evaluate('[document.querySelector("form").getClientRects().length, document.querySelector("#feedback noscript").innerText.trim(), !!document.querySelector("a[href=\'deck-starter.zip\'][download]")]'), [0, 'To leave feedback, turn on JavaScript.', true])
})
