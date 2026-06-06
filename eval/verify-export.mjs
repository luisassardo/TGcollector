#!/usr/bin/env node
// Data-quality verifier for TG Collector exports (JSON or CSV).
//
// Usage:
//   node eval/verify-export.mjs <path-to-export.json>
//   node eval/verify-export.mjs <path-to-export.csv> --channel telegram
//
// JSON is the reliable source (nested fields are preserved). CSV is parsed
// best-effort (json-2-csv flattens/stringifies nested objects), so some
// structural checks are skipped for CSV.

import { readFileSync } from "node:fs";
import { basename, extname } from "node:path";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const channelFlag = args.indexOf("--channel");
const expectedChannel = channelFlag !== -1 ? args[channelFlag + 1] : null;

if (!file) {
  console.error("Usage: node eval/verify-export.mjs <export.json|csv> [--channel <handle>]");
  process.exit(2);
}

const raw = readFileSync(file, "utf8");
const isCsv = extname(file).toLowerCase() === ".csv";

// --- Minimal CSV parser (RFC4180-ish: quotes, escaped quotes, newlines) ---
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else {
      if (c === '"') inQuotes = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
      else if (c === "\r") { /* skip */ }
      else field += c;
    }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  const header = rows.shift() || [];
  return rows
    .filter((r) => r.length > 1 || (r.length === 1 && r[0] !== ""))
    .map((r) => Object.fromEntries(header.map((h, idx) => [h, r[idx] ?? ""])));
}

let records;
try {
  records = isCsv ? parseCsv(raw) : JSON.parse(raw);
} catch (err) {
  console.error(`Could not parse ${file}: ${err.message}`);
  process.exit(2);
}
if (!Array.isArray(records)) {
  console.error("Expected a top-level array of message records.");
  process.exit(2);
}

// --- Helpers ---
const has = (r, k) => r[k] !== undefined && r[k] !== null && r[k] !== "";
const isIso = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v)) && /\d{4}-\d{2}-\d{2}T/.test(v);
const pct = (n, d) => (d ? ((100 * n) / d).toFixed(1) + "%" : "n/a");

const total = records.length;
const present = (k) => records.filter((r) => has(r, k)).length;
const fieldKeys = [...new Set(records.flatMap((r) => Object.keys(r)))];

const problems = [];
const notes = [];

// 1. Duplicate ids
if (fieldKeys.includes("id")) {
  const ids = records.map((r) => String(r.id));
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
  const uniqueDupes = [...new Set(dupes)];
  if (uniqueDupes.length) problems.push(`Duplicate ids: ${uniqueDupes.length} (e.g. ${uniqueDupes.slice(0, 5).join(", ")})`);
  else notes.push(`ids unique: ${ids.length} rows, no duplicates`);
} else problems.push("No 'id' field present — cannot check duplicates.");

// 2. Date validity (ISO)
for (const dk of ["date", "editDate"]) {
  if (!fieldKeys.includes(dk)) continue;
  const vals = records.map((r) => r[dk]).filter((v) => v !== "" && v != null);
  const bad = vals.filter((v) => !isIso(v));
  if (bad.length) problems.push(`${dk}: ${bad.length}/${vals.length} non-ISO values (e.g. ${JSON.stringify(bad[0])})`);
  else if (vals.length) notes.push(`${dk}: all ${vals.length} values are valid ISO timestamps`);
}

// 3. messageLink format
if (fieldKeys.includes("messageLink")) {
  const links = records.map((r) => r.messageLink).filter(Boolean);
  const badLink = links.filter((l) => !/^https:\/\/t\.me\/.+\/\d+$/.test(l));
  if (badLink.length) problems.push(`messageLink: ${badLink.length} malformed (e.g. ${JSON.stringify(badLink[0])})`);
  else notes.push(`messageLink: ${links.length} well-formed t.me links`);
  if (expectedChannel) {
    const wrongCh = links.filter((l) => !l.includes(`/${expectedChannel}/`));
    if (wrongCh.length) problems.push(`messageLink: ${wrongCh.length} links not pointing to channel '${expectedChannel}'`);
  }
}

// 4. Numeric metrics sanity
for (const nk of ["views", "forwards", "replies"]) {
  if (!fieldKeys.includes(nk)) continue;
  const vals = records.map((r) => r[nk]).filter((v) => v !== "" && v != null);
  const nonNumeric = vals.filter((v) => Number.isNaN(Number(v)));
  if (nonNumeric.length) problems.push(`${nk}: ${nonNumeric.length} non-numeric values`);
}

// 5. Analysis fields coverage (informational, not errors)
const coverage = {};
for (const ak of ["fwdFrom", "reactions", "entities", "views", "forwards", "message"]) {
  if (fieldKeys.includes(ak)) coverage[ak] = `${present(ak)}/${total} (${pct(present(ak), total)})`;
}

// 6. Empty rows
const emptyRows = records.filter((r) => Object.values(r).every((v) => v === "" || v == null)).length;
if (emptyRows) problems.push(`${emptyRows} completely empty rows`);

// --- Report ---
console.log(`\n=== TG Collector export check: ${basename(file)} ===`);
console.log(`Format: ${isCsv ? "CSV (best-effort parse)" : "JSON"}`);
console.log(`Total records: ${total}`);
console.log(`Fields present: ${fieldKeys.join(", ")}`);

console.log(`\n-- Analysis-field coverage --`);
for (const [k, v] of Object.entries(coverage)) console.log(`  ${k.padEnd(10)} ${v}`);

if (notes.length) {
  console.log(`\n-- Passed checks --`);
  for (const n of notes) console.log(`  ✓ ${n}`);
}

if (problems.length) {
  console.log(`\n-- Issues found --`);
  for (const p of problems) console.log(`  ✗ ${p}`);
  console.log(`\nResult: ${problems.length} issue(s). Review above.\n`);
  process.exit(1);
} else {
  console.log(`\nResult: no structural issues detected. ✅\n`);
  process.exit(0);
}
