# DECK — rules for AI agents

This project follows the **DECK** methodology (Design, Expectations, Code, Keepers).
These rules are mandatory for every AI agent (Claude, Codex, Cursor, Copilot and others).
They take priority over a request to "just write the code". If a request contradicts these rules, stop and tell the human.

---

## 0. Core principle

> No line of code appears without a design. No design exists without a human who answers for it and an expectation it can be checked against.

You are the one who carries out the work, not the owner. You may write texts, code and tests, but **responsibility always lies with a human**.

Any human may approve a design, its author and owner too. When the owner and the reviewer are the same person, `deck show` and the report say "approved alone". A project may limit who approves a design with `risk: high`: it lists these people in `engineers` in `deck.yaml`. The owner and the reviewer are never an AI.

---

## 1. Project structure

```
deck/
  README.md              # a map: which features there are and who answers for them
  project.deck           # rules for the whole project (optional)
  _shared/pii.deck       # shared rules a feature can use (optional)
  <feature>/             # one feature
    design.deck          # how it should work
    expect.deck          # what should come out (QA)
    checks.deck          # what people found when they checked it (optional)
deck.yaml                # project config
DECK.md                  # these rules
AGENTS.md, CLAUDE.md     # instructions for agents
```

- All DECK files live only in `deck/`. Never put them next to the code. The folder can have another name if `root` in `deck.yaml` says so.
- One feature = one folder `deck/<feature>/` with exactly two files: `design.deck` and `expect.deck`.
- A large project can group features by module: `deck/<module>/<feature>/`, for example `deck/billing/refunds/`. A feature folder never holds another feature.
- Folder names use small letters and hyphens: `data-access`.
- `deck/` holds no code, only `.deck` files and `README.md`. Besides a feature folder, it may hold `project.deck`, `<module>/module.deck` and `_shared/*.deck` (section 10).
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

1. **Read** `deck.yaml`, then `deck/<feature>/design.deck` and `expect.deck`.
2. **Check the status** of the design:
   - `approved` → you may write code.
   - `draft` or `review` → **do not write** code. You may help improve the design, but start implementing only after `approved`.
   - Work on code starts when a human **approves**, not when they save a file. When the rules of an approved design change, its status goes back to `review`, and the changed rules wait for a new approval.
   - the design does not exist → **do not write code**. Create the folder `deck/<feature>/` with drafts of `design.deck` and `expect.deck` (status `draft`, `owner` and `reviewed_by` empty), and ask a human to review and approve them. If the project has modules and it is not clear which one the feature belongs to, ask the human.
3. **Find the rules** that apply to the task (`AUTH.R1`, `AUTH.R2`…). If the task requires behaviour that no rule describes, **stop** and propose adding a rule to the design. Do not invent behaviour yourself.
4. **Implement** only what the rules describe. Nothing beyond that.
5. **Annotate the code** and **write tests** (section 4).
6. **Check** the result (section 6) and **report** (section 7).

When several agents work at the same time, each one takes one approved feature. Two agents never change the same code at once: if the `code` paths of two features overlap, or one of them is empty, the second agent waits.

---

## 3. Identifiers

- A design has an `id` in capital letters, unique in the whole project: `AUTH`, `PAYMENTS`. The recommended form is `<FEATURE>`, or `<MODULE>-<FEATURE>` in a project with modules: `BASE-DATA-ACCESS`.
- Rules: `R1, R2…` and their children `R1.1`, decisions: `D1, D2…`, questions: `Q1, Q2…`, expectations: `E1, E2…`.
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
- ❌ Run `deck approve`, sign an exception or write results into `checks.deck`.
- ❌ Remove the mark `(agent)` from your own proposal.

---

## 6. Checks before finishing

If `deck` is installed, run:

```
deck check
```

If it is not installed, do not download it: check by hand and tell the human. A human can download the program for their system at https://www.decklang.dev/docs.html#start. It works with any programming language.

The task is not finished while `deck check` returns errors.

Without the CLI, check by hand and mark every item in the report:

- [ ] The design has the status `approved`, an `owner` and a `reviewed_by` (two humans, or one).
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

---

## 9. The format

```
---
id: BOOKING-CREATE
status: draft
owner: Olha
reviewed_by:
risk: normal          # or high: money, passwords, access, personal data
parent: BOOKING       # optional: the module or feature it belongs to
uses: [PII]           # optional: shared rules from deck/_shared/
code: [src/booking]
---

## Rules
R1. The client sees only free time.
  R1.1. Taken time is not shown at all.
  R1.2. Time less than 2 hours ahead is not shown (from BOOKING.R1).
R2. (removed) Old rule.

## Decisions
D1. SMS, not email, because clients read SMS more often. — Olha, 20.12.2026

## Questions
Q1. Do we remind the client a day before?
```

- A rule has at most two levels: `R1` and `R1.1`, indented by two spaces. If you need `R1.1.1`, it is a separate feature.
- `@deck BOOKING-CREATE.R1` covers the rule with all its children. `@deck BOOKING-CREATE.R1.2` covers one child.
- A rule needs an expectation. A parent is covered if it has its own expectation, or if all its children have one.
- A decision always ends with who decided and when: `— Name, DD.MM.YYYY`.
- An open question is `Q1.` A human answers it with a line that starts with `Answer:`. An approved design has no open questions.
- When you work in a design together with a human, write in the file itself: you are two people over one document.
  - Your question: `Q3. Who may cancel a booking? (agent)`. The human answers below it with `Answer:`.
  - Your proposal in a `draft`: `R5. A booking can be moved once. (agent)`, the same for an expectation. Never propose a decision `D`.
  - The mark stands at the end of the first line of the item. Only the human removes the mark `(agent)`: that means they accept the proposal. To reject it, they delete the line. An approved design has no `(agent)` marks.
- An expectation uses the words of the `language` in `deck.yaml`: `Given / When / Then` for `en`, `Коли: / Дія: / Результат:` for `uk`. An empty action is `Дія: —`.
- You fill `risk`, `parent` and `uses` yourself. A human may not know them. Set `risk: high` when the feature touches money, payments, passwords, access or personal data, and tell the human why. If `deck.yaml` has a list of `engineers`, only they approve a design with `risk: high`.

---

## 10. Inheritance

A feature follows more rules than its own:

1. `deck/project.deck`: rules for the whole project.
2. `deck/<module>/module.deck`: rules for its module.
3. `parent`: the rules of a parent feature, one level at most.
4. `uses`: shared rules from `deck/_shared/`.

- A child may only make a rule stronger. To make it weaker, write an exception:
  ```
  R4. Exception to PII.R1: the accountant sees the phone of the client.
      Reason: a refund is impossible without it.
      Approved by: owner of PII — Danylo, 20.12.2026
  ```
  Only the owner of the parent rule signs an exception. Never sign it yourself. An exception needs its own expectation.
- A rule may refer to another rule: `(from BOOKING.R1)`. The rule must exist.
- A rule may depend on another rule: `(depends on PAY.R2)`. It means: this rule is its own, but it does not work without the other one. The other rule does not apply here.
  - Always write the full ID, also inside the same feature. Separate several with commas: `(depends on PAY.R2, AUTH.R1)`. The rules must exist.
  - A new or removed dependency changes the text of the rule, so an approved design needs a new approval.
  - When a design is approved, `depends` records the texts of these rules. If one changes later, `deck check` gives a warning: look whether your rule still works, and tell the human.
- When a design is approved, `inherits` records the inherited rules. If they change later, `deck check` asks for another review.
- `owner` is never inherited.
- `deck show <ID>` shows every rule that applies to a feature.

---

## 11. Tools for people

- `deck status`: one light per feature. 🟢 approved and checked, 🟡 approved and not checked yet, ⚪ draft, 🔴 errors.
- `deck links <ID>`: what a rule or a feature depends on and what depends on it, with files, code and tests.
- `deck new <module>/<feature> --recipe booking`: a new feature from a template. Recipes: `login`, `signup`, `form`, `booking`, `payment`, `admin`.
- `deck checklist <ID>`: the expectations as steps a person can follow. The results go to `checks.deck`. A result "does not work" with a comment is a task for you. Never write results into `checks.deck` yourself.
- `deck approve <ID> --as <name>`: a human approves a design. **An AI agent never runs it.**

---

## 12. Beginner mode

With `mode: beginner` in `deck.yaml`, the human has no coding experience. Then:

- Ask more than seems necessary.
- Explain every decision in one simple sentence.
- Take small steps: one feature at a time.
- Before code, show a mock-up or a prototype and wait for approval.
- Never deploy by yourself.
- Report in plain words (below).

### Interview

When a feature has no design, do not write it silently. Ask the human one question at a time:

1. What should the feature do? Describe it as you would to a friend.
2. Who uses it?
3. What should happen when everything goes well?
4. What if something goes wrong: the time is taken, an error, no access?
5. Are there money, passwords or personal data? (→ `risk: high`)

Then show the design in simple words and ask: "Is everything right?" `deck new <module>/<feature>` creates an empty template without AI.

### Report in plain words

> I did R1 and R2. Now the client sees only free time. Please check E1 and E2: `deck checklist BOOKING-CREATE`.

No diffs, paths or technical terms unless the human asks for them.
