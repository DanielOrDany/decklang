# Instructions for AI agents

This repository is the DECK website, https://www.decklang.dev. It follows its own method.

Read these before you change anything:

1. `DECK.md`: the rules. They are mandatory.
2. `design/site.design.md`: how the site must work (`SITE.R1`, `SITE.R2`…).
3. `expect/site.expect.md`: what must come out (`SITE.E1`, `SITE.E2`…).

## What to keep in mind

- Plain HTML and one `style.css`. No JavaScript, no build step, no external servers.
- Five languages: `index.html` (English), `es.html`, `fr.html`, `de.html`, `uk.html`. Each has a changes page: `changes.html`, `changes-es.html` and so on. Change the text in all five.
- The version and the date must be the same everywhere. A new version is a new `<article>` at the top of every changes page.
- A new page also goes into `sitemap.xml`, with `https://www.decklang.dev` addresses, and gets a canonical link.
- `DECK.md` is the English original for agents. If it changes, update `DECK.uk.md`, `llms.txt` and the copy inside `deck-starter.zip`.
- `DECK.md` and `DECK.uk.md` start with a UTF-8 byte order mark. Keep it: without it Safari shows broken letters.
- Use only the colours listed in `SITE.R7`.
- `main` is the live site. Do not push without the human's permission.

## Before you finish

- Every internal link works, and every page is in `sitemap.xml` exactly once.
- No page scrolls sideways at 375 px wide.
- Give a DECK report (section 7 of `DECK.md`).
