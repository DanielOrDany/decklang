// @deck CLI.R13
// Asks GitHub who really approved a design.
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { DeckError, git, readBase } from './core.mjs'

const LOGIN = /^[a-z\d](?:-?[a-z\d]){0,38}$/i
const login = s => s.replace(/^@/, '')
const same = (a, b) => a.toLowerCase() === b.toLowerCase()

export function connect(project, env = process.env) {
  let token = env.INPUT_TOKEN || env.GH_TOKEN || env.GITHUB_TOKEN
  if (!token) try { token = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { /* no gh */ }
  const repo = env.GITHUB_REPOSITORY || /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\s*$/.exec(git(project.root, ['remote', 'get-url', 'origin']) || '')?.[1]
  if (!token) throw new DeckError('No GitHub token. Run "gh auth login" or set GH_TOKEN')
  if (!repo) throw new DeckError('This folder has no GitHub repository')
  let pr = null
  if (env.GITHUB_EVENT_PATH && fs.existsSync(env.GITHUB_EVENT_PATH)) {
    const p = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, 'utf8')).pull_request
    if (p) pr = { number: p.number, head: p.head.sha, author: p.user }
  }
  const api = env.GITHUB_API_URL || 'https://api.github.com'
  const get = async path => {
    let r
    try { r = await fetch(`${api}/repos/${repo}/${path}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'deck-check' }, signal: AbortSignal.timeout(20000) }) } catch (e) { throw new DeckError(`GitHub does not answer: ${e.message}`) }
    if (r.status === 404) return null
    if (!r.ok) throw new DeckError(`GitHub answered ${r.status}. The token needs to read contents and pull requests`)
    return r.json()
  }
  return { get, pr }
}

async function pullReviews(get, number) {
  const all = []
  for (let page = 1; ; page++) {
    const part = await get(`pulls/${number}/reviews?per_page=100&page=${page}`)
    if (!part) throw new DeckError(`Cannot read the reviews of pull request ${number}. The token needs pull-requests: read`)
    all.push(...part)
    if (part.length < 100) return all
  }
}

export async function confirmApprovals(project, { base, env = process.env } = {}) {
  const { get, pr } = connect(project, env)
  const { root } = project
  const prefix = (git(root, ['rev-parse', '--show-prefix']) || '').trim()
  const changed = pr && base ? readBase(project, base).changed : new Set()
  const approvals = new Map(), issues = []
  const reviewsOf = new Map()

  for (const d of project.designs.filter(d => d.status === 'approved')) {
    const files = [d.file, ...project.expects.filter(e => e.design === d.id).map(e => e.file)]
    const inThisPr = files.some(f => changed.has(f))
    const level = inThisPr ? 'error' : 'warning'
    const no = (code, message) => issues.push({ level, code, file: d.file, line: 1, message })
    const people = [login(d.owner), login(d.reviewer)]
    if (!people.every(p => LOGIN.test(p))) { no('not-a-login', `${d.id}: owner or reviewed_by is not a GitHub login`); continue }
    const [owner, reviewer] = people

    let pull = pr
    if (!inThisPr) {
      const last = git(root, ['log', '-1', '--format=%H', '--', ...files])?.trim()
      const found = last && await get(`commits/${last}/pulls`)
      const merged = found?.find(p => p.merged_at)
      pull = merged && { number: merged.number, author: merged.user }
    }
    if (!pull) { no('not-confirmed', `${d.id} was approved without a pull request`); continue }
    if (!reviewsOf.has(pull.number)) reviewsOf.set(pull.number, await pullReviews(get, pull.number))

    // The last decision of this person counts, and only for the text they saw
    const approvedBy = async who => {
      const own = reviewsOf.get(pull.number).filter(r => r.user && r.user.type === 'User' && same(r.user.login, who) && ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state))
      const last = own.at(-1)
      if (last?.state !== 'APPROVED') return false
      for (const f of files) {
        const now = (inThisPr && git(root, ['rev-parse', '--verify', '--quiet', `${pr.head}:./${f}`]) || git(root, ['rev-parse', '--verify', '--quiet', `HEAD:./${f}`]))?.trim()
        const seen = await get(`contents/${(prefix + f).split('/').map(encodeURIComponent).join('/')}?ref=${last.commit_id}`)
        if (!now || seen?.sha !== now || git(root, ['status', '--porcelain', '--', f])) return false
      }
      return true
    }
    // GitHub lets nobody approve their own pull request, so for an author who approves alone opening it is the confirmation
    const opened = pull.author?.type === 'User' && same(pull.author.login, owner)
    if (!(opened && same(reviewer, owner)) && !await approvedBy(reviewer)) { no('not-confirmed', `@${reviewer} has not approved the current text of ${d.id} on GitHub`); continue }
    if (!opened && !await approvedBy(owner)) { no('owner-not-confirmed', `@${owner} has not confirmed ${d.id} on GitHub`); continue }
    approvals.set(d.id, pull.number)
  }
  return { approvals, issues }
}
