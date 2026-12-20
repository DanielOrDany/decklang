// @deck CLI.R13, CLI.R14, CLI.R15
// Collects the proofs that were asked for: approvals, test results, AI review.
import { confirmApprovals } from './github.mjs'
import { runTests } from './tests.mjs'
import { reviewRules } from './review.mjs'

export async function collect(project, { github, run, review, base, sdk } = {}) {
  const e = { issues: [] }
  if (github) { const r = await confirmApprovals(project, { base }); e.approvals = r.approvals; e.issues.push(...r.issues) }
  if (run) { const r = runTests(project); e.tests = r.states; e.testsPassed = r.passed; e.issues.push(...r.issues) }
  if (review) { const r = await reviewRules(project, { base, sdk }); e.verdicts = r.verdicts; e.issues.push(...r.issues) }
  return e
}
