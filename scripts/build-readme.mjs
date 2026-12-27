#!/usr/bin/env node
// Rebuilds README.md from the Nonlinear job board's Canada engineering feed.
// No dependencies: Node 20+ (global fetch).
//
//   node scripts/build-readme.mjs                 # fetch the live feed
//   node scripts/build-readme.mjs --from feed.json  # build from a saved copy
//
// The README is the product. Two tables: companies that raised in the last
// 90 days first (the reason this list exists), then everyone else hiring
// engineers in Canada.

import { readFile, writeFile } from "node:fs/promises";

const FEED = "https://jobs.nonlinearproject.com/api/feeds/canada-engineering";
const UTM = "utm_source=github&utm_medium=readme&utm_campaign=canada-startup-jobs";
const MATCH_URL = `https://jobs.nonlinearproject.com/?${UTM}#match`;
const BOARD_URL = `https://jobs.nonlinearproject.com/canada?${UTM}`;
const RECENT_DAYS = 90;

const args = process.argv.slice(2);
const fromIdx = args.indexOf("--from");

async function loadFeed() {
  if (fromIdx >= 0) return JSON.parse(await readFile(args[fromIdx + 1], "utf8"));
  const res = await fetch(FEED, { headers: { "User-Agent": "canada-startup-jobs-readme" } });
  if (!res.ok) throw new Error(`feed returned ${res.status}`);
  const body = await res.json();
  if (!Array.isArray(body.roles)) throw new Error("feed has no roles array");
  return body;
}

const withUtm = (url) => `${url}${url.includes("?") ? "&" : "?"}${UTM}`;

// "$4000M" -> "$4B", "$12.5M" stays, "$850K" stays.
function money(amount) {
  if (!amount) return "";
  const m = /^\$?\s*([\d.,]+)\s*([KMB])?$/i.exec(amount.trim());
  if (!m) return amount.trim();
  let n = parseFloat(m[1].replace(/,/g, ""));
  let unit = (m[2] || "").toUpperCase();
  if (unit === "M" && n >= 1000) {
    n = n / 1000;
    unit = "B";
  }
  const shown = Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, "");
  return `$${shown}${unit}`;
}

function monthYear(iso) {
  if (!iso) return "";
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return d.toLocaleDateString("en-CA", { month: "short", year: "numeric", timeZone: "UTC" });
}

// Escape the characters that break a Markdown table cell or link text.
const cell = (s) =>
  String(s ?? "")
    .replace(/\|/g, "\\|")
    .replace(/[[\]]/g, (b) => `\\${b}`)
    .replace(/\s+/g, " ")
    .trim();

// Drop requisition codes some ATSs append to titles: "Staff AI Platform
// Developer [590]" (D-Wave), "Engineer (R-1234)". Readers don't need them,
// and square brackets break Markdown link text.
const cleanTitle = (t) =>
  String(t ?? "")
    .replace(/\s*\[[A-Z]{0,4}-?\d{2,}\]\s*$/i, "")
    .replace(/\s*\((?:req\s*#?\s*|R-?|JR-?)\d{3,}\)\s*$/i, "")
    .trim();

function raiseLabel(r) {
  const parts = [cell(r.funding_round), money(r.funding_amount)].filter(Boolean);
  const when = monthYear(r.funding_date);
  return [parts.join(" · "), when].filter(Boolean).join(", ") || "—";
}

function where(r) {
  const cities = (r.cities || []).filter(Boolean);
  return cell(cities.length ? cities.join(", ") : r.location || "Canada");
}

function table(roles) {
  const out = ["| Company | Raise | Role | Location | Salary |", "| --- | --- | --- | --- | --- |"];
  let last = null;
  for (const r of roles) {
    const same = r.company === last;
    const company = same ? "↳" : `**[${cell(r.company)}](${withUtm(r.company_url)})**`;
    out.push(
      `| ${company} | ${same ? "" : raiseLabel(r)} | [${cell(cleanTitle(r.title))}](${withUtm(r.url)}) | ${where(r)} | ${cell(r.salary) || "—"} |`
    );
    last = r.company;
  }
  return out.join("\n");
}

function cityCounts(roles) {
  const counts = new Map();
  for (const r of roles) for (const c of r.cities || []) counts.set(c, (counts.get(c) || 0) + 1);
  return [...counts.entries()]
    .filter(([c]) => c !== "Canada")
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([c, n]) => `${c} ${n}`)
    .join(" · ");
}

const feed = await loadFeed();
const roles = feed.roles;
const cutoff = new Date(Date.now() - RECENT_DAYS * 86400000).toISOString().slice(0, 10);
const recent = roles.filter((r) => (r.funding_date || "") >= cutoff);
const rest = roles.filter((r) => (r.funding_date || "") < cutoff);
const companies = new Set(roles.map((r) => r.company)).size;
const recentCompanies = new Set(recent.map((r) => r.company)).size;
const updated = new Date(feed.generated_at || Date.now()).toLocaleDateString("en-CA", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "America/Toronto",
});

const readme = `# Canada Startup Jobs

**Engineering jobs in Canada at startups that just raised money.** Updated every day.

${roles.length} open roles at ${companies} companies. ${recent.length} of them are at ${recentCompanies} companies that raised in the last ${RECENT_DAYS} days.

${cityCounts(roles)}

Most job lists tell you who's hiring. This one also tells you **who just raised**: the round, the amount and when. A fresh round usually means runway, budget for new hires and a team that's about to grow.

> **Want roles picked for you?** Tell us what you're looking for and we'll send you matching roles from new funding rounds, reviewed by a person. [Get matched →](${MATCH_URL})

*Last updated ${updated}. Roles come from each company's own careers page and are checked daily. Closed roles drop off automatically.*

## Raised in the last ${RECENT_DAYS} days

${recent.length ? table(recent) : "_No companies in this window right now._"}

## Also hiring engineers in Canada

${table(rest)}

---

**How this list works.** [The Nonlinear Project's job board](${BOARD_URL}) tracks funding rounds from BetaKit, Tech.eu, SEC filings and other sources, then reads each funded company's careers page every day. A role is listed here if its location is in Canada (or remote within Canada) and it's an engineering, ML, data, security or hardware role. Funding is the company's latest known round.

Spotted a mistake, or a Canadian startup that's missing? [Open an issue](../../issues).

> **Looking for something specific?** [Get matched →](${MATCH_URL})
`;

await writeFile(new URL("../README.md", import.meta.url), readme);
console.log(`README.md: ${roles.length} roles, ${companies} companies, ${recent.length} recent`);
