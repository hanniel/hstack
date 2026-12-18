#!/usr/bin/env node
// Collects the research subagents' findings in a work folder.
// Usage: node merge.mjs <workdir> [chunks]
// Writes:
//   checklist-<n>.json  sources still to verify, split into [chunks] parts (default 3) for parallel verifiers
//   sources.json        every source with its verification status merged in from verdicts-*.json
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
const sources = findings.flatMap((p) =>
  p.sources.map((s) => {
    const v = verdicts.get(s.id);
    return {
      ...s,
      perspective: p.perspective,
      verified: v ? STATUS[v.verdict] ?? 'unchecked' : 'unchecked',
      ...(v?.note && v.verdict !== 'verified' ? { note: v.note } : {}),
    };
  })
);
writeFileSync(join(dir, 'sources.json'), JSON.stringify(sources, null, 2));

// Sources sharing a URL are checked once each anyway; their evidence differs per finding.
const evidence = new Map();
for (const p of findings) {
  for (const f of p.findings) (evidence.get(f.source) ?? evidence.set(f.source, []).get(f.source)).push(f.evidence);
  for (const c of p.chart_candidates ?? []) (evidence.get(c.source) ?? evidence.set(c.source, []).get(c.source)).push(...c.data.map((d) => `${d.label}: ${d.value}`));
}
const todo = sources
  .filter((s) => !verdicts.has(s.id) && evidence.has(s.id))
  .map((s) => ({ source: s.id, url: s.url, evidence: evidence.get(s.id) }));
const size = Math.ceil(todo.length / chunks) || 1;
for (let i = 0; i * size < todo.length; i++)
  writeFileSync(join(dir, `checklist-${i + 1}.json`), JSON.stringify(todo.slice(i * size, (i + 1) * size), null, 2));

const line = (f, byId) => {
  const s = byId.get(f.source);
  return `- [${f.id}] (${f.kind}, ${f.confidence}) ${f.claim}\n  evidence: "${f.evidence}"\n  source: [${f.source}] ${s?.publisher ?? '?'}, ${s?.date ?? '?'}, ${s?.type ?? '?'}, ${s?.verified ?? '?'}`;
};
const byId = new Map(sources.map((s) => [s.id, s]));
const digest = findings
  .map(
    (p) => `## ${p.perspective}\n\n${p.summary}\n\n${p.findings.map((f) => line(f, byId)).join('\n')}\n\n` +
      `Charts:\n${(p.chart_candidates ?? []).map((c) => `- ${c.title} (${c.unit}, ${c.kind}) [${c.source}] ${byId.get(c.source)?.verified}: ${c.data.map((d) => `${d.label}=${d.value}`).join(', ')}`).join('\n') || '- none'}\n\n` +
      `Disagreements:\n${(p.disagreements ?? []).map((d) => `- ${d}`).join('\n')}\n\nWatch:\n${(p.watch ?? []).map((w) => `- ${w}`).join('\n')}`
  )
  .join('\n\n');
writeFileSync(join(dir, 'digest.md'), digest);

const count = (k) => sources.filter((s) => s.verified === k).length;
console.log(`${findings.length} perspectives, ${findings.reduce((n, p) => n + p.findings.length, 0)} findings, ${sources.length} sources (${sources.filter((s) => s.type === 'primary').length} primary).`);
console.log(`Verification: ${count('verified')} verified, ${count('partial')} partial, ${count('failed')} failed, ${count('unchecked')} unchecked. ${todo.length} to check${todo.length ? ` in ${Math.ceil(todo.length / size)} checklist file(s)` : ''}.`);
