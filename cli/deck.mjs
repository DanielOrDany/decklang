#!/usr/bin/env node
// @deck CLI.R1, CLI.R8, CLI.R10, CLI.R18
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { loadProject, check, group, DeckError, VERSION } from './core.mjs'
import { buildReport } from './report.mjs'
import { collect } from './evidence.mjs'

const HELP = `deck check [folder]    find problems
deck report [folder]   write one HTML page for people

  --base <branch>   be stricter with what changed, such as --base origin/main
  --github          ask GitHub who approved the design
  --run             run the tests
  --review          ask Claude whether the code follows the rules
  --strict          treat warnings as errors
  --out <file>      name of the report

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

async function main(argv) {
  if (parseInt(process.versions.node) < 20) throw new DeckError(`Node.js ${process.versions.node} is too old. Version 20 or newer is needed`)
  let args
  const flag = { type: 'boolean' }, text = { type: 'string' }
  try {
    args = parseArgs({ args: argv, allowPositionals: true, options: { base: text, out: text, strict: flag, github: flag, run: flag, review: flag, help: { ...flag, short: 'h' }, version: { ...flag, short: 'v' } } })
  } catch (e) { throw new DeckError(e.message) }
  const { values: o, positionals: [command, dir = '.', extra] } = args
  if (o.version) { console.log(VERSION); return 0 }
  if (o.help) { console.log(HELP); return 0 }
  if (!['check', 'report'].includes(command) || extra) throw new DeckError(`Use "deck check" or "deck report"\n\n${HELP}`)
  if (o.base === '') throw new DeckError('--base is empty')

  const project = loadProject(dir)
  const evidence = await collect(project, o)
  if (command === 'report') {
    const out = path.resolve(o.out || 'deck-report.html')
    fs.writeFileSync(out, buildReport(project, { ...o, evidence }))
    console.log(`✓ ${out}`)
    return 0
  }
  const r = check(project, { ...o, issues: evidence.issues })
  print(r)
  return r.errors ? 1 : 0
}

main(process.argv.slice(2)).then(code => { process.exitCode = code }, e => {
  console.error(e instanceof DeckError ? `✗ Could not check: ${e.message}` : e.stack)
  process.exitCode = 2
})
