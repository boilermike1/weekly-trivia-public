// Build the questions-only email for a Weekly Trivia draft. Prints JSON: {to, subject, text, html}.
// Usage: node scripts/trivia-email.mjs 2026-12-07 [--remote]
// It selects only n and clue from the questions table, so answers can never reach the email.
import { d1Query, sqlStr, whereFlag, formatWeek } from "./trivia-d1.mjs";

const args = process.argv.slice(2);
const weekOf = args.find((a) => !a.startsWith("--"));
const where = whereFlag(args);
if (!/^\d{4}-\d{2}-\d{2}$/.test(weekOf ?? "")) {
  console.error("Usage: node scripts/trivia-email.mjs YYYY-MM-DD [--remote]");
  process.exit(2);
}

const round = d1Query(
  `SELECT id, theme_line, example FROM trivia_rounds WHERE week_of = ${sqlStr(weekOf)} AND status IN ('draft', 'scheduled') ORDER BY created_at DESC LIMIT 1`,
  where,
)[0];
if (!round) {
  console.error(`No draft or scheduled round found for ${weekOf}.`);
  process.exit(1);
}
const clues = d1Query(`SELECT n, clue FROM trivia_questions WHERE round_id = ${sqlStr(round.id)} AND spare = 0 ORDER BY n`, where);

// Set SITE_URL and EMAIL_TO in your shell (or .env) before running.
const ADMIN = `${(process.env.SITE_URL || "http://localhost:8787").replace(/\/$/, "")}/admin/trivia/`;
const week = formatWeek(weekOf);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const subject = `Weekly Trivia — week of ${week}`;
const text = [
  `Weekly Trivia — week of ${week}`,
  "",
  round.theme_line,
  round.example ? `E.g. ${round.example}` : "",
  "",
  ...clues.map((c) => `${c.n}. ${c.clue}`),
  "",
  `Enter your answers here: ${ADMIN}`,
].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");

const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f4f2;font-family:Georgia,'Times New Roman',serif;color:#1a1a1a">
<div style="max-width:640px;margin:0 auto;background:#fff;padding:28px 32px;border:1px solid #ddd">
<p style="margin:0 0 4px;font:600 12px/1.4 -apple-system,Helvetica,Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#666">Weekly Trivia &middot; week of ${esc(week)}</p>
<p style="margin:12px 0 4px;font-size:16px;line-height:1.5">${esc(round.theme_line)}</p>
${round.example ? `<p style="margin:0 0 20px;font-size:15px;line-height:1.5;font-style:italic;color:#444">E.g. ${esc(round.example)}</p>` : ""}
<ol style="margin:0;padding-left:24px;font-size:16px;line-height:1.5">
${clues.map((c) => `<li style="margin:0 0 18px;padding-bottom:10px;border-bottom:1px solid #e5e5e5">${esc(c.clue)}</li>`).join("\n")}
</ol>
<p style="margin:24px 0 0;text-align:center"><a href="${ADMIN}" style="display:inline-block;padding:12px 22px;background:#1a1a1a;color:#fff;text-decoration:none;font:600 15px -apple-system,Helvetica,Arial,sans-serif;border-radius:6px">Enter your answers</a></p>
</div></body></html>`;

console.log(JSON.stringify({ to: process.env.EMAIL_TO || "", subject, text, html }, null, 2));
