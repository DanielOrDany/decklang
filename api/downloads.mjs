import { SHOW_FROM, answer, db, fromThisSite, productOf, report } from './_community.mjs'

const RELEASES = 'https://api.github.com/repos/DanielOrDany/decklang/releases?per_page=100'

// @deck COMMUNITY.R3
export const editorTotal = releases => releases
  .filter(r => r.tag_name.startsWith('editor-v') && !r.draft)
  .flatMap(r => r.assets)
  .reduce((sum, a) => sum + a.download_count, 0)

async function editorCount() {
  const all = []
  for (let page = 1; page <= 10; page++) {
    const r = await fetch(`${RELEASES}&page=${page}`, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8000) })
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`)
    const some = await r.json()
    all.push(...some)
    if (some.length < 100) break
  }
  return editorTotal(all)
}

// @deck COMMUNITY.R2
async function deckCount() {
  const [row] = await db('downloads?product=eq.deck&select=count')
  if (!row) throw new Error('The counter of DECK is missing')
  return row.count
}

// @deck COMMUNITY.R16
const shown = count => ({ count: count >= SHOW_FROM ? count : null })

// @deck COMMUNITY.R1
export async function GET(request) {
  const product = productOf(request)
  if (!product) return answer({ error: 'product' }, 400)
  try {
    return product === 'editor' ? answer(shown(await editorCount()), 200, 1800) : answer(shown(await deckCount()), 200, 60)
  } catch (error) {
    // @deck COMMUNITY.R4
    report('downloads', error)
    return answer({ error: 'unavailable' }, 503)
  }
}

// @deck COMMUNITY.R2
// Only DECK is counted here. GitHub counts the editor
export async function POST(request) {
  if (!fromThisSite(request)) return answer({ error: 'origin' }, 403)
  if (productOf(request) !== 'deck') return answer({ error: 'product' }, 400)
  try {
    return answer(shown(await db('rpc/count_download', { method: 'POST', body: {} })))
  } catch (error) {
    report('downloads', error)
    return answer({ error: 'unavailable' }, 503)
  }
}
