// @deck CLI.R10
// One HTML file that can be sent by email or opened in a meeting: no scripts, no external files.
import { trace, markStale, check, commit, group } from './core.mjs'

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const pct = (a, b) => b ? Math.round(a / b * 100) : 0

// @deck CLI.R12
export function ruleState(design, r, ev = {}) {
  const v = ev.verdicts?.get(r.full), results = r.expectations.map(e => ev.tests?.get(e.full))
  if (design.status !== 'approved') return r.code.length ? ['bad', 'Code before approval'] : ['wait', 'Waiting for approval']
  if (!r.expectations.length) return ['bad', 'No expectation']
  if (!r.code.length) return ['wait', 'Not implemented']
  if (r.expectations.some(e => !e.tests.length)) return ['bad', 'No test']
  if (results.includes('failed')) return ['bad', 'Test failed']
  if (results.some(x => x === 'missing' || x === 'skipped')) return ['bad', 'Test did not run']
  if (v?.code.verdict === 'breaks') return ['bad', 'Breaks the rule']
  if (v?.test.verdict === 'weak') return ['bad', 'Weak test']
  if (r.stale || r.expectations.some(e => e.stale)) return ['old', 'Stale']
  return ['good', results.length && results.every(x => x === 'passed') ? 'Tests pass' : 'Has tests']
}

export function buildReport(project, { base, strict, date = new Date(), link, repo, evidence = { issues: [] } } = {}) {
  const designs = markStale(project, trace(project)).map(d => ({ ...d, rules: d.rules.filter(r => !r.removed) }))
  const result = check(project, { base, strict, issues: evidence.issues })
  const rules = designs.flatMap(d => d.rules.map(r => ({ d, r, state: ruleState(d, r, evidence) })))
  const inCode = rules.filter(x => x.r.code.length).length
  const tested = rules.filter(x => x.r.expectations.length && x.r.expectations.every(e => e.tests.length)).length
  const stale = rules.filter(x => x.r.stale || x.r.expectations.some(e => e.stale)).length
  const unknown = rules.some(x => x.r.stale === null || x.r.expectations.some(e => e.stale === null))
  const bare = project.code.filter(f => f.required && !f.annotations.length)
  const groups = group(result.issues)
  const n = groups.filter(g => g.level === 'error').length
  const passing = rules.filter(x => x.r.expectations.length && x.r.expectations.every(e => evidence.tests?.get(e.full) === 'passed')).length
  const approval = d => { if (!evidence.approvals || d.status !== 'approved') return ''; const pr = evidence.approvals.get(d.id); return pr ? ` Confirmed on GitHub: ${repo ? `<a href="${esc(repo)}/pull/${pr}">#${pr}</a>` : `#${pr}`}.` : ' <b>Not confirmed on GitHub.</b>' }
  const result1 = { passed: 'passed', failed: 'failed', skipped: 'skipped', missing: 'did not run' }
  const opinion = r => { const v = evidence.verdicts?.get(r.full); return v ? `<p class="ai">AI review: ${esc(v.code.reason)}</p>` : '' }
  const place = x => { const t = `${esc(x.file)}:${x.line}`, u = link?.(x.file, x.line); return u ? `<a href="${esc(u)}">${t}</a>` : t }
  const places = a => a.length ? a.map(x => `<code>${place(x)}</code>`).join('<br>') : '<span class="none">none</span>'
  const card = (n, label, cls = '') => `<div class="${cls}"><b>${n}</b>${label}</div>`
  const rev = commit(project.root)

  const section = d => `<section>
<h2>${esc(d.title)} <small>${esc(d.id)}</small></h2>
<p class="who"><span class="tag ${d.status === 'approved' ? 'good' : 'wait'}">${esc(d.status || 'no status')}</span> Owner: <b>${esc(d.owner || 'nobody')}</b>. Reviewed by: <b>${esc(d.reviewer || 'nobody')}</b>.${approval(d)} <code>${esc(d.file)}</code></p>
${d.rules.length ? `<div class="scroll" tabindex="0"><table>
<thead><tr><th>Rule</th><th>State</th><th>Code</th><th>Expectations and tests</th></tr></thead>
<tbody>
${d.rules.map(r => { const [cls, label] = ruleState(d, r, evidence); return `<tr><td><b>${esc(r.id)}</b> ${esc(r.text)}${opinion(r)}</td><td data-l="State"><span class="tag ${cls}">${label}</span></td><td data-l="Code">${places(r.code)}</td><td data-l="Expectations and tests">${r.expectations.length ? r.expectations.map(e => `<p><b>${esc(e.id)}</b> ${places(e.tests)}${evidence.tests?.has(e.full) ? ` <b>${result1[evidence.tests.get(e.full)]}</b>` : ''}</p>`).join('') : '<span class="none">none</span>'}</td></tr>` }).join('\n')}
</tbody></table></div>` : '<p>This design has no rules yet.</p>'}
</section>`

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>DECK report: ${esc(project.name)}</title>
<style>
* { box-sizing: border-box; }
body { margin: 0; background: #CAF0F8; color: #03045E; font: 1rem/1.5 system-ui, sans-serif; overflow-wrap: break-word; }
header, main { max-width: 72rem; margin: 0 auto; padding: 2rem 1.25rem; }
main { padding-top: 0; }
h1 { margin: 0; font-size: 2.2rem; line-height: 1.15; }
h2 { margin: 0 0 .5rem; font-size: 1.5rem; }
h2 small { color: #0077B6; }
header p { margin: .5rem 0 0; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(9.5rem, 1fr)); gap: .75rem; margin-bottom: 1.25rem; }
.cards div { padding: 1rem 1.25rem; border-radius: 1rem; background: #03045E; color: #FFFFFF; }
.cards b { display: block; font-size: 2.2rem; line-height: 1.2; }
section { margin-bottom: 1.25rem; padding: 1.5rem; border-radius: 1rem; background: #FFFFFF; }
.who { margin: 0 0 1rem; }
.scroll { overflow-x: auto; }
table { width: 100%; min-width: 46rem; border-collapse: collapse; }
th, td { padding: .7rem .75rem .7rem 0; border-top: 1px solid #90E0EF; text-align: left; vertical-align: top; }
th { border: 0; font-size: .9rem; }
td:first-child { width: 42%; }
td p { margin: 0 0 .35rem; }
code { font: .88em ui-monospace, Menlo, Consolas, monospace; }
a { color: #023E8A; }
.tag { display: inline-block; padding: .1rem .65rem; border: 2px solid #03045E; border-radius: 1rem; font-size: .88rem; font-weight: 600; }
.good { background: #ADE8F4; }
.wait { background: #FFFFFF; border-style: dashed; }
.old { background: #48CAE4; }
.bad { background: #03045E; color: #FFFFFF; }
.none { color: #0077B6; }
li { margin-bottom: .4rem; }
.problems { margin: 0; padding: 0; list-style: none; }
.problems li { padding: .8rem 0; border-top: 1px solid #90E0EF; }
.ai { margin: .35rem 0 0; color: #023E8A; }
@media (max-width: 46rem) {
  table { min-width: 0; }
  thead { display: none; }
  tr, td, td:first-child { display: block; width: auto; }
  tr { padding: .75rem 0; border-top: 1px solid #90E0EF; }
  td { padding: .25rem 0; border: 0; }
  td[data-l]::before { content: attr(data-l) ": "; font-size: .9rem; font-weight: 600; }
}
@media print { body { background: #FFFFFF; } section { padding: 0; } .tag, .cards div { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
</style>
</head>
<body>
<header>
<h1>DECK report: ${esc(project.name)}</h1>
<p>${esc(date.toISOString().slice(0, 10))}${rev ? `, commit ${esc(rev)}` : ''}. <b>${n ? `${n} ${n === 1 ? 'error' : 'errors'}` : 'No errors'}.</b></p>
</header>
<main>
<div class="cards">
${card(rules.length, rules.length === 1 ? 'rule' : 'rules')}
${card(pct(inCode, rules.length) + '%', `in code (${inCode} of ${rules.length})`)}
${evidence.tests?.size ? card(pct(passing, rules.length) + '%', `tests pass (${passing} of ${rules.length})`) : card(pct(tested, rules.length) + '%', `have tests (${tested} of ${rules.length})`)}
${card(unknown ? '?' : stale, unknown ? 'stale: no full git history' : 'stale')}
${card(bare.length, 'files without a rule')}
</div>
${groups.length ? `<section>
<h2>Problems</h2>
<ul class="problems">
${groups.map(g => `<li><span class="tag ${{ error: 'bad', warning: 'wait', notice: 'old' }[g.level]}">${{ error: 'Error', warning: 'Warning', notice: 'Confirm' }[g.level]}</span> <b>${esc(g.message)}</b>${g.detail ? `<br>${esc(g.detail)}` : ''}<br>Fix: ${esc(g.fix)}<br><code>${g.places.map(place).join('<br>')}</code></li>`).join('\n')}
</ul>
</section>` : ''}
${designs.map(section).join('\n')}
<p>Stale: the rule changed after its code.${evidence.tests ? '' : ' The tests were not run.'}${evidence.approvals ? '' : ' The approvals were not checked on GitHub.'}${evidence.verdicts ? ' AI review can be wrong. A human has the last word.' : ''}</p>
</main>
</body>
</html>
`
}
