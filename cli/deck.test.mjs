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
const design = (o = {}) => ['---', 'id: AUTH', `status: ${o.status ?? 'approved'}`, `owner: ${o.owner ?? '"@oleh"'}`, `reviewed_by: ${o.reviewer ?? '"@maria"'}`, '---', '# Login', '## Rules', ...(o.rules ?? ['- **R1.** Only the correct password works.'])].join('\n') + '\n'
const expectation = n => `## E${n} -> AUTH.R${n}\n- **Given** a\n- **When** b\n- **Then** c\n`
const expects = (...n) => '---\ndesign: AUTH\n---\n' + n.map(expectation).join('\n')
const good = () => ({ 'design/auth.design.md': design(), 'expect/auth.expect.md': expects(1), 'src/auth.js': '// @deck AUTH.R1\nlet a\n', 'src/auth.test.js': '// @deck AUTH.E1\nlet a\n' })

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
test('an approved design needs an owner and a different reviewer', t => {
  for (const [o, code] of [[{ owner: '' }, 'no-owner'], [{ reviewer: '' }, 'no-reviewer'], [{ reviewer: '"@Oleh"' }, 'self-review'], [{ status: 'done' }, 'bad-status']]) {
    const r = check(project(t, { ...good(), 'design/auth.design.md': design(o) }))
    assert.equal(r.code, 1, r.out); has(r, 'error', code, 'design/auth.design.md:1')
  }
})

// @deck CLI.E3
test('code for a draft is an error with its file and line', t => {
  for (const status of ['draft', 'review']) {
    const r = check(project(t, { ...good(), 'design/auth.design.md': design({ status }) }))
    assert.equal(r.code, 1); has(r, 'error', 'not-approved', 'src/auth.js:1')
  }
})

// @deck CLI.E4
test('wrong annotations are errors', t => {
  const files = good()
  files['design/auth.design.md'] = design({ rules: ['- **R1.** Works.', '- **R2.** (removed) Old rule.'] })
  files['src/a.js'] = ['// @deck AUTH.R9', '// @deck AUTH.R2', '// @deck auth', '// @deck PAY.R1'].join('\n')
  const r = check(project(t, files))
  has(r, 'error', 'unknown-id', 'src/a.js:1'); has(r, 'error', 'removed-id', 'src/a.js:2'); has(r, 'error', 'bad-annotation', 'src/a.js:3'); has(r, 'error', 'unknown-id', 'src/a.js:4')
})

// @deck CLI.E5
test('code without a test is an error, a rule without code is a warning', t => {
  const files = good()
  files['design/auth.design.md'] = design({ rules: ['- **R1.** One.', '- **R2.** Two.'] })
  files['expect/auth.expect.md'] = expects(1, 2)
  assert.equal(check(project(t, files)).code, 0)
  has(check(project(t, files)), 'warning', 'not-implemented', 'design/auth.design.md:10')
  files['src/auth.test.js'] = 'let a'
  const r = check(project(t, files))
  assert.equal(r.code, 1); has(r, 'error', 'not-tested', 'expect/auth.expect.md:4')
  files['expect/auth.expect.md'] = expects(1)
  has(check(project(t, files)), 'error', 'rule-without-expectation', 'design/auth.design.md:10')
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
  write(dir, { ...good(), 'design/auth.design.md': design({ rules: ['- **R1.** One.', '- **R2.** Two.'] }), 'expect/auth.expect.md': expects(1, 2) })
  commit(root, 1)
  write(dir, { 'design/auth.design.md': design({ rules: ['- **R1.** Changed.'] }), 'expect/auth.expect.md': expects(1) })
  const r = check(dir, '--base', 'main')
  assert.equal(r.code, 1); has(r, 'error', 'item-disappeared', 'design/auth.design.md'); has(r, 'notice', 'approved-text-changed', 'design/auth.design.md:9')
  write(dir, { 'design/auth.design.md': null })
  write(dir, { 'design/x.design.md': design().replace('AUTH', 'X') })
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
  write(dir, { 'design/auth.design.md': design({ status: 'x%0A::set-env name=A::b' }) })
  assert.doesNotMatch(run({ INPUT_BASE: 'main' }).out, /^::set-env/m)
})

// @deck CLI.E10
test('the report shows everything and is one safe file', t => {
  const html = report(project(t, { ...good(), 'design/auth.design.md': design({ rules: ['- **R1.** <script>alert(1)</script> & <img src=x>'] }) }))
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
  write(dir, { 'design/auth.design.md': design({ rules: ['- **R1.** A new text.'] }) })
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
  files['design/auth.design.md'] = design({ rules: [1, 2, 3, 4].map(n => `- **R${n}.** Rule.`) })
  files['expect/auth.expect.md'] = expects(1, 2, 3, 4)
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
  files['expect/auth.expect.md'] = expects(1, 2).replace('AUTH.R2', 'AUTH.R1')
  assert.match(check(project(t, files)).out, /AUTH\.E2 has no test.*\n  Fix: add a test: \/\/ @deck AUTH\.E2\n/)
})

// @deck CLI.E17
test('designs can live in any folder', t => {
  const g = good(), files = { 'apps/web/src/auth/auth.design.md': g['design/auth.design.md'], 'apps/web/src/auth/auth.expect.md': g['expect/auth.expect.md'], 'apps/web/src/auth/auth.js': g['src/auth.js'], 'apps/web/src/auth/tests/a.js': g['src/auth.test.js'], 'docs/design/pay.design.md': design({ status: 'draft' }).replace('AUTH', 'PAY'), 'node_modules/x/y.design.md': 'bad' }
  const dir = project(t, files)
  assert.equal(loadProject(dir).designs.length, 2)
  const r = check(dir)
  assert.equal(r.code, 0, r.out)
  write(dir, { 'apps/api/auth.design.md': design() })
  has(check(dir), 'error', 'duplicate-id')
})

// @deck CLI.E18
test('Windows line endings, spaces and other alphabets change nothing', t => {
  const win = s => s.replace(/\n/g, '\r\n')
  const files = { 'deck.yaml': win('name: x\ntest: node --test --test-reporter=junit --test-reporter-destination=junit.xml "мій код/вхід.test.mjs"\nresults: junit.xml\n'), 'мій код/auth.design.md': '\uFEFF' + win(design()), 'мій код/auth.expect.md': '\uFEFF' + win(expects(1)), 'мій код/вхід.js': win('// @deck AUTH.R1\nlet a\n'), 'мій код/вхід.test.mjs': win("import test from 'node:test'\n// @deck AUTH.E1\ntest('вхід працює', () => {})\n") }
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
