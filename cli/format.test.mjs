// Tests for the 0.1.0 format: nested rules, two languages, decisions, questions, inheritance, exceptions and the commands for people
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { loadProject, check as find } from './core.mjs'
import { show, status, approve, create, checklist, record } from './human.mjs'
import { RECIPES } from './recipes.mjs'

const here = import.meta.dirname
const shop = path.join(here, '..', 'examples', 'barbershop')

function project(t, files, from) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-format-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  if (from) fs.cpSync(from, dir, { recursive: true })
  for (const [f, text] of Object.entries(files)) {
    if (text === null) { fs.rmSync(path.join(dir, f), { force: true }); continue }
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
const issues = dir => find(loadProject(dir)).issues
const has = (dir, level, code, place = '') => {
  const all = issues(dir)
  assert.ok(all.some(i => i.level === level && i.code === code && `${i.file}:${i.line}`.startsWith(place)), `${level} ${code} ${place}\n${all.map(i => `${i.level} ${i.code} ${i.file}:${i.line} ${i.message}`).join('\n')}`)
}
const hasNot = (dir, code) => assert.ok(!issues(dir).some(i => i.code === code), code)
const read = (dir, f) => fs.readFileSync(path.join(dir, f), 'utf8')
const edit = (dir, f, a, b) => { const s = read(dir, f); assert.ok(s.includes(a), a); fs.writeFileSync(path.join(dir, f), s.replace(a, b)) }

const feature = (o = {}) => `---\nid: ${o.id ?? 'SHOP'}\nstatus: ${o.status ?? 'draft'}\nowner: ${o.owner ?? 'Olha'}\nreviewed_by: ${o.reviewer ?? ''}\nrisk: ${o.risk ?? 'normal'}\n${o.meta ?? ''}---\n# Shop\n## Rules\n${o.rules ?? 'R1. Prices are shown.'}\n`
const expect = (o = {}) => `---\ndesign: ${o.id ?? 'SHOP'}\n---\n${o.items ?? 'E1 -> R1\nGiven a\nWhen b\nThen c\n'}`
const pair = o => ({ 'deck/shop/design.deck': feature(o), 'deck/shop/expect.deck': expect(o) })

// @deck CLI.E25
test('rules have two levels at most, and a parent is covered by its children', t => {
  const rules = 'R1. Prices:\n  R1.1. are in UAH\n  R1.2. include VAT\nR2. x\n  R2.1.1. too deep\nR3. y\n  R5.1. lost\n'
  const items = 'E1 -> R1.1\nGiven a When b Then c\n\nE2 -> R2\nGiven a When b Then c\n\nE3 -> R3\nGiven a When b Then c\n'
  const dir = project(t, pair({ rules, items }))
  has(dir, 'error', 'rule-too-deep', 'deck/shop/design.deck:14')
  has(dir, 'error', 'orphan-rule', 'deck/shop/design.deck:16')
  // R1.2 has no expectation, so R1 is not covered
  has(dir, 'warning', 'rule-without-expectation', 'deck/shop/design.deck:10')
  assert.match(issues(dir).find(i => i.code === 'rule-without-expectation').message, /R1\.2/)
  // A removed child does not count, and an annotation may name a child
  const ok = project(t, { ...pair({ rules: 'R1. Prices:\n  R1.1. are in UAH\n  R1.2. (removed) include VAT\n', items: 'E1 -> R1.1\nGiven a When b Then c\n' }), 'src/a.js': '// @deck SHOP.R1.1\n' })
  hasNot(ok, 'rule-without-expectation'); hasNot(ok, 'unknown-id')
  // An expectation of the parent covers all children
  hasNot(project(t, pair({ rules: 'R1. a\n  R1.1. b\n  R1.2. c\n', items: 'E1 -> R1\nGiven a When b Then c\n' })), 'rule-without-expectation')
})

// @deck CLI.E26
test('expectations use the words of the language in deck.yaml', t => {
  const uk = 'E1 → R1\nКоли: товар у кошику\nДія: —\nРезультат: видно ціну\n'
  assert.equal(run(['check', project(t, { ...pair({ items: uk }), 'deck.yaml': 'language: uk\n' })]).code, 0)
  has(project(t, pair({ items: uk })), 'warning', 'mixed-language')
  has(project(t, { ...pair(), 'deck.yaml': 'language: uk\n' }), 'warning', 'mixed-language')
  has(project(t, { ...pair({ items: 'E1 → R1\nКоли: a\nРезультат: c\n' }), 'deck.yaml': 'language: uk\n' }), 'warning', 'incomplete-expectation')
  assert.equal(run(['check', project(t, { ...pair(), 'deck.yaml': 'language: pl\n' })]).code, 2)
})

// @deck CLI.E27
test('a decision is signed with a name and a date, an approved design has no open questions', t => {
  has(project(t, pair({ rules: 'R1. a\n\n## Decisions\nD1. SMS, because people read it.\nD2. Fine. — Olha, 20.12.2026\nD3. (removed)\n' })), 'error', 'no-signature', 'deck/shop/design.deck:13')
  hasNot(project(t, pair({ rules: 'R1. a\nD1. SMS. — Olha, 20.12.2026\n' })), 'no-signature')
  has(project(t, pair({ rules: 'R1. a\nD1. SMS. — Olha, 31.13.2026\n' })), 'error', 'no-signature')
  const q = o => project(t, pair({ status: 'approved', reviewer: 'Ihor', rules: `R1. a\n\n## Questions\nQ1. ${o}\n` }))
  has(q('Remind a day before?'), 'error', 'open-question')
  hasNot(q('Remind a day before? Answer: no.'), 'open-question')
})

// @deck CLI.E28, CLI.E36
test('risk is normal or high, a risky draft is pointed out, and an engineer reviews high risk', t => {
  has(project(t, pair({ risk: 'big' })), 'error', 'bad-risk')
  const risky = project(t, { 'deck/pay/design.deck': feature({ id: 'PAY', risk: '' }).replace('risk: \n', '').replace('Prices are shown', 'The card number is never stored'), 'deck/pay/expect.deck': expect({ id: 'PAY' }) })
  has(risky, 'warning', 'maybe-high-risk', 'deck/pay/design.deck')
  const high = (reviewer, engineers) => project(t, { ...pair({ status: 'approved', reviewer, risk: 'high' }), 'deck.yaml': `engineers: [${engineers}]\n` })
  has(high('Ihor', 'Andrii'), 'error', 'reviewer-not-engineer')
  hasNot(high('@andrii', 'Andrii'), 'reviewer-not-engineer')
})

const inherit = (o = {}) => ({
  'deck/project.deck': feature({ id: 'PROJECT', status: 'approved', owner: 'Danylo', reviewer: 'Andrii', rules: 'R1. Ukrainian only.' }),
  'deck/_shared/pii.deck': feature({ id: 'PII', status: 'approved', owner: 'Danylo', reviewer: 'Andrii', meta: o.piiMeta, rules: 'R1. The phone is seen by the client only.\nR2. (removed) old' }),
  'deck/booking/module.deck': feature({ id: 'BOOKING', status: 'approved', owner: 'Olha', reviewer: 'Danylo', rules: 'R1. From 2 hours to 30 days.' }),
  'deck/booking/create/design.deck': feature({ id: 'BOOKING-CREATE', meta: o.meta ?? 'parent: BOOKING\nuses: [PII]\n', status: o.status, reviewer: o.reviewer, rules: o.rules ?? 'R1. Only free time (from BOOKING.R1).' }),
  'deck/booking/create/expect.deck': expect({ id: 'BOOKING-CREATE', items: o.items }),
})

// @deck CLI.E29, CLI.E33
test('a feature inherits from the project, its module, its parent and the shared rules it uses', t => {
  const dir = project(t, inherit())
  assert.equal(run(['check', dir]).code, 0, run(['check', dir]).out)
  const out = show(loadProject(dir), 'BOOKING-CREATE')
  assert.match(out, /from PROJECT: +R1 Ukrainian only\n {2}from BOOKING: +R1 From 2 hours to…\n {2}from PII: +R1 The phone is seen…\n {2}own: +R1 Only free time/)
  assert.match(out, /expectations: +1 of 1 rules covered ✅/)
  has(project(t, inherit({ meta: 'parent: NOPE\n' })), 'error', 'unknown-parent')
  has(project(t, inherit({ meta: 'uses: [BOOKING]\n' })), 'error', 'unknown-uses')
  has(project(t, inherit({ piiMeta: 'uses: [PII]\n' })), 'error', 'inheritance-cycle', 'deck/_shared/pii.deck')
  const deep = { ...inherit(), 'deck/booking/sub/design.deck': feature({ id: 'BOOKING-SUB', meta: 'parent: BOOKING-CREATE\n' }), 'deck/booking/sub/expect.deck': expect({ id: 'BOOKING-SUB' }), 'deck/booking/subsub/design.deck': feature({ id: 'BOOKING-SUBSUB', meta: 'parent: BOOKING-SUB\n' }), 'deck/booking/subsub/expect.deck': expect({ id: 'BOOKING-SUBSUB' }) }
  has(project(t, deep), 'error', 'too-deep', 'deck/booking/subsub/design.deck')
})

// @deck CLI.E30
test('an exception names its reason, is signed by the owner of the parent rule and has its own expectation', t => {
  const ex = (sig, reason = '    Reason: refunds.\n') => inherit({ rules: `R1. a\nR2. Exception to PII.R1: the accountant sees the phone.\n${reason}    Approved by: owner of PII — ${sig}\n`, items: 'E1 -> R1\nGiven a When b Then c\n\nE2 -> R2\nGiven a When b Then c\n' })
  const good = project(t, ex('Danylo, 20.12.2026'))
  for (const c of ['exception-no-reason', 'exception-not-signed', 'exception-not-inherited', 'exception-without-expectation']) hasNot(good, c)
  has(project(t, ex('Olha, 20.12.2026')), 'error', 'exception-not-signed')
  has(project(t, ex('Danylo')), 'error', 'exception-not-signed')
  has(project(t, ex('Danylo, 20.12.2026', '')), 'error', 'exception-no-reason')
  const files = ex('Danylo, 20.12.2026')
  files['deck/booking/create/expect.deck'] = expect({ id: 'BOOKING-CREATE' })
  has(project(t, files), 'error', 'exception-without-expectation')
  files['deck/booking/create/design.deck'] = files['deck/booking/create/design.deck'].replace('uses: [PII]\n', '')
  has(project(t, files), 'error', 'exception-not-inherited')
})

// @deck CLI.E31
test('a rule can refer to another rule only if it exists', t => {
  hasNot(project(t, inherit()), 'unknown-reference')
  has(project(t, inherit({ rules: 'R1. a (from BOOKING.R9).' })), 'error', 'unknown-reference')
  has(project(t, inherit({ rules: 'R1. follows PII.R2.' })), 'error', 'unknown-reference')
})

// @deck CLI.E32, CLI.E35
test('deck approve refuses open questions, a non-engineer for high risk and a missing terminal', t => {
  const dir = project(t, inherit())
  const p = () => loadProject(dir)
  assert.throws(() => approve(p(), 'NOPE', 'Ihor'), /There is no design NOPE/)
  edit(dir, 'deck/booking/create/design.deck', 'R1. Only', 'Q1. Remind?\nR1. Only')
  assert.match(approve(p(), 'BOOKING-CREATE', 'Ihor').reason, /Q1/)
  edit(dir, 'deck/booking/create/design.deck', 'Q1. Remind?', 'Q1. Remind? Answer: no.')
  edit(dir, 'deck/booking/create/design.deck', 'risk: normal', 'risk: high')
  fs.writeFileSync(path.join(dir, 'deck.yaml'), 'engineers: [Andrii]\n')
  assert.match(approve(p(), 'BOOKING-CREATE', 'Ihor').reason, /engineers/)
  fs.writeFileSync(path.join(dir, 'deck.yaml'), 'engineers: [Ihor]\n')
  const r = approve(p(), 'BOOKING-CREATE', 'Ihor', '2026-12-20')
  assert.ok(r.ok, r.reason)
  fs.writeFileSync(r.file, r.text)
  assert.match(read(dir, 'deck/booking/create/design.deck'), /status: approved\n[\s\S]*reviewed_by: Ihor\n[\s\S]*approved: 2026-12-20\ninherits: [0-9a-f]{16}\n---/)
  hasNot(dir, 'inherited-changed')
  // The shared rules change after the approval
  edit(dir, 'deck/_shared/pii.deck', 'client only', 'client and the master')
  has(dir, 'error', 'inherited-changed', 'deck/booking/create/design.deck')
  // Without a terminal nobody is asked, nothing changes
  const before = read(dir, 'deck/booking/create/design.deck')
  const cli = run(['approve', 'BOOKING-CREATE', dir, '--as', 'Ihor'])
  assert.equal(cli.code, 2, cli.out); assert.match(cli.out, /never approves/)
  assert.equal(read(dir, 'deck/booking/create/design.deck'), before)
})

// @deck CLI.E34
test('deck status shows one light per feature', t => {
  const dir = project(t, { ...pair({ status: 'approved', reviewer: 'Ihor' }), 'deck/draft/design.deck': feature({ id: 'DRAFT', risk: 'high' }), 'deck/draft/expect.deck': expect({ id: 'DRAFT' }), 'deck/broken/design.deck': feature({ id: 'BROKEN' }), 'deck.yaml': 'engineers: [Andrii]\n', 'src/a.js': '// @deck BROKEN.R1\n' })
  const lines = status(loadProject(dir)).split('\n')
  assert.match(lines[0], /^🔴 BROKEN +draft · \d+ errors? in deck check/)
  assert.match(lines[1], /^⚪ DRAFT +draft · ⚠️ risk high/)
  assert.match(lines[2], /^🟡 SHOP +approved · in progress/)
  record(loadProject(dir), 'SHOP', 'Ihor', [{ id: 'E1', works: true }])
  assert.match(status(loadProject(dir)), /🟢 SHOP +approved\n?/)
})

// @deck CLI.E37
test('deck new creates a feature, and every recipe passes deck check in both languages', t => {
  for (const lang of ['en', 'uk']) {
    const dir = project(t, { 'deck.yaml': `language: ${lang}\n` })
    assert.equal(run(['new', 'booking/create', dir]).code, 0)
    for (const r of RECIPES) assert.equal(run(['new', `${r}/main`, dir, '--recipe', r]).code, 0, r)
    const c = run(['check', dir])
    assert.equal(c.code, 0, c.out); assert.doesNotMatch(c.out, /incomplete|mixed|maybe-high/)
    assert.match(read(dir, 'deck/payment/main/design.deck'), /id: PAYMENT-MAIN\n[\s\S]*risk: high/)
  }
  const dir = project(t, {})
  assert.equal(run(['new', 'Bad_Name', dir]).code, 2)
  assert.equal(run(['new', 'a/b/c', dir]).code, 2)
  assert.equal(run(['new', 'shop', dir, '--recipe', 'nope']).code, 2)
  assert.equal(run(['new', 'shop', dir]).code, 0)
  assert.equal(run(['new', 'shop', dir]).code, 2)
})

// @deck CLI.E38
test('deck checklist turns expectations into steps and writes what a person found', t => {
  const dir = project(t, {}, shop)
  const out = checklist(loadProject(dir), 'BOOKING-CREATE')
  assert.match(out, /^✅ Перевірка E1 → R1\.1\nСпершу: о 14:00 у майстра Максима вже є запис\nЗроби: клієнт відкриває розклад Максима\nМає бути: часу 14:00 немає у списку/)
  assert.match(out, /Зроби: нічого/)
  const cli = run(['checklist', 'BOOKING-CREATE', dir, '--as', 'Ігор', '--result', 'E1=works', '--result', 'E2=fails: немає підказки'])
  assert.equal(cli.code, 0, cli.out)
  assert.match(read(dir, 'deck/booking/create/checks.deck'), /^---\ndesign: BOOKING-CREATE\n---\n[\s\S]*· Ігор · E1 · працює\n.*· Ігор · E2 · не працює: немає підказки\n$/)
  has(dir, 'warning', 'check-failed', 'deck/booking/create/checks.deck')
  assert.equal(run(['checklist', 'BOOKING-CREATE', dir, '--as', 'Ігор', '--result', 'E2=works']).code, 0)
  hasNot(dir, 'check-failed')
  assert.equal(run(['checklist', 'BOOKING-CREATE', dir, '--as', 'Ігор', '--result', 'E9=works']).code, 2)
})

// @deck CLI.E39
test('project.deck, module.deck, _shared and checks.deck have their own places', t => {
  const base = inherit()
  assert.equal(run(['check', project(t, base)]).code, 0)
  has(project(t, { ...base, 'deck/booking/project.deck': feature({ id: 'X' }) }), 'error', 'unexpected-file')
  has(project(t, { ...base, 'deck/booking/design.deck': feature({ id: 'BOOK' }), 'deck/booking/expect.deck': expect({ id: 'BOOK' }) }), 'error', 'bad-folder', 'deck/booking/module.deck')
  has(project(t, { ...base, 'deck/_shared/Bad_Name.deck': feature({ id: 'BAD' }) }), 'error', 'bad-folder')
  has(project(t, { ...base, 'deck/lost/checks.deck': '---\ndesign: X\n---\n' }), 'error', 'no-design-file')
})

// @deck CLI.E40
test('the barbershop example passes deck check and shows the summary from the plan', () => {
  const r = run(['check', shop])
  assert.equal(r.code, 0, r.out)
  const out = show(loadProject(shop), 'BOOKING-CREATE')
  assert.match(out, /^BOOKING-CREATE — Створення запису +⚪ чернетка · ризик: звичайний\n {2}власник: Оля · рецензент: Данило\n\n {2}з PROJECT: .*\n {2}з BOOKING: .*\n {2}з PII: .*\n {2}власні: .*R1 .*\(2\).*R2 .*\(1\).*R3 .*R4 .*\(1\)\n\n {2}очікування: +4 з 4 правил покрито ✅\n {2}питання: +1 без відповіді ❓$/)
})

// @deck CLI.E41
test('deck check, show and status print one JSON object with --json', () => {
  const c = run(['check', '--json'], shop), s = run(['show', 'BOOKING-CREATE', '--json'], shop), st = run(['status', '--json'], shop)
  assert.equal(c.code, 0, c.out)
  const cj = JSON.parse(c.out), sj = JSON.parse(s.out), stj = JSON.parse(st.out)
  assert.equal(cj.ok, true); assert.deepEqual(cj.issues, [])
  assert.deepEqual(sj.feature.coverage, { covered: 4, total: 4 })
  assert.equal(sj.feature.questions.filter(q => !q.answered).length, 1)
  assert.ok(stj.features.some(f => f.id === 'BOOKING-CREATE' && f.light === 'white'))
  assert.match(run(['report', '--json'], shop).out, /--json works with check, show, status and links/)
})

// @deck CLI.E42
test('a proposal of an AI agent blocks approval until a human removes the mark', t => {
  const items = 'E1 -> R1\nGiven a When b Then c\n\nE2 -> R5\nGiven a When b Then c\n'
  const rules = 'R1. Prices are shown.\nR5. Prices are rounded. (agent)\n'
  const dir = project(t, pair({ status: 'approved', reviewer: 'Ihor', rules, items }))
  has(dir, 'error', 'agent-proposal', 'deck/shop/design.deck:11')
  const draft = project(t, pair({ rules, items }))
  hasNot(draft, 'agent-proposal')
  const r = approve(loadProject(draft), 'SHOP', 'Ihor')
  assert.equal(r.ok, false); assert.match(r.reason, /R5/)
  // A mark inside backticks only mentions it, and the Ukrainian mark counts too
  hasNot(project(t, pair({ status: 'approved', reviewer: 'Ihor', rules: 'R1. Write `(agent)` after a proposal.' })), 'agent-proposal')
  has(project(t, pair({ status: 'approved', reviewer: 'Ihor', rules: 'R1. Ціни. (агент)' })), 'error', 'agent-proposal')
  // A mark in the middle of a sentence only mentions it; an expectation is marked on its first line
  hasNot(project(t, pair({ status: 'approved', reviewer: 'Ihor', items: 'E1 -> R1\nGiven a\nWhen b\nThen the design gets "R5. x (agent)" in Rules\n' })), 'agent-proposal')
  has(project(t, pair({ status: 'approved', reviewer: 'Ihor', items: 'E1 -> R1 (agent)\nGiven a\nWhen b\nThen c\n' })), 'error', 'agent-proposal')
  // A question the human answered keeps the mark until the human removes it
  has(project(t, pair({ status: 'approved', reviewer: 'Ihor', rules: 'R1. a\n\n## Questions\nQ1. Round? (agent)\n    Answer: yes\n' })), 'error', 'agent-proposal')
  edit(draft, 'deck/shop/design.deck', ' (agent)', '')
  assert.equal(approve(loadProject(draft), 'SHOP', 'Ihor').ok, true)
})

// @deck CLI.E43
test('anybody may approve, the author too; a list of engineers limits only risk: high', t => {
  const alone = project(t, pair({ status: 'approved', owner: 'Olha', reviewer: 'Olha' }))
  assert.ok(!issues(alone).some(i => /Olha|approved alone|same owner/.test(i.message)))
  assert.match(show(loadProject(alone), 'SHOP'), /reviewer: Olha \(approved alone\)/)
  const by = (name, o, yaml = '') => approve(loadProject(project(t, { ...pair({ owner: 'Olha', ...o }), 'deck.yaml': yaml })), 'SHOP', name).ok
  assert.equal(by('Olha', {}), true)
  assert.equal(by('Ihor', {}), true)
  assert.equal(by('Olha', { risk: 'high' }), true)
  assert.equal(by('Olha', { risk: 'high' }, 'engineers: [Ihor]\n'), false)
  assert.equal(by('Olha', { risk: 'high' }, 'engineers: [Olha]\n'), true)
  assert.equal(by('Olha', {}, 'engineers: [Ihor]\n'), true)
  // A setting of an earlier draft of 0.1.1 does no harm
  assert.equal(by('Olha', {}, 'solo: true\n'), true)
})
