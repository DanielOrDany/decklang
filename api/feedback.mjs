import { SHOWN, answer, db, fingerprint, fromThisSite, productOf, report } from './_community.mjs'

const LONGEST = 20000

// @deck COMMUNITY.R6, COMMUNITY.R8, COMMUNITY.R9, COMMUNITY.R17
export async function GET(request) {
  const product = productOf(request)
  if (!product) return answer({ error: 'product' }, 400)
  try {
    const list = await db(`feedback?product=eq.${product}&status=eq.published&select=name,text,created_at&order=created_at.desc,id.desc&limit=${SHOWN}`)
    return answer({ feedback: list.map(f => ({ name: f.name, text: f.text, date: f.created_at })) }, 200, 60)
  } catch (error) {
    report('feedback', error)
    return answer({ error: 'unavailable' }, 503)
  }
}

const clean = value => typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replaceAll('\0', '').trim() : ''

// @deck COMMUNITY.R7
export function read(body) {
  const text = clean(body?.text), name = clean(body?.name).replace(/\s+/g, ' '), length = [...text].length
  if (length < 10 || length > 1000 || [...name].length > 60) return null
  return { text, name: name || null }
}

export async function POST(request) {
  if (!fromThisSite(request) || !request.headers.get('content-type')?.startsWith('application/json')) return answer({ error: 'origin' }, 403)
  const product = productOf(request)
  if (!product) return answer({ error: 'product' }, 400)
  let body
  try {
    const raw = await request.text()
    body = raw.length > LONGEST ? null : JSON.parse(raw)
  } catch {
    body = null
  }
  // @deck COMMUNITY.R11
  // People do not see this field. A program that fills it in hears "sent", and nothing is kept
  if (body?.website) return answer({ sent: true }, 201)
  const feedback = read(body)
  if (!feedback) return answer({ error: 'length' }, 400)
  try {
    const sent = await db('rpc/send_feedback', { method: 'POST', body: { p_product: product, p_name: feedback.name, p_text: feedback.text, p_print: fingerprint(request) } })
    return sent ? answer({ sent: true }, 201) : answer({ error: 'often' }, 429)
  } catch (error) {
    report('feedback', error)
    return answer({ error: 'unavailable' }, 503)
  }
}
