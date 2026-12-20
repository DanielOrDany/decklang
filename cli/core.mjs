// @deck CLI.R1
// Reads a DECK project and finds violations. No dependencies, no network, no project code is run.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

export const VERSION = '0.0.2'

export class DeckError extends Error {}

// What to do about each problem, in one line
export const FIX = {
  'no-designs': 'describe the first feature in deck/<module>/<feature>/',
  'old-layout': 'run "deck migrate", it shows the plan first',
  'misplaced': 'all DECK files live in one folder',
  'unexpected-file': 'keep only design.deck, expect.deck and README.md there',
  'bad-folder': 'use deck/<module>/<feature>/ with names such as data-access',
  'no-expect-file': 'add expect.deck next to design.deck',
  'no-design-file': 'add design.deck next to expect.deck',
  'design-mismatch': 'write the id from design.deck of the same folder',
  'no-code-path': 'correct the path in the code field of design.deck',
  'bad-id': 'give the design an id, such as AUTH',
  'duplicate-id': 'give one of the designs another id',
  'bad-status': 'write draft, review or approved',
  'no-owner': 'a human must put their name in owner',
  'no-reviewer': 'a second person must put their name in reviewed_by',
  'self-review': 'ask another person to review it',
  'no-rules': 'add a rule: - **R1.** How it must work',
  'duplicate-number': 'give the new one the next free number',
  'unknown-design': 'write the id of an existing design',
  'expectation-without-rule': 'name the rule: ## E1 -> AUTH.R1',
  'unknown-rule': 'name an existing rule',
  'incomplete-expectation': 'write Given, When and Then',
  'rule-without-expectation': 'describe it in expect.deck',
  'not-implemented': 'write the code, or leave it for later',
  'not-tested': 'add a test: // @deck AUTH.E1',
  'bad-annotation': 'write a full ID: // @deck AUTH.R1',
  'unknown-id': 'correct the ID, or add the rule to the design',
  'removed-id': 'delete this code, or name the rule that replaced it',
  'not-approved': 'a human must approve it',
  'no-annotation': 'name its rule: // @deck AUTH.R1',
  'design-disappeared': 'bring the file back',
  'item-disappeared': 'bring it back and mark it (removed)',
  'approved-text-changed': 'the reviewer must confirm the new text',
  'not-confirmed': 'the person in reviewed_by must approve the pull request on GitHub',
  'owner-not-confirmed': 'the person in owner must open or approve the pull request',
  'not-a-login': 'write a GitHub login, such as @maria',
  'tests-failed': 'see the output of the tests above',
  'test-failed': 'fix the code, not the expectation',
  'test-not-run': 'check that the test is not skipped and that its name is below the annotation',
  'breaks-rule': 'fix the code, or ask the owner to change the rule',
  'weak-test': 'make the test check Given, When and Then',
  'unclear': 'a human must look at it',
}

const STATUSES = ['draft', 'review', 'approved']
const VENDORED = new Set(['.git', 'node_modules', 'vendor'])
// Without git there is no .gitignore to rely on, so common output folders are skipped too
const OUTPUT = new Set(['dist', 'build', 'out', 'coverage', 'target', '.venv', 'venv', '__pycache__'])
// Files that must carry an annotation
const CODE = /\.(m?[jt]s|c[jt]s|[jt]sx|vue|svelte|astro|py|rb|go|rs|java|kts?|scala|swift|c|h|cc|cpp|hpp|cs|fs|php|dart|exs?|erl|hs|clj|lua|jl|sql|sh|bash|ps1|pl|zig|nim|sol)$/i
// Files that may carry one
const MARKUP = /\.(html?|s?css|less|ya?ml|tf)$/i
// Before 0.0.2 the files were called auth.design.md and could live anywhere
const OLD_DESIGN = /\.design\.md$/, OLD_EXPECT = /\.expect\.md$/
// @deck CLI.R22
const OLD_LEVEL = VERSION.startsWith('0.0.') ? 'warning' : 'error'
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/
const ID = /^[A-Z][A-Z0-9_-]*$/
const TEST = /(^|\/)(tests?|specs?|__tests__)\/|[._-](test|spec)s?\.[^/.]+$|(^|\/)test_[^/]+$/i
const ANNOTATION = /^\s*(?:\/\/+|#+|\{?\/\*+|\*|<!--|--|;+|%+|"""|''')\s*@deck\b(.*)$/
const FULL_ID = /\b([A-Z][A-Z0-9_-]*)\.([RED]\d+)\b/g

const unquote = s => s.trim().replace(/^(["'])(.*)\1$/, '$2').trim()

// The small part of YAML that DECK uses: "key: value", "[a, b]" and "- item" lists
export function parseYaml(text) {
  const out = {}
  let key
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/(^|\s)#.*$/, '')
    const pair = /^([\w-]+):\s*(.*)$/.exec(line)
    const item = /^\s*-\s+(.+)$/.exec(line)
    if (pair) {
      key = pair[1]
      const v = pair[2].trim()
      out[key] = /^\[.*\]$/.test(v) ? v.slice(1, -1).split(',').map(unquote).filter(Boolean) : unquote(v)
    } else if (item && key) {
      if (!Array.isArray(out[key])) out[key] = []
      out[key].push(unquote(item[1]))
    }
  }
  return out
}

function splitDoc(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  if (lines[0]?.trim() !== '---') return { meta: {}, lines, start: 0 }
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---')
  if (end < 0) return { meta: {}, lines, start: 0 }
  return { meta: parseYaml(lines.slice(1, end).join('\n')), lines, start: end + 1 }
}

const isRemoved = t => /^[\s*~`([]*removed\b/i.test(t) || /[([`]removed[)\]`]/i.test(t)
const plain = t => t.replace(/\*\*|`/g, '').replace(/\s+/g, ' ').trim()

export function parseDesign(file, text) {
  const { meta, lines, start } = splitDoc(text)
  const items = []
  let cur, fence = false
  for (let i = start; i < lines.length; i++) {
    const l = lines[i]
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; cur = null; continue }
    if (fence) continue
    const m = /^\s*(?:[-*]\s+)?(?:~~)?(?:\*\*)?([RD]\d+)\.(?:\*\*)?\s+(.*)$/.exec(l)
    if (m) items.push(cur = { id: m[1], text: m[2], line: i + 1, end: i + 1 })
    else if (!l.trim() || /^\s*([-*]\s|#)/.test(l)) cur = null
    else if (cur) { cur.text += ' ' + l.trim(); cur.end = i + 1 }
  }
  for (const it of items) { it.removed = isRemoved(it.text); it.text = plain(it.text) }
  const heading = lines.slice(start).find(l => /^#\s+/.test(l))
  return {
    file, old: OLD_DESIGN.test(file), code: list(meta.code), id: meta.id || '', status: meta.status || '', owner: meta.owner || '', reviewer: meta.reviewed_by || '',
    title: meta.title || heading?.replace(/^#\s+/, '').trim() || meta.id || file,
    rules: items.filter(i => i.id[0] === 'R'), decisions: items.filter(i => i.id[0] === 'D'),
  }
}

export function parseExpect(file, text) {
  const { meta, lines, start } = splitDoc(text)
  const design = meta.design || ''
  const items = []
  let cur, fence = false
  for (let i = start; i < lines.length; i++) {
    const l = lines[i]
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; continue }
    if (fence) continue
    const m = /^\s*(?:#{1,6}\s+|[-*]\s+)?(?:\*\*)?(E\d+)\b\.?(?:\*\*)?\s*(.*)$/.exec(l)
    if (m) {
      const arrow = /(?:→|->|=>)\s*(.*)$/.exec(m[2])
      const rules = arrow ? [...arrow[1].matchAll(/\b(?:([A-Z][A-Z0-9_-]*)\.)?(R\d+)\b/g)].map(x => `${x[1] || design}.${x[2]}`) : []
      items.push(cur = { id: m[1], text: arrow ? '' : m[2], rules, line: i + 1, end: i + 1, removed: isRemoved(m[2]) })
    } else if (/^#/.test(l)) cur = null
    else if (cur && l.trim()) { cur.text += ' ' + l.trim().replace(/^[-*]\s+/, ''); cur.end = i + 1 }
  }
  for (const it of items) it.text = plain(it.text)
  return { file, old: OLD_EXPECT.test(file), design, items }
}

export function findAnnotations(text) {
  const found = []
  text.split(/\r?\n/).forEach((l, i) => {
    const m = ANNOTATION.exec(l)
    if (m) found.push({ line: i + 1, ids: [...m[1].matchAll(FULL_ID)].map(x => ({ design: x[1], item: x[2] })) })
  })
  return found
}

export function git(root, args) {
  try { return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28 }) } catch { return null }
}

function listFiles(root) {
  const tracked = git(root, ['ls-files', '-z', '-co', '--exclude-standard'])
  if (tracked !== null) return [...new Set(tracked.split('\0').filter(Boolean))]
  const out = []
  const walk = dir => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const p = dir ? `${dir}/${e.name}` : e.name
      if (e.isDirectory()) { if (!VENDORED.has(e.name) && !OUTPUT.has(e.name)) walk(p) }
      else if (e.isFile()) out.push(p)
    }
  }
  walk('')
  return out
}

const under = (file, dirs) => dirs.some(d => { const x = d.replace(/^\.\//, '').replace(/\/+$/, ''); return x === '.' || file === x || file.startsWith(x + '/') })
const list = v => Array.isArray(v) ? v : v ? [v] : []

// @deck CLI.R19
function homeFolder(value) {
  const home = path.posix.normalize(String(value || 'deck').replace(/\\/g, '/')).replace(/\/+$/, '')
  if (home === '.' || home === '' || /^(\.\.(\/|$)|\/|[a-z]:)/i.test(home)) throw new DeckError(`deck.yaml: root must be a folder inside the project, not "${value}"`)
  return home
}

export function readProject(dir = '.') {
  const root = path.resolve(dir)
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new DeckError(`There is no folder ${root}`)
  const read = f => fs.readFileSync(path.join(root, f), 'utf8')
  const regular = f => { try { return fs.lstatSync(path.join(root, f)).isFile() } catch { return false } }
  const config = regular('deck.yaml') ? parseYaml(read('deck.yaml')) : {}
  const files = listFiles(root).filter(regular).sort()
  const only = list(config.code), ignore = list(config.ignore)
  const home = homeFolder(config.root), inHome = f => f.startsWith(home + '/')
  const mode = config.mode || 'strict'
  if (!['strict', 'adopt'].includes(mode)) throw new DeckError(`deck.yaml: mode is strict or adopt, not "${mode}"`)
  const ours = f => !under(f, ignore) && !f.split('/').slice(0, -1).some(p => VENDORED.has(p))
  const own = files.filter(ours), name = f => f.split('/').at(-1), old = f => OLD_DESIGN.test(f) || OLD_EXPECT.test(f)
  const designs = own.filter(f => inHome(f) && name(f) === 'design.deck' || OLD_DESIGN.test(f)).map(f => parseDesign(f, read(f)))
  const expects = own.filter(f => inHome(f) && name(f) === 'expect.deck' || OLD_EXPECT.test(f)).map(f => parseExpect(f, read(f)))
  const stray = own.filter(f => f.endsWith('.deck') && !inHome(f))
  const extra = own.filter(f => inHome(f) && !old(f) && !['design.deck', 'expect.deck', 'README.md'].includes(name(f)) && !name(f).startsWith('.'))
  const code = files
    .filter(f => (CODE.test(f) || MARKUP.test(f)) && ours(f) && !inHome(f))
    .filter(f => !only.length || under(f, only))
    .map(f => ({ file: f, test: TEST.test(f), required: CODE.test(f), annotations: findAnnotations(read(f)) }))
  return { root, name: config.name || path.basename(root), test: config.test || '', results: list(config.results), home, mode, only, ours, designs, expects, stray, extra, code }
}

export function loadProject(dir = '.') {
  const p = readProject(dir)
  if (p.mode !== 'adopt' && ![p.designs, p.expects, p.stray, p.extra].some(x => x.length)) throw new DeckError(`There are no design.deck files in ${path.join(p.root, p.home)}`)
  for (const d of p.only) if (!fs.existsSync(path.join(p.root, d))) throw new DeckError(`deck.yaml lists the code folder "${d}", but it does not exist`)
  return p
}

// Connects every rule with its expectations, code and tests
export function trace(project) {
  const refs = new Map()
  for (const f of project.code) for (const a of f.annotations) for (const { design, item } of a.ids) {
    const id = `${design}.${item}`
    if (!refs.has(id)) refs.set(id, [])
    refs.get(id).push({ file: f.file, line: a.line, test: f.test })
  }
  return project.designs.map(d => {
    const own = project.expects.filter(e => e.design === d.id)
    const expectations = own.flatMap(e => e.items.map(it => ({ ...it, file: e.file, full: `${d.id}.${it.id}`, tests: refs.get(`${d.id}.${it.id}`) || [] })))
    const rules = d.rules.map(r => {
      const full = `${d.id}.${r.id}`
      return { ...r, full, code: (refs.get(full) || []).filter(x => !x.test), expectations: expectations.filter(e => !e.removed && e.rules.includes(full)) }
    })
    return { ...d, rules, expectations }
  })
}

// @deck CLI.R7
export function readBase({ root, ours }, base) {
  if (base.startsWith('-') || git(root, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]) === null) {
    throw new DeckError(`Cannot find "${base}" in git. In GitHub Actions, use actions/checkout with fetch-depth: 0`)
  }
  const from = git(root, ['merge-base', base, 'HEAD'])?.trim()
  if (!from) throw new DeckError(`"${base}" and the current branch have no common history. In GitHub Actions, use actions/checkout with fetch-depth: 0`)
  const z = s => (s || '').split('\0').filter(Boolean)
  const changed = new Set([
    ...z(git(root, ['diff', '--name-only', '--relative', '--no-renames', '--diff-filter=ACM', '-z', from, '--', '.'])),
    ...z(git(root, ['ls-files', '-z', '-o', '--exclude-standard'])),
  ])
  const names = z(git(root, ['ls-tree', '-r', '--name-only', '-z', from])).filter(ours)
  const show = f => git(root, ['show', `${from}:./${f}`]) ?? ''
  return {
    changed,
    designs: names.filter(f => OLD_DESIGN.test(f) || /(^|\/)design\.deck$/.test(f)).map(f => parseDesign(f, show(f))),
    expects: names.filter(f => OLD_EXPECT.test(f) || /(^|\/)expect\.deck$/.test(f)).map(f => parseExpect(f, show(f))),
  }
}

// @deck CLI.R19, CLI.R20, CLI.R21, CLI.R22
function checkLayout(project, designs, add) {
  const { root, home } = project, place = `${home}/<module>/<feature>/`
  const folder = f => f.split('/').slice(0, -1).join('/')
  if (!designs.length) add('warning', 'no-designs', 'deck.yaml', 1, 'No feature is described yet')
  for (const f of project.stray) add('error', 'misplaced', f, 1, `A DECK file outside ${home}/: move to ${place}`)
  for (const f of project.extra) add('error', 'unexpected-file', f, 1, `Only DECK files can live in ${home}/`)
  for (const x of [...designs, ...project.expects]) {
    if (x.old) { add(OLD_LEVEL, 'old-layout', x.file, 1, `An old DECK file: move to ${place}`); continue }
    const parts = folder(x.file).slice(home.length + 1).split('/')
    if (parts.length !== 2 || !parts.every(p => NAME.test(p))) add('error', 'bad-folder', x.file, 1, `${folder(x.file)}/ is not ${place} in small letters`)
  }
  const now = list => new Map(list.filter(x => !x.old).map(x => [folder(x.file), x]))
  const d = now(designs), e = now(project.expects)
  for (const [f, x] of d) if (!e.has(f)) add('error', 'no-expect-file', x.file, 1, `${f}/ has no expect.deck`)
  for (const [f, x] of e) {
    if (!d.has(f)) add('error', 'no-design-file', x.file, 1, `${f}/ has no design.deck`)
    else if (ID.test(d.get(f).id) && x.design !== d.get(f).id) add('error', 'design-mismatch', x.file, 1, `expect.deck names the design "${x.design}", but design.deck next to it is ${d.get(f).id}`)
  }
  for (const x of designs) for (const c of x.code) {
    const full = path.resolve(root, c), inside = !path.relative(root, full).startsWith('..') && !path.isAbsolute(c)
    // A design is approved before its code exists, so a new feature only gets a warning
    if (!inside || !fs.existsSync(full)) add(!inside || x.rules.some(r => r.code.length) ? 'error' : 'warning', 'no-code-path', x.file, 1, `${x.id || x.file}: the code path "${c}" ${inside ? 'does not exist' : 'is outside the project'}`)
  }
  return new Set([...e].filter(([f, x]) => d.has(f) && x.design !== d.get(f).id).map(([, x]) => x))
}

export function check(project, { base, strict = false, issues = [] } = {}) {
  const found = issues.map(i => ({ ...i }))
  const add = (level, code, file, line, message) => found.push({ level, code, file, line, message })
  const designs = trace(project)
  const byId = new Map()
  const mismatched = checkLayout(project, designs, add)
  // @deck CLI.R24
  const adopt = project.mode === 'adopt'
  const diff = base ? readBase(project, base) : null

  // @deck CLI.R2
  const person = s => s.toLowerCase().replace(/^@/, '')
  for (const d of designs) {
    if (!ID.test(d.id)) add('error', 'bad-id', d.file, 1, d.id ? `The id "${d.id}" is not in capital letters` : 'The design has no id')
    else if (byId.has(d.id)) add('error', 'duplicate-id', d.file, 1, `Two designs have the id ${d.id}`)
    else byId.set(d.id, d)
    if (!STATUSES.includes(d.status)) add('error', 'bad-status', d.file, 1, d.status ? `Unknown status "${d.status}"` : 'The design has no status')
    if (d.status === 'approved') {
      if (!d.owner) add('error', 'no-owner', d.file, 1, `${d.id} is approved but has no owner`)
      if (!d.reviewer) add('error', 'no-reviewer', d.file, 1, `${d.id} is approved but has no reviewer`)
      if (d.owner && person(d.owner) === person(d.reviewer)) add('error', 'self-review', d.file, 1, `${d.id} has the same owner and reviewer`)
      if (!d.rules.length) add('error', 'no-rules', d.file, 1, `${d.id} is approved but has no rules`)
    }
    for (const [items, file] of [[d.rules, () => d.file], [d.decisions, () => d.file], [d.expectations, e => e.file]]) {
      const seen = new Set()
      for (const i of items) { if (seen.has(i.id)) add('error', 'duplicate-number', file(i), i.line, `${d.id}.${i.id} is used twice`); seen.add(i.id) }
    }
  }

  const known = new Map()
  for (const d of byId.values()) for (const i of [...d.rules, ...d.decisions, ...d.expectations]) known.set(`${d.id}.${i.id}`, i)
  for (const e of project.expects) {
    if (mismatched.has(e)) continue
    if (!byId.has(e.design)) add('error', 'unknown-design', e.file, 1, e.design ? `There is no design ${e.design}` : 'The file does not name its design')
    for (const i of e.items) {
      if (i.removed) continue
      if (!i.rules.length) add('error', 'expectation-without-rule', e.file, i.line, `${e.design}.${i.id} does not name its rule`)
      for (const r of i.rules) if (byId.has(e.design) && (!known.has(r) || known.get(r).removed)) add('error', 'unknown-rule', e.file, i.line, `${e.design}.${i.id} checks ${r}, which ${known.has(r) ? 'was removed' : 'does not exist'}`)
      const missing = ['Given', 'When', 'Then'].filter(w => !new RegExp(`\\b${w}\\b`, 'i').test(i.text))
      if (missing.length) add('warning', 'incomplete-expectation', e.file, i.line, `${e.design}.${i.id} has no ${missing.join(', ')}`)
    }
  }

  // @deck CLI.R5
  for (const d of byId.values()) {
    const live = d.status === 'approved' ? 'error' : 'warning'
    for (const r of d.rules.filter(r => !r.removed)) {
      if (!r.expectations.length) add(live, 'rule-without-expectation', d.file, r.line, `${r.full} has no expectation`)
      if (d.status === 'approved' && !r.code.length) add('warning', 'not-implemented', d.file, r.line, `${r.full} has no code yet`)
    }
    if (d.status === 'approved') for (const e of d.expectations.filter(e => !e.removed && !e.tests.length)) {
      const inCode = e.rules.some(r => known.has(r) && d.rules.find(x => x.full === r)?.code.length)
      add(inCode ? 'error' : 'warning', 'not-tested', e.file, e.line, `${e.full} has no test${inCode ? '' : ' yet'}`)
    }
  }

  for (const f of project.code) {
    for (const a of f.annotations) {
      // @deck CLI.R4
      if (!a.ids.length) add(adopt ? 'warning' : 'error', 'bad-annotation', f.file, a.line, '@deck without an ID')
      for (const { design, item } of a.ids) {
        const id = `${design}.${item}`, d = byId.get(design)
        if (!d) add(adopt ? 'warning' : 'error', 'unknown-id', f.file, a.line, `There is no design ${design}`)
        else if (!known.has(id)) add('error', 'unknown-id', f.file, a.line, `${id} does not exist`)
        else if (known.get(id).removed) add('error', 'removed-id', f.file, a.line, `${id} was removed`)
        // @deck CLI.R3
        if (d && d.status !== 'approved') add('error', 'not-approved', f.file, a.line, `${design} is not approved (${d.status || 'no status'})`)
      }
    }
    // @deck CLI.R6
    if (f.required && !f.annotations.length) {
      const changed = diff?.changed.has(f.file)
      add(changed && !adopt ? 'error' : 'warning', 'no-annotation', f.file, 1, changed ? 'New or changed code has no @deck annotation' : 'Old code has no @deck annotation')
    }
  }

  // @deck CLI.R7
  if (diff) for (const old of diff.designs.filter(d => d.status === 'approved')) {
    const now = byId.get(old.id)
    if (!now) { add('error', 'design-disappeared', old.file, 1, `The approved design ${old.id} disappeared`); continue }
    const was = [...old.rules, ...old.decisions, ...diff.expects.filter(e => e.design === old.id).flatMap(e => e.items)]
    for (const i of was) {
      const cur = known.get(`${old.id}.${i.id}`)
      if (!cur) add('error', 'item-disappeared', i.id[0] === 'E' ? now.expectations[0]?.file || now.file : now.file, 1, `${old.id}.${i.id} disappeared from an approved design`)
      else if (cur.text !== i.text || cur.removed !== i.removed || String(cur.rules) !== String(i.rules)) add('notice', 'approved-text-changed', cur.file || now.file, cur.line, `${old.id}.${i.id} changed after it was approved`)
    }
  }

  // @deck CLI.R8
  if (strict) for (const f of found) if (f.level === 'warning') f.level = 'error'
  const order = { error: 0, warning: 1, notice: 2 }
  found.sort((a, b) => order[a.level] - order[b.level] || (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line))
  return { issues: found, errors: found.filter(f => f.level === 'error').length, warnings: found.filter(f => f.level === 'warning').length, notices: found.filter(f => f.level === 'notice').length }
}

// @deck CLI.R11
// true: stale, false: fresh, null: unknown (no git, or only part of the history)
export function markStale(project, designs) {
  const { root } = project
  const full = git(root, ['rev-parse', '--is-shallow-repository'])?.trim() === 'false' && git(root, ['rev-parse', 'HEAD']) !== null
  const dirty = new Set(full ? (git(root, ['diff', '--name-only', '--relative', '-z', 'HEAD', '--', '.']) || '').split('\0').concat((git(root, ['ls-files', '-z', '-o', '--exclude-standard']) || '').split('\0')) : [])
  const cache = new Map()
  const memo = (k, f) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k) }
  const fileTime = f => memo('f' + f, () => dirty.has(f) ? Infinity : Number(git(root, ['log', '-1', '--format=%ct', '--', f])) || null)
  const lineTimes = f => memo('l' + f, () => {
    const b = git(root, ['blame', '-w', '--line-porcelain', '--', f])
    if (b === null) return null
    const t = []
    let zero = false
    for (const l of b.split('\n')) {
      if (/^[0-9a-f]{40} /.test(l)) zero = /^0+ /.test(l)
      else if (l.startsWith('committer-time ')) t.push(zero ? Infinity : Number(l.slice(15)))
    }
    return t
  })
  const stale = (item, file, refs) => {
    if (!refs.length) return false
    if (!full) return null
    const times = dirty.has(file) && !lineTimes(file) ? [Infinity] : lineTimes(file)?.slice(item.line - 1, item.end)
    const code = refs.map(r => fileTime(r.file))
    if (!times?.length || code.includes(null)) return null
    return Math.max(...times) > Math.max(...code)
  }
  for (const d of designs) {
    for (const e of d.expectations) e.stale = stale(e, e.file, e.tests)
    for (const r of d.rules) r.stale = stale(r, d.file, r.code)
  }
  return designs
}

export const commit = root => {
  const sha = git(root, ['rev-parse', '--short', 'HEAD'])?.trim()
  return sha ? sha + (git(root, ['status', '--porcelain', '--', '.']) ? ' with local changes' : '') : ''
}

// The same problem in many places is one problem: show it once
export function group(issues) {
  const groups = new Map()
  for (const i of issues) {
    const key = [i.level, i.code, i.message, i.detail || ''].join('\0')
    if (!groups.has(key)) groups.set(key, { level: i.level, code: i.code, message: i.message, detail: i.detail || '', fix: i.code === 'not-tested' ? FIX[i.code].replace('AUTH.E1', i.message.split(' ')[0]) : FIX[i.code], places: [] })
    const g = groups.get(key)
    if (!g.places.some(p => p.file === i.file && p.line === i.line)) g.places.push({ file: i.file, line: i.line })
  }
  return [...groups.values()]
}
