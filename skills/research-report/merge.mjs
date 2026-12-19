#!/usr/bin/env node
// Collects the research subagents' findings in a work folder.
// Usage: node merge.mjs <workdir> [chunks]
// Writes:
//   checklist-<n>.json  sources still to verify, split into [chunks] parts (default 3) for parallel verifiers
//   sources.json        every source once, with its verification status merged in from verdicts-*.json;
//                       a page cited by several agents keeps the first ID, the others become its `aliases`
//   digest.md           all findings in one compact list, the input for synthesis
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const [, , dir, chunksArg] = process.argv;
if (!dir) {
  console.error('Usage: node merge.mjs <workdir> [chunks]');
  process.exit(1);
}
const chunks = Number(chunksArg ?? 3);
const files = readdirSync(dir);
const read = (f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));

const findings = files.filter((f) => /^findings-.+\.json$/.test(f)).sort().map(read);
const verdicts = new Map(files.filter((f) => /^verdicts-.+\.json$/.test(f)).flatMap(read).map((v) => [v.source, v]));

const STATUS = { verified: 'verified', partial: 'partial', failed: 'failed', unreachable: 'unchecked' };

// Same page, same key: ignores the #fragment, tracking parameters, a trailing slash, and arXiv's abs/html/pdf and version variants.
const pageKey = (url) => {
  const arxiv = /arxiv\.org\/(?:abs|html|pdf)\/(\d{4}\.\d{4,5})/i.exec(url ?? '');
  if (arxiv) return `arxiv:${arxiv[1]}`;
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$)/i.test(k)) u.searchParams.delete(k);
    return `${u.host.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${u.search}`;
  } catch {
    return String(url);
  }
};
const groups = new Map();
for (const p of findings)
  for (const s of p.sources) {
    const k = pageKey(s.url);
    groups.set(k, [...(groups.get(k) ?? []), { ...s, perspective: p.perspective }]);
  }

const canonical = new Map(); // any source ID -> the ID that stands for its page
const sources = [...groups.values()].map((group) => {
  const [first, ...rest] = group;
  for (const s of group) canonical.set(s.id, first.id);
  const found = group.map((s) => verdicts.get(s.id)).filter(Boolean);
  const states = new Set(found.map((v) => STATUS[v.verdict] ?? 'unchecked'));
  const note = found.find((v) => v.note && v.verdict !== 'verified')?.note;
  return {
    ...first,
    // An arXiv abstract page lacks the body text the other agents quoted, so prefer the full text.
    url: (group.find((s) => /arxiv\.org\/html\//i.test(s.url ?? '')) ?? first).url,
    // Agents that disagree on the type: take the cautious one.
    type: group.every((s) => s.type === 'primary') ? 'primary' : 'secondary',
    ...(rest.length ? { aliases: rest.map((s) => s.id) } : {}),
    // Different verdicts on one page mean only part of the evidence was confirmed.
    verified: states.size === 0 ? 'unchecked' : states.size === 1 ? [...states][0] : 'partial',
    ...(note ? { note } : {}),
  };
});
writeFileSync(join(dir, 'sources.json'), JSON.stringify(sources, null, 2));

// One checklist entry per page, with the evidence of every agent that cited it.
const evidence = new Map();
const addEvidence = (id, ...items) => {
  const key = canonical.get(id) ?? id;
  evidence.set(key, [...(evidence.get(key) ?? []), ...items]);
};
for (const p of findings) {
  for (const f of p.findings) addEvidence(f.source, f.evidence);
  for (const c of p.chart_candidates ?? []) addEvidence(c.source, ...c.data.map((d) => `${d.label}: ${d.value}`));
}
const todo = sources
  .filter((s) => ![s.id, ...(s.aliases ?? [])].some((id) => verdicts.has(id)) && evidence.has(s.id))
  .map((s) => ({ source: s.id, url: s.url, evidence: evidence.get(s.id) }));
const size = Math.ceil(todo.length / chunks) || 1;
for (let i = 0; i * size < todo.length; i++)
  writeFileSync(join(dir, `checklist-${i + 1}.json`), JSON.stringify(todo.slice(i * size, (i + 1) * size), null, 2));

const line = (f, byId) => {
  const s = byId.get(f.source);
  return `- [${f.id}] (${f.kind}, ${f.confidence}) ${f.claim}\n  evidence: "${f.evidence}"\n  source: [${s?.id ?? f.source}] ${s?.publisher ?? '?'}, ${s?.date ?? '?'}, ${s?.type ?? '?'}, ${s?.verified ?? '?'}`;
};
const byId = new Map(sources.flatMap((s) => [s.id, ...(s.aliases ?? [])].map((id) => [id, s])));
const digest = findings
  .map(
    (p) => `## ${p.perspective}\n\n${p.summary}\n\n${p.findings.map((f) => line(f, byId)).join('\n')}\n\n` +
      `Charts:\n${(p.chart_candidates ?? []).map((c) => `- ${c.title} (${c.unit}, ${c.kind}) [${byId.get(c.source)?.id ?? c.source}] ${byId.get(c.source)?.verified}: ${c.data.map((d) => `${d.label}=${d.value}`).join(', ')}`).join('\n') || '- none'}\n\n` +
      `Disagreements:\n${(p.disagreements ?? []).map((d) => `- ${d}`).join('\n')}\n\nWatch:\n${(p.watch ?? []).map((w) => `- ${w}`).join('\n')}`
  )
  .join('\n\n');
writeFileSync(join(dir, 'digest.md'), digest);

const count = (k) => sources.filter((s) => s.verified === k).length;
console.log(`${findings.length} perspectives, ${findings.reduce((n, p) => n + p.findings.length, 0)} findings, ${sources.length} sources (${sources.filter((s) => s.type === 'primary').length} primary), ${canonical.size - sources.length} duplicate(s) merged.`);
console.log(`Verification: ${count('verified')} verified, ${count('partial')} partial, ${count('failed')} failed, ${count('unchecked')} unchecked. ${todo.length} to check${todo.length ? ` in ${Math.ceil(todo.length / size)} checklist file(s)` : ''}.`);
