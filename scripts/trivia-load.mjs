// Validate a Weekly Trivia draft and load it into D1 as status 'draft', then delete the file.
// Usage: node scripts/trivia-load.mjs trivia-drafts/2026-12-07.json [--remote] [--keep] [--replace] [--check-only]
// Output names question numbers only, never answers, because it lands in the drafting transcript.
import { readFileSync, rmSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { d1Query, d1ExecFile, sqlStr, whereFlag, normalize } from "./trivia-d1.mjs";

const CATEGORIES = ["keyword", "initials", "before-after", "pattern", "wordpair", "lyrics", "tv-tagline", "other"];
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const where = whereFlag(args);
const keep = args.includes("--keep");
const replace = args.includes("--replace");
const checkOnly = args.includes("--check-only");

if (!file || !existsSync(file)) {
  console.error("Usage: node scripts/trivia-load.mjs <draft.json> [--remote] [--keep] [--replace] [--check-only]");
  process.exit(2);
}

const draft = JSON.parse(readFileSync(file, "utf8"));
const errors = [];
const err = (m) => errors.push(m);

// ---- shape ----
if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.week_of ?? "")) err("week_of must be YYYY-MM-DD");
else if (new Date(`${draft.week_of}T12:00:00Z`).getUTCDay() !== 1) err("week_of must be a Monday");
if (!CATEGORIES.includes(draft.category)) err(`category must be one of: ${CATEGORIES.join(", ")}`);
if (!draft.theme_line?.trim()) err("theme_line is missing");
const qs = Array.isArray(draft.questions) ? draft.questions : [];
if (qs.length !== 13) err(`need 13 questions (10 + 3 spares), found ${qs.length}`);

const ns = qs.map((q) => q.n).sort((a, b) => a - b);
if (ns.join(",") !== Array.from({ length: 13 }, (_, i) => i + 1).join(",")) err("n must run 1 to 13 with no gaps");

for (const q of qs) {
  const tag = `#${q.n}`;
  if (!q.clue?.trim()) err(`${tag}: clue is missing`);
  if (!q.answer?.trim()) err(`${tag}: answer is missing`);
  if (!Array.isArray(q.accepted ?? [])) err(`${tag}: accepted must be an array`);
  if (Boolean(q.spare) !== q.n > 10) err(`${tag}: spare must be true for 11-13 and false for 1-10`);
  if (![1, 2, 3].includes(q.difficulty)) err(`${tag}: difficulty must be 1, 2 or 3`);
  if (!q.check_note?.trim()) err(`${tag}: check_note is missing (fact-check every question)`);
  if (/:\s*$/.test(q.clue ?? "")) err(`${tag}: drop the trailing colon from the clue`);
  if (/\b(currently|this year|last year|weeks? ago|days? ago|months? ago)\b/i.test(q.clue ?? ""))
    err(`${tag}: clue uses time-relative wording that will go stale in the archive`);

  // The answer (or its distinctive part) shouldn't appear in its own clue.
  const clueN = ` ${normalize(q.clue ?? "", { keepParens: true })} `;
  for (const form of [q.answer, ...(q.accepted ?? [])]) {
    const f = normalize(form ?? "");
    if (f.length >= 5 && clueN.includes(` ${f} `)) err(`${tag}: the answer appears in its own clue`);
  }
}

// ---- repeats: an optional list of answers to avoid, and every past round ----
const used = new Map(); // normalized answer -> where it was used
try {
  for (const line of readFileSync("drafting/answers-to-avoid.jsonl", "utf8").split("\n")) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    if (r.answer) used.set(normalize(r.answer), "the answers-to-avoid list");
  }
} catch {
  // The list is optional: one JSON object per line, each with an "answer" field.
}

let past = [];
try {
  past = d1Query(
    "SELECT r.week_of, r.status, q.answer, q.accepted FROM trivia_rounds r JOIN trivia_questions q ON q.round_id = r.id WHERE r.status != 'rejected'",
    where,
  );
} catch (e) {
  err(`could not read past rounds from D1 (${where}): ${String(e.message).split("\n")[0]}`);
}
for (const p of past) {
  if (p.week_of === draft.week_of && p.status === "draft") continue; // the draft being replaced
  for (const a of [p.answer, ...JSON.parse(p.accepted || "[]")]) used.set(normalize(a), `the ${p.week_of} round`);
}

const seenHere = new Map();
for (const q of qs) {
  for (const form of [q.answer, ...(q.accepted ?? [])]) {
    const f = normalize(form ?? "");
    if (!f) continue;
    if (used.has(f)) err(`#${q.n}: answer repeats one from ${used.get(f)}; pick a different answer`);
    const other = seenHere.get(f);
    const intended = other && (q.repeat_of === other || qs.find((x) => x.n === other)?.repeat_of === q.n);
    if (other && other !== q.n && !intended) err(`#${q.n}: same answer as #${other} (set repeat_of if that's deliberate)`);
    seenHere.set(f, q.n);
  }
}

// ---- existing round for this week ----
let replaceIds = [];
try {
  const existing = d1Query(`SELECT id, status FROM trivia_rounds WHERE week_of = ${sqlStr(draft.week_of)} AND status != 'rejected'`, where);
  const locked = existing.filter((r) => r.status !== "draft");
  if (locked.length) err(`the ${draft.week_of} round is already ${locked[0].status}; it can't be replaced`);
  const drafts = existing.filter((r) => r.status === "draft");
  if (drafts.length && !replace) err(`a draft for ${draft.week_of} already exists; run again with --replace to swap it out`);
  replaceIds = drafts.map((r) => r.id);
} catch (e) {
  err(`could not check for an existing round: ${String(e.message).split("\n")[0]}`);
}

if (errors.length) {
  console.error(`Draft not loaded. ${errors.length} problem(s):`);
  for (const m of [...new Set(errors)]) console.error(`- ${m}`);
  process.exit(1);
}
if (checkOnly) {
  console.log("Draft passes all checks (not loaded: --check-only).");
  process.exit(0);
}

// ---- insert ----
const id = randomUUID();
const now = Date.now();
let sql = "";
for (const old of replaceIds) sql += `UPDATE trivia_rounds SET status = 'rejected' WHERE id = ${sqlStr(old)};\n`;
sql += `INSERT INTO trivia_rounds (id, week_of, status, category, theme_line, example, check_summary, created_at) VALUES (${[
  id, draft.week_of, "draft", draft.category, draft.theme_line.trim(), draft.example?.trim() || null, draft.check_summary || null,
].map(sqlStr).join(", ")}, ${now});\n`;
for (const q of qs) {
  sql += `INSERT INTO trivia_questions (round_id, n, clue, answer, accepted, spare, difficulty, source_note, check_note) VALUES (${[
    id, q.n, q.clue.trim(), q.answer.trim(), JSON.stringify(q.accepted ?? []),
  ].map(sqlStr).join(", ")}, ${q.spare ? 1 : 0}, ${q.difficulty}, ${sqlStr(q.source_note)}, ${sqlStr(q.check_note)});\n`;
}
d1ExecFile(sql, where);

const count = d1Query(`SELECT COUNT(*) AS c FROM trivia_questions WHERE round_id = ${sqlStr(id)}`, where)[0]?.c;
if (count !== 13) {
  console.error(`Load looks incomplete: ${count} of 13 questions found in D1. Draft file kept.`);
  process.exit(1);
}
console.log(`Loaded the ${draft.week_of} draft (${where.slice(2)} D1): 10 questions + 3 spares.${replaceIds.length ? " Replaced the earlier draft." : ""}`);
if (!keep) {
  rmSync(file);
  console.log("Deleted the local draft file.");
}
