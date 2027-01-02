// The only script of the site: the download counter and the feedback. Without it pages read and files download as before.
// @deck COMMUNITY.R13
const lang = document.documentElement.lang || 'en'

const ask = async (path, options) => {
  const r = await fetch(path, options)
  const data = await r.json().catch(() => ({}))
  return { ok: r.ok, ...data }
}

// @deck COMMUNITY.R1, COMMUNITY.R4, COMMUNITY.R16
const counter = document.querySelector('[data-downloads]')
const show = count => {
  if (!counter || !Number.isInteger(count)) return
  counter.querySelector('strong').textContent = count.toLocaleString(lang)
  counter.hidden = false
}
if (counter) ask(`/api/downloads?product=${counter.dataset.downloads}`).then(r => show(r.count), () => {})

// @deck COMMUNITY.R2, COMMUNITY.R5
// The link works by itself. The count goes beside it and never holds it up
document.addEventListener('click', event => {
  const link = event.target.closest?.('a[href]')
  if (!link || link.origin !== location.origin || !['/deck-starter.zip', '/DECK.md'].includes(link.pathname)) return
  ask('/api/downloads?product=deck', { method: 'POST', keepalive: true }).then(r => { if (counter?.dataset.downloads === 'deck') show(r.count) }, () => {})
})

const box = document.querySelector('[data-feedback]')
if (box) {
  const product = box.dataset.feedback, form = box.querySelector('form'), list = box.querySelector('.voices'), state = form.querySelector('[role=status]')

  // @deck COMMUNITY.R9, COMMUNITY.R10
  // textContent never runs or links anything
  const card = f => {
    const li = document.createElement('li'), text = document.createElement('p'), by = document.createElement('p'), name = document.createElement('b'), time = document.createElement('time')
    text.textContent = f.text
    name.textContent = f.name || list.dataset.anonymous
    time.dateTime = f.date
    time.textContent = new Date(f.date).toLocaleDateString(lang, { dateStyle: 'long' })
    by.append(name, ', ', time)
    li.append(text, by)
    return li
  }
  ask(`/api/feedback?product=${product}`).then(r => {
    if (!r.ok) return
    list.replaceChildren(...r.feedback.map(card))
    list.hidden = !r.feedback.length
    box.querySelector('.first').hidden = !!r.feedback.length
  }, () => {})

  // @deck COMMUNITY.R7, COMMUNITY.R8, COMMUNITY.R12
  form.hidden = false
  const button = form.querySelector('button')
  form.addEventListener('submit', async event => {
    event.preventDefault()
    const { name, text, website } = form.elements, length = [...text.value.trim()].length
    if (length < 10 || length > 1000) {
      state.textContent = form.dataset.length
      text.focus()
      return
    }
    button.disabled = true
    state.textContent = ''
    const r = await ask(`/api/feedback?product=${product}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: name.value, text: text.value, website: website.value })
    }).catch(() => ({ ok: false }))
    button.disabled = false
    state.textContent = r.ok ? form.dataset.sent : form.dataset[r.error] || form.dataset.failed
    if (r.ok) form.reset()
  })
}
