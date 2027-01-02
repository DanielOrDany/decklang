// Tests for the functions of the site: the download counter and the feedback
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import * as downloads from '../api/downloads.mjs'
import * as feedback from '../api/feedback.mjs'
import { backend } from './backend.mjs'

const root = path.join(import.meta.dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')
const KEY = 'sb_secret_only-for-tests'

function start(t) {
  const b = backend(), real = globalThis.fetch
  globalThis.fetch = b.fetch
  Object.assign(process.env, { SUPABASE_URL: 'https://base.test', SUPABASE_SECRET_KEY: KEY })
  t.mock.method(console, 'error', () => {})
  t.after(() => { globalThis.fetch = real; delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SECRET_KEY })
  return b
}
const at = (p, product) => `https://www.decklang.dev/api/${p}?product=${product}`
const count = async product => (await downloads.GET(new Request(at('downloads', product)))).json()
const list = async product => (await (await feedback.GET(new Request(at('feedback', product)))).json()).feedback
const send = (body, { product = 'deck', ip = '192.0.2.1', headers = {} } = {}) => feedback.POST(new Request(at('feedback', product), { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': ip, ...headers }, body: JSON.stringify(body) }))
const TEXT = 'It helps me a lot'

// @deck COMMUNITY.E2
test('a click on a download of DECK adds one', async t => {
  const b = start(t); b.deck = 150
  const r = await downloads.POST(new Request(at('downloads', 'deck'), { method: 'POST' }))
  assert.deepEqual(await r.json(), { count: 151 })
})

// @deck COMMUNITY.E3
test('the editor counts the files of its own releases only', () => {
  const release = (tag_name, ...n) => ({ tag_name, assets: n.map(download_count => ({ download_count })) })
  assert.equal(downloads.editorTotal([release('editor-v0.0.1', 4, 6), release('editor-v0.0.0', 4), release('v0.1.2', 8)]), 14)
})

// @deck COMMUNITY.E4
test('a failure gives no number, for both products', async t => {
  const b = start(t); b.down = true
  assert.deepEqual([await count('deck'), await count('editor')], [{ error: 'unavailable' }, { error: 'unavailable' }])
})

// @deck COMMUNITY.E16
test('the number is hidden at 99 and seen at 100', async t => {
  const b = start(t)
  b.deck = 99; const before = await count('deck')
  b.deck = 100; const after = await count('deck')
  assert.deepEqual([before, after], [{ count: null }, { count: 100 }])
})

// @deck COMMUNITY.E7
test('a feedback has from 10 to 1000 characters, and the name may be missing', async t => {
  start(t)
  const codes = []
  for (const text of ['123456789', 'a'.repeat(1001), '1234567890', '😀'.repeat(1000)]) codes.push((await send({ text })).status)
  assert.deepEqual(codes, [400, 400, 201, 201])
})

test('spaces do not count, and a wrong body is refused', async t => {
  start(t)
  const codes = []
  for (const body of [{ text: '  12345      ' }, {}, null, { text: 5 }, { text: TEXT, name: 'n'.repeat(61) }, { text: 'a'.repeat(30000) }]) codes.push((await send(body)).status)
  assert.deepEqual(codes, [400, 400, 400, 400, 400, 400])
})

// @deck COMMUNITY.E6, COMMUNITY.E8, COMMUNITY.E17
test('a feedback is seen only after a person publishes it, and only at its product', async t => {
  const b = start(t)
  await send({ text: TEXT, name: 'Olha' }, { product: 'editor' })
  const before = await list('editor')
  b.rows[0].status = 'published'
  assert.deepEqual([before, (await list('editor')).map(f => f.name), await list('deck')], [[], ['Olha'], []])
})

// @deck COMMUNITY.E9
test('20 newest feedbacks are shown, the newest first', async t => {
  const b = start(t)
  for (let i = 1; i <= 21; i++) await send({ text: `Feedback number ${i}` }, { ip: `192.0.2.${i}` })
  for (const r of b.rows) r.status = 'published'
  const shown = await list('deck')
  assert.deepEqual([shown.length, shown[0].text, shown[19].text], [20, 'Feedback number 21', 'Feedback number 2'])
})

// @deck COMMUNITY.E11
test('the fourth feedback from one address in an hour is refused', async t => {
  start(t)
  const codes = []
  for (let i = 0; i < 4; i++) codes.push((await send({ text: TEXT })).status)
  codes.push((await send({ text: TEXT }, { ip: '192.0.2.2' })).status)
  assert.deepEqual(codes, [201, 201, 201, 429, 201])
})

test('a program that fills in the hidden field leaves nothing', async t => {
  const b = start(t)
  const r = await send({ text: TEXT, website: 'https://spam.test' })
  assert.deepEqual([r.status, b.rows.length], [201, 0])
})

test('another site cannot send or count', async t => {
  const b = start(t), headers = { 'sec-fetch-site': 'cross-site' }
  const a = await send({ text: TEXT }, { headers })
  const c = await downloads.POST(new Request(at('downloads', 'deck'), { method: 'POST', headers }))
  const d = await send({ text: TEXT }, { headers: { 'content-type': 'text/plain' } })
  assert.deepEqual([a.status, c.status, d.status, b.asked.length], [403, 403, 403, 0])
})

test('an unknown product is refused', async t => {
  start(t)
  assert.deepEqual([(await send({ text: TEXT }, { product: 'x' })).status, await count('deck&product=x'), await count("deck'")], [400, { count: null }, { error: 'product' }])
})

// @deck COMMUNITY.E13
test('the key of the base is in no file, and the page asks only its own site', () => {
  const files = ['community.js', 'api/_community.mjs', 'api/downloads.mjs', 'api/feedback.mjs', 'api/community.sql', ...fs.readdirSync(root).filter(f => f.endsWith('.html'))]
  for (const f of files) assert.doesNotMatch(read(f), /sb_secret_|eyJ[\w-]{20}|supabase\.co|postgres(ql)?:\/\//, f)
  assert.doesNotMatch(read('community.js'), /https?:\/\//)
})

// @deck COMMUNITY.E14
test('every table is closed for the public roles', () => {
  const sql = read('api/community.sql')
  for (const [, table] of sql.matchAll(/create table if not exists public\.(\w+)/g)) {
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`))
    assert.match(sql, new RegExp(`revoke all on [^;]*public\\.${table}[^;]* from public, anon, authenticated`))
  }
})

// @deck COMMUNITY.E15
test('the address is never sent to the base, and no cookies are set', async t => {
  const b = start(t)
  const r = await send({ text: TEXT }, { ip: '203.0.113.77' })
  assert.equal(r.headers.get('set-cookie'), null)
  assert.doesNotMatch(JSON.stringify(b.asked), /203\.0\.113\.77/)
  assert.match(b.prints[0], /^[0-9a-f]{64}$/)
  assert.match(read('api/community.sql'), /delete from public\.feedback_limits where created_at < now\(\) - interval '1 hour'/)
})

// The design of the site is still a draft, so this is not a link to SITE.E1 yet
test('pages take styles, pictures and scripts only from the site itself', () => {
  for (const f of fs.readdirSync(root).filter(f => f.endsWith('.html'))) {
    for (const [tag] of read(f).matchAll(/<(script|img|link rel="(stylesheet|icon|apple-touch-icon)")[^>]*>/g)) assert.doesNotMatch(tag, /(src|href)="(https?:)?\/\//, f)
  }
})
