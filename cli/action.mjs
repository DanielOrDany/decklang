// @deck CLI.R9
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { loadProject, check, group, DeckError } from './core.mjs'
import { buildReport } from './report.mjs'
import { collect } from './evidence.mjs'

const SDK = '@anthropic-ai/sdk@1.23.0'
const env = process.env
const input = n => (env[`INPUT_${n.toUpperCase()}`] || '').trim()
const data = s => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
const prop = s => data(s).replace(/:/g, '%3A').replace(/,/g, '%2C')
const md = s => String(s).replace(/[\r\n]+/g, ' ').replace(/[&<>|`*_[\]\\@]/g, c => `&#${c.charCodeAt(0)};`)
const append = (file, text) => { if (file) fs.appendFileSync(file, text + '\n') }

async function main() {
  const work = env.GITHUB_WORKSPACE || process.cwd()
  const dir = input('path') || '.'
  // On a pull request, compare with its target branch
  const base = input('base') || (env.GITHUB_BASE_REF ? `origin/${env.GITHUB_BASE_REF}` : undefined)
  const strict = input('strict') === 'true'
  const project = loadProject(path.resolve(work, dir))
  const key = input('anthropic-key')
  let sdk
  if (key) {
    env.ANTHROPIC_API_KEY = key
    // npm is a .cmd file on Windows and needs a shell there. All arguments are constants
    sdk = fs.mkdtempSync(path.join(env.RUNNER_TEMP || os.tmpdir(), 'deck-'))
    try { execFileSync('npm', ['install', '--prefix', '.', '--ignore-scripts', '--no-audit', '--no-fund', '--silent', SDK], { cwd: sdk, shell: process.platform === 'win32', stdio: ['ignore', 2, 2] }) } catch { throw new DeckError(`Cannot install ${SDK}`) }
  }
  const evidence = await collect(project, { base, sdk, review: !!key, run: !!project.test && input('run') !== 'false', github: !!input('token') && !!env.GITHUB_BASE_REF })
  const r = check(project, { base, strict, issues: evidence.issues })
  const from = f => path.posix.join(dir.replace(/\\/g, '/'), f)
  const groups = group(r.issues)
  for (const g of groups) for (const p of g.places) console.log(`::${g.level} file=${prop(from(p.file))},line=${p.line},title=${prop(g.message)}::${data([g.detail, `Fix: ${g.fix}`].filter(Boolean).join('\n'))}`)

  const out = path.resolve(work, input('report') || 'deck-report.html')
  const repo = env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_SHA && `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}`
  const link = repo && ((f, l) => `${repo}/blob/${env.GITHUB_SHA}/${from(f).split('/').map(encodeURIComponent).join('/')}#L${l}`)
  fs.writeFileSync(out, buildReport(project, { base, strict, link, repo, evidence }))
  append(env.GITHUB_OUTPUT, `report=${out.replace(/[\r\n]/g, '')}`)
  const mark = { error: '❌', warning: '⚠️', notice: '👀' }
  append(env.GITHUB_STEP_SUMMARY, [`## ${r.errors ? '❌ deck check found problems' : '✅ deck check passed'}`, ...groups.slice(0, 50).map(g => `\n${mark[g.level]} **${md(g.message)}**${g.detail ? `<br>${md(g.detail)}` : ''}<br>Fix: ${md(g.fix)}<br>${g.places.slice(0, 5).map(p => link ? `<a href="${link(p.file, p.line)}">${md(from(p.file))}:${p.line}</a>` : `${md(from(p.file))}:${p.line}`).join('<br>')}${g.places.length > 5 ? `<br>and ${g.places.length - 5} more` : ''}`)].join('\n'))
  console.log(r.errors ? '✗ deck check found problems' : '✓ deck check passed')
  return r.errors ? 1 : 0
}

main().then(code => { process.exitCode = code }, e => {
  console.log(`::error title=deck could not check::${data(e instanceof DeckError ? e.message : e.stack)}`)
  process.exitCode = 2
})
