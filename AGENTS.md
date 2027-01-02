# Instructions for AI agents

This repository is the DECK website, https://www.decklang.dev. It follows its own method.

Read these before you change anything:

1. `DECK.md`: the rules. They are mandatory.
2. `deck/site/design.deck`: how the site must work (`SITE.R1`, `SITE.R2`…).
3. `deck/site/expect.deck`: what must come out (`SITE.E1`, `SITE.E2`…).

## What to keep in mind

- Plain HTML and one `style.css`. JavaScript only in the site's own files, without libraries (`SITE.R1`). No build step, no external servers.
- Five languages: `index.html` (English), `es.html`, `fr.html`, `de.html`, `uk.html`. Each has a changes page: `changes.html`, `changes-es.html` and so on. Change the text in all five. The documentation is `docs.html`, `docs-es.html` and so on.
- The version and the date must be the same everywhere. A new version is a new `<article>` with the date and the EU time (UTC+2) at the top of every changes page. List only changes to the language and its tools there, never changes to the website. It also goes into `package.json`, `VERSION` in `cli/core.mjs`, `deck.yaml`, the starter kit and the docs, with a git tag of the same name and a release on GitHub. The download links in the docs name the version too. The kit and the docs pin the action to the full SHA of the tagged commit, so they are updated in the commit after it.
- A new page also goes into `sitemap.xml`, with `https://www.decklang.dev` addresses, and gets a canonical link.
- `DECK.md` is the English original for agents. If it changes, update `DECK.uk.md`, `llms.txt` and the copy inside `deck-starter.zip`.
- `DECK.md` and `DECK.uk.md` start with a UTF-8 byte order mark. Keep it: without it Safari shows broken letters.
- Use only the colours listed in `SITE.R7`.
- `main` is the live site. Do not push without the human's permission.

## The tools

- `cli/` holds `deck check`, `deck report`, `deck migrate` and the GitHub Action. Their rules are in `deck/cli/design.deck` and `deck/cli/expect.deck`. No dependencies.
- Run `npm test` after every change there.
- `examples/shop/` is a working example. After a change in it or in the report, run `node cli/deck.mjs report examples/shop --run --out examples/shop/deck-report.html`. The sample report is not in `sitemap.xml`.

## The counter and the feedback

- `community.js` is the only script of the site. `api/` holds two functions for Vercel, and `api/community.sql` makes the tables in Supabase. Their rules are in `deck/community/`.
- The functions need `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in the settings of Vercel. Never write them into a file.
- Run `npm test` after every change there. The tests of the pages need Node 22 and a Chromium.

## Before you finish

- Every internal link works, and every page is in `sitemap.xml` exactly once.
- No page scrolls sideways at 375 px wide.
- Give a DECK report (section 7 of `DECK.md`).
