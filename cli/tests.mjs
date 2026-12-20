// @deck CLI.R14
// Runs the tests of the project and finds the result for every expectation.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { DeckError } from './core.mjs'

const entity = s => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, h, n) => d ? String.fromCodePoint(+d) : h ? String.fromCodePoint(parseInt(h, 16)) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[n] ?? m)

// Node escapes quotes twice in its results, so names are compared in both forms
export function parseJUnit(xml) {
  return [...xml.matchAll(/<testcase\b((?:"[^"]*"|'[^']*'|[^>"'])*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)].map(([, head, body = '']) => {
    const attr = n => { const m = new RegExp(`(?:^|\\s)${n}=(?:"([^"]*)"|'([^']*)')`).exec(head); return m ? entity(m[1] ?? m[2]) : '' }
    return { name: attr('name'), group: attr('classname'), state: /<(failure|error)\b/.test(body) ? 'failed' : /<skipped\b/.test(body) ? 'skipped' : 'passed' }
  })
}

// The name of a test is a string or a function name in the lines below its annotation
function namesBelow(lines, line) {
  const names = []
  for (const l of lines.slice(line, line + 6)) {
    if (/@deck\b/.test(l)) break
    for (const m of l.matchAll(/"((?:\\.|[^"\\])+)"|'((?:\\.|[^'\\])+)'|`((?:\\.|[^`\\])+)`|\b(?:def|func|fn|fun|function|void|class)\s+(\w+)/g)) names.push((m[1] ?? m[2] ?? m[3] ?? m[4]).replace(/\\(.)/g, '$1'))
    if (names.length) break
  }
  return names
}

export function runTests(project) {
  if (!project.test) throw new DeckError('deck.yaml does not say how to run the tests. Add a line such as "test: npm test"')
  const { root, results } = project
  for (const f of results) {
    if (path.relative(root, path.resolve(root, f)).startsWith('..')) throw new DeckError(`The results file "${f}" must be inside the project`)
    fs.rmSync(path.join(root, f), { force: true }) // never read an old result
  }
  // The tests run the code of the project, so they do not get our keys
  const env = { ...process.env }
  for (const k of Object.keys(env)) if (/^INPUT_/.test(k) || ['GH_TOKEN', 'GITHUB_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'NODE_TEST_CONTEXT'].includes(k)) delete env[k]
  const run = spawnSync(project.test, { cwd: root, shell: true, env, stdio: ['ignore', 2, 2] })
  const issues = [], states = new Map()
  const passed = run.status === 0
  if (!passed) issues.push({ level: 'error', code: 'tests-failed', file: 'deck.yaml', line: 1, message: `Tests failed: ${project.test}` })
  if (!results.length) return { states, passed, issues }

  const cases = results.flatMap(f => fs.existsSync(path.join(root, f)) ? parseJUnit(fs.readFileSync(path.join(root, f), 'utf8')) : [])
  if (!cases.length) throw new DeckError(`The tests did not write any results to ${results.join(', ')}`)
  const bare = s => s.replace(/\[.*\]$|\(.*\)$/, '').trim()
  for (const f of project.code) {
    const marks = f.annotations.flatMap(a => a.ids.filter(x => x.item[0] === 'E').map(x => ({ id: `${x.design}.${x.item}`, line: a.line })))
    if (!marks.length) continue
    const lines = fs.readFileSync(path.join(root, f.file), 'utf8').split(/\r?\n/)
    for (const { id, line } of marks) {
      const names = namesBelow(lines, line)
      const own = cases.filter(c => names.some(n => c.group === n || [c.name, entity(c.name)].some(x => x === n || bare(x) === n || x.endsWith(' ' + n) || x.startsWith(n + ' '))))
      const state = !own.length ? 'missing' : own.some(c => c.state === 'failed') ? 'failed' : own.some(c => c.state === 'skipped') ? 'skipped' : 'passed'
      const worse = ['passed', 'skipped', 'missing', 'failed']
      if (worse.indexOf(state) >= worse.indexOf(states.get(id) || 'passed')) states.set(id, state)
      if (state === 'failed') issues.push({ level: 'error', code: 'test-failed', file: f.file, line, message: `The test for ${id} failed` })
      else if (state !== 'passed') issues.push({ level: 'error', code: 'test-not-run', file: f.file, line, message: `The test for ${id} did not run` })
    }
  }
  return { states, passed, issues }
}
