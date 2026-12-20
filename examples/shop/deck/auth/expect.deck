---
design: AUTH
---

# Expectations: login

## E1 -> AUTH.R1
- **Given** an account
- **When** someone enters a wrong password
- **Then** login is refused

## E2 -> AUTH.R2
- **Given** 5 failed logins in a row
- **When** 1 minute has passed
- **Then** login is still locked, even with the correct password

## E3 -> AUTH.R3
- **Given** 4 failed logins in a row
- **When** the fifth one fails
- **Then** one email is sent to the owner of the account
