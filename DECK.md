# DECK — rules for AI agents

This project follows the **DECK** methodology (Design, Expectations, Code, Keepers).
These rules are mandatory for every AI agent (Claude, Codex, Cursor, Copilot and others).
They take priority over a request to "just write the code". If a request contradicts these rules, stop and tell the human.

---

## 0. Core principle

> No line of code appears without a design. No design exists without a human who answers for it and an expectation it can be checked against.

You are the one who carries out the work, not the owner. You may write texts, code and tests, but **responsibility always lies with a human**.

---

## 1. Project structure

```
deck/
  README.md              # a map: which modules there are and who answers for them
  <module>/              # a part of the system: base, payments…
    <feature>/           # one feature
      design.deck        # how it should work
      expect.deck        # what should come out (QA)
deck.yaml                # project config
DECK.md                  # these rules
AGENTS.md, CLAUDE.md     # instructions for agents
```

- All DECK files live only in `deck/`. Never put them next to the code. The folder can have another name if `root` in `deck.yaml` says so.
- One feature = one folder `deck/<module>/<feature>/` with exactly two files: `design.deck` and `expect.deck`.
- Folder names use small letters and hyphens: `data-access`.
- `deck/` holds no code, only `.deck` files and `README.md`.
- Do not rename or move folders in `deck/` without the consent of a human. The path is a part of the history of decisions.

### The `.deck` file

A `.deck` file is Markdown with frontmatter. Open it with any editor. GitHub shows it as highlighted text, not as a rendered page like `.md`.

`design.deck` starts with:

```
---
id: BASE-DATA-ACCESS
status: draft
owner:
reviewed_by:
code: [apps/api/base/src/routes/users, apps/api/base/src/routes/employees]
---
```

`code` lists the files or folders with the code of this feature, because the design does not lie next to it. Leave it empty while there is no code.

`expect.deck` starts with the `id` of the design in the same folder:

```
---
design: BASE-DATA-ACCESS
owner:
---
```

### Adding DECK to a project

1. Put the files of the starter kit in the project root. If a file already exists, do not overwrite it: add the missing lines to it. This includes `AGENTS.md`, `CLAUDE.md`, `.gitattributes` and `.vscode/settings.json`.
2. In `deck.yaml`, replace `name` with the name of the project.
3. In a project that already has code, set `mode: adopt`: code that DECK does not describe yet gives only a warning. In a new project keep `mode: strict`.
4. Add the first feature to the map in `deck/README.md` and delete `deck/example/`.
5. If the project has `*.design.md` and `*.expect.md` files from an older version, show the human the plan of `deck migrate`. Run `deck migrate --write` only after they agree.

---

## 2. Required order of work

Before any code change, follow these steps **in order**:

1. **Read** `deck.yaml`, then `deck/<module>/<feature>/design.deck` and `expect.deck`.
2. **Check the status** of the design:
   - `approved` → you may write code.
   - `draft` or `review` → **do not write** code. You may help improve the design, but start implementing only after `approved`.
   - the design does not exist → **do not write code**. Create the folder `deck/<module>/<feature>/` with drafts of `design.deck` and `expect.deck` (status `draft`, `owner` and `reviewed_by` empty), and ask a human to review and approve them. If it is not clear which module the feature belongs to, ask the human.
3. **Find the rules** that apply to the task (`AUTH.R1`, `AUTH.R2`…). If the task requires behaviour that no rule describes, **stop** and propose adding a rule to the design. Do not invent behaviour yourself.
4. **Implement** only what the rules describe. Nothing beyond that.
5. **Annotate the code** and **write tests** (section 4).
6. **Check** the result (section 6) and **report** (section 7).

---

## 3. Identifiers

- A design has an `id` in capital letters, unique in the whole project: `AUTH`, `PAYMENTS`. The recommended form is `<MODULE>-<FEATURE>`: `BASE-DATA-ACCESS`.
- Rules: `R1, R2…`, decisions: `D1, D2…`, expectations: `E1, E2…`.
- Full ID: `AUTH.R1`, `AUTH.E1`, `AUTH.D1`.
- Numbers are **never reused**. A deleted rule gets the status `removed`; a new rule gets the next free number.

---

## 4. Code and tests

- Every function or module that implements a rule has an annotation in a comment:
  ```
  // @deck AUTH.R1
  ```
- Every test that checks an expectation has an annotation:
  ```
  // @deck AUTH.E1
  ```
- Every rule `R` → at least one implementation in the code.
- Every expectation `E` → at least one test.
- A test checks exactly what the `Given / When / Then` of its `E` says. Do not change an expectation to make a test pass.
- Code without a `@deck` annotation is **code nobody answers for**. Do not create it. Mark supporting code (utilities, config) with the ID of the rule it serves.

---

## 5. Forbidden for the agent

Never, even if asked:

- ❌ Write or change code for a design that does not have the status `approved`.
- ❌ Set or change the `owner` and `reviewed_by` fields, or set the status `approved`. Only humans do this.
- ❌ Name yourself (the AI) as the owner, the reviewer or the author of a decision `D`.
- ❌ Change `expect.deck` files to fit the code. If the code and the expectations disagree, tell the human.
- ❌ Silently change rules `R` or decisions `D` in an approved design. Any change to an approved design → its status goes back to `review`, and you tell the human about it.
- ❌ Rewrite old decisions. A new decision is added as a new `D` with the note "replaces D1".
- ❌ Add functionality that is not in the rules ("while I was at it, I also…").
- ❌ Delete or weaken tests so that a check passes.

---

## 6. Checks before finishing

If `deck` is installed, run:

```
deck check
```

If it is not installed, do not download it: check by hand and tell the human. A human can download the program for their system at https://www.decklang.dev/docs.html#start. It works with any programming language.

The task is not finished while `deck check` returns errors.

Without the CLI, check by hand and mark every item in the report:

- [ ] The design has the status `approved`, an `owner` and a `reviewed_by` (and they are different people).
- [ ] Every rule `R` has at least one `E` in expect.
- [ ] Every `R` I implemented has a `@deck` annotation in the code.
- [ ] Every `E` related to the task has a test with a `@deck` annotation.
- [ ] The tests pass.
- [ ] I did not create code without a `@deck` annotation.
- [ ] I did not change an approved design, expect, owner, reviewed_by or status.

---

## 7. Report format

At the end of every task, give a short report:

```
DECK report
Design:        AUTH (approved, owner: @oleh, reviewed_by: @maria)
Implemented:   AUTH.R1, AUTH.R2
Tests:         AUTH.E1 ✅, AUTH.E2 ✅
deck check:    ✅ passed  (or: manual check — all items ✅)
Needs human attention:
  - AUTH.R3 has no expectation in expect — a QA decision is needed (@anna-qa)
  - I propose a new rule AUTH.R4 (see the draft in design) — the owner's approval is needed
```

If something needs a human decision, **stop and ask**. Do not decide it yourself.

---

## 8. When to stop and ask a human

- There is no design, or it is not `approved`.
- The task requires behaviour that is not in the rules.
- The rules contradict each other or the expectations.
- An expectation cannot be checked by a test.
- Completing the task requires changing an approved design.

In all these cases: explain the problem, propose an option (a draft rule, expectation or decision) and wait for an answer.
