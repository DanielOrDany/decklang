import test from 'node:test'
import assert from 'node:assert/strict'
import { login } from './auth.mjs'

const anna = () => ({ password: 'right', fails: 0, lastFail: 0 })

// @deck SHOP-AUTH.E1
test('a wrong password is refused', () => {
  assert.equal(login(anna(), 'wrong', 0), false)
  assert.equal(login(anna(), 'right', 0), true)
})

// @deck SHOP-AUTH.E2
test('still locked after 1 minute', () => {
  const user = anna()
  for (let i = 0; i < 5; i++) login(user, 'wrong', 0)
  assert.equal(login(user, 'right', 60_000), false)
  assert.equal(login(user, 'right', 15 * 60_000), true)
})
