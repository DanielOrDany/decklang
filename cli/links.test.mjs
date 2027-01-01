// Tests for the "depends on" link between rules and for deck links
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync, execFileSync } from 'node:child_process'
import { loadProject, check } from './core.mjs'
import { approve } from './human.mjs'
import { linksOf } from './links.mjs'

const here = import.meta.dirname

function project(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-links-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    fs.writeFileSync(path.join(dir, f), text)
  }
  return dir
}
const run = (args, cwd) => {
  const bin = process.env.DECK_BIN
  const r = spawnSync(bin || process.execPath, bin ? args : [path.join(here, 'deck.mjs'), ...args], { encoding: 'utf8', cwd, env: { PATH: process.env.PATH, HOME: os.tmpdir() } })
  return { code: r.status, out: r.stdout + r.stderr }
}
const head = (id, o) => `---\nid: ${id}\nstatus: ${o.status ?? 'draft'}\nowner: Olha\nreviewed_by: ${o.status === 'approved' ? 'Ihor' : ''}\nrisk: normal\n${o.meta ?? ''}---\n# ${id}\n## Rules\n${o.rules}\n`
// A feature with one expectation for every top rule
const feature = (id, rules, o = {}) => {
  const at = `deck/${o.at ?? id.toLowerCase()}`, top = [...rules.matchAll(/^(R\d+)\./gm)].map(m => m[1])
  return { [`${at}/design.deck`]: head(id, { ...o, rules }), [`${at}/expect.deck`]: `---\ndesign: ${id}\n---\n` + top.map((r, i) => `E${i + 1} -> ${r}\nGiven a\nWhen b\nThen c\n`).join('\n') }
}
const issues = (dir, codes = /depend/) => check(loadProject(dir)).issues.filter(i => codes.test(i.code))
const ids = rows => rows.map(r => r.id).sort()
const of = (dir, id) => linksOf(loadProject(dir), id)
const edit = (dir, f, a, b) => { const p = path.join(dir, f), s = fs.readFileSync(p, 'utf8'); assert.ok(s.includes(a), a); fs.writeFileSync(p, s.replace(a, b)) }
const sign = (dir, id) => { const r = approve(loadProject(dir), id, 'Ihor', '2027-01-01'); assert.ok(r.ok, r.reason); fs.writeFileSync(r.file, r.text); return r.text }
const git = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.hooksPath=/dev/null', ...a], { encoding: 'utf8' })

const PAY = feature('PAY', 'R1. The client pays by card.\nR2. Refunds:\n  R2.1. take a day\n  R2.2. are full')
const CHAIN = { ...PAY, ...feature('ORDER', 'R1. An order is paid. (depends on PAY.R1)'), ...feature('MAIL', 'R1. A letter is sent. (depends on ORDER.R1)') }

// @deck LINKS.E1
test('a rule names several dependencies with a comma', t => {
  const dir = project(t, { ...PAY, ...feature('ORDER', 'R1. An order is paid. (depends on PAY.R1, PAY.R2)') })
  const r = run(['links', 'ORDER.R1', dir])
  assert.equal(r.code, 0); assert.match(r.out, /PAY\.R1/); assert.match(r.out, /PAY\.R2/)
  assert.deepEqual(issues(dir), [])
})

// @deck LINKS.E2
test('both languages of the link work in any project', t => {
  const dir = project(t, { 'deck.yaml': 'language: en\n', ...PAY, ...feature('ORDER', 'R1. Оплата. (залежить від PAY.R1)') })
  assert.deepEqual(ids(of(dir, 'ORDER.R1').dependsOn.direct), ['PAY.R1']); assert.deepEqual(issues(dir), [])
  const uk = project(t, { 'deck.yaml': 'language: uk\n', ...CHAIN })
  assert.deepEqual(ids(of(uk, 'ORDER.R1').dependsOn.direct), ['PAY.R1'])
  // In backticks the link is only an example
  assert.deepEqual(issues(project(t, feature('ORDER', 'R1. Write `(depends on NOPE.R1)` like this.'))), [])
})

// @deck LINKS.E3
test('a rule depends on a rule of another module and of a shared set', t => {
  const dir = project(t, { ...feature('AUTH-LOGIN', 'R1. A person signs in.', { at: 'auth/login' }), 'deck/_shared/pii.deck': head('PII', { rules: 'R1. Phones are hidden.' }), ...feature('SHOP-ORDER', 'R1. Only a client orders. (depends on AUTH-LOGIN.R1)\nR2. The phone is hidden. (depends on PII.R1)', { at: 'shop/order' }) })
  assert.equal(run(['check', dir]).code, 0); assert.deepEqual(issues(dir), [])
  assert.deepEqual(ids(of(dir, 'SHOP-ORDER').dependsOn.direct), ['AUTH-LOGIN.R1', 'PII.R1'])
})

// @deck LINKS.E4
test('a dependency on a parent rule covers its children', t => {
  const dir = project(t, { ...PAY, ...feature('ORDER', 'R1. An order is returned. (depends on PAY.R2)') })
  assert.deepEqual(ids(of(dir, 'PAY.R2.1').affects.direct), ['ORDER.R1'])
})

// @deck LINKS.E5
test('a dependency on a missing, a removed or the same rule is an error', t => {
  const dir = project(t, { ...feature('PAY', 'R1. a'), ...feature('ORDER', 'R1. a (depends on PAY.R9)\nR2. b (depends on PAY.R2)\nR3. c (depends on ORDER.R3)') })
  edit(dir, 'deck/pay/design.deck', 'R1. a', 'R1. a\nR2. (removed) b')
  assert.deepEqual(issues(dir, /./).filter(i => i.level === 'error').map(i => [i.code, i.file, i.line]), [10, 11, 12].map(n => ['unknown-dependency', 'deck/order/design.deck', n]))
  // A design that does not exist, and a link that is not a full ID of a rule
  assert.equal(issues(project(t, feature('ORDER', 'R1. a (depends on NOPE.R1)\nR2. b (depends on R1)\nR3. c (depends on ORDER.R1, PAY)'))).length, 3)
})

// @deck LINKS.E6
test('an approved rule that depends on a draft gives a warning', t => {
  const dir = project(t, { ...PAY, ...feature('ORDER', 'R1. a (depends on PAY.R1)', { status: 'approved' }) })
  assert.deepEqual(issues(dir, /depends-on-draft/).map(i => i.level), ['warning']); assert.equal(run(['check', dir]).code, 0)
})

// @deck LINKS.E7
test('rules may depend on each other in a circle', t => {
  const dir = project(t, { ...feature('A', 'R1. a (depends on B.R1)'), ...feature('B', 'R1. b (depends on A.R1)') })
  assert.equal(run(['check', dir]).code, 0)
  const r = of(dir, 'A.R1')
  for (const side of [r.dependsOn, r.affects]) { assert.deepEqual(ids(side.direct), ['B.R1']); assert.deepEqual(side.indirect, []) }
})

// @deck LINKS.E8
test('approval records what the feature depends on', t => {
  const dir = project(t, CHAIN)
  assert.match(sign(dir, 'ORDER'), /^depends: PAY\.R1 [0-9a-f]{12}$/m)
})

// @deck LINKS.E9
test('a changed dependency is a warning that names both rules', t => {
  const dir = project(t, CHAIN)
  sign(dir, 'PAY'); sign(dir, 'ORDER'); assert.deepEqual(issues(dir), [])
  edit(dir, 'deck/pay/design.deck', 'by card', 'by card or cash')
  const [i, ...more] = issues(dir)
  assert.deepEqual(more, []); assert.equal(i.level, 'warning'); assert.match(i.message, /ORDER\.R1.*PAY\.R1/)
  assert.equal(loadProject(dir).designs.find(d => d.id === 'ORDER').status, 'approved')
})

// @deck LINKS.E10
test('a second approval clears the warning', t => {
  const dir = project(t, CHAIN)
  sign(dir, 'PAY'); sign(dir, 'ORDER'); edit(dir, 'deck/pay/design.deck', 'by card', 'by cash')
  assert.equal(issues(dir).length, 1); sign(dir, 'ORDER'); assert.deepEqual(issues(dir), [])
  // A child of the named parent counts too, and a removed link leaves no record behind
  edit(dir, 'deck/order/design.deck', 'PAY.R1)', 'PAY.R2)'); sign(dir, 'ORDER'); edit(dir, 'deck/pay/design.deck', 'take a day', 'take a week')
  assert.deepEqual(issues(dir).map(i => i.code), ['dependency-changed'])
  edit(dir, 'deck/order/design.deck', ' (depends on PAY.R2)', ''); assert.doesNotMatch(sign(dir, 'ORDER'), /PAY/); assert.deepEqual(issues(dir), [])
})

// @deck LINKS.E11
test('a link added to an approved design is shown to a human', t => {
  const dir = project(t, { ...PAY, ...feature('ORDER', 'R1. An order is paid.', { status: 'approved' }) })
  git(dir, 'init', '-q', '-b', 'main'); git(dir, 'add', '.'); git(dir, 'commit', '-qm', 'a')
  edit(dir, 'deck/order/design.deck', 'is paid.', 'is paid. (depends on PAY.R1)')
  const r = JSON.parse(run(['check', dir, '--base', 'main', '--json']).out).issues
  assert.ok(r.some(i => i.code === 'approved-text-changed' && i.file === 'deck/order/design.deck'))
  assert.ok(r.some(i => i.code === 'dependency-not-recorded'))
})

// @deck LINKS.E12
test('deck links shows both directions', t => {
  const r = of(project(t, CHAIN), 'ORDER.R1')
  assert.deepEqual(ids(r.dependsOn.direct), ['PAY.R1']); assert.deepEqual(ids(r.affects.direct), ['MAIL.R1'])
})

// @deck LINKS.E13
test('direct links stand apart from indirect ones', t => {
  const dir = project(t, CHAIN), r = of(dir, 'PAY.R1').affects
  assert.deepEqual(ids(r.direct), ['ORDER.R1']); assert.deepEqual(ids(r.indirect), ['MAIL.R1'])
  assert.match(run(['links', 'PAY.R1', dir]).out, /directly:\s+ORDER\.R1[^]*through other rules:\s+MAIL\.R1/)
})

// @deck LINKS.E14
test('every kind of link is shown with its name', t => {
  const dir = project(t, { ...PAY, 'deck/_shared/pii.deck': head('PII', { rules: 'R1. Phones are hidden.\nR2. Names are hidden.' }), ...feature('ORDER', 'R1. Paid at once (from PAY.R1).\nR2. Exception to PII.R1: the courier sees the phone.\n    Reason: delivery.\n    Approved by: Olha, 20.12.2026', { meta: 'uses: [PII]\n' }) })
  const r = of(dir, 'ORDER').dependsOn.direct
  assert.deepEqual(r.map(x => `${x.kind} ${x.id}`).sort(), ['exception PII.R1', 'from PAY.R1', 'inherited PII.R1', 'inherited PII.R2'])
  assert.match(run(['links', 'ORDER', dir]).out, /\(from, ORDER\.R1\)[^]*\(exception to, ORDER\.R2\)[^]*\(inherited\)|\(inherited\)[^]*\(from/)
  assert.deepEqual(ids(of(dir, 'PII.R2').affects.direct), ['ORDER'])
})

// @deck LINKS.E15
test('a row names the file, the line, the status, the code and the tests', t => {
  const dir = project(t, { ...CHAIN, ...feature('ORDER', 'R1. An order is paid. (depends on PAY.R1)', { status: 'approved' }), 'src/order.js': '// @deck ORDER.R1\n', 'test/order.test.js': '// @deck ORDER.E1\n' })
  const [r] = of(dir, 'PAY.R1').affects.direct
  assert.deepEqual([r.file, r.line, r.status], ['deck/order/design.deck', 10, 'approved'])
  assert.deepEqual(r.code, [{ file: 'src/order.js', line: 1 }]); assert.deepEqual(r.tests, [{ file: 'test/order.test.js', line: 1 }])
  assert.match(run(['links', 'PAY.R1', dir]).out, /deck\/order\/design\.deck:10 · approved\s+code: src\/order\.js:1\s+tests: test\/order\.test\.js:1/)
})

// @deck LINKS.E16
test('deck links --json prints all links of the project as one object', t => {
  const dir = project(t, CHAIN), all = JSON.parse(run(['links', dir, '--json']).out)
  assert.deepEqual(all.links, [{ from: 'MAIL.R1', to: 'ORDER.R1', kind: 'depends' }, { from: 'ORDER.R1', to: 'PAY.R1', kind: 'depends' }])
  assert.ok(all.rules.some(r => r.id === 'PAY.R2.1'))
  assert.equal(JSON.parse(run(['links', '--json'], dir).out).links.length, 2)
  assert.deepEqual(ids(JSON.parse(run(['links', 'ORDER.R1', '--json'], dir).out).affects.direct), ['MAIL.R1'])
  assert.equal(run(['links', 'NOPE.R1', dir]).code, 2)
})

// @deck LINKS.E17
test('deck links changes no file', t => {
  const dir = project(t, CHAIN)
  git(dir, 'init', '-q'); git(dir, 'add', '.'); git(dir, 'commit', '-qm', 'a')
  for (const a of [['links'], ['links', '--json'], ['links', 'PAY.R1']]) assert.equal(run(a, dir).code, 0)
  assert.equal(git(dir, 'status', '--porcelain'), '')
})

// @deck LINKS.E18
test('a project without dependencies is checked as before', t => {
  const shop = path.join(here, '..', 'examples', 'barbershop'), dir = project(t, {})
  fs.cpSync(shop, dir, { recursive: true })
  assert.deepEqual(issues(dir), [])
  assert.match(run(['check', dir]).out, /0 errors|No problems/)
  // Ordinary words in brackets are not a link
  assert.deepEqual(issues(project(t, feature('ORDER', 'R1. Old sessions end (depends on the stored password, and the address).'))), [])
  const plain = project(t, PAY); assert.doesNotMatch(sign(plain, 'PAY'), /^depends:/m)
})
