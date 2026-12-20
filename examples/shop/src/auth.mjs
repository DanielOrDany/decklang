const MAX_FAILS = 5
const LOCK_MS = 15 * 60 * 1000

// @deck SHOP-AUTH.R2
export function isLocked(user, now) {
  return user.fails >= MAX_FAILS && now < user.lastFail + LOCK_MS
}

// @deck SHOP-AUTH.R1
export function login(user, password, now) {
  if (isLocked(user, now)) return false
  // An example only: a real project compares password hashes
  if (password === user.password) { user.fails = 0; return true }
  user.fails += 1
  user.lastFail = now
  return false
}
