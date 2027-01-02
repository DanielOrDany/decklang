// A pretend Supabase and GitHub for the tests. Nothing here goes to the network
// @deck COMMUNITY.R13
export function backend() {
  const b = { rows: [], prints: [], deck: 0, releases: [], down: false, asked: [] }
  const json = (data, status = 200) => Response.json(data, { status })
  b.fetch = async (url, { body, headers } = {}) => {
    const u = new URL(url)
    b.asked.push({ url: String(url), headers, body })
    if (b.down) return json({}, 500)
    if (u.host === 'api.github.com') return json(u.searchParams.get('page') === '1' ? b.releases : [])
    const data = body && JSON.parse(body)
    if (u.pathname.endsWith('/rpc/count_download')) return json(++b.deck)
    if (u.pathname.endsWith('/downloads')) return json([{ count: b.deck }])
    if (u.pathname.endsWith('/rpc/send_feedback')) {
      if (b.prints.filter(p => p === data.p_print).length >= 3) return json(false)
      b.prints.push(data.p_print)
      b.rows.push({ id: b.rows.length + 1, product: data.p_product, name: data.p_name, text: data.p_text, status: 'new', created_at: new Date(Date.UTC(2027, 0, 1, 0, b.rows.length)).toISOString() })
      return json(true)
    }
    const is = k => u.searchParams.get(k).replace('eq.', '')
    return json(b.rows.filter(r => r.product === is('product') && r.status === is('status')).sort((a, c) => c.created_at.localeCompare(a.created_at)).slice(0, Number(u.searchParams.get('limit'))))
  }
  return b
}
