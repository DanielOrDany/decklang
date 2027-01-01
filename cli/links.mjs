// @deck LINKS.R1.2, LINKS.R1.3, LINKS.R4, LINKS.R7, LINKS.R8
// Which rules hold together: what a rule depends on and what depends on it. It only reads the project.
import { trace, inheritance, DeckError } from './core.mjs'

const T = {
  en: { depends: 'depends on', from: 'from', exception: 'exception to', inherited: 'inherited', on: 'depends on', affects: 'affects', direct: 'directly', indirect: 'through other rules', none: 'nothing', empty: 'No links yet', code: 'code', tests: 'tests', draft: 'draft', review: 'in review', approved: 'approved' },
  uk: { depends: 'залежить від', from: 'з правила', exception: 'виняток з', inherited: 'успадковане', on: 'залежить від', affects: 'від нього залежить', direct: 'прямо', indirect: 'через інші правила', none: 'нічого', empty: 'Зв\'язків ще немає', code: 'код', tests: 'тести', draft: 'чернетка', review: 'на рев\'ю', approved: 'схвалено' },
}
const FROM = /\((?:з|from)\s+([A-Z][A-Z0-9_-]*\.R\d+(?:\.\d+)?)\)/g
const parentOf = id => /^(.+\.R\d+)\.\d+$/.exec(id)?.[1]

// @deck LINKS.R7.2, LINKS.R7.3, LINKS.R7.4
// Every rule and every link of the project. An inherited link starts at a feature, all others at a rule
export function graph(project) {
  const all = trace({ ...project, designs: [...project.designs, ...(project.sets || [])] })
  const from = inheritance(project, all), nodes = new Map(), links = [], seen = new Set(), features = new Set()
  const places = list => [...new Map(list.map(x => [`${x.file}:${x.line}`, { file: x.file, line: x.line }])).values()]
  const first = all.filter(d => d.id && !features.has(d.id) && features.add(d.id))
  for (const d of first) {
    const base = { feature: d.id, file: d.file, status: d.status || 'draft' }
    nodes.set(d.id, { id: d.id, ...base, text: d.title, line: 1, code: [], tests: [] })
    for (const r of d.rules) if (!r.removed && !nodes.has(r.full)) nodes.set(r.full, { id: r.full, ...base, text: r.text, line: r.line, code: places(r.code), tests: places(r.tests) })
  }
  const link = (a, b, kind) => {
    const key = `${a} ${b} ${kind}`
    if (a !== b && nodes.has(a) && nodes.has(b) && !seen.has(key)) { seen.add(key); links.push({ from: a, to: b, kind }) }
  }
  for (const d of first) {
    for (const r of d.rules.filter(r => !r.removed)) {
      for (const x of r.depends) if (x.ok) link(r.full, x.id, 'depends')
      for (const [, x] of r.text.matchAll(FROM)) link(r.full, x, 'from')
      if (r.exception) link(r.full, r.exception.of, 'exception')
    }
    if (d.kind === 'design') for (const s of from(d)) for (const r of s.rules) if (!r.removed) link(d.id, r.full, 'inherited')
  }
  return { nodes, links }
}

// @deck LINKS.R7, LINKS.R7.1
// Both lists of one rule or feature. Direct links stand apart from those that go through other rules
export function linksOf(project, id) {
  const { nodes, links } = graph(project), start = nodes.get(id)
  if (!start) throw new DeckError(`There is no ${id.includes('.') ? 'rule' : 'design'} ${id}`)
  const own = id === start.feature ? [...nodes.keys()].filter(k => nodes.get(k).feature === id) : [id]
  const out = new Map(), into = new Map(), kids = new Map()
  const put = (map, key, value) => map.has(key) ? map.get(key).push(value) : map.set(key, [value])
  for (const l of links) { put(out, l.from, l); put(into, l.to, l) }
  for (const k of nodes.keys()) if (parentOf(k)) put(kids, parentOf(k), k)
  const starts = new Set(own)
  const rows = (map, side, near, far) => {
    const direct = new Map(), indirect = new Map()
    for (const o of own) for (const x of near(o)) for (const l of map.get(x) || []) direct.set(`${o} ${l[side]} ${l.kind}`, { ...nodes.get(l[side]), kind: l.kind, rule: o })
    // Inheritance is not followed further: those rules already act in the feature itself
    const found = new Set([...direct.values()].map(r => r.id)), queue = [...direct.values()].filter(r => r.kind !== 'inherited').map(r => r.id), been = new Set(queue)
    while (queue.length) for (const x of far(queue.shift())) for (const l of map.get(x) || []) {
      const to = l[side]
      if (l.kind === 'inherited' || been.has(to) || starts.has(to)) continue
      been.add(to); queue.push(to)
      if (!found.has(to)) indirect.set(to, { ...nodes.get(to), kind: l.kind })
    }
    return { direct: [...direct.values()], indirect: [...indirect.values()] }
  }
  // A dependency on a parent covers its children, so a child is reached through its parent too
  const down = x => [x, ...(kids.get(x) || [])], up = x => parentOf(x) ? [x, parentOf(x)] : [x]
  const feature = start.feature, mine = o => o === feature || id === feature ? [o] : [o, feature]
  return { id, dependsOn: rows(out, 'to', mine, down), affects: rows(into, 'from', up, up) }
}

export const linksData = project => { const g = graph(project); return { rules: [...g.nodes.values()], links: g.links } }

const short = s => s.length > 70 ? s.slice(0, 69).trimEnd() + '…' : s

// @deck LINKS.R7
export function showLinks(project, id) {
  const t = T[project.language] || T.en
  if (!id) return graph(project).links.map(l => `${l.from}  ${t[l.kind]}  ${l.to}`).join('\n') || t.empty
  const { dependsOn, affects } = linksOf(project, id), out = [id]
  const places = list => list.map(p => `${p.file}:${p.line}`).join(', ')
  for (const [title, side] of [[t.on, dependsOn], [t.affects, affects]]) {
    out.push('', `  ${title}:`)
    if (!side.direct.length && !side.indirect.length) out.push(`    ${t.none}`)
    for (const [name, rows] of [[t.direct, side.direct], [t.indirect, side.indirect]]) {
      if (rows.length) out.push(`    ${name}:`)
      for (const r of rows) {
        out.push(`      ${r.id}  (${t[r.kind]}${r.rule && r.rule !== id ? `, ${r.rule}` : ''})  ${short(r.text)}`, `        ${r.file}:${r.line} · ${t[r.status] || r.status}`)
        if (r.code.length) out.push(`        ${t.code}: ${places(r.code)}`)
        if (r.tests.length) out.push(`        ${t.tests}: ${places(r.tests)}`)
      }
    }
  }
  return out.join('\n')
}
