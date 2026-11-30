# Weekly Trivia: draft next week's round

This is the prompt for a scheduled Claude Code task (or any agent with a shell, web search and access to this repo) that drafts one round a week. Run it from the repo root. Replace `weekly-trivia` below if your D1 database has another name.

The host plays every new round blind before approving it, so **the host must never see an answer before playing**. Follow the secrecy rules exactly.

## Secrecy rules (most important)

- Never write an answer, an accepted variant, a spare question or a fact-check note in any chat message, summary, recap, plan item, notification or email. That includes "I checked that X is correct" style messages.
- Keep messages to the host limited to: which step you're on, problems that need them (without answers), and the final ready line.
- Answers go only into the draft JSON file, which the loader deletes after loading it into the database.
- If you email the host the questions, send the output of `scripts/trivia-email.mjs` unchanged. Don't compose the email yourself.

## Steps

1. **Week.** The round is for the first Monday at least 3 days after today (in the site's time zone), as `YYYY-MM-DD`. Check whether that week already has a round:
   - `npx wrangler d1 execute weekly-trivia --remote --json --command "SELECT status FROM trivia_rounds WHERE week_of = '<week_of>' AND status != 'rejected'"`
   - If a round exists, stop and finish with exactly: `A Weekly Trivia round for the week of <Month D> already exists; nothing new was drafted.` Never replace an existing round.
2. **Read what's been used.**
   - Past rounds: `npx wrangler d1 execute weekly-trivia --remote --json --command "SELECT r.week_of, r.category, r.theme_line, q.answer FROM trivia_rounds r JOIN trivia_questions q ON q.round_id = r.id WHERE r.status != 'rejected'"`
   - Optional extra list of answers to avoid: `drafting/answers-to-avoid.jsonl` (one `{"answer": "..."}` per line).
   - Never reuse an answer or a clue. The loader rejects repeats.
   - **Recent scores, for difficulty:** `npx wrangler d1 execute weekly-trivia --remote --json --command "SELECT r.week_of, p.is_admin, COUNT(*) AS plays, AVG(p.score) AS avg_score FROM trivia_plays p JOIN trivia_rounds r ON r.id = p.round_id WHERE p.counts_for_standings = 1 OR p.is_admin = 1 GROUP BY r.week_of, p.is_admin ORDER BY r.week_of DESC LIMIT 16"`. If the visitor average for the last 4 weeks is above 6.5, make this round harder; below 4.5, easier. Weigh the host's score (`is_admin = 1`) as one strong player.
3. **Pick the theme.** Choose a category and theme not used in the last 8 weeks, following the category mix below. Write the instruction line and an "E.g." line.
4. **Write 13 questions:** 10 for the sheet plus 3 spares (n 11-13), following the style guide.
5. **Fact-check every question with web search,** not from memory:
   - every fact in the clue (years, award, rank, network, record)
   - that the answer fits the theme rule (it contains the keyword, has the right initials, and so on)
   - that no other well-known answer fits the clue as well
   - Fix or replace anything you can't confirm, and check replacements too. Record a one-line `check_note` and a `source_note` per question.
6. **Write the draft** to `trivia-drafts/<week_of>.json` (format below).
7. **Load it:** `node scripts/trivia-load.mjs trivia-drafts/<week_of>.json --remote`. If the loader reports errors (a repeat, a missing field, an answer inside its own clue), fix the draft and run it again.
8. **Optional: email the host the questions.** `SITE_URL=https://your-site EMAIL_TO=you@example.com node scripts/trivia-email.mjs <week_of> --remote` prints `{to, subject, text, html}` with clues only. Send it with whatever mail tool you have.
9. **Finish** with exactly one line: `Weekly Trivia draft for the week of <Month D> is ready to play at /admin/trivia/.`

## Draft file format

```json
{
  "week_of": "2026-12-07",
  "category": "keyword",
  "theme_line": "Identify each term that has GOLD or SILVER as part of it. The key word could be PART of a word.",
  "example": "GOLDEN STATE WARRIORS or THE SILVER SURFER or MARIGOLD",
  "check_summary": "13/13 confirmed by web search; replaced 2 during checking.",
  "questions": [
    {
      "n": 1,
      "clue": "television series that aired on NBC from 1985-1992 ...",
      "answer": "The Golden Girls",
      "accepted": ["Golden Girls"],
      "spare": false,
      "difficulty": 1,
      "source_note": "Wikipedia: The Golden Girls",
      "check_note": "NBC 1985-1992 confirmed"
    }
  ]
}
```

- `n` runs 1-13. `spare` is true only for n 11-13.
- `category` is one of: keyword, initials, before-after, pattern, wordpair, lyrics, tv-tagline, other.
- `difficulty`: 1 = most players get it, 2 = about half, 3 = the hard one.
- `accepted` lists other forms the grader should accept: a common short title, the name without a leading "The", a stage name versus a full name. Leave out plain misspellings, which the grader forgives on its own.
- Clues carry no trailing colon and no question number.
- For a deliberate repeated answer, add `"repeat_of": <n of the other question>` to the second one, or the loader rejects it as a duplicate.

## Style guide

**The instruction line.** One sentence naming the rule every answer follows, then an "E.g." with 2-4 examples from different fields that are never used as questions. Some forms that work:

- `Identify each term that contains the word STAR. The key word could be PART of a word.`
- `Identify the person with the initials J.M. (as best known) from each description.`
- `Identify each phrase that joins two terms sharing a word: the last word of the first is the first word of the second.`
- `Identify the two words that begin with the same three letters from each pair of descriptions.`

**Category mix** (across weeks, not within one round): keyword rounds about half the time, initials about a quarter, and the rest from patterns, word pairs, before & after, song lyrics and TV tag lines. No film-only rounds and no picture rounds.

**Clue grammar.**

- Starts lowercase with the kind of thing: `1925 novel that ...`, `actress who ...`, `television series that aired on ABC from 1989-1993 ...`, `stage name of the music artist ...`.
- One or two hard facts: years, networks, awards, chart positions, list rankings, sports honors, records.
- Quotes lyrics or tag lines in double quotes.
- Never contains the answer or the theme keyword.
- Stays true in the archive: no "currently" or "this year". Use years ("as of 2026" is fine).

**Mix inside a round.** Group by field: TV and film first, then music, sports, books, history, brands and other. About 3-4 TV/film, 2-3 music, 1-2 sports and 2-3 from everything else, spanning the 1950s to now.

## What makes it fun

These matter more than anything else here. Check every question against them.

0. **Brainstorm and check, not recall.** The fun is a two-step puzzle: the theme generates candidates, and the clue is a secondary fact you test them against.
   - **Never use the answer's headline fact:** the signature role, biggest hit or most famous team.
   - **Use a secondary, checkable fact instead:** a lesser award (Teen Choice, People's Choice, Razzie, a Golden Globe nomination), a record or list ranking, what it was adapted from or spun off from, a birth name, a formal or scientific name, a definition, a former name.
   - **Self-test:** would someone who knows the answer get it from the clue alone in under five seconds, without the theme? Then the clue is too direct.
   - **Odd, surprising or funny facts are best.** They make people laugh or argue.
1. **Recognizable on reveal, not top-of-mind.** When the answer is read out, a 30-45-year-old American should think "oh, of course," not "who?" At most 2-3 household names per round; the rest are names you know but wouldn't think of first. Never obscure.
2. **The theme does the solving.** A player should struggle cold and get there once they apply the theme. Solved instantly without the theme is too easy; unsolvable with it is too hard.
3. **No giveaways.** Never name a famous character, setting, catchphrase, company or lyric that hands over the answer by itself.
4. **Mix the answer types.** At least 3 answers per round that are not titles or people: phrases and idioms (defined like a dictionary), everyday objects, body parts, foods, animals, slang, sports jargon. Giving the formal or scientific name of something everyday works well.
5. **Play around a little.** A repeated answer, a callback to an earlier question, a mini-run of related answers, or a hidden-word answer that makes people groan. For "PART of a word" themes the keyword must be a real word part (a compound or root), never letters that happen to sit inside another word (ICE is not in JUSTICE).
6. **Calibrate.** A typical individual should score about 5-6 of 10, a strong player 7-8, and almost nobody 10: about 2 that most players get, 5 that a well-read player gets half the time, and 3 that maybe one in four gets.
7. **Less is more.** Most weak clues give away too much.
   - Use the broadest category word ("figure", "term", "sports franchise", "film", "song"), never one that shrinks the field to a handful ("Original Six hockey team", "pirate").
   - Don't name the signature song, show, nickname or home country. Describe it one step removed ("a 2013 Disney film").
   - One or two facts, not three.
8. **The "E.g." names must be recognizable too,** just not used as answers.

Before writing the draft file, make a private one-line estimate for each question of how many players solve it cold and how many with the theme. Replace any question that breaks rules 0-3 or 7, or falls outside a 40-85% solve rate with the theme.

### Calibration examples

Real notes from the original host on earlier drafts. These answers are used; learn the pattern.

| Verdict | Clue as written | Better |
|---|---|---|
| Good | 1992 sports comedy that was remade in 2023 with rapper Jack Harlow in his acting debut | |
| Gives too much | rock band whose 1987 video for Here I Go Again featured Tawny Kitaen cartwheeling across the hoods of two Jaguars | rock band whose 1987 music video featured the singer's future wife cartwheeling across the hoods of two Jaguars |
| Very bad | Original Six hockey team whose founding owner named it after his World War I Army division | sports franchise whose founding owner named it after his World War I Army division |
| Dreadfully obvious | term first used by Philadelphia police in the 1950s and 1960s for the crowds and traffic chaos on the day after Thanksgiving | term first used for the 1869 collapse of the U.S. gold market |
| Way too obvious | player who scored 60 points in his final NBA game, in 2016 | athlete who won the Academy Award for Best Animated Short Film in 2018 |
| Gives too much | actress who voiced Anna in Frozen and was the unseen narrator of Gossip Girl | actress who voiced a 2013 Disney princess and narrated a teen drama without ever appearing on screen |
