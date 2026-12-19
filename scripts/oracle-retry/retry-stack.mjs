#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");
const statePath = path.join(__dirname, "state.json");
const readmePath = path.join(repoRoot, "README.md");
const outDir = path.join(__dirname, "out");
const dashboardPath = path.join(outDir, "dashboard.html");

const args = new Set(process.argv.slice(2));
const isLoop = args.has("--loop");
const initOnly = args.has("--init");
const intervalIdx = process.argv.indexOf("--interval");
const intervalMinutes =
  intervalIdx !== -1 && Number(process.argv[intervalIdx + 1]) > 0
    ? Number(process.argv[intervalIdx + 1])
    : 45;

// Hide Oracle resource IDs (ocid1....) from anything written to the public README/state.
function redact(str) {
  return String(str || "").replace(/ocid1\.[a-z0-9._-]+/gi, "ocid1.…");
}

function loadDotEnv() {
  for (const candidate of [
    path.join(repoRoot, ".env.oracle-retry"),
    path.join(__dirname, ".env.oracle-retry"),
  ]) {
    if (!fs.existsSync(candidate)) continue;
    const raw = fs.readFileSync(candidate, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
      const eq = trimmed.indexOf("=");
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
      if (!process.env[key]) process.env[key] = val;
    }
    return candidate;
  }
  return null;
}

function nowIst() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  })
    .formatToParts(new Date())
    .reduce((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    timestamp: `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second} IST`,
  };
}

function nextIst(minutes) {
  let dt = new Date(Date.now() + minutes * 60 * 1000);
  if (process.env.GITHUB_ACTIONS) {
    // First wake-up slot (minutes 8/23/38/53, cron "8,23,38,53 * * * *")
    // that is at least 44 min after now, matching the workflow's skip rule.
    const earliest = Date.now() + 44 * 60 * 1000;
    dt = new Date(earliest);
    dt.setUTCSeconds(0, 0);
    while (![8, 23, 38, 53].includes(dt.getUTCMinutes()) || dt.getTime() < earliest) {
      dt = new Date(dt.getTime() + 60 * 1000);
    }
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  })
    .formatToParts(dt)
    .reduce((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second} IST`;
}

function loadState() {
  if (fs.existsSync(statePath)) {
    try {
      return JSON.parse(fs.readFileSync(statePath, "utf8"));
    } catch {}
  }
  return {
    status: "NOT_STARTED",
    gotServer: false,
    totalAttempts: 0,
    lastAttemptAt: null,
    nextAttemptAt: null,
    lastSummary: "Waiting for first run.",
    history: [],
  };
}

function countToday(history, todayDate) {
  return history.filter((h) => h.date === todayDate).length;
}

function escapeCell(str) {
  return String(str || "")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ")
    .trim();
}

function resultLabel(r) {
  if (r === "SUCCEEDED") return "✅ Got it";
  if (r === "NOT_AVAILABLE") return "❌ No capacity";
  return "⚠️ Error";
}

function shortText(str, max = 120) {
  const s = escapeCell(str);
  return s.length > max ? s.slice(0, max) + "…" : s;
}

function shortTime(t) {
  return t ? String(t).replace(/:\d\d IST$/, "") : "—";
}

function updateReadme(state, todayDate) {
  const triesToday = countToday(state.history || [], todayDate);
  const rows = (state.history || []).slice(0, 24);
  const log =
    rows.length === 0
      ? ["| — | — | No tries yet |"]
      : rows.map((r) => `| ${shortTime(r.time)} | ${resultLabel(r.result)} | ${shortText(r.details)} |`);

  const content = `# Oracle Server Status

| | |
|---|---|
| **Got the server?** | ${state.gotServer ? "✅ **YES**" : "❌ **Not yet**"} |
| **Tries today** | ${triesToday} |
| **Total tries** | ${state.totalAttempts || 0} |
| **Last try** | ${shortTime(state.lastAttemptAt)} IST |
| **Next try** | ${state.gotServer ? "Stopped (done)" : shortTime(state.nextAttemptAt) + " IST"} |
| **Last result** | ${shortText(state.lastSummary)} |

## Last 24 tries

| Time (IST) | Result | Details |
|---|---|---|
${log.join("\n")}
`;
  fs.writeFileSync(readmePath, content, "utf8");
}

function writeDashboard(state, todayDate) {
  fs.mkdirSync(outDir, { recursive: true });
  const payload = {
    ...state,
    triesToday: countToday(state.history || [], todayDate),
    todayDate,
  };
  const safeJson = JSON.stringify(payload).replace(/<\/script>/gi, "<\\/script>");
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="refresh" content="60" />
  <title>Lunar Club — Oracle Server Retry Dashboard</title>
  <style>
    :root {
      --bg: #faf6f0; --card: #ffffff; --ink: #2c221e; --muted: #6f5f58; --border: #e6ddd2;
      --ok-bg: #e7f3ea; --ok-ink: #1f5c2e; --warn-bg: #fdf1e6; --warn-ink: #924b12;
      --err-bg: #fbeaea; --err-ink: #8e2424;
    }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 32px 20px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--ink); line-height: 1.5; }
    .wrap { max-width: 920px; margin: 0 auto; }
    header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 24px; }
    h1 { margin: 0; font-size: 1.5rem; font-weight: 700; }
    .sub { color: var(--muted); font-size: 0.9rem; margin-top: 4px; }
    .badge { padding: 6px 14px; border-radius: 999px; font-weight: 600; font-size: 0.85rem; }
    .badge.SUCCEEDED { background: var(--ok-bg); color: var(--ok-ink); }
    .badge.SEARCHING, .badge.NOT_STARTED { background: var(--warn-bg); color: var(--warn-ink); }
    .badge.ERROR { background: var(--err-bg); color: var(--err-ink); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 14px; margin-bottom: 20px; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 16px 18px; }
    .label { font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
    .val { font-size: 1.15rem; font-weight: 600; margin-top: 4px; word-break: break-word; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 0.9rem; }
    th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
    th { color: var(--muted); font-weight: 600; font-size: 0.8rem; text-transform: uppercase; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>Lunar Club — Oracle Server Capacity Retry</h1>
        <div class="sub">Auto-refreshes every 60 seconds · Also mirrored in README.md</div>
      </div>
      <span id="statusBadge" class="badge"></span>
    </header>
    <div class="grid">
      <div class="card"><div class="label">Got Server?</div><div id="gotServer" class="val">—</div></div>
      <div class="card"><div class="label">Tries Today</div><div id="triesToday" class="val">0</div></div>
      <div class="card"><div class="label">Total Tries</div><div id="totalAttempts" class="val">0</div></div>
      <div class="card"><div class="label">Last Attempt</div><div id="lastAt" class="val">—</div></div>
      <div class="card"><div class="label">Next Check</div><div id="nextAt" class="val">—</div></div>
    </div>
    <div class="card" style="margin-bottom: 20px;">
      <div class="label">Latest Status Summary</div>
      <div id="summary" class="val" style="font-size: 1rem; font-weight: 500; margin-top: 8px;"></div>
    </div>
    <div class="card">
      <div class="label">Attempt History (Latest First)</div>
      <table>
        <thead><tr><th>Time (IST)</th><th>Result</th><th>Details</th></tr></thead>
        <tbody id="historyBody"></tbody>
      </table>
    </div>
  </div>
  <script id="stateData" type="application/json">${safeJson}</script>
  <script>
    const state = JSON.parse(document.getElementById("stateData").textContent);
    const badge = document.getElementById("statusBadge");
    badge.textContent = state.status;
    badge.className = "badge " + (state.status || "NOT_STARTED");
    document.getElementById("gotServer").textContent = state.gotServer ? "YES" : "NO";
    document.getElementById("triesToday").textContent = state.triesToday ?? 0;
    document.getElementById("totalAttempts").textContent = state.totalAttempts ?? 0;
    document.getElementById("lastAt").textContent = state.lastAttemptAt || "Not yet run";
    document.getElementById("nextAt").textContent = state.gotServer ? "Completed" : (state.nextAttemptAt || "Waiting");
    document.getElementById("summary").textContent = state.lastSummary || "";
    const body = document.getElementById("historyBody");
    const items = Array.isArray(state.history) ? state.history : [];
    const esc = s => String(s || "").replace(/[&<>"]/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c]));
    body.innerHTML = items.length
      ? items.map(r => "<tr><td>" + esc(r.time) + "</td><td><strong>" + esc(r.result) + "</strong></td><td>" + esc(r.details) + "</td></tr>").join("")
      : '<tr><td colspan="3" style="color:#6f5f58;">No attempts recorded yet.</td></tr>';
  </script>
</body>
</html>`;
  fs.writeFileSync(dashboardPath, html, "utf8");
}

function saveAll(state, todayDate) {
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n", "utf8");
  updateReadme(state, todayDate);
  writeDashboard(state, todayDate);
}

function runAttempt() {
  const { date: todayDate, timestamp } = nowIst();
  const state = loadState();
  if (state.gotServer || state.status === "SUCCEEDED") {
    console.log(`[${timestamp}] Already SUCCEEDED — skipping.`);
    saveAll(state, todayDate);
    return true;
  }

  const stackId = process.env.OCI_STACK_ID?.trim();
  if (!stackId) {
    throw new Error("OCI_STACK_ID is not set. Add it to .env.oracle-retry or GitHub Secrets.");
  }

  const attemptNum = (state.totalAttempts || 0) + 1;
  console.log(`[${timestamp}] Attempt #${attemptNum} — applying Resource Manager stack...`);

  let result = "ERROR";
  let details = "";

  try {
    const raw = execFileSync(
      "oci",
      [
        "resource-manager",
        "job",
        "create-apply-job",
        "--stack-id",
        stackId,
        "--execution-plan-strategy",
        "AUTO_APPROVED",
        "--wait-for-state",
        "SUCCEEDED",
        "--wait-for-state",
        "FAILED",
        "--wait-for-state",
        "CANCELED",
        "--max-wait-seconds",
        "600",
        "--display-name",
        `lunarclub-retry-${attemptNum}`,
        "--output",
        "json",
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
    );

    const parsed = JSON.parse(raw);
    const jobId = parsed?.data?.id;
    const lifecycle = parsed?.data?.["lifecycle-state"];

    if (lifecycle === "SUCCEEDED") {
      result = "SUCCEEDED";
      details = "Oracle provisioned LunarClub! Check Compute -> Instances for your IP.";
    } else {
      result = "NOT_AVAILABLE";
      try {
        const logs = execFileSync(
          "oci",
          ["resource-manager", "job", "get-job-logs-content", "--job-id", jobId],
          { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
        );
        let text = logs;
        try {
          const j = JSON.parse(logs);
          text = typeof j?.data === "string" ? j.data : JSON.stringify(j?.data ?? j);
        } catch {}
        const lines = text
          .split(/\r?\n/)
          .map((l) => l.replace(/^\S+ \S+\[TERRAFORM_CONSOLE\] \[\w+\]\s*/, "").trim())
          .filter(Boolean);
        const isCapacity = /out of (host )?capacity|OutOfHostCapacity/i.test(text);
        const errLines = lines.filter((l) =>
          /out of (host )?capacity|OutOfHostCapacity|Error:|error message|LimitExceeded|NotAuthorized|"message"/i.test(l)
        );
        if (isCapacity) {
          details = "Out of host capacity in the region. Will try again in 45 min.";
        } else {
          result = "ERROR";
          details =
            errLines.slice(0, 3).join(" | ").slice(0, 400) ||
            `Job ended with state: ${lifecycle}`;
        }
      } catch {
        details = `Job ended with state: ${lifecycle}`;
      }
    }
  } catch (err) {
    const msg = String(err?.stderr || err?.message || err)
      .split(/\r?\n/)
      .filter((l) => !/^\s*Warning:/i.test(l))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    details = msg.length > 400 ? msg.slice(0, 400) + "..." : msg;
  }

  details = redact(details);
  const nextCheck = result === "SUCCEEDED" ? null : nextIst(intervalMinutes);
  const entry = { date: todayDate, time: timestamp, result, details };
  const history = [entry, ...(state.history || [])].slice(0, 200);

  const newState = {
    status: result === "SUCCEEDED" ? "SUCCEEDED" : "SEARCHING",
    gotServer: result === "SUCCEEDED",
    totalAttempts: attemptNum,
    lastAttemptAt: timestamp,
    lastAttemptEpoch: Math.floor(Date.now() / 1000),
    nextAttemptAt: nextCheck,
    lastSummary: details,
    history,
  };

  saveAll(newState, todayDate);
  console.log(`[${timestamp}] Result: ${result} — ${details}`);
  return result === "SUCCEEDED";
}

async function main() {
  loadDotEnv();
  const { date: todayDate } = nowIst();

  if (initOnly) {
    const state = loadState();
    saveAll(state, todayDate);
    console.log(`Initialized README status and dashboard at ${dashboardPath}`);
    return;
  }

  if (isLoop) {
    while (true) {
      const done = runAttempt();
      if (done) break;
      await new Promise((r) => setTimeout(r, intervalMinutes * 60 * 1000));
    }
  } else {
    runAttempt();
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
