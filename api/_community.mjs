// Shared by the two functions of the site. The underscore keeps it from being an address of its own
import { createHmac } from 'node:crypto'

export const PRODUCTS = ['deck', 'editor']
// @deck COMMUNITY.R16
export const SHOW_FROM = 100
// @deck COMMUNITY.R9
export const SHOWN = 20

// @deck COMMUNITY.R13, COMMUNITY.R14
// The key lives only in the settings of the hosting
export async function db(path, { method = 'GET', body } = {}) {
  const { SUPABASE_URL: url, SUPABASE_SECRET_KEY: key } = process.env
  if (!url || !key) throw new Error('The database is not set up')
  const headers = { apikey: key, 'content-type': 'application/json' }
  if (key.startsWith('eyJ')) headers.authorization = `Bearer ${key}`
  const r = await fetch(`${url.replace(/\/+$/, '')}/rest/v1/${path}`, { method, headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error(`The database answered ${r.status}`)
  return r.json()
}

export const answer = (data, status = 200, seconds = 0) => Response.json(data, {
  status,
  headers: { 'cache-control': seconds ? `public, max-age=0, s-maxage=${seconds}` : 'no-store', 'x-content-type-options': 'nosniff' }
})

export const productOf = request => {
  const p = new URL(request.url).searchParams.get('product')
  return PRODUCTS.includes(p) ? p : null
}

// Other sites cannot send from the browsers of their visitors
export const fromThisSite = request => ['same-origin', null].includes(request.headers.get('sec-fetch-site'))

// @deck COMMUNITY.R15
// The address itself is never stored. Without the secret key nobody can guess it from the print
export function fingerprint(request) {
  const address = request.headers.get('x-real-ip') || 'unknown'
  return createHmac('sha256', process.env.SUPABASE_SECRET_KEY || '').update(`feedback ${address}`).digest('hex')
}

// The log gets the reason, never the text of a person
export const report = (where, error) => console.error(where, error.message)
