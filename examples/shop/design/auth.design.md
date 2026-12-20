---
id: AUTH
status: approved
owner: "@oleh"
reviewed_by: "@maria"
---

# Login

## Why
Protect accounts from password guessing.

## Rules
- **R1.** Login works only with the correct email and password.
- **R2.** After 5 failed logins in a row, login is locked for 15 minutes.
- **R3.** The owner of the account gets an email when login is locked.

## Decisions
- **D1.** We lock the account, not the IP: an office shares one address. Decided by: @oleh
