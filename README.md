# Weekly Trivia

A weekly ten-question trivia round for your own website, in the style of a pub identification round: every answer fits one theme (a keyword, a set of initials, a pattern), and the theme is usually the best clue on the sheet.

Claude drafts each round and fact-checks it with web search, the host plays it **blind** before approving it, and Claude Haiku grades visitors' typed answers the way a fair pub host would. It runs on a single Cloudflare Worker with a D1 database.

You can see it live at [mikemendel.com/trivia](https://mikemendel.com/trivia/).

## Features

- **Ten minutes, typed answers.** Visitors press Start and have ten minutes. Whatever they've typed is submitted when the clock runs out, and the server rejects late answers.
- **Fair grading by Claude Haiku.** Forgives typos, a missing "the" and missing accents, but needs a full name when the theme is about names, and checks that each answer fits the theme. Visitor text is treated as data, not instructions.
- **Score and rank right away; answers next week.** This week's answers stay hidden until the next round goes live, then the round moves to the archive.
- **Standings and archive.** A weekly standings table (ties share a place, display names are screened), and past rounds stay playable for practice with their answers.
- **Blind play for the host.** The admin page shows only the clues until the host has played. After that the host can review, edit a clue or its accepted answers, swap in a spare, overrule the grader, regrade, and approve or reject.
- **Monday auto-publish.** A cron makes the approved round live just after midnight on Monday and archives last week's.
- **Abuse and cost limits.** Cloudflare Turnstile on every graded submit, up to N entries per network per week (salted IP hash, never the IP), a daily practice limit per visitor, and a daily cap on grading spend.
- **Answers never leak to the drafting chat.** The drafting prompt keeps answers inside the draft file; the loader validates the draft, rejects repeats and answer words in their own clue, prints only question numbers, and deletes the file. The optional email script selects clues only.

```
Drafting agent (weekly)  →  trivia-drafts/<week>.json  →  scripts/trivia-load.mjs  →  D1 (draft)
                                                                                         ↓
Host: /admin/trivia/  —  play blind  →  review, edit, swap  →  approve (scheduled)
                                                                                         ↓
Monday cron  →  live  →  visitors play at /trivia/  →  Haiku grades  →  standings
                                                                                         ↓
Next Monday  →  archived (answers revealed, practice mode)
```

| Path | What it is |
|---|---|
| [`src/index.js`](src/index.js) | Router, Turnstile check, visitor hash, Monday cron |
| [`src/trivia.js`](src/trivia.js) | Grading, the public and admin APIs, the clock, publishing |
| [`src/claude.js`](src/claude.js) | One structured Claude Haiku call with its cost |
| [`src/access.js`](src/access.js) | Verifies the Cloudflare Access token for `/admin` |
| [`migrations/`](migrations) | D1 schema: rounds, questions (10 + 3 spares), plays |
| [`public/trivia/`](public/trivia) | This week, standings and archive pages |
| [`public/admin/trivia/`](public/admin/trivia) | The host's blind-play and review page |
| [`scripts/trivia-load.mjs`](scripts/trivia-load.mjs) | Validates a draft and loads it into D1 |
| [`scripts/trivia-email.mjs`](scripts/trivia-email.mjs) | Builds a questions-only email for the host |
| [`drafting/draft-task.md`](drafting/draft-task.md) | The weekly drafting prompt and style guide |

## Run it locally

You need Node 20+, a Cloudflare account (free) and an Anthropic API key.

```bash
npm install
cp .dev.vars.example .dev.vars     # add your ANTHROPIC_API_KEY
npx wrangler d1 create weekly-trivia   # paste the database_id into wrangler.jsonc
npm run db:local
npm run dev
```

Open the local URL. `/trivia/` says there's no round yet. To add one, write a draft in the format in [`drafting/draft-task.md`](drafting/draft-task.md) and load it:

```bash
node scripts/trivia-load.mjs trivia-drafts/2026-12-07.json --local --keep
```

Then open `/admin/trivia/`, play it blind, approve it, and press "Publish now" (or wait for Monday).

## Deploy

1. **Database:** `npm run db:remote`.
2. **Turnstile:** create a widget in the Cloudflare dashboard for your domain. Put the site key in `TURNSTILE_SITE_KEY` in `wrangler.jsonc`, and the secret in a Worker secret: `npx wrangler secret put TURNSTILE_SECRET`.
3. **Secrets:** `npx wrangler secret put ANTHROPIC_API_KEY` and `npx wrangler secret put VISITOR_SALT` (any long random string).
4. **Admin:** in Cloudflare Zero Trust, add an Access application for `your-domain/admin` (and `/api/admin`) that allows only your email. Put the team domain (`<team>.cloudflareaccess.com`) in `ACCESS_TEAM_DOMAIN` and the application's audience tag in `ACCESS_AUD`.
5. **Settings:** set `HOST_NAME` and `TIMEZONE`, and adjust the cron hours (and day, east of UTC) so a run lands just after midnight Monday in your time zone. Use day names such as `MON`: Cloudflare counts `1` as Sunday.
6. `npm run deploy`, and add a custom domain or route if you want one.

## Drafting rounds every week

[`drafting/draft-task.md`](drafting/draft-task.md) is written as the prompt for a scheduled Claude Code task. It picks the week, reads past rounds and recent scores, drafts 13 questions, fact-checks each one with web search, loads the draft and, optionally, emails you the clues. It keeps answers out of every chat message so you can play blind. Point a weekly scheduled task at it (Thursday works well for a Monday round) with notifications off, or run the same steps by hand.

You can also write rounds yourself: anything that matches the draft format loads the same way.

## Costs

Grading one entry with Claude Haiku costs a fraction of a cent. `TRIVIA_DAILY_BUDGET_USD` (default $1) pauses grading for the rest of the day if it's reached. Cloudflare Workers, D1 and Turnstile are free at this scale.

## Credits

The format is modeled on the identification round at pub trivia nights. Write your own rounds, and don't copy another company's questions.

## License

MIT
