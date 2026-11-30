// Weekly Trivia pages: this week's round (play), standings, and the archive.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const weekLabel = (w, opts = { month: "long", day: "numeric", year: "numeric" }) =>
    new Date(w + "T12:00:00Z").toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
  const ordinal = (n) => n + (["th", "st", "nd", "rd"][(n % 100 - 20) % 10] || ["th", "st", "nd", "rd"][n % 100] || "th");
  const view = document.body.dataset.view;
  const root = $("app");

  async function api(path, body) {
    const res = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || "Something went wrong. Please try again.");
    return out;
  }

  // ---------- Turnstile ----------
  let siteKey = "", widgetId = null, turnstileReady = false;
  window.onTurnstileLoad = () => { turnstileReady = true; renderTurnstile(); };
  function renderTurnstile() {
    const el = $("turnstile");
    if (!siteKey || !turnstileReady || widgetId !== null || !el) return;
    try { widgetId = turnstile.render(el, { sitekey: siteKey, appearance: "interaction-only", action: "trivia" }); }
    catch (e) { console.error("Turnstile failed to load", e); }
  }
  function getToken() {
    if (widgetId === null) return Promise.resolve("");
    const t = turnstile.getResponse(widgetId);
    if (t) return Promise.resolve(t);
    return new Promise((resolve) => {
      const start = Date.now();
      const poll = setInterval(() => {
        const tok = turnstile.getResponse(widgetId);
        if (tok || Date.now() - start > 15000) { clearInterval(poll); resolve(tok || ""); }
      }, 250);
    });
  }
  const resetTurnstile = () => { if (widgetId !== null) turnstile.reset(widgetId); };

  const sheetHead = (round) => `<p class="tv-week">Week of ${esc(weekLabel(round.week_of))}</p>
    <p class="tv-theme">${esc(round.theme_line)}</p>${round.example ? `<p class="tv-eg">E.g. ${esc(round.example)}</p>` : ""}`;

  // ---------- the 10-minute clock ----------
  const fmt = (ms) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
  let clockTimer = null;
  function startClock(deadline, onExpire) {
    clearInterval(clockTimer);
    const tick = () => {
      const left = deadline - Date.now();
      const el = $("clock");
      if (el) { el.textContent = `${fmt(left)} left`; el.classList.toggle("low", left <= 60_000); }
      if (left <= 0) { clearInterval(clockTimer); onExpire(); }
    };
    tick();
    clockTimer = setInterval(tick, 250);
  }
  const stopClock = () => clearInterval(clockTimer);
  const minutes = (ms) => Math.round(ms / 60000);
  const sheetInputs = (questions) => `<ol class="tv-qs">${questions.map((q, i) => `<li><p class="clue"><b>${q.n}.</b>${esc(q.clue)}</p>
      <input type="text" name="a${i}" maxlength="120" autocapitalize="words" aria-label="Answer to question ${q.n}"></li>`).join("")}</ol>`;
  const remount = () => { widgetId = null; renderTurnstile(); };

  // ---------- this week's round ----------
  const START_KEY = "weekly-trivia-start";
  async function play() {
    let d;
    // This browser's own entry, if it has played (several people can share one network).
    const saved = localStorage.getItem("weekly-trivia-entry") || "";
    try { d = await api(`/api/trivia/current${saved ? `?play=${encodeURIComponent(saved)}` : ""}`); }
    catch (e) { root.innerHTML = `<div class="tv-card"><p>${esc(e.message)}</p></div>`; return; }
    siteKey = d.siteKey;
    if (!d.round) {
      root.innerHTML = `<div class="tv-card"><p class="tv-theme">The first round goes up soon. New rounds go live every Monday.</p></div>`;
      return;
    }
    if (d.played) return showResult(d.round, d.questions, d.played);
    if (d.networkFull) {
      root.innerHTML = `<div class="tv-card">${sheetHead(d.round)}<p>This network has already used its entries for this week's round.
        You can still see the <a href="/trivia/standings/">standings</a> or play past rounds in the <a href="/trivia/archive/">archive</a>.</p></div>`;
      return;
    }

    let running = null;
    try { running = JSON.parse(localStorage.getItem(START_KEY) || "null"); } catch { /* ignore */ }
    if (running?.round_id !== d.round.id) running = null;

    const begin = async () => {
      let s;
      try { s = await api("/api/trivia/start", { round_id: d.round.id, start: running?.start || "" }); }
      catch (e) { root.innerHTML = `<div class="tv-card"><p>${esc(e.message)}</p></div>`; return; }
      try { localStorage.setItem(START_KEY, JSON.stringify({ round_id: d.round.id, start: s.start })); } catch { /* private browsing */ }
      showSheet(s);
    };

    if (running) { root.innerHTML = `<div class="tv-card"><p class="tv-fine">Picking up where you left off…</p></div>`; return begin(); }
    root.innerHTML = `<div class="tv-card">${sheetHead(d.round)}
      <p>You'll have <b>${minutes(d.timeLimitMs)} minutes</b> once you press Start. Whatever you've typed is submitted automatically when time runs out, so it's worth putting down a guess on everything.</p>
      <div class="tv-actions"><button class="btn" type="button" id="begin">Start the round</button></div>
      <p class="tv-fine">One entry per person each week. Spelling doesn't have to be perfect, but people need their full name.</p></div>`;
    $("begin").addEventListener("click", () => { $("begin").disabled = true; begin(); });

    function showSheet(s) {
      root.innerHTML = `<form class="tv-card" id="sheet" autocomplete="off">
        <div class="tv-clock" id="clock" role="timer" aria-live="off"></div>${sheetHead(d.round)}
        ${sheetInputs(s.questions)}
        <div class="tv-name"><label for="tv-name">Name for the standings (optional)</label>
          <input type="text" id="tv-name" name="name" maxlength="30" placeholder="Your name or team name"></div>
        <div id="turnstile" class="tv-turnstile"></div>
        <div class="tv-actions"><button class="btn" type="submit" id="go">Submit answers</button></div>
        <p class="tv-msg" id="msg" aria-live="polite"></p></form>`;
      remount();
      const f = $("sheet");
      let sending = false;
      const submit = async (auto) => {
        if (sending) return;
        const answers = s.questions.map((_, i) => f[`a${i}`].value.trim());
        if (answers.every((a) => !a)) {
          if (auto) { stopClock(); localStorage.removeItem(START_KEY); root.innerHTML = `<div class="tv-card">${sheetHead(d.round)}<p>Time's up. No answers were entered, so nothing was submitted.</p></div>`; }
          else $("msg").textContent = "Answer at least one question first.";
          return;
        }
        const blank = answers.filter((a) => !a).length;
        if (!auto && blank && !confirm(`${blank} question${blank > 1 ? "s are" : " is"} blank. Submit anyway? You only get one entry this week.`)) return;
        sending = true;
        stopClock();
        $("go").disabled = true;
        for (const el of f.querySelectorAll("input")) el.readOnly = true;
        $("msg").textContent = auto ? "Time's up. Grading your answers…" : "Grading your answers…";
        try {
          const token = await getToken();
          const r = await api("/api/trivia/submit", { round_id: d.round.id, start: s.start, answers, name: f.name.value.trim(), token });
          try { localStorage.setItem("weekly-trivia-entry", r.playId); localStorage.removeItem(START_KEY); } catch { /* private browsing */ }
          showResult(d.round, s.questions, r, answers);
        } catch (err) {
          $("msg").textContent = err.message;
          sending = false;
          $("go").disabled = false;
          for (const el of f.querySelectorAll("input")) el.readOnly = false;
          resetTurnstile();
        }
      };
      f.addEventListener("submit", (e) => { e.preventDefault(); submit(false); });
      startClock(Date.now() + s.remainingMs, () => submit(true));
    }
  }

  function showResult(round, questions, r, answers) {
    const mark = (n) => (r.results.find((x) => x.n === n) || {}).correct;
    const share = `Weekly Trivia, week of ${weekLabel(round.week_of, { month: "short", day: "numeric" })}: ${r.score}/10, ${ordinal(r.rank)} place. ${location.host}/trivia`;
    root.innerHTML = `<div class="tv-card">${sheetHead(round)}
      <div class="tv-score"><b>${r.score}/10</b><span>${ordinal(r.rank)} of ${r.total} so far${r.name && r.name !== "Anonymous" ? ` · ${esc(r.name)}` : ""}</span></div>
      ${r.nameChanged ? `<p class="tv-fine">That name couldn't be used on the standings, so you're listed as Anonymous.</p>` : ""}
      <div class="tv-actions"><button class="btn" type="button" id="share">Share your score</button>
        <a class="btn btn-quiet" href="/trivia/standings/">Standings</a></div>
      <p class="tv-fine" id="shared" aria-live="polite"></p>
      <ol class="tv-qs">${questions.map((q, i) => `<li><p class="clue"><b>${q.n}.</b>${esc(q.clue)}</p>
        <p class="tv-answer">${answers ? `<span class="yours">You said: ${esc(answers[i] || "(blank)")}</span>` : ""}
        <span class="tv-mark ${mark(q.n) ? "ok" : "no"}">${mark(q.n) ? "✓ Right" : "✗ Not quite"}</span></p></li>`).join("")}</ol>
      <p class="tv-fine">This week's answers go up next Monday, when the new round starts. Past rounds and their answers are in the <a href="/trivia/archive/">archive</a>.</p></div>`;
    $("share").addEventListener("click", async () => {
      try {
        if (navigator.share) await navigator.share({ text: share });
        else { await navigator.clipboard.writeText(share); $("shared").textContent = "Copied to your clipboard."; }
      } catch { /* share sheet closed */ }
    });
  }

  // ---------- standings ----------
  async function standings() {
    const week = new URLSearchParams(location.search).get("week");
    let d;
    try { d = await api(`/api/trivia/standings${week ? `?week=${encodeURIComponent(week)}` : ""}`); }
    catch (e) { root.innerHTML = `<div class="tv-card"><p>${esc(e.message)}</p></div>`; return; }
    if (!d.round) { root.innerHTML = `<div class="tv-card"><p class="tv-theme">No standings yet. The first round goes up soon.</p></div>`; return; }
    root.innerHTML = `<div class="tv-card">
      <label class="tv-fine" for="wk">Week</label>
      <select class="tv-select" id="wk">${d.weeks.map((w) => `<option value="${w.week_of}" ${w.week_of === d.round.week_of ? "selected" : ""}>${esc(weekLabel(w.week_of))}${w.status === "live" ? " (this week)" : ""}</option>`).join("")}</select>
      <p class="tv-theme" style="margin-top:14px">${esc(d.round.theme_line)}</p>
      ${d.rows.length ? `<table class="tv-table"><thead><tr><th>Rank</th><th>Name</th><th>Score</th></tr></thead><tbody>
        ${d.rows.map((r) => `<tr class="${r.host ? "host" : ""}"><td class="num">${r.rank}</td><td>${esc(r.name)}</td><td class="num">${r.score}/10</td></tr>`).join("")}
      </tbody></table>` : `<p class="tv-fine">Nobody has played this round yet.</p>`}
      ${d.round.status === "live" ? `<p class="tv-fine">Standings update as people play. <a href="/trivia/">Play this week's round</a>.</p>` : `<p class="tv-fine"><a href="/trivia/archive/?week=${d.round.week_of}">See this round's answers</a>.</p>`}</div>`;
    $("wk").addEventListener("change", (e) => { location.search = `?week=${e.target.value}`; });
  }

  // ---------- archive ----------
  async function archive() {
    const week = new URLSearchParams(location.search).get("week");
    if (week) return archiveWeek(week);
    let d;
    try { d = await api("/api/trivia/archive"); } catch (e) { root.innerHTML = `<div class="tv-card"><p>${esc(e.message)}</p></div>`; return; }
    root.innerHTML = `<div class="tv-card">${d.rounds.length ? `<ul class="tv-list">${d.rounds.map((r) => `<li>
        <a href="?week=${r.week_of}">Week of ${esc(weekLabel(r.week_of))}</a>
        <p>${esc(r.theme_line)}</p>
        <p class="tv-fine">${r.plays ? `${r.plays} played · average ${r.avg_score}/10` : "No entries"}</p></li>`).join("")}</ul>`
      : `<p class="tv-theme">Past rounds show up here once a week has finished.</p>`}</div>`;
  }

  async function archiveWeek(week) {
    let d;
    try { d = await api(`/api/trivia/archive/${encodeURIComponent(week)}`); }
    catch (e) { root.innerHTML = `<div class="tv-card"><p>That round isn't in the archive. <a href="/trivia/archive/">See all past rounds</a>.</p></div>`; return; }
    const cfg = await api("/api/trivia/current").catch(() => ({}));
    siteKey = cfg.siteKey || "";
    const limitMs = cfg.timeLimitMs || 600_000;
    const standingsBlock = d.standings.length ? `<h2 class="section-title" style="margin-top:26px">Final standings</h2>
      <table class="tv-table"><tbody>${d.standings.slice(0, 10).map((r) => `<tr class="${r.host ? "host" : ""}"><td class="num">${r.rank}</td><td>${esc(r.name)}</td><td class="num">${r.score}/10</td></tr>`).join("")}</tbody></table>
      <p class="tv-fine"><a href="/trivia/standings/?week=${d.round.week_of}">Full standings</a></p>` : "";

    // Answers revealed: after a practice round (results) or on request (no results).
    const showAnswers = (results, answers) => {
      stopClock();
      const by = new Map((results || []).map((r) => [r.n, r]));
      root.innerHTML = `<div class="tv-card">${sheetHead(d.round)}
        ${results ? `<div class="tv-score"><b>${results.filter((r) => r.correct).length}/10</b><span>practice score</span></div>` : ""}
        <ol class="tv-qs">${d.questions.map((q, i) => `<li><p class="clue"><b>${q.n}.</b>${esc(q.clue)}</p>
          <p class="tv-answer">${results ? `<span class="yours">You said: ${esc(answers[i] || "(blank)")}</span>
            <span class="tv-mark ${by.get(q.n)?.correct ? "ok" : "no"}">${by.get(q.n)?.correct ? "✓" : "✗"}</span><br>` : ""}
            Answer: <b>${esc(q.answer)}</b></p></li>`).join("")}</ol>
        ${standingsBlock}</div>`;
    };

    const practice = () => {
      root.innerHTML = `<form class="tv-card" id="sheet" autocomplete="off">
        <div class="tv-clock" id="clock" role="timer" aria-live="off"></div>${sheetHead(d.round)}
        ${sheetInputs(d.questions)}
        <div id="turnstile" class="tv-turnstile"></div>
        <div class="tv-actions"><button class="btn" type="submit" id="go">Check my answers</button></div>
        <p class="tv-msg" id="msg" aria-live="polite"></p><p class="tv-fine">Practice rounds don't count toward the standings.</p></form>`;
      remount();
      const f = $("sheet");
      let sending = false;
      const submit = async (auto) => {
        if (sending) return;
        const ans = d.questions.map((_, i) => f[`a${i}`].value.trim());
        if (ans.every((a) => !a)) {
          if (auto) showAnswers(null, []);
          else $("msg").textContent = "Answer at least one question first.";
          return;
        }
        sending = true;
        stopClock();
        $("go").disabled = true;
        $("msg").textContent = auto ? "Time's up. Grading your answers…" : "Grading your answers…";
        try {
          const token = await getToken();
          const r = await api(`/api/trivia/archive/${encodeURIComponent(week)}/practice`, { answers: ans, token });
          showAnswers(r.results, ans);
          window.scrollTo({ top: root.offsetTop - 20, behavior: "smooth" });
        } catch (err) { $("msg").textContent = err.message; sending = false; $("go").disabled = false; resetTurnstile(); }
      };
      f.addEventListener("submit", (e) => { e.preventDefault(); submit(false); });
      startClock(Date.now() + limitMs, () => submit(true));
    };

    root.innerHTML = `<div class="tv-card">${sheetHead(d.round)}
      <p>Play it for practice with the same ${minutes(limitMs)}-minute clock, or skip straight to the answers.</p>
      <div class="tv-actions"><button class="btn" type="button" id="begin">Start practice round</button>
        <button class="btn btn-quiet" type="button" id="reveal">Show the answers</button></div>
      ${standingsBlock}</div>`;
    $("begin").addEventListener("click", practice);
    $("reveal").addEventListener("click", () => showAnswers(null, []));
  }

  ({ play, standings, archive })[view]?.();
})();
