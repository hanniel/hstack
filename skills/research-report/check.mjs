#!/usr/bin/env node
// Checks a rendered report and its report.json before it counts as done.
// Usage: node check.mjs <report.json> <report.html>   Exit code 1 on any FAIL.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const [, , jsonPath, htmlPath] = process.argv;
if (!jsonPath || !htmlPath) {
  console.error('Usage: node check.mjs <report.json> <report.html>');
  process.exit(1);
}
const r = JSON.parse(readFileSync(jsonPath, 'utf8'));
if (typeof r.sources === 'string') r.sources = JSON.parse(readFileSync(join(dirname(jsonPath), r.sources), 'utf8'));
const html = readFileSync(htmlPath, 'utf8');
const fails = [];
const warns = [];

// Self-contained: nothing may load from outside the file. Plain <a href> links to sources are fine.
const external = [
  [/<script\b[^>]*\bsrc=/i, 'external script'],
  [/<link\b/i, '<link> element'],
  [/@import/i, '@import'],
  [/url\(\s*['"]?(https?:)?\/\//i, 'url() to a remote file'],
  [/<(img|iframe|video|audio|source|embed|object)\b[^>]*\bsrc=["']?(https?:)?\/\//i, 'remote media'],
];
for (const [re, what] of external) if (re.test(html)) fails.push(`Loads something from outside the file: ${what}`);

const h1 = (html.match(/<h1\b/g) ?? []).length;
if (h1 !== 1) fails.push(`Expected exactly one h1, found ${h1}`);

// Copy rule: no em or en dashes in our own copy. The source list quotes titles and verifier notes as published, so it is skipped.
const text = html.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<section id="sources">[\s\S]*?<\/section>/, '').replace(/<[^>]+>/g, ' ');
const dashes = text.match(/.{0,30}[–—].{0,30}/g);
if (dashes) fails.push(`Em/en dashes in copy (${dashes.length}): ${dashes.slice(0, 3).map((d) => `"${d.trim()}"`).join(' | ')}`);

// Every in-page anchor resolves.
const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
for (const [, target] of html.matchAll(/href="#([^"]+)"/g)) if (!ids.has(target)) fails.push(`Broken in-page link #${target}`);

// Source rules.
const byId = new Map(r.sources.flatMap((s) => [s.id, ...(s.aliases ?? [])].map((id) => [id, s])));
const citedIds = new Set();
const walk = (v) => {
  if (typeof v === 'string') for (const [, ids] of v.matchAll(/\[([a-z]+-s\d+(?:\s*,\s*[a-z]+-s\d+)*)\]/g)) ids.split(/\s*,\s*/).forEach((id) => citedIds.add(id));
  else if (Array.isArray(v)) v.forEach(walk);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) (k === 'source' ? [].concat(x).forEach((id) => citedIds.add(id)) : walk(x));
};
walk({ ...r, sources: undefined });
for (const id of citedIds) {
  const s = byId.get(id);
  if (!s) { fails.push(`Cited source missing from sources: ${id}`); continue; }
  if (!/^https:\/\//.test(s.url ?? '')) warns.push(`${id} has no https URL: ${s.url}`);
  if (s.verified === 'failed') fails.push(`${id} is cited but failed verification: ${s.url}`);
  if (!s.verified || s.verified === 'unchecked') warns.push(`${id} was not re-checked by the verifier`);
}

// Charts may only plot numbers from a verified source.
for (const sec of r.sections) for (const c of sec.charts ?? (sec.chart ? [sec.chart] : []))
  for (const id of [].concat(c.source)) if (byId.get(id)?.verified !== 'verified') fails.push(`Chart "${c.title}" uses ${id}, which is not verified`);

// Key numbers and the bottom line carry the most weight: their sources must be verified.
for (const k of r.key_numbers ?? []) for (const id of [].concat(k.source)) if (byId.get(id)?.verified !== 'verified') fails.push(`Key number "${k.value}" uses ${id}, which is not verified`);
for (const b of r.bottom_line) {
  const ids = [...b.text.matchAll(/\[([a-z]+-s\d+(?:\s*,\s*[a-z]+-s\d+)*)\]/g)].flatMap((m) => m[1].split(/\s*,\s*/));
  if (!ids.length) fails.push(`Bottom-line item has no citation: "${b.text.slice(0, 60)}"`);
}

// The user asked for primary sources: flag headline claims that rest on secondary sources alone.
const allSecondary = (ids) => ids.length && ids.every((id) => byId.get(id)?.type !== 'primary');
for (const k of r.key_numbers ?? []) if (allSecondary([].concat(k.source))) warns.push(`Key number "${k.value}" rests only on secondary sources`);
for (const b of r.bottom_line) {
  const ids = [...b.text.matchAll(/\[([a-z]+-s\d+(?:\s*,\s*[a-z]+-s\d+)*)\]/g)].flatMap((m) => m[1].split(/\s*,\s*/));
  if (allSecondary(ids)) warns.push(`Bottom-line item rests only on secondary sources: "${b.text.slice(0, 60)}"`);
}

const cited = [...new Set([...citedIds].map((id) => byId.get(id)).filter(Boolean))];
const primaryShare = cited.length ? cited.filter((s) => s.type === 'primary').length / cited.length : 0;
if (primaryShare < 0.5) warns.push(`Only ${Math.round(primaryShare * 100)}% of cited sources are primary`);
if (r.bottom_line.length > 6) warns.push(`Bottom line has ${r.bottom_line.length} items; 3-5 reads better`);

for (const w of warns) console.log(`WARN  ${w}`);
for (const f of fails) console.log(`FAIL  ${f}`);
console.log(fails.length ? `\n${fails.length} failure(s).` : `\nOK: ${cited.length} sources cited, ${Math.round(primaryShare * 100)}% primary, ${warns.length} warning(s).`);
process.exit(fails.length ? 1 : 0);
