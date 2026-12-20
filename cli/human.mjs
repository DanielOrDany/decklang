// @deck CLI.R33, CLI.R34, CLI.R35, CLI.R37, CLI.R38
// Commands for people: what applies to a feature, how far each feature is, approval, new features and manual checks.
import fs from 'node:fs'
import path from 'node:path'
import { trace, inheritance, inheritedHash, check, signature, DeckError, WORDS } from './core.mjs'
import { recipe, RECIPES } from './recipes.mjs'

const T = {
  en: {
    draft: 'draft', review: 'in review', approved: 'approved', working: 'approved · in progress', risk: 'risk', normal: 'normal', high: 'high', unset: 'not set',
    owner: 'owner', reviewer: 'reviewer', nobody: 'nobody', from: 'from', own: 'own', exceptions: 'exceptions',
    expectations: 'expectations', covered: (a, b) => `${a} of ${b} rules covered`, questions: 'questions', open: n => `${n} without an answer`, none: 'none',
    engineer: 'risk high, an engineer must review it', errors: n => `${n} ${n === 1 ? 'error' : 'errors'} in deck check`,
    check: 'Check', first: 'First', act: 'Do', expect: 'Expect', nothing: 'nothing', works: 'works', fails: 'fails',
    ask: id => `Does ${id} work? [y/n] `, yes: /^y/i, what: 'What is wrong? ',
  },
  uk: {
    draft: 'чернетка', review: 'на рев\'ю', approved: 'схвалено', working: 'схвалено · в роботі', risk: 'ризик', normal: 'звичайний', high: 'високий', unset: 'не вказано',
    owner: 'власник', reviewer: 'рецензент', nobody: 'немає', from: 'з', own: 'власні', exceptions: 'винятки',
    expectations: 'очікування', covered: (a, b) => `${a} з ${b} правил покрито`, questions: 'питання', open: n => `${n} без відповіді`, none: 'немає',
    engineer: 'ризик високий, потрібен рецензент-інженер', errors: n => `помилок у deck check: ${n}`,
    check: 'Перевірка', first: 'Спершу', act: 'Зроби', expect: 'Має бути', nothing: 'нічого', works: 'працює', fails: 'не працює',
    ask: id => `${id} працює? [т/н] `, yes: /^[тy]/i, what: 'Що не так? ',
  },
}
const person = s => String(s).toLowerCase().replace(/^@/, '').trim()

export function model(project) {
  const all = trace({ ...project, designs: [...project.designs, ...project.sets] })
  const byId = new Map()
  for (const d of all) if (d.id && !byId.has(d.id)) byId.set(d.id, d)
  return { all, byId, from: inheritance(project, all), t: T[project.language] || T.en }
}

function find(project, id) {
  const m = model(project), d = m.byId.get(id)
  if (!d) throw new DeckError(`There is no design ${id}`)
  return { ...m, d }
}

// A rule as a few words: "R1 Client sees only free time"
const label = r => {
  const words = r.text.replace(/\((?:з|from)\s+[A-Z][\w-]*\.[RD][\d.]+\)/g, '').replace(/[.:;,]+$/, '').trim().split(/\s+/)
  return `${r.id} ${words.slice(0, 4).join(' ').replace(/[.:;,]+$/, '')}${words.length > 4 ? '…' : ''}`
}
const top = d => d.rules.filter(r => !r.removed && !r.parent)
const kids = (d, r) => d.rules.filter(c => c.parent === r.id && !c.removed)
const covered = (d, r) => r.expectations.length > 0 || (kids(d, r).length > 0 && kids(d, r).every(c => c.expectations.length))
const mark = (status, t) => status === 'approved' ? ['🟢', t.approved] : ['⚪', t[status] || t.draft]

// @deck CLI.R33
export function show(project, id) {
  const { d, from, t } = find(project, id)
  const [icon, word] = mark(d.status, t)
  const out = [`${d.id} — ${d.title}        ${icon} ${word} · ${t.risk}: ${t[d.risk] || t.unset}`, `  ${t.owner}: ${d.owner || t.nobody} · ${t.reviewer}: ${d.reviewer || t.nobody}`, '']
  const rows = from(d).map(s => [`${t.from} ${s.id}:`, top(s).map(label).join(' · ') || t.none])
  const own = top(d).filter(r => !r.exception), ex = top(d).filter(r => r.exception)
  rows.push([`${t.own}:`, own.map(r => label(r) + (kids(d, r).length ? ` (${kids(d, r).length})` : '')).join(' · ') || t.none])
  if (ex.length) rows.push([`${t.exceptions}:`, ex.map(label).join(' · ')])
  const w = Math.max(...rows.map(r => r[0].length)) + 2
  for (const [k, v] of rows) out.push(`  ${k.padEnd(w)}${v}`)
  out.push('')
  if (d.kind === 'design') {
    const n = top(d).filter(r => covered(d, r)).length, all = top(d).length
    out.push(`  ${(t.expectations + ':').padEnd(w)}${t.covered(n, all)} ${n === all ? '✅' : '⚠️'}`)
  }
  const q = d.questions.filter(q => !q.removed && !q.answered).length
  out.push(`  ${(t.questions + ':').padEnd(w)}${q ? `${t.open(q)} ❓` : t.none}`)
  return out.join('\n')
}

const lastChecks = (project, d) => {
  const folder = path.posix.dirname(d.file), last = new Map()
  for (const c of project.checks.filter(c => path.posix.dirname(c.file) === folder)) for (const r of c.results) last.set(r.id, r)
  return last
}

// @deck CLI.R34
export function status(project) {
  const { all, t } = model(project)
  const result = check(project)
  const features = all.filter(d => d.kind === 'design' && !d.old).sort((a, b) => a.id < b.id ? -1 : 1)
  if (!features.length) return t.none
  const w = Math.max(...features.map(d => d.id.length)) + 3
  return features.map(d => {
    const folder = path.posix.dirname(d.file) + '/'
    const errors = result.issues.filter(i => i.level === 'error' && (i.file === d.file || i.file.startsWith(folder))).length
    const checks = lastChecks(project, d)
    const verified = d.expectations.filter(e => !e.removed).every(e => e.tests.length || checks.get(e.id)?.works)
    let [icon, word] = d.status === 'approved' ? (verified ? ['🟢', t.approved] : ['🟡', t.working]) : mark(d.status, t)
    if (errors) [icon, word] = ['🔴', `${word} · ${t.errors(errors)}`]
    if (d.status !== 'approved' && d.risk === 'high') word += ` · ⚠️ ${t.engineer}`
    return `${icon} ${d.id.padEnd(w)}${word}`
  }).join('\n')
}

// Writes keys into the frontmatter and keeps everything else as it was
export function setMeta(text, values) {
  const nl = text.includes('\r\n') ? '\r\n' : '\n', bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const lines = text.slice(bom.length).split(/\r?\n/)
  if (lines[0].trim() !== '---') throw new DeckError('The file has no frontmatter')
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---')
  if (end < 0) throw new DeckError('The frontmatter is not closed with ---')
  const quote = v => /^[\w .'-]+$/u.test(v) && !/^\s|\s$/.test(v) ? v : JSON.stringify(v)
  for (const [k, v] of Object.entries(values)) {
    const at = lines.findIndex((l, i) => i > 0 && i < end && new RegExp(`^${k}\\s*:`).test(l))
    const line = `${k}: ${quote(v)}`
    if (at > 0) lines[at] = line
    else lines.splice(lines.findIndex((l, i) => i > 0 && l.trim() === '---'), 0, line)
  }
  return bom + lines.join(nl)
}

// @deck CLI.R35
// Only a human runs this: the command line asks them to type the id first
export function approve(project, id, name, today = new Date().toISOString().slice(0, 10)) {
  const { d, from } = find(project, id)
  const no = reason => ({ ok: false, reason })
  if (!name?.trim()) return no('Say who approves it: --as <name>')
  if (!d.owner) return no(`${id} has no owner yet. The owner writes their name in owner first`)
  if (person(name) === person(d.owner)) return no(`${name} is the owner of ${id}. Another person must review it`)
  const open = d.questions.filter(q => !q.removed && !q.answered)
  if (open.length) return no(`${id} has questions without an answer: ${open.map(q => q.id).join(', ')}`)
  if (d.risk === 'high' && !project.engineers.some(e => person(e) === person(name))) return no(`${id} has risk: high. Only a person from engineers in deck.yaml can approve it${project.engineers.length ? ` (${project.engineers.join(', ')})` : ', and the list is empty'}`)
  const folder = d.kind === 'design' ? path.posix.dirname(d.file) + '/' : null
  const ignore = new Set(['not-approved', 'inherited-changed', 'no-reviewer', 'self-review'])
  const errors = check(project).issues.filter(i => i.level === 'error' && !ignore.has(i.code) && (i.file === d.file || (folder && i.file.startsWith(folder))))
  if (errors.length) return no(`Fix these first:\n${errors.slice(0, 5).map(e => `  ${e.message} (${e.file}:${e.line})`).join('\n')}`)
  const values = { status: 'approved', reviewed_by: name.trim(), approved: today }
  const h = d.kind === 'design' ? inheritedHash(from(d)) : ''
  if (h) values.inherits = h
  const file = path.join(project.root, d.file)
  return { ok: true, file, text: setMeta(fs.readFileSync(file, 'utf8'), values) }
}

// @deck CLI.R37
export function create(project, where, recipeName) {
  const parts = String(where || '').replace(/\/+$/, '').split('/')
  if (!where || parts.length > 2 || !parts.every(p => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(p))) throw new DeckError('Write <feature> or <module>/<feature> in small letters with hyphens, such as booking/create')
  if (recipeName && !RECIPES.includes(recipeName)) throw new DeckError(`There is no recipe "${recipeName}". There are: ${RECIPES.join(', ')}`)
  const dir = path.join(project.root, project.home, ...parts)
  for (const f of ['design.deck', 'expect.deck']) if (fs.existsSync(path.join(dir, f))) throw new DeckError(`${project.home}/${parts.join('/')}/${f} already exists`)
  const id = parts.join('-').toUpperCase()
  const files = recipe(recipeName, project.language, id)
  fs.mkdirSync(dir, { recursive: true })
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), text, { flag: 'wx' })
  return { id, files: Object.keys(files).map(f => `${project.home}/${parts.join('/')}/${f}`) }
}

// Splits "Коли: a Дія: b Результат: c" or "Given a When b Then c" into its three parts
function steps(text) {
  for (const lang of Object.keys(WORDS)) {
    const [g, w, th] = WORDS[lang], sep = lang === 'uk' ? '\\s*:' : '\\b:?'
    const m = new RegExp(`(?<!\\p{L})${g}${sep}\\s*(.*?)\\s*(?<!\\p{L})${w}${sep}\\s*(.*?)\\s*(?<!\\p{L})${th}${sep}\\s*(.*)$`, 'iu').exec(text)
    if (m) return m.slice(1).map(x => x.trim())
  }
  return null
}

// @deck CLI.R38
export function checklist(project, id) {
  const { d, t } = find(project, id)
  const local = r => r.startsWith(d.id + '.') ? r.slice(d.id.length + 1) : r
  return d.expectations.filter(e => !e.removed).map(e => {
    const s = steps(e.text)
    const head = `✅ ${t.check} ${e.id}${e.rules.length ? ` → ${e.rules.map(local).join(', ')}` : ''}`
    if (!s) return `${head}\n${e.text}`
    const [given, when, then] = s
    return [head, `${t.first}: ${given}`, `${t.act}: ${/^[—–-]?$/.test(when) ? t.nothing : when}`, `${t.expect}: ${then}`].join('\n')
  }).join('\n\n')
}

export function record(project, id, name, results, today = new Date().toISOString().slice(0, 10)) {
  const { d, t } = find(project, id)
  if (d.kind !== 'design') throw new DeckError(`${id} is not a feature`)
  if (!name?.trim()) throw new DeckError('Say who checked it: --as <name>')
  const ids = new Set(d.expectations.filter(e => !e.removed).map(e => e.id))
  const lines = results.map(r => {
    if (!ids.has(r.id)) throw new DeckError(`${id} has no expectation ${r.id}`)
    return `- ${today} · ${name.trim().replace(/·/g, '')} · ${r.id} · ${r.works ? t.works : `${t.fails}${r.note ? `: ${r.note.replace(/\s+/g, ' ')}` : ''}`}`
  })
  const file = path.join(path.dirname(path.join(project.root, d.file)), 'checks.deck')
  const head = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\s*$/, '\n') : `---\ndesign: ${d.id}\n---\n\n# ${project.language === 'uk' ? 'Перевірки' : 'Checks'}\n\n`
  fs.writeFileSync(file, head + lines.join('\n') + '\n')
  return path.relative(project.root, file).replaceAll('\\', '/')
}

export const words = project => T[project.language] || T.en
export { signature }
