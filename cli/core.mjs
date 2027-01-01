// @deck CLI.R1
// Reads a DECK project and finds violations. No dependencies, no network, no project code is run.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'

export const VERSION = '0.1.1'

export class DeckError extends Error {}

// What to do about each problem, in one line
export const FIX = {
  'no-designs': 'describe the first feature in deck/<feature>/',
  'old-layout': 'run "deck migrate", it shows the plan first',
  'misplaced': 'all DECK files live in one folder',
  'unexpected-file': 'keep only design.deck, expect.deck, checks.deck, module.deck, project.deck, _shared/*.deck and README.md there',
  'bad-folder': 'use deck/<feature>/ or deck/<module>/<feature>/, names such as data-access',
  'no-expect-file': 'add expect.deck next to design.deck',
  'no-design-file': 'add design.deck next to expect.deck',
  'design-mismatch': 'write the id from design.deck of the same folder',
  'no-code-path': 'correct the path in the code field of design.deck',
  'bad-id': 'give the design an id, such as AUTH',
  'duplicate-id': 'give one of the designs another id',
  'bad-status': 'write draft, review or approved',
  'no-owner': 'a human must put their name in owner',
  'no-reviewer': 'a second person must put their name in reviewed_by',
  'agent-proposal': 'the owner accepts it by removing (agent), or deletes the line',
  'no-rules': 'add a rule: R1. How it must work',
  'rule-too-deep': 'a rule has at most two levels, such as R1.1: move the rest into its own feature',
  'orphan-rule': 'add the parent rule, such as R1 for R1.1',
  'no-signature': 'end the decision with a name and a date: — Olha, 20.12.2026',
  'open-question': 'answer it (Answer: …) or remove it before approval',
  'bad-risk': 'write risk: normal or risk: high',
  'maybe-high-risk': 'set risk: high, or risk: normal if there is no money, password or personal data',
  'reviewer-not-engineer': 'a person from engineers in deck.yaml must review it',
  'unknown-parent': 'write the id of an existing design or module',
  'unknown-uses': 'write the id of a file in _shared/',
  'inheritance-cycle': 'remove one of the links',
  'too-deep': 'a feature inherits from the project, a module and one parent feature at most',
  'unknown-reference': 'name an existing rule',
  'unknown-dependency': 'name an existing rule by its full ID: (depends on PAY.R2)',
  'depends-on-draft': 'ask a human to approve the other design too',
  'dependency-changed': 'read the new text, then ask a human to run deck approve again',
  'dependency-not-recorded': 'ask a human to run deck approve again',
  'exception-no-reason': 'add a line: Reason: …',
  'exception-not-signed': 'the owner of the parent rule signs it: Approved by: Name, 20.12.2026',
  'exception-not-inherited': 'an exception can only be made to a rule the feature inherits',
  'exception-without-expectation': 'describe the exception in expect.deck',
  'inherited-changed': 'the reviewer must review the inherited rules and run deck approve again',
  'no-inherits': 'run deck approve to record the inherited rules',
  'mixed-language': 'use the words of the language in deck.yaml',
  'check-failed': 'fix it, then ask the person to check it again',
  'duplicate-number': 'give the new one the next free number',
  'unknown-design': 'write the id of an existing design',
  'expectation-without-rule': 'name the rule: ## E1 -> AUTH.R1',
  'unknown-rule': 'name an existing rule',
  'incomplete-expectation': 'write Given, When and Then (or Коли, Дія, Результат with language: uk)',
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
const MODES = ['strict', 'adopt', 'beginner']
export const WORDS = { en: ['Given', 'When', 'Then'], uk: ['Коли', 'Дія', 'Результат'] }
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
const FULL_ID = /\b([A-Z][A-Z0-9_-]*)\.([RED]\d+(?:\.\d+)?)\b/g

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

const isRemoved = t => /^[\s*~`([]*(removed|видалено)(?!\p{L})/iu.test(t) || /[([`](removed|видалено)[)\]`]/iu.test(t)
const plain = t => t.replace(/\*\*|`/g, '').replace(/\s+/g, ' ').trim()
const ITEM = /^\s*(?:[-*]\s+)?(?:~~)?(?:\*\*)?([RDQ]\d+(?:\.\d+)*)\.(?:\*\*)?\s+(.*)$/
// "— Olha, 20.12.2026" at the end of a decision or after "Approved by:"
export const SIGNATURE = /(?:^|\s[—–-]\s*)([^—–,]+?),\s*(\d{1,2})\.(\d{1,2})\.(\d{4})\.?\s*$/
export const signature = t => { const m = SIGNATURE.exec(t); return m && +m[3] >= 1 && +m[3] <= 12 && +m[2] >= 1 && +m[2] <= 31 ? { name: m[1].trim(), date: `${m[4]}-${m[3].padStart(2, '0')}-${m[2].padStart(2, '0')}` } : null }
const EXCEPTION = /^(?:Виняток з|Exception (?:to|from))\s+([A-Z][A-Z0-9_-]*\.R\d+(?:\.\d+)?)\s*:/i
const REASON = /(?:^|\s)(?:Причина|Reason)\s*:/i
const APPROVER = /(?:^|\s)(?:Схвалив|Схвалила|Approved by)\s*:\s*(.*)$/i
const ANSWER = /(?:^|\s)(?:Відповідь|Answer)\s*:/i
// @deck CLI.R42
// @deck LINKS.R1, LINKS.R1.1
// "(depends on PAY.R2, AUTH.R1)". In backticks it is only an example.
// A link starts with the ID of a rule: "(depends on the stored password)" is ordinary text
const DEPENDS = /\((?:[Dd]epends on|[Зз]алежить від)\s+(?=(?:[A-Z][A-Z0-9_-]*\.)?R\d)([^()]*)\)/gu
const dependencies = t => [...t.replace(/`[^`]*`/g, '').matchAll(DEPENDS)].flatMap(m => m[1].split(',')).map(x => x.replace(/\*\*/g, '').trim()).map(id => ({ id, ok: /^[A-Z][A-Z0-9_-]*\.R\d+(?:\.\d+)?$/.test(id) }))
// A question or proposal an AI agent wrote into the file: only a human removes the mark
export const AGENT_MARK = /\((?:agent|агент)\)/iu
// The mark counts only at the end of the first line of an item. In backticks, quotes or mid-sentence it is only mentioned
const byAgent = t => /\((?:agent|агент)\)\s*$/iu.test(t.replace(/`[^`]*`/g, ''))

export function parseDesign(file, text, kind = 'design') {
  const { meta, lines, start } = splitDoc(text)
  const items = []
  let cur, fence = false
  for (let i = start; i < lines.length; i++) {
    const l = lines[i]
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; cur = null; continue }
    if (fence) continue
    const m = ITEM.exec(l)
    if (m) items.push(cur = { id: m[1], text: m[2], first: m[2], line: i + 1, end: i + 1 })
    else if (!l.trim() || /^\s*([-*]\s|#)/.test(l)) cur = null
    else if (cur) { cur.text += ' ' + l.trim(); cur.end = i + 1 }
  }
  for (const it of items) {
    it.removed = isRemoved(it.text); it.agent = byAgent(it.first); delete it.first
    if (it.id[0] === 'R') it.depends = dependencies(it.text)
    it.text = plain(it.text)
    it.depth = it.id.split('.').length
    if (it.depth === 2) it.parent = it.id.split('.')[0]
    if (it.id[0] === 'R') {
      const ex = EXCEPTION.exec(it.text)
      if (ex) {
        const by = APPROVER.exec(it.text)?.[1] || ''
        const tail = by.includes('—') ? by.slice(by.lastIndexOf('—') + 1) : by
        it.exception = { of: ex[1], reason: REASON.test(it.text), signed: signature(tail.trim()) }
      }
    }
    if (it.id[0] === 'D') it.signed = signature(it.text)
    if (it.id[0] === 'Q') it.answered = ANSWER.test(it.text)
  }
  const heading = lines.slice(start).find(l => /^#\s+/.test(l))
  return {
    file, kind, old: OLD_DESIGN.test(file), code: list(meta.code), id: meta.id || '', status: meta.status || '', owner: meta.owner || '', reviewer: meta.reviewed_by || '',
    parent: meta.parent || '', uses: list(meta.uses), risk: meta.risk || '', inherits: meta.inherits || '', depends: meta.depends || '', approved: meta.approved || '',
    title: meta.title || heading?.replace(/^#\s+/, '').trim() || meta.id || file,
    rules: items.filter(i => i.id[0] === 'R'), decisions: items.filter(i => i.id[0] === 'D'), questions: items.filter(i => i.id[0] === 'Q'),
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
      const rules = arrow ? [...arrow[1].matchAll(/\b(?:([A-Z][A-Z0-9_-]*)\.)?(R\d+(?:\.\d+)?)\b/g)].map(x => `${x[1] || design}.${x[2]}`) : []
      items.push(cur = { id: m[1], text: arrow ? '' : m[2], rules, line: i + 1, end: i + 1, removed: isRemoved(m[2]), agent: byAgent(m[2]) })
    } else if (/^#/.test(l)) cur = null
    else if (cur && l.trim()) { cur.text += ' ' + l.trim().replace(/^[-*]\s+/, ''); cur.end = i + 1 }
  }
  for (const it of items) it.text = plain(it.text)
  return { file, old: OLD_EXPECT.test(file), design, items }
}

// Which words an expectation uses: the English or the Ukrainian set
export const wordsOf = (text, lang) => WORDS[lang].filter(w => new RegExp(lang === 'uk' ? `(?<!\\p{L})${w}\\s*:` : `(?<!\\p{L})${w}(?!\\p{L})`, 'iu').test(text))

// Results of manual checks: "- 2026-12-20 · Ihor · E1 · works" or "· fails: the text is wrong"
export function parseChecks(file, text) {
  const { meta, lines, start } = splitDoc(text)
  const results = []
  for (let i = start; i < lines.length; i++) {
    const m = /^\s*[-*]\s+(\d{4}-\d{2}-\d{2})\s*·\s*([^·]+?)\s*·\s*(E\d+)\s*·\s*(.+?)\s*$/.exec(lines[i])
    if (!m) continue
    const fails = /^(fails|не працює)/i.test(m[4])
    results.push({ date: m[1], who: m[2], id: m[3], works: !fails, note: fails ? m[4].replace(/^(fails|не працює)\s*:?\s*/i, '') : '', line: i + 1 })
  }
  return { file, design: meta.design || '', results }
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
  const mode = config.mode || 'strict', language = config.language || 'en'
  // @deck CLI.R43
  if (!MODES.includes(mode)) throw new DeckError(`deck.yaml: mode is strict, adopt or beginner, not "${mode}"`)
  if (!WORDS[language]) throw new DeckError(`deck.yaml: language is en or uk, not "${language}"`)
  const ours = f => !under(f, ignore) && !f.split('/').slice(0, -1).some(p => VENDORED.has(p))
  const own = files.filter(ours), name = f => f.split('/').at(-1), old = f => OLD_DESIGN.test(f) || OLD_EXPECT.test(f)
  // @deck CLI.R39
  const kind = f => {
    const rel = f.slice(home.length + 1), parts = rel.split('/'), n = parts.at(-1)
    if (n === 'README.md' || n.startsWith('.')) return 'other'
    if (rel === 'project.deck') return 'project'
    if (parts.length === 2 && parts[0] === '_shared' && n.endsWith('.deck')) return 'shared'
    if (parts.length === 2 && n === 'module.deck') return 'module'
    return { 'design.deck': 'design', 'expect.deck': 'expect', 'checks.deck': 'checks' }[n] || 'extra'
  }
  const mine = own.filter(f => inHome(f) && !old(f))
  const designs = own.filter(f => mine.includes(f) && kind(f) === 'design' || OLD_DESIGN.test(f)).map(f => parseDesign(f, read(f)))
  const expects = own.filter(f => mine.includes(f) && kind(f) === 'expect' || OLD_EXPECT.test(f)).map(f => parseExpect(f, read(f)))
  const sets = mine.filter(f => ['project', 'module', 'shared'].includes(kind(f))).map(f => parseDesign(f, read(f), kind(f)))
  const checks = mine.filter(f => kind(f) === 'checks').map(f => parseChecks(f, read(f)))
  const stray = own.filter(f => f.endsWith('.deck') && !inHome(f))
  const extra = mine.filter(f => kind(f) === 'extra')
  const code = files
    .filter(f => (CODE.test(f) || MARKUP.test(f)) && ours(f) && !inHome(f))
    .filter(f => !only.length || under(f, only))
    .map(f => ({ file: f, test: TEST.test(f), required: CODE.test(f), annotations: findAnnotations(read(f)) }))
  return { root, name: config.name || path.basename(root), test: config.test || '', results: list(config.results), home, mode, language, engineers: list(config.engineers), only, ours, designs, expects, sets, checks, stray, extra, code }
}

export function loadProject(dir = '.') {
  const p = readProject(dir)
  if (p.mode !== 'adopt' && ![p.designs, p.expects, p.sets, p.stray, p.extra].some(x => x.length)) throw new DeckError(`There are no design.deck files in ${path.join(p.root, p.home)}`)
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
    // @deck CLI.R25
    // A child rule shares the code and the expectations of its parent
    const rules = d.rules.map(r => {
      const full = `${d.id}.${r.id}`, names = r.parent ? [full, `${d.id}.${r.parent}`] : [full]
      const places = names.flatMap(n => refs.get(n) || []), mine = expectations.filter(e => !e.removed && e.rules.some(x => names.includes(x)))
      return { ...r, full, code: places.filter(x => !x.test), tests: [...places.filter(x => x.test), ...mine.flatMap(e => e.tests)], expectations: mine }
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
    designs: names.filter(f => OLD_DESIGN.test(f) || /(^|\/)(design|project|module)\.deck$|(^|\/)_shared\/[^/]+\.deck$/.test(f)).map(f => parseDesign(f, show(f))),
    expects: names.filter(f => OLD_EXPECT.test(f) || /(^|\/)expect\.deck$/.test(f)).map(f => parseExpect(f, show(f))),
  }
}

// @deck CLI.R19, CLI.R20, CLI.R21, CLI.R22
function checkLayout(project, designs, add) {
  const { root, home } = project, place = `${home}/<feature>/ or ${home}/<module>/<feature>/`
  const folder = f => f.split('/').slice(0, -1).join('/')
  if (!designs.length) add('warning', 'no-designs', 'deck.yaml', 1, 'No feature is described yet')
  for (const f of project.stray) add('error', 'misplaced', f, 1, `A DECK file outside ${home}/: move to ${place}`)
  for (const f of project.extra) add('error', 'unexpected-file', f, 1, `Only DECK files can live in ${home}/`)
  const sets = project.sets || [], checks = project.checks || []
  for (const x of [...designs, ...project.expects, ...checks]) {
    if (x.old) { add(OLD_LEVEL, 'old-layout', x.file, 1, `An old DECK file: move to ${place}`); continue }
    const parts = folder(x.file).slice(home.length + 1).split('/')
    if (parts.length > 2 || !parts.every(p => NAME.test(p))) add('error', 'bad-folder', x.file, 1, `${folder(x.file)}/ is not ${place} in small letters`)
  }
  // A feature folder never holds another feature
  const feats = new Set([...designs, ...project.expects, ...checks].filter(x => !x.old).map(x => folder(x.file)))
  for (const x of [...designs, ...project.expects, ...checks]) if (!x.old && [...feats].some(o => o.startsWith(folder(x.file) + '/'))) add('error', 'bad-folder', x.file, 1, `${folder(x.file)}/ is a feature and cannot hold another feature`)
  // @deck CLI.R39
  for (const x of sets) {
    const f = folder(x.file), n = x.file.split('/').at(-1).replace(/\.deck$/, '')
    if (x.kind === 'module' && !NAME.test(f.split('/').at(-1))) add('error', 'bad-folder', x.file, 1, `${f}/ is not a module name in small letters`)
    if (x.kind === 'module' && feats.has(f)) add('error', 'bad-folder', x.file, 1, `${f}/ is a module and a feature at the same time`)
    if (x.kind === 'shared' && !NAME.test(n)) add('error', 'bad-folder', x.file, 1, `${x.file} is not a name in small letters, such as pii.deck`)
  }
  const named = new Set(designs.filter(x => !x.old).map(x => folder(x.file)))
  for (const c of checks) if (!named.has(folder(c.file))) add('error', 'no-design-file', c.file, 1, `${folder(c.file)}/ has no design.deck`)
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

// @deck CLI.R29
// Where a feature takes its rules from: the project, its module, its parent and the shared sets it uses
export function inheritance(project, docs) {
  const byId = new Map()
  for (const d of docs) if (d.id && !byId.has(d.id)) byId.set(d.id, d)
  const rel = d => d.file.slice(project.home.length + 1).split('/')
  const top = docs.find(d => d.kind === 'project' && !d.old)
  const modules = new Map(docs.filter(d => d.kind === 'module').map(d => [rel(d)[0], d]))
  const moduleOf = d => d.kind === 'design' && !d.old && rel(d).length === 3 ? modules.get(rel(d)[0]) : null
  return d => {
    const out = [], seen = new Set([d.id])
    const push = x => { if (x && !seen.has(x.id)) { seen.add(x.id); out.push(x) } }
    const uses = (x, trail = []) => { for (const u of x.uses) { const y = byId.get(u); if (y?.kind === 'shared' && !trail.includes(u)) { push(y); uses(y, [...trail, u]) } } }
    if (d.kind !== 'project' && d.kind !== 'shared') push(top)
    push(moduleOf(d))
    const p = d.kind === 'design' && byId.get(d.parent)
    if (p && p.id !== d.id) { push(moduleOf(p)); push(p); if (p.kind === 'design') uses(p) }
    uses(d)
    return out
  }
}

// @deck CLI.R32
export function inheritedHash(sources) {
  const text = sources.flatMap(s => s.rules.map(r => `${s.id}.${r.id}${r.removed ? ' removed' : ''} ${r.text}`)).sort().join('\n')
  return text ? createHash('sha256').update(text).digest('hex').slice(0, 16) : ''
}

// @deck LINKS.R5, LINKS.R1.3
// The rules a feature depends on, each with a fingerprint of its text and of its children
export function dependencyHashes(d, docs) {
  const out = new Map()
  for (const x of d.rules.filter(r => !r.removed).flatMap(r => r.depends)) {
    const [design, rule] = [x.id.slice(0, x.id.indexOf('.')), x.id.slice(x.id.indexOf('.') + 1)]
    const rules = x.ok ? docs.find(o => o.id === design)?.rules.filter(r => !r.removed && (r.id === rule || r.parent === rule)) : null
    if (rules?.some(r => r.id === rule)) out.set(x.id, createHash('sha256').update(rules.map(r => `${r.id} ${r.text}`).sort().join('\n')).digest('hex').slice(0, 12))
  }
  return new Map([...out].sort(([a], [b]) => a < b ? -1 : 1))
}

// Money, passwords, access and personal data
const RISKY = /(?<!\p{L})(pay|payment|money|price|card|password|secret|token|login|access|personal data|refund|грош|оплат|платіж|передоплат|кошт|картк|парол|доступ|персональн|секрет)/iu
const RISKY_PATH = /auth|login|payment|billing|checkout|password|secret/i
const person = s => String(s).toLowerCase().replace(/^@/, '').trim()

export function check(project, { base, strict = false, issues = [] } = {}) {
  const found = issues.map(i => ({ ...i }))
  const add = (level, code, file, line, message) => found.push({ level, code, file, line, message })
  const all = trace({ ...project, designs: [...project.designs, ...(project.sets || [])] })
  const designs = all.filter(d => d.kind === 'design')
  const byId = new Map()
  const mismatched = checkLayout(project, designs, add)
  // @deck CLI.R24
  const adopt = project.mode === 'adopt'
  const diff = base ? readBase(project, base) : null

  // @deck CLI.R2, CLI.R27, CLI.R28, CLI.R36
  for (const d of all) {
    if (!ID.test(d.id)) add('error', 'bad-id', d.file, 1, d.id ? `The id "${d.id}" is not in capital letters` : 'The design has no id')
    else if (byId.has(d.id)) add('error', 'duplicate-id', d.file, 1, `Two designs have the id ${d.id}`)
    else byId.set(d.id, d)
    if (!STATUSES.includes(d.status)) add('error', 'bad-status', d.file, 1, d.status ? `Unknown status "${d.status}"` : 'The design has no status')
    if (d.status === 'approved') {
      if (!d.owner) add('error', 'no-owner', d.file, 1, `${d.id} is approved but has no owner`)
      if (!d.reviewer) add('error', 'no-reviewer', d.file, 1, `${d.id} is approved but has no reviewer`)
      // @deck CLI.R42
      for (const it of [...d.rules, ...d.questions, ...(d.expectations || [])].filter(i => i.agent && !i.removed)) add('error', 'agent-proposal', it.file || d.file, it.line, `${d.id} is approved but ${it.id} is still a proposal of an AI agent`)
      if (!d.rules.length) add('error', 'no-rules', d.file, 1, `${d.id} is approved but has no rules`)
      for (const q of d.questions.filter(q => !q.removed && !q.answered)) add('error', 'open-question', d.file, q.line, `${d.id} is approved but ${q.id} has no answer`)
    }
    for (const [items, file] of [[d.rules, () => d.file], [d.decisions, () => d.file], [d.questions, () => d.file], [d.expectations, e => e.file]]) {
      const seen = new Set()
      for (const i of items) { if (seen.has(i.id)) add('error', 'duplicate-number', file(i), i.line, `${d.id}.${i.id} is used twice`); seen.add(i.id) }
    }
    // @deck CLI.R25
    for (const r of d.rules) {
      if (r.depth > 2) add('error', 'rule-too-deep', d.file, r.line, `${d.id}.${r.id} has more than two levels`)
      else if (r.parent && !d.rules.some(x => x.id === r.parent)) add('error', 'orphan-rule', d.file, r.line, `${d.id}.${r.id} has no rule ${r.parent} above it`)
    }
    for (const x of d.decisions.filter(x => !x.removed && !x.signed)) add('error', 'no-signature', d.file, x.line, `${d.id}.${x.id} does not say who decided it and when`)
    if (d.risk && !['normal', 'high'].includes(d.risk)) add('error', 'bad-risk', d.file, 1, `${d.id}: unknown risk "${d.risk}"`)
    if (d.kind === 'design' && !d.risk && (RISKY.test([d.title, ...d.rules.map(r => r.text)].join(' ')) || d.code.some(c => RISKY_PATH.test(c)))) add('warning', 'maybe-high-risk', d.file, 1, `${d.id} may touch money, passwords, access or personal data, and has no risk`)
    if (d.status === 'approved' && d.risk === 'high' && project.engineers?.length && !project.engineers.some(e => person(e) === person(d.reviewer))) add('error', 'reviewer-not-engineer', d.file, 1, `${d.id} has risk: high, but ${d.reviewer || 'nobody'} is not in engineers`)
  }

  const known = new Map()
  for (const d of byId.values()) for (const i of [...d.rules, ...d.decisions, ...d.questions, ...d.expectations]) known.set(`${d.id}.${i.id}`, i)

  // @deck CLI.R29
  const from = inheritance(project, all)
  for (const d of byId.values()) {
    if (d.parent) {
      const p = byId.get(d.parent)
      if (!p || p === d || p.kind === 'shared') add('error', 'unknown-parent', d.file, 1, `${d.id}: there is no design or module ${d.parent}`)
      else if (p.kind === 'design' && p.parent === d.id) add('error', 'inheritance-cycle', d.file, 1, `${d.id} and ${p.id} are each other's parent`)
      else if (p.kind === 'design' && byId.get(p.parent)?.kind === 'design') add('error', 'too-deep', d.file, 1, `${d.id}: its parent ${p.id} has a parent feature too`)
    }
    for (const u of d.uses) if (byId.get(u)?.kind !== 'shared') add('error', 'unknown-uses', d.file, 1, `${d.id} uses ${u}, which is not in ${project.home}/_shared/`)
    const loop = (x, trail) => x.uses.some(u => u === d.id || (!trail.includes(u) && byId.get(u)?.kind === 'shared' && loop(byId.get(u), [...trail, u])))
    if (d.kind === 'shared' && loop(d, [d.id])) add('error', 'inheritance-cycle', d.file, 1, `${d.id} uses itself through uses`)
  }

  // @deck CLI.R30, CLI.R31
  for (const d of byId.values()) {
    const sources = from(d)
    for (const i of [...d.rules, ...d.decisions]) {
      if (i.removed) continue
      for (const [, x, n] of i.text.replace(i.depends ? DEPENDS : '', '').matchAll(FULL_ID)) {
        const id = `${x}.${n}`
        if (byId.has(x) && (!known.has(id) || known.get(id).removed)) add('error', 'unknown-reference', d.file, i.line, `${d.id}.${i.id} refers to ${id}, which ${known.has(id) ? 'was removed' : 'does not exist'}`)
      }
      const ex = i.exception
      if (!ex) continue
      const owner = byId.get(ex.of.split('.')[0])
      if (!owner || !sources.includes(owner)) add('error', 'exception-not-inherited', d.file, i.line, `${d.id}.${i.id} is an exception to ${ex.of}, which ${d.id} does not inherit`)
      if (!ex.reason) add('error', 'exception-no-reason', d.file, i.line, `${d.id}.${i.id} does not give a reason`)
      if (!ex.signed || !owner || person(ex.signed.name) !== person(owner.owner)) add('error', 'exception-not-signed', d.file, i.line, `${d.id}.${i.id} is not signed with a date by ${owner?.owner || 'the owner'} of ${ex.of.split('.')[0]}`)
      if (d.kind === 'design' && !i.expectations?.length) add('error', 'exception-without-expectation', d.file, i.line, `${d.id}.${i.id} is an exception and has no expectation`)
    }
    // @deck LINKS.R2, LINKS.R3
    for (const r of d.rules.filter(r => !r.removed)) for (const { id, ok } of r.depends) {
      const me = `${d.id}.${r.id}`, target = known.get(id)
      if (!ok) add('error', 'unknown-dependency', d.file, r.line, `${me} depends on "${id}", which is not the full ID of a rule`)
      else if (id === me) add('error', 'unknown-dependency', d.file, r.line, `${me} depends on itself`)
      else if (!target || target.removed) add('error', 'unknown-dependency', d.file, r.line, `${me} depends on ${id}, which ${target ? 'was removed' : 'does not exist'}`)
      else if (d.status === 'approved' && byId.get(id.split('.')[0]).status !== 'approved') add('warning', 'depends-on-draft', d.file, r.line, `${me} depends on ${id}, which is not approved`)
    }
    // @deck LINKS.R5.1, LINKS.R6, LINKS.R9
    if (d.status === 'approved') {
      const was = new Map([...d.depends.matchAll(/(\S+\.R\d+(?:\.\d+)?) ([0-9a-f]{12})/g)].map(m => [m[1], m[2]]))
      for (const [id, hash] of dependencyHashes(d, [...byId.values()])) for (const r of d.rules.filter(r => !r.removed && r.depends.some(x => x.id === id))) {
        if (!was.has(id)) add('warning', 'dependency-not-recorded', d.file, r.line, `${d.id}.${r.id} depends on ${id}, and this was not approved yet`)
        else if (was.get(id) !== hash) add('warning', 'dependency-changed', d.file, r.line, `${d.id}.${r.id} depends on ${id}, whose text changed after ${d.id} was approved`)
      }
    }
    // @deck CLI.R32
    if (d.kind === 'design' && d.status === 'approved') {
      const h = inheritedHash(sources)
      if (h && !d.inherits) add('warning', 'no-inherits', d.file, 1, `${d.id} does not record which inherited rules were approved`)
      else if (d.inherits && d.inherits !== h) add('error', 'inherited-changed', d.file, 1, `The inherited rules of ${d.id} changed after it was approved: it needs another review`)
    }
  }

  // @deck CLI.R26
  const lang = project.language || 'en', other = lang === 'en' ? 'uk' : 'en'
  for (const e of project.expects) {
    if (mismatched.has(e)) continue
    if (!byId.has(e.design)) add('error', 'unknown-design', e.file, 1, e.design ? `There is no design ${e.design}` : 'The file does not name its design')
    for (const i of e.items) {
      if (i.removed) continue
      if (!i.rules.length) add('error', 'expectation-without-rule', e.file, i.line, `${e.design}.${i.id} does not name its rule`)
      for (const r of i.rules) if (byId.has(e.design) && (!known.has(r) || known.get(r).removed)) add('error', 'unknown-rule', e.file, i.line, `${e.design}.${i.id} checks ${r}, which ${known.has(r) ? 'was removed' : 'does not exist'}`)
      const mine = wordsOf(i.text, lang)
      if (mine.length < 3 && wordsOf(i.text, other).length === 3) add('warning', 'mixed-language', e.file, i.line, `${e.design}.${i.id} uses the words of language ${other}, but deck.yaml says ${lang}`)
      else if (mine.length < 3) add('warning', 'incomplete-expectation', e.file, i.line, `${e.design}.${i.id} has no ${WORDS[lang].filter(w => !mine.includes(w)).join(', ')}`)
    }
  }

  // @deck CLI.R38
  for (const c of project.checks || []) {
    const last = new Map()
    for (const r of c.results) last.set(r.id, r)
    for (const r of last.values()) if (!r.works) add('warning', 'check-failed', c.file, r.line, `${c.design}.${r.id} does not work, says ${r.who}${r.note ? `: ${r.note}` : ''}`)
  }

  // @deck CLI.R5, CLI.R25
  for (const d of designs.filter(d => byId.get(d.id) === d)) {
    const live = d.status === 'approved' ? 'error' : 'warning'
    for (const r of d.rules.filter(r => !r.removed && !r.parent)) {
      const kids = d.rules.filter(c => c.parent === r.id && !c.removed)
      const open = kids.filter(c => !c.expectations.length)
      if (!r.expectations.length && (!kids.length || open.length)) add(live, 'rule-without-expectation', d.file, r.line, kids.length ? `${r.full} has no expectation, and neither has ${open.map(c => c.id).join(', ')}` : `${r.full} has no expectation`)
      if (d.status === 'approved' && !r.code.length && !(kids.length && kids.every(c => c.code.length))) add('warning', 'not-implemented', d.file, r.line, `${r.full} has no code yet`)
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
