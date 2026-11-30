// Shared helpers for the Weekly Trivia scripts: run SQL on D1 through wrangler.
import { execFileSync } from "node:child_process";
import { writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// The D1 database name from wrangler.jsonc (override with TRIVIA_DB).
const DB = process.env.TRIVIA_DB || "weekly-trivia";

// where: "--local" or "--remote"
export function d1Query(sql, where) {
  const out = execFileSync("npx", ["wrangler", "d1", "execute", DB, where, "--json", "--command", sql], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const parsed = JSON.parse(out);
  return parsed.flatMap((r) => r.results ?? []);
}

export function d1ExecFile(sqlText, where) {
  const dir = mkdtempSync(path.join(tmpdir(), "trivia-"));
  const file = path.join(dir, "load.sql");
  writeFileSync(file, sqlText);
  try {
    execFileSync("npx", ["wrangler", "d1", "execute", DB, where, "--file", file, "--yes"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const sqlStr = (v) => (v === null || v === undefined ? "NULL" : `'${String(v).replaceAll("'", "''")}'`);

export function whereFlag(args) {
  if (args.includes("--remote")) return "--remote";
  return "--local";
}

// Lowercase, drop punctuation, a leading article and any trailing "(...)" note.
// keepParens: true for clue text, where a parenthetical can hide the answer.
export function normalize(s, { keepParens = false } = {}) {
  return String(s)
    .toLowerCase()
    .replace(keepParens ? /$^/ : /\(.*?\)/g, " ")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(the|a|an) /, "");
}

export function formatWeek(weekOf) {
  const d = new Date(`${weekOf}T12:00:00Z`);
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
}
