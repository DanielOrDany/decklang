import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { spawnSync, execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { loadProject, check as find, VERSION } from './core.mjs'
import { confirmApprovals } from './github.mjs'
import { reviewRules } from './review.mjs'

const here = import.meta.dirname
const design = (o = {}) => ['---', 'id: AUTH', `status: ${o.status ?? 'approved'}`, `owner: ${o.owner ?? '"@oleh"'}`, `reviewed_by: ${o.reviewer ?? '"@maria"'}`, `risk: ${o.risk ?? 'normal'}`, '---', '# Login', '## Rules', ...(o.rules ?? ['- **R1.** Only the correct password works.'])].join('\n') + '\n'
const expectation = n => `## E${n} -> AUTH.R${n}\n- **Given** a\n- **When** b\n- **Then** c\n`
const expects = (...n) => '---\ndesign: AUTH\n---\n' + n.map(expectation).join('\n')
const good = () => ({ 'deck/web/auth/design.deck': design(), 'deck/web/auth/expect.deck': expects(1), 'src/auth.js': '// @deck AUTH.R1\nlet a\n', 'src/auth.test.js': '// @deck AUTH.E1\nlet a\n' })

function write(dir, files) {
  for (const [f, text] of Object.entries(files)) {
    if (text === null) { fs.rmSync(path.join(dir, f), { force: true }); continue }
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    fs.writeFileSync(path.join(dir, f), text)
  }
  return dir
}
function project(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return write(dir, files)
}
// Keep the tests away from the git settings and the CI variables of this machine
const none = path.join(os.tmpdir(), 'no-such-git-config')
const cleanEnv = { PATH: process.env.PATH, HOME: os.tmpdir(), GIT_CONFIG_GLOBAL: none, GIT_CONFIG_NOSYSTEM: '1' }
for (const k of ['SystemRoot', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR']) if (process.env[k]) cleanEnv[k] = process.env[k]
function commit(dir, day) {
  const date = `2026-01-0${day}T12:00:00Z`
  const run = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { env: { ...cleanEnv, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }, stdio: 'pipe' })
  if (!fs.existsSync(path.join(dir, '.git'))) run('init', '-q', '-b', 'main')
  run('add', '-A'); run('commit', '-q', '-m', 'x')
}
// DECK_BIN runs the same tests against the standalone program
const node = (script, args, env = {}, cwd) => {
  const bin = script === 'deck.mjs' && process.env.DECK_BIN
  const r = spawnSync(bin || process.execPath, bin ? args : [path.join(here, script), ...args], { encoding: 'utf8', cwd, env: { ...cleanEnv, ...env } })
  return { code: r.status, out: r.stdout + r.stderr }
}
function check(dir, ...args) {
  const r = node('deck.mjs', ['check', dir, ...args])
  const at = args.indexOf('--base')
  try { r.issues = find(loadProject(dir), { base: at < 0 ? undefined : args[at + 1], strict: args.includes('--strict') }).issues } catch { r.issues = [] }
  return r
}
const report = (dir, ...args) => { const f = path.join(dir, 'r.html'); const r = node('deck.mjs', ['report', dir, '--out', f, ...args]); assert.equal(r.code, 0, r.out); return fs.readFileSync(f, 'utf8') }
const has = (r, level, code, place = '') => assert.ok(r.issues.some(i => i.level === level && i.code === code && `${i.file}:${i.line}`.startsWith(place)), `${level} ${code} ${place}
${r.out}`)

// @deck CLI.E1
test('exit codes: 0 clean, 1 violation, 2 could not run', t => {
  const ok = check(project(t, good()))
  assert.equal(ok.code, 0, ok.out)
  assert.equal(ok.out, '✓ No problems\n')
  assert.equal(check(project(t, { ...good(), 'src/auth.test.js': null })).code, 1)
  assert.equal(check(project(t, { 'src/a.js': 'let a' })).code, 2)
  assert.equal(check('/no/such/folder').code, 2)
  assert.equal(node('deck.mjs', ['chek']).code, 2)
  assert.equal(check(project(t, good()), '--strct').code, 2)
  assert.equal(check(project(t, { ...good(), 'deck.yaml': 'code: [lib]\n' })).code, 2)
})

// @deck CLI.E2
test('an approved design needs an owner and a reviewer', t => {
  for (const [o, code] of [[{ owner: '' }, 'no-owner'], [{ reviewer: '' }, 'no-reviewer'], [{ status: 'done' }, 'bad-status']]) {
    const r = check(project(t, { ...good(), 'deck/web/auth/design.deck': design(o) }))
    assert.equal(r.code, 1, r.out); has(r, 'error', code, 'deck/web/auth/design.deck:1')
  }
})

// @deck CLI.E3
test('code for a draft is an error with its file and line', t => {
  for (const status of ['draft', 'review']) {
    const r = check(project(t, { ...good(), 'deck/web/auth/design.deck': design({ status }) }))
    assert.equal(r.code, 1); has(r, 'error', 'not-approved', 'src/auth.js:1')
  }
})

// @deck CLI.E4
test('wrong annotations are errors', t => {
  const files = good()
  files['deck/web/auth/design.deck'] = design({ rules: ['- **R1.** Works.', '- **R2.** (removed) Old rule.'] })
  files['src/a.js'] = ['// @deck AUTH.R9', '// @deck AUTH.R2', '// @deck auth', '// @deck PAY.R1'].join('\n')
  const r = check(project(t, files))
  has(r, 'error', 'unknown-id', 'src/a.js:1'); has(r, 'error', 'removed-id', 'src/a.js:2'); has(r, 'error', 'bad-annotation', 'src/a.js:3'); has(r, 'error', 'unknown-id', 'src/a.js:4')
})

// @deck CLI.E5
test('code without a test is an error, a rule without code is a warning', t => {
  const files = good()
  files['deck/web/auth/design.deck'] = design({ rules: ['- **R1.** One.', '- **R2.** Two.'] })
  files['deck/web/auth/expect.deck'] = expects(1, 2)
  assert.equal(check(project(t, files)).code, 0)
  has(check(project(t, files)), 'warning', 'not-implemented', 'deck/web/auth/design.deck:11')
  files['src/auth.test.js'] = 'let a'
  const r = check(project(t, files))
  assert.equal(r.code, 1); has(r, 'error', 'not-tested', 'deck/web/auth/expect.deck:4')
  files['deck/web/auth/expect.deck'] = expects(1)
  has(check(project(t, files)), 'error', 'rule-without-expectation', 'deck/web/auth/design.deck:11')
})

// @deck CLI.E6
test('old code without an annotation is a warning, new code is an error', t => {
  const dir = project(t, { ...good(), 'src/old.js': 'let a' })
  commit(dir, 1)
  has(check(dir, '--base', 'main'), 'warning', 'no-annotation', 'src/old.js:1')
  assert.equal(check(dir, '--base', 'main').code, 0)
  write(dir, { 'src/new file.js': 'let b' })
  const r = check(dir, '--base', 'main')
  assert.equal(r.code, 1); has(r, 'error', 'no-annotation', 'src/new file.js:1'); has(r, 'warning', 'no-annotation', 'src/old.js:1')
  assert.equal(check(dir, '--base', 'nope').code, 2)
  assert.equal(check(dir, '--base=--help').code, 2)
})

// @deck CLI.E7
test('an approved rule cannot disappear, and a changed one is shown to a human', t => {
  // The project lives in a subfolder, as in a monorepo
  const root = project(t, {}), dir = path.join(root, 'app')
  write(dir, { ...good(), 'deck/web/auth/design.deck': design({ rules: ['- **R1.** One.', '- **R2.** Two.'] }), 'deck/web/auth/expect.deck': expects(1, 2) })
  commit(root, 1)
  write(dir, { 'deck/web/auth/design.deck': design({ rules: ['- **R1.** Changed.'] }), 'deck/web/auth/expect.deck': expects(1) })
  const r = check(dir, '--base', 'main')
  assert.equal(r.code, 1); has(r, 'error', 'item-disappeared', 'deck/web/auth/design.deck'); has(r, 'notice', 'approved-text-changed', 'deck/web/auth/design.deck:10')
  write(dir, { 'deck/web/auth/design.deck': null })
  write(dir, { 'deck/web/x/design.deck': design().replace('AUTH', 'X') })
  has(check(dir, '--base', 'main'), 'error', 'design-disappeared')
})

// @deck CLI.E8
test('--strict turns warnings into errors', t => {
  const dir = project(t, { ...good(), 'src/old.js': 'let a' })
  assert.equal(check(dir).code, 0)
  assert.equal(check(dir, '--strict').code, 1)
})

// @deck CLI.E9
test('the action fails, points to the line and fails closed without the base branch', t => {
  const dir = project(t, { ...good(), 'src/auth.js': '// @deck AUTH.R1, AUTH.R7\n' })
  commit(dir, 1)
  const out = path.join(project(t, {}), 'o'), sum = out + 's'
  const run = env => node('action.mjs', [], { GITHUB_WORKSPACE: dir, GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: sum, ...env }, dir)
  const r = run({ INPUT_BASE: 'main' })
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /^::error file=src\/auth\.js,line=1,title=AUTH\.R7 does not exist::Fix: /m)
  assert.match(fs.readFileSync(sum, 'utf8'), /found problems/)
  assert.equal(fs.readFileSync(out, 'utf8'), `report=${path.join(dir, 'deck-report.html')}\n`)
  const blind = run({ GITHUB_BASE_REF: 'main' })
  assert.equal(blind.code, 2); assert.match(blind.out, /^::error .*fetch-depth: 0/m)
  // Text from a pull request must not become a workflow command
  write(dir, { 'deck/web/auth/design.deck': design({ status: 'x%0A::set-env name=A::b' }) })
  assert.doesNotMatch(run({ INPUT_BASE: 'main' }).out, /^::set-env/m)
})

// @deck CLI.E10
test('the report shows everything and is one safe file', t => {
  const html = report(project(t, { ...good(), 'deck/web/auth/design.deck': design({ rules: ['- **R1.** <script>alert(1)</script> & <img src=x>'] }) }))
  for (const s of ['AUTH', 'R1', 'E1', 'src/auth.js:1', 'src/auth.test.js:1', '@oleh', '@maria', '100%']) assert.ok(html.includes(s), s)
  assert.ok(html.includes('&#60;script&#62;'))
  assert.doesNotMatch(html, /<script|<img|<link|<[^>]+\ssrc=|url\(|https?:/i)
})

// @deck CLI.E11
test('a rule changed after its code is stale, and unknown without git', t => {
  const dir = project(t, good())
  assert.match(report(dir), /<b>\?<\/b>stale/)
  fs.rmSync(path.join(dir, 'r.html'))
  commit(dir, 1)
  assert.match(report(dir), /<b>0<\/b>stale/)
  write(dir, { 'deck/web/auth/design.deck': design({ rules: ['- **R1.** A new text.'] }) })
  fs.rmSync(path.join(dir, 'r.html')); commit(dir, 2)
  const html = report(dir)
  assert.match(html, /<b>1<\/b>stale/); assert.match(html, /class="tag old">Stale/)
  write(dir, { 'src/auth.js': '// @deck AUTH.R1\nlet b\n' })
  fs.rmSync(path.join(dir, 'r.html')); commit(dir, 3)
  assert.match(report(dir), /<b>0<\/b>stale/)
  const shallow = path.join(project(t, {}), 'copy')
  execFileSync('git', ['clone', '-q', '--depth', '1', pathToFileURL(dir).href, shallow], { env: cleanEnv, stdio: 'pipe' })
  assert.match(report(shallow), /<b>\?<\/b>stale/)
})

// @deck CLI.E12
test('by default nothing runs and nothing goes to the network', t => {
  const dir = project(t, { ...good(), 'deck.yaml': 'test: touch ran\n' })
  const quiet = path.join(project(t, { 'no.cjs': "for (const m of ['net', 'tls', 'dns']) { const x = require(m); for (const k of ['connect', 'lookup', 'createConnection']) if (x[k]) x[k] = () => { console.log('NETWORK'); process.exit(9) } } globalThis.fetch = () => { console.log('NETWORK'); process.exit(9) }" }), 'no.cjs')
  const r = node('deck.mjs', ['check', dir], { NODE_OPTIONS: `--require "${quiet.replaceAll('\\', '/')}"` })
  assert.equal(r.code, 0, r.out)
  const html = report(dir)
  assert.match(html, /tests were not run/); assert.match(html, /approvals were not checked/)
  assert.equal(fs.existsSync(path.join(dir, 'ran')), false)
})

async function server(t, handle) {
  const s = http.createServer((q, a) => { let b = ''; q.on('data', d => { b += d }).on('end', () => { const [code, body] = handle(q, b); a.writeHead(code, { 'content-type': 'application/json' }); a.end(JSON.stringify(body)) }) })
  await new Promise(r => s.listen(0, '127.0.0.1', r))
  t.after(() => { s.closeAllConnections(); s.close() })
  return `http://127.0.0.1:${s.address().port}`
}

// @deck CLI.E13
test('only a human approval of this very text counts', async t => {
  const dir = project(t, { 'README.md': 'x' })
  commit(dir, 1)
  execFileSync('git', ['-C', dir, 'checkout', '-q', '-b', 'work'], { stdio: 'pipe' })
  write(dir, good()); commit(dir, 2)
  const sha = f => execFileSync('git', ['-C', dir, 'rev-parse', f], { encoding: 'utf8' }).trim()
  const head = sha('HEAD')
  let reviews, status = 200
  const api = await server(t, q => {
    if (q.url.includes('/reviews')) return [status, reviews]
    const m = /contents\/(.+)\?ref=(\w+)/.exec(q.url)
    return m ? [200, { sha: m[2] === 'old' ? 'other' : sha(`HEAD:${m[1]}`) }] : [404, {}]
  })
  const event = path.join(project(t, { 'e.json': JSON.stringify({ pull_request: { number: 7, head: { sha: head }, user: { login: 'oleh', type: 'User' } } }) }), 'e.json')
  const env = { GITHUB_API_URL: api, GITHUB_REPOSITORY: 'a/b', GH_TOKEN: 'x', GITHUB_EVENT_PATH: event }
  const review = (login, state, o = {}) => ({ state, commit_id: o.commit || head, user: { login, type: o.type || 'User' } })
  const run = async (...list) => { reviews = list; return confirmApprovals(loadProject(dir), { base: 'main', env }) }
  const good1 = await run(review('Maria', 'APPROVED'), review('maria', 'COMMENTED'))
  assert.deepEqual(good1.issues, []); assert.equal(good1.approvals.get('AUTH'), 7)
  for (const list of [[], [review('anna', 'APPROVED')], [review('maria', 'APPROVED', { commit: 'old' })], [review('maria', 'APPROVED'), review('maria', 'DISMISSED')], [review('maria', 'APPROVED'), review('maria', 'CHANGES_REQUESTED')], [review('maria', 'APPROVED', { type: 'Bot' })]]) {
    const r = await run(...list)
    assert.equal(r.issues[0]?.level, 'error', JSON.stringify(list)); assert.equal(r.issues[0].code, 'not-confirmed'); assert.equal(r.approvals.size, 0)
  }
  // Approved alone: GitHub does not let an author approve their own pull request, so opening it counts
  const design1 = path.join(dir, 'deck/web/auth/design.deck'), before = fs.readFileSync(design1, 'utf8')
  fs.writeFileSync(design1, before.replace('"@maria"', '"@oleh"')); commit(dir, 3)
  const own = sha('HEAD')
  const mine = type => fs.writeFileSync(event, JSON.stringify({ pull_request: { number: 7, head: { sha: own }, user: { login: 'oleh', type } } }))
  mine('User'); assert.deepEqual((await run()).issues, [])
  mine('Bot'); assert.equal((await run()).issues[0].code, 'not-confirmed')
  fs.writeFileSync(design1, before); execFileSync('git', ['-C', dir, 'reset', '-q', '--hard', head])
  // The pull request was opened by a bot: the owner must approve too
  fs.writeFileSync(event, JSON.stringify({ pull_request: { number: 7, head: { sha: head }, user: { login: 'oleh', type: 'Bot' } } }))
  assert.equal((await run(review('maria', 'APPROVED'))).issues[0].code, 'owner-not-confirmed')
  assert.deepEqual((await run(review('maria', 'APPROVED'), review('oleh', 'APPROVED'))).issues, [])
  status = 403
  await assert.rejects(run(), /403/)
})

// @deck CLI.E14
test('every expectation gets the result of its own test', t => {
  const files = good()
  files['deck/web/auth/design.deck'] = design({ rules: [1, 2, 3, 4].map(n => `- **R${n}.** Rule.`) })
  files['deck/web/auth/expect.deck'] = expects(1, 2, 3, 4)
  files['src/auth.js'] = '// @deck AUTH.R1, AUTH.R2, AUTH.R3, AUTH.R4\n'
  files['src/auth.test.mjs'] = ["import test from 'node:test'", ...['pass', 'fail', 'skip'].flatMap((w, i) => [`// @deck AUTH.E${i + 1}`, `test${w === 'skip' ? '.skip' : ''}('it will ${w} & "${w}"', () => { ${w === 'fail' ? 'throw new Error(1)' : ''} })`]), '// @deck AUTH.E4', "// test('gone')", "if (process.env.ANTHROPIC_API_KEY || process.env.GH_TOKEN) process.stdout.write('LEAK')"].join('\n')
  delete files['src/auth.test.js']
  files['deck.yaml'] = 'test: node --test --test-reporter=junit --test-reporter-destination=junit.xml src/auth.test.mjs\nresults: junit.xml\n'
  const dir = project(t, files)
  const r = node('deck.mjs', ['check', dir, '--run'], { ANTHROPIC_API_KEY: 'secret', GH_TOKEN: 'secret' })
  assert.equal(r.code, 1)
  assert.match(r.out, /✗ The test for AUTH\.E2 failed/); assert.match(r.out, /✗ The test for AUTH\.E3 did not run/); assert.match(r.out, /✗ The test for AUTH\.E4 did not run/)
  assert.doesNotMatch(r.out, /AUTH\.E1|LEAK/)
  const html = report(dir, '--run')
  for (const s of ['Test failed', 'Test did not run', 'Tests pass', '25%']) assert.ok(html.includes(s), s)
  assert.equal(node('deck.mjs', ['check', project(t, good()), '--run']).code, 2)
  assert.equal(node('deck.mjs', ['check', project(t, { ...good(), 'deck.yaml': 'test: node -e 0\nresults: junit.xml\n' }), '--run']).code, 2)
})

// @deck CLI.E15
test('only a clear yes from the AI review is a pass', async t => {
  let status = 200, reply, body
  const url = await server(t, (q, b) => { body = JSON.parse(b); return [status, status === 200 ? { id: 'm', type: 'message', role: 'assistant', model: 'x', usage: {}, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reply) }], ...(reply.raw || {}) } : { type: 'error', error: { type: 'authentication_error', message: 'no' } }] })
  const old = { ...process.env }
  t.after(() => { process.env = old })
  Object.assign(process.env, { ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: 'test' })
  const dir = project(t, good()), place = { file: 'src/auth.js', line: 2 }
  const run = (code, test, raw) => { reply = { code: { verdict: code, reason: 'why', place }, test: { verdict: test, reason: 'why', place: { file: '/etc/passwd', line: 1 } }, raw }; return reviewRules(loadProject(dir), { sdk: process.env.DECK_SDK }) }
  assert.deepEqual((await run('follows', 'checks')).issues, [])
  assert.ok(JSON.stringify(body).includes('1: // @deck AUTH.R1')); assert.equal(body.model, 'claude-opus-5-5')
  const level = async (...a) => (await run(...a)).issues.map(i => `${i.level} ${i.code} ${i.file}:${i.line}`)
  assert.deepEqual(await level('breaks', 'checks'), ['error breaks-rule src/auth.js:2'])
  assert.deepEqual(await level('follows', 'weak'), ['error weak-test src/auth.js:1'])
  assert.deepEqual(await level('unclear', 'checks'), ['warning unclear src/auth.js:2'])
  assert.deepEqual(await level('follows', 'checks', { stop_reason: 'refusal', content: [] }), ['warning unclear src/auth.js:1'])
  await assert.rejects(run('maybe', 'checks'), /cannot be read/)
  status = 401
  await assert.rejects(run('follows', 'checks'), /ANTHROPIC_API_KEY/)
})

// @deck CLI.E16
test('the same problem is shown once, with a fix and the places', t => {
  const files = good()
  for (let i = 1; i <= 7; i++) files[`src/old${i}.js`] = 'let a'
  const r = check(project(t, files))
  assert.equal(r.out, ['! Old code has no @deck annotation', '  Fix: name its rule: // @deck AUTH.R1', ...[1, 2, 3, 4, 5].map(i => `  src/old${i}.js:1`), '  and 2 more', '', '✓ 0 errors, 1 warning', ''].join('\n'))
})

// @deck CLI.E16
test('the advice names the ID that is missing', t => {
  const files = good()
  files['deck/web/auth/expect.deck'] = expects(1, 2).replace('AUTH.R2', 'AUTH.R1')
  assert.match(check(project(t, files)).out, /AUTH\.E2 has no test.*\n  Fix: add a test: \/\/ @deck AUTH\.E2\n/)
})

// @deck CLI.E19
test('DECK files live only in deck/<feature>/ or deck/<module>/<feature>/', t => {
  const ok = good()
  // A project without modules
  assert.equal(check(project(t, Object.fromEntries(Object.entries(ok).map(([k, v]) => [k.replace('deck/web/', 'deck/'), v])))).out, '✓ No problems\n')
  assert.equal(check(project(t, { ...ok, 'deck/README.md': 'map' })).out, '✓ No problems\n')
  for (const [file, code] of [['src/design.deck', 'misplaced'], ['deck/web/auth/notes.md', 'unexpected-file'], ['deck/web/auth/code.js', 'unexpected-file'], ['deck/web/auth/login.deck', 'unexpected-file'], ['deck/web/design.deck', 'bad-folder'], ['deck/design.deck', 'bad-folder'], ['deck/web/a/b/design.deck', 'bad-folder'], ['deck/api/My_Pay/design.deck', 'bad-folder']]) {
    const r = check(project(t, { ...ok, [file]: design({ status: 'draft' }).replace('AUTH', 'PAY') }))
    assert.equal(r.code, 1, r.out); has(r, 'error', code, file)
  }
  assert.match(check(project(t, { ...ok, 'src/expect.deck': 'x' })).out, /move to deck\/<feature>\/ or deck\/<module>\/<feature>\//)
  has(check(project(t, { ...ok, 'deck/api/auth/design.deck': design(), 'deck/api/auth/expect.deck': expects(1) })), 'error', 'duplicate-id')
  // Another root
  const moved = { 'deck.yaml': 'root: docs/deck/\n', 'src/auth.js': ok['src/auth.js'], 'src/auth.test.js': ok['src/auth.test.js'], 'docs/deck/web/auth/design.deck': design(), 'docs/deck/web/auth/expect.deck': expects(1) }
  assert.equal(check(project(t, moved)).out, '✓ No problems\n')
  for (const bad of ['..', '.', '/tmp', '../x']) assert.equal(check(project(t, { ...ok, 'deck.yaml': `root: ${bad}\n` })).code, 2, bad)
})

// @deck CLI.E20
test('a feature has both files, and they name the same design', t => {
  has(check(project(t, { ...good(), 'deck/web/auth/expect.deck': null })), 'error', 'no-expect-file', 'deck/web/auth/design.deck')
  has(check(project(t, { ...good(), 'deck/web/auth/design.deck': null })), 'error', 'no-design-file', 'deck/web/auth/expect.deck')
  const r = check(project(t, { ...good(), 'deck/web/auth/expect.deck': expects(1).replace('design: AUTH', 'design: PAY') }))
  assert.equal(r.code, 1); has(r, 'error', 'design-mismatch', 'deck/web/auth/expect.deck')
})

// @deck CLI.E21
test('a code path must exist once the feature has code', t => {
  const withCode = (v, status) => design({ status }).replace('id: AUTH', `id: AUTH\ncode: ${v}`)
  assert.equal(check(project(t, { ...good(), 'deck/web/auth/design.deck': withCode('[src, src/auth.js]') })).out, '✓ No problems\n')
  const r = check(project(t, { ...good(), 'deck/web/auth/design.deck': withCode('[src, lib]') }))
  assert.equal(r.code, 1); has(r, 'error', 'no-code-path'); assert.match(r.out, /"lib" does not exist/)
  const early = check(project(t, { 'deck/web/auth/design.deck': withCode('[lib]', 'draft'), 'deck/web/auth/expect.deck': expects(1) }))
  assert.equal(early.code, 0, early.out); has(early, 'warning', 'no-code-path')
  has(check(project(t, { ...good(), 'deck/web/auth/design.deck': withCode('[../..]') })), 'error', 'no-code-path')
})

const old = () => ({ 'design/auth.design.md': design(), 'expect/auth.expect.md': expects(1), 'apps/api/base/src/routes/users/data.design.md': design({ status: 'draft' }).replace('AUTH', 'BASE-DATA-ACCESS'), 'apps/api/base/src/routes/users/data.expect.md': expects(1).replaceAll('AUTH', 'BASE-DATA-ACCESS'), 'apps/shop/src/pay/pay.design.md': design({ status: 'draft' }).replace('AUTH', 'PAY'), 'apps/shop/src/pay/pay.expect.md': expects(1).replaceAll('AUTH', 'PAY'), 'src/auth.js': '// @deck AUTH.R1\n', 'src/auth.test.js': '// @deck AUTH.E1\n' })
const tree = dir => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.relative(dir, path.join(e.parentPath ?? e.path, e.name)).replaceAll('\\', '/')).filter(f => !f.startsWith('.git/')).sort()

// @deck CLI.E22
test('files of an older DECK are an error from 0.1.0, with a hint', t => {
  const r = check(project(t, old()))
  assert.equal(r.code, 1, r.out); has(r, 'error', 'old-layout', 'design/auth.design.md')
  assert.match(r.out, /move to deck\/<feature>\/ or deck\/<module>\/<feature>\/\n  Fix: run "deck migrate"/)
  // The old files are still checked
  has(check(project(t, { ...old(), 'src/auth.test.js': null })), 'error', 'not-tested')
})

// @deck CLI.E23
test('migrate shows the plan first and moves files only with --write', t => {
  const dir = project(t, old())
  commit(dir, 1)
  const before = tree(dir), text = fs.readFileSync(path.join(dir, 'design/auth.design.md'), 'utf8')
  const run = (d, ...a) => node('deck.mjs', ['migrate', d, ...a])
  const dry = run(dir)
  assert.equal(dry.code, 0, dry.out); assert.deepEqual(tree(dir), before)
  assert.match(dry.out, /design\/auth\.design\.md\n  -> deck\/auth\/design\.deck/); assert.match(dry.out, /Nothing was moved/)
  assert.equal(run(dir, '--write').code, 0)
  assert.deepEqual(tree(dir), ['deck/auth/design.deck', 'deck/auth/expect.deck', 'deck/base/data-access/design.deck', 'deck/base/data-access/expect.deck', 'deck/pay/design.deck', 'deck/pay/expect.deck', 'src/auth.js', 'src/auth.test.js'])
  assert.equal(fs.readFileSync(path.join(dir, 'deck/auth/design.deck'), 'utf8'), text)
  assert.equal(fs.existsSync(path.join(dir, 'design')), false)
  // The approved design did not disappear, it moved
  assert.equal(check(dir, '--base', 'main').out, '✓ No problems\n')
  assert.match(run(dir).out, /Nothing to move/)
  // One problem stops everything
  for (const bad of [{ 'deck/auth/design.deck': design() }, { 'lost.expect.md': expects(1).replaceAll('AUTH', 'GONE') }, { 'more/auth.expect.md': expects(1) }]) {
    const d = project(t, { ...old(), ...bad }), was = tree(d), r = run(d, '--write')
    assert.equal(r.code, 1, r.out); assert.deepEqual(tree(d), was)
  }
  assert.equal(node('deck.mjs', ['check', dir, '--write']).code, 2)
})

// @deck CLI.E24
test('mode: adopt does not block code that DECK does not describe yet', t => {
  const dir = project(t, { ...good(), 'deck.yaml': 'mode: adopt\n' })
  commit(dir, 1)
  write(dir, { 'src/new.js': '// @deck LATER.R1\n', 'src/plain.js': 'let a' })
  const r = check(dir, '--base', 'main')
  assert.equal(r.code, 0, r.out); has(r, 'warning', 'no-annotation', 'src/plain.js:1'); has(r, 'warning', 'unknown-id', 'src/new.js:1')
  // A feature that is in deck/ is checked in full
  write(dir, { 'src/auth.test.js': 'let a' })
  has(check(dir), 'error', 'not-tested')
  write(dir, { 'deck.yaml': 'mode: strict\n' })
  has(check(dir, '--base', 'main'), 'error', 'no-annotation', 'src/plain.js:1')
  write(dir, { 'deck.yaml': 'mode: adpt\n' })
  assert.equal(check(dir).code, 2)
  const empty = check(project(t, { 'deck.yaml': 'mode: adopt\n', 'src/a.js': 'let a' }))
  assert.equal(empty.code, 0, empty.out); has(empty, 'warning', 'no-designs')
})

// @deck CLI.E18
test('Windows line endings, spaces and other alphabets change nothing', t => {
  const win = s => s.replace(/\n/g, '\r\n')
  const files = { 'deck.yaml': win('name: x\ntest: node --test --test-reporter=junit --test-reporter-destination=junit.xml "мій код/вхід.test.mjs"\nresults: junit.xml\n'), 'deck/web/auth/design.deck': '\uFEFF' + win(design()), 'deck/web/auth/expect.deck': '\uFEFF' + win(expects(1)), 'мій код/вхід.js': win('// @deck AUTH.R1\nlet a\n'), 'мій код/вхід.test.mjs': win("import test from 'node:test'\n// @deck AUTH.E1\ntest('вхід працює', () => {})\n") }
  const dir = project(t, files)
  for (const inGit of [false, true]) {
    if (inGit) { write(dir, { '.gitignore': 'junit.xml\nr.html\n' }); commit(dir, 1) }
    const r = check(dir, '--run', ...(inGit ? ['--base', 'main'] : []))
    assert.equal(r.code, 0, r.out); assert.match(r.out, /✓ No problems/)
    assert.match(report(dir, '--run'), /Tests pass/)
  }
  assert.equal(node('deck.mjs', ['--version']).out.trim(), VERSION)
  assert.equal(JSON.parse(fs.readFileSync(path.join(here, '../package.json'), 'utf8')).version, VERSION)
})
