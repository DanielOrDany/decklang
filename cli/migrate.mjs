// @deck CLI.R23
// Moves the files of an older DECK into deck/<module>/<feature>/. The texts stay exactly as they are.
import fs from 'node:fs'
import path from 'node:path'
import { readProject } from './core.mjs'

// Folder names that say nothing about the part of the system
const GENERIC = new Set(['design', 'designs', 'expect', 'expects', 'src', 'lib', 'app', 'apps', 'packages', 'services', 'modules', 'features', 'routes', 'docs', 'deck'])
const kebab = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

// BASE-DATA-ACCESS gives base/data-access. A one-word id takes its module from the path
function target(design) {
  const [first, ...rest] = design.id.split('-').map(kebab).filter(Boolean)
  if (rest.length) return [first, rest.join('-')]
  const folders = design.file.split('/').slice(0, -1).map(kebab).filter(f => f && f !== first && !GENERIC.has(f))
  return [folders.at(-1) || first, first]
}

export function planMigration(dir) {
  const { root, home, designs, expects } = readProject(dir)
  const moves = [], problems = [], taken = new Map()
  const move = (from, to) => {
    if (taken.has(to)) problems.push({ file: from, message: `goes to the same place as ${taken.get(to)}` })
    else if (fs.existsSync(path.join(root, to))) problems.push({ file: from, message: `${to} already exists` })
    else moves.push({ from, to })
    taken.set(to, from)
  }
  const place = new Map(designs.filter(d => !d.old).map(d => [d.id, path.posix.dirname(d.file)]))
  for (const d of designs.filter(d => d.old)) {
    if (!/^[A-Z][A-Z0-9_-]*$/.test(d.id)) { problems.push({ file: d.file, message: 'has no id in capital letters' }); continue }
    const folder = [home, ...target(d)].join('/')
    if (!place.has(d.id)) place.set(d.id, folder)
    move(d.file, `${folder}/design.deck`)
  }
  for (const e of expects.filter(e => e.old)) {
    if (place.has(e.design)) move(e.file, `${place.get(e.design)}/expect.deck`)
    else problems.push({ file: e.file, message: e.design ? `there is no design ${e.design}` : 'does not name its design' })
  }
  return { root, moves, problems }
}

export function migrate({ root, moves }) {
  for (const { from, to } of moves) {
    const a = path.join(root, from), b = path.join(root, to)
    fs.mkdirSync(path.dirname(b), { recursive: true })
    fs.copyFileSync(a, b, fs.constants.COPYFILE_EXCL) // never over another file
    fs.rmSync(a)
    // Only folders that became empty are removed
    for (let d = path.dirname(a); d !== root && !fs.readdirSync(d).length; d = path.dirname(d)) fs.rmdirSync(d)
  }
}
