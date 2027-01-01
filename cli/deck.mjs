#!/usr/bin/env node
// @deck CLI.R1, CLI.R8, CLI.R10, CLI.R18, CLI.R23, CLI.R33, CLI.R34, CLI.R35, CLI.R37, CLI.R38, CLI.R41
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import readline from 'node:readline/promises'
import { loadProject, readProject, check, group, DeckError, VERSION, FIX } from './core.mjs'
import { show, showData, status, statusData, approve, create, checklist, record } from './human.mjs'
import { linksOf, linksData, showLinks } from './links.mjs'
import { buildReport } from './report.mjs'
import { collect } from './evidence.mjs'
import { planMigration, migrate } from './migrate.mjs'

const HELP = `deck check [folder]               find problems
deck status [folder]              how far each feature is
deck show <ID> [folder]           every rule that applies to a feature
deck links [ID] [folder]          what a rule depends on and what depends on it
deck new <module/feature>         a new feature from a template
deck checklist <ID> [folder]      the expectations as steps for a person
deck approve <ID> --as <name>     approve a design (a human, never an AI agent)
deck report [folder]              write one HTML page for people
deck migrate [folder]             show how to move old files into deck/

  --base <branch>   be stricter with what changed, such as --base origin/main
  --github          ask GitHub who approved the design
  --run             run the tests
  --review          ask Claude whether the code follows the rules
  --strict          treat warnings as errors
  --json            with check, show, status and links: print one JSON object
  --out <file>      name of the report
  --write           with migrate: move the files
  --as <name>       who approves, or who checked
  --recipe <name>   with new: login, signup, form, booking, payment, admin
  --result E1=works with checklist and --as: write a result (E2="fails: why")

Exit code: 0 good, 1 problems, 2 could not check`

// File names and texts come from the project: keep them on one line and free of terminal codes
const clean = s => String(s).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
const MARK = { error: '✗', warning: '!', notice: '?' }
const SHOWN = 5

// @deck CLI.R16
function print(r) {
  const color = process.stdout.isTTY && !process.env.NO_COLOR
  const paint = (c, s) => color ? `\u001b[${c}m${s}\u001b[0m` : s
  for (const g of group(r.issues)) {
    console.log(paint({ error: '1;31', warning: '33', notice: '36' }[g.level], `${MARK[g.level]} ${clean(g.message)}`))
    if (g.detail) console.log(`  ${clean(g.detail)}`)
    console.log(`  Fix: ${g.fix}`)
    for (const p of g.places.slice(0, SHOWN)) console.log(`  ${clean(p.file)}:${p.line}`)
    if (g.places.length > SHOWN) console.log(`  and ${g.places.length - SHOWN} more`)
    console.log('')
  }
  const n = { error: 0, warning: 0, notice: 0 }
  for (const g of group(r.issues)) n[g.level]++
  const parts = [plural(n.error, 'error'), n.warning && plural(n.warning, 'warning'), n.notice && `${n.notice} to confirm`].filter(Boolean).join(', ')
  console.log(r.errors ? paint('1;31', `✗ ${parts}`) : paint('1;32', `✓ ${r.issues.length ? parts : 'No problems'}`))
}

function runMigration(dir, write) {
  const plan = planMigration(dir)
  if (!plan.moves.length && !plan.problems.length) { console.log('✓ Nothing to move'); return 0 }
  for (const m of plan.moves) console.log(`${clean(m.from)}\n  -> ${clean(m.to)}`)
  for (const p of plan.problems) console.log(`✗ ${clean(p.file)} ${clean(p.message)}`)
  console.log('')
  if (plan.problems.length) { console.log('✗ Nothing was moved. Correct these files first'); return 1 }
  if (!write) { console.log('Nothing was moved yet. To move the files, run: deck migrate --write'); return 0 }
  migrate(plan)
  console.log(`✓ Moved ${plural(plan.moves.length, 'file')}. You can rename the folders now, before you commit`)
  return 0
}

async function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  try { return (await rl.question(q)).trim() } finally { rl.close() }
}
const tty = () => process.stdin.isTTY && process.stdout.isTTY

async function main(argv) {
  if (parseInt(process.versions.node) < 20) throw new DeckError(`Node.js ${process.versions.node} is too old. Version 20 or newer is needed`)
  let args
  const flag = { type: 'boolean' }, text = { type: 'string' }
  try {
    args = parseArgs({ args: argv, allowPositionals: true, options: { base: text, out: text, as: text, recipe: text, result: { type: 'string', multiple: true }, strict: flag, json: flag, github: flag, run: flag, review: flag, write: flag, help: { ...flag, short: 'h' }, version: { ...flag, short: 'v' } } })
  } catch (e) { throw new DeckError(e.message) }
  const { values: o, positionals: [command, ...rest] } = args
  if (o.version) { console.log(VERSION); return 0 }
  if (o.help) { console.log(HELP); return 0 }
  const WITH_ID = ['show', 'approve', 'new', 'checklist']
  // The ID of deck links is optional: a word in capital letters is an ID, anything else is a folder
  if (command === 'links' && !/^[A-Z][A-Z0-9_-]*(\.R\d+(\.\d+)?)?$/.test(rest[0] || '')) rest.unshift('')
  const TWO = [...WITH_ID, 'links']
  if (![...TWO, 'check', 'report', 'migrate', 'status'].includes(command) || rest.length > (TWO.includes(command) ? 2 : 1)) throw new DeckError(`Unknown command\n\n${HELP}`)
  const [id, dir = '.'] = TWO.includes(command) ? rest : [null, ...rest]
  if (WITH_ID.includes(command) && !id) throw new DeckError(`deck ${command} needs ${command === 'new' ? 'a name, such as booking/create' : 'an id, such as BOOKING-CREATE'}`)
  // @deck CLI.R41
  if (o.json && !['check', 'show', 'status', 'links'].includes(command)) throw new DeckError('--json works with check, show, status and links')
  const json = v => console.log(JSON.stringify({ deck: VERSION, ...v }, null, 2))
  if (command === 'status') { const p = loadProject(dir); if (o.json) json({ command, features: statusData(p) }); else console.log(status(p)); return 0 }
  if (command === 'show') { const p = loadProject(dir); if (o.json) json({ command, feature: showData(p, id) }); else console.log(show(p, id)); return 0 }
  // @deck LINKS.R7, LINKS.R7.4
  if (command === 'links') { const p = loadProject(dir); if (o.json) json({ command, ...(id ? linksOf(p, id) : linksData(p)) }); else console.log(showLinks(p, id)); return 0 }
  if (command === 'new') {
    const r = create(readProject(dir), id, o.recipe)
    for (const f of r.files) console.log(`✓ ${f}`)
    console.log(`\nNext: describe ${r.id} with a human, then add it to the map in deck/README.md`)
    return 0
  }
  if (command === 'checklist') {
    const project = loadProject(dir)
    if (!o.as) { console.log(checklist(project, id)); return 0 }
    let results = (o.result || []).map(x => { const m = /^(E\d+)=(works|fails|ok|no)(?::\s*(.*))?$/i.exec(x); if (!m) throw new DeckError(`Write --result E1=works or E2="fails: what is wrong", not "${x}"`); return { id: m[1], works: /^(works|ok)$/i.test(m[2]), note: m[3] || '' } })
    if (!results.length) {
      if (!tty()) throw new DeckError('Give --result E1=works, or run it in a terminal to answer step by step')
      const { words } = await import('./human.mjs'), t = words(project)
      for (const block of checklist(project, id).split('\n\n')) {
        console.log(`\n${block}`)
        const e = /E\d+/.exec(block)[0], works = t.yes.test(await ask(t.ask(e)))
        results.push({ id: e, works, note: works ? '' : await ask(t.what) })
      }
    }
    console.log(`✓ ${record(project, id, o.as, results)}`)
    return 0
  }
  // @deck CLI.R35
  if (command === 'approve') {
    if (!tty()) throw new DeckError('deck approve asks a human at a terminal. An AI agent never approves a design')
    const project = loadProject(dir)
    const r = approve(project, id, o.as)
    if (!r.ok) { console.log(`✗ ${r.reason}`); return 1 }
    if (await ask(`Type ${id} to approve it as ${o.as}: `) !== id) { console.log('✗ Nothing was changed'); return 1 }
    fs.writeFileSync(r.file, r.text)
    console.log(`✓ ${id} is approved by ${o.as}`)
    return 0
  }
  if (o.base === '') throw new DeckError('--base is empty')

  if (command === 'migrate') return runMigration(dir, o.write)
  if (o.write) throw new DeckError('--write works only with "deck migrate"')

  const project = loadProject(dir)
  const evidence = await collect(project, o)
  if (command === 'report') {
    const out = path.resolve(o.out || 'deck-report.html')
    fs.writeFileSync(out, buildReport(project, { ...o, evidence }))
    console.log(`✓ ${out}`)
    return 0
  }
  const r = check(project, { ...o, issues: evidence.issues })
  // @deck CLI.R41
  if (o.json) {
    const issues = r.issues.map(i => ({ level: i.level, code: i.code, file: i.file, line: i.line, message: i.message, ...(i.detail ? { detail: i.detail } : {}), fix: FIX[i.code] || '' }))
    json({ command, ok: !r.errors, errors: issues.filter(i => i.level === 'error').length, warnings: issues.filter(i => i.level === 'warning').length, issues })
  } else print(r)
  return r.errors ? 1 : 0
}

main(process.argv.slice(2)).then(code => { process.exitCode = code }, e => {
  console.error(e instanceof DeckError ? `✗ Could not check: ${e.message}` : e.stack)
  process.exitCode = 2
})
