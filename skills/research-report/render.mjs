#!/usr/bin/env node
// Renders a report.json (schema: schema.md) into one self-contained HTML file.
// Usage: node render.mjs <report.json> <out.html>
// No dependencies on purpose: the output must not need anything but the file itself.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [, , inPath, outPath] = process.argv;
if (!inPath || !outPath) {
  console.error('Usage: node render.mjs <report.json> <out.html>');
  process.exit(1);
}
const r = JSON.parse(readFileSync(inPath, 'utf8'));
// "sources": "sources.json" points at merge.mjs output, so verification status is never copied by hand.
if (typeof r.sources === 'string') r.sources = JSON.parse(readFileSync(join(dirname(inPath), r.sources), 'utf8'));
const css = readFileSync(join(here, 'report.css'), 'utf8');

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Sources are numbered in order of first citation, so the list reads top to bottom like the report.
// An alias is the ID another agent gave the same page (see merge.mjs).
const sourceById = new Map(r.sources.flatMap((s) => [s.id, ...(s.aliases ?? [])].map((id) => [id, s])));
const order = [];
const num = (id) => {
  if (!sourceById.has(id)) throw new Error(`Cited source not in sources: ${id}`);
  const main = sourceById.get(id).id;
  let i = order.indexOf(main);
  if (i === -1) i = order.push(main) - 1;
  return i + 1;
};
const cite = (ids) =>
  `<sup class="cite">${[...new Set([].concat(ids).map(num))]
    .map((n) => `<a href="#src-${n}" aria-label="Source ${n}">[${n}]</a>`)
    .join('')}</sup>`;

// Inline markup in text fields: `code`, **bold** and citation markers like [pay-s1] or [pay-s1, reg-s2].
const fmt = (text) => {
  // Code is set aside first, so nothing inside it is read as markup. A NUL cannot occur in the text itself.
  const code = [];
  return esc(String(text ?? '').replaceAll('\0', ''))
    .replace(/`([^`]+)`/g, (_, c) => `\0${code.push(c) - 1}\0`)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\s*\[([a-z]+-s\d+(?:\s*,\s*[a-z]+-s\d+)*)\]/g, (_, ids) => cite(ids.split(/\s*,\s*/)))
    .replace(/\0(\d+)\0/g, (_, i) => `<code>${code[i]}</code>`);
};

const KIND = { data: 'Data', fact: 'Fact', forecast: 'Forecast', opinion: 'Opinion' };
const kind = (k) => (k ? `<span class="kind kind-${esc(k)}">${KIND[k] ?? esc(k)}</span>` : '');
// In running text only projections and views are labelled; unlabelled means measured or documented. Keeps the page quiet.
const flag = (k) => (k === 'forecast' || k === 'opinion' ? kind(k) : '');
const CONF = { high: 3, medium: 2, low: 1 };
const conf = (c) => {
  if (!c) return '';
  const n = CONF[c] ?? 0;
  return `<span class="conf" title="Confidence: ${esc(c)}">${[1, 2, 3]
    .map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`)
    .join('')} ${esc(c)} confidence</span>`;
};

const fmtNum = (v, unit) => {
  const s = Number(v).toLocaleString('en-US', { maximumFractionDigits: 1 });
  return unit === '%' ? `${s}%` : s;
};

function table(rows, headers) {
  return `<details class="table"><summary>Show as table</summary><table><thead><tr>${headers
    .map((h, i) => `<th${i ? ' class="num"' : ''}>${esc(h)}</th>`)
    .join('')}</tr></thead><tbody>${rows
    .map((row) => `<tr>${row.map((c, i) => `<td${i ? ' class="num"' : ''}>${esc(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></details>`;
}

// Horizontal bars in HTML: labels stay readable at phone width, every bar is direct-labelled.
function barChart(c) {
  const max = Math.max(...c.data.map((d) => d.value));
  if (c.data.some((d) => d.value < 0)) throw new Error(`Negative values not supported: ${c.title}`);
  const rows = c.data
    .map((d) => {
      const fc = d.forecast || c.kind === 'forecast';
      const pct = max ? (d.value / max) * 100 : 0;
      return `<div class="bar-row"><span class="bar-label">${esc(d.label)}</span><span class="bar-track"><span class="bar-fill${fc ? ' forecast' : ''}" style="width:calc((100% - 4.5rem) * ${(pct / 100).toFixed(4)})"></span><span class="bar-value">${esc(d.display ?? fmtNum(d.value, c.unit))}</span></span></div>`;
    })
    .join('');
  return `<div class="bars" role="img" aria-label="${esc(c.title)}">${rows}</div>`;
}

const niceMax = (v) => {
  const p = 10 ** Math.floor(Math.log10(v || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v);
};

// Line chart in SVG for change over time. Max two series; the second is muted and dashed.
function lineChart(c) {
  const series = c.series ?? [{ name: c.title, data: c.data }];
  if (series.length > 2) throw new Error(`Line charts take at most two series: ${c.title}`);
  const labels = series[0].data.map((d) => d.label);
  const W = 480, H = 240, L = 40, R = 56, T = 16, B = 28;
  const max = niceMax(Math.max(...series.flatMap((s) => s.data.map((d) => d.value))));
  const x = (i) => L + (labels.length === 1 ? 0 : (i * (W - L - R)) / (labels.length - 1));
  const y = (v) => T + (H - T - B) * (1 - v / max);
  // 5 steps for maxima like 10, 25, 50; 4 for 20, so tick labels stay round numbers.
  const lead = max / 10 ** Math.floor(Math.log10(max));
  const steps = lead === 2 ? 4 : 5;
  const grid = Array.from({ length: steps + 1 }, (_, i) => i / steps)
    .map((f) => {
      const v = max * f;
      return `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="muted" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${fmtNum(v, c.unit)}</text>`;
    })
    .join('');
  const step = Math.ceil(labels.length / 8);
  const xl = labels
    .map((l, i) => (i % step === 0 || i === labels.length - 1 ? `<text class="muted" x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(l)}</text>` : ''))
    .join('');
  const lines = series
    .map((s, si) => {
      const cls = si ? ' s2' : '';
      const pts = s.data.map((d, i) => `${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(' ');
      const dots = s.data
        .map((d, i) => `<circle class="dot${cls}" cx="${x(i)}" cy="${y(d.value)}" r="4"><title>${esc(s.name)}, ${esc(d.label)}: ${esc(fmtNum(d.value, c.unit))}</title></circle>`)
        .join('');
      const last = s.data.at(-1);
      const end = `<text x="${x(s.data.length - 1) + 8}" y="${y(last.value) + 4}">${esc(fmtNum(last.value, c.unit))}</text>`;
      return `<polyline class="line${cls}" points="${pts}"/>${dots}${end}`;
    })
    .join('');
  const legend =
    series.length > 1
      ? `<p class="legend">${series.map((s, i) => `${i ? 'Dashed line' : 'Solid line'}: ${esc(s.name)}`).join(' · ')}</p>`
      : '';
  return `${legend}<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(c.title)}">${grid}${xl}${lines}</svg>`;
}

function chart(c) {
  if (!c) return '';
  const body = c.type === 'line' ? lineChart(c) : barChart(c);
  const series = c.series ?? [{ name: c.unit ?? 'Value', data: c.data }];
  const rows = series[0].data.map((d, i) => [d.label, ...series.map((s) => fmtNum(s.data[i].value, c.unit))]);
  const forecastNote =
    c.kind === 'forecast' ? ' These are forecasts, not measurements.' : c.data?.some((d) => d.forecast) ? ' Outlined bars are forecasts.' : '';
  return `<figure>
<h3>${esc(c.title)}${flag(c.kind) ? ` ${flag(c.kind)}` : ''}</h3>
${c.unit && c.unit !== '%' ? `<p class="unit">${esc(c.unit)}</p>` : ''}
${body}
<figcaption>${fmt(c.caption ?? '')}${forecastNote} Source: ${cite(c.source)}</figcaption>
${table(rows, ['', ...series.map((s) => s.name)])}
</figure>`;
}

// "2026-12-15" -> "15 December 2026"; anything else is shown as given.
const longDate = (d) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d ?? '');
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : d;
};

const words = JSON.stringify([r.lede, r.bottom_line, r.sections, r.tensions, r.watch]).split(/\s+/).length;
const minutes = Math.max(1, Math.round(words / 230));

// A function, so sections are rendered (and their citations numbered) at their place in the page.
const sectionsHtml = () => r.sections
  .map(
    (s) => `<section id="${esc(s.id)}">
<h2>${esc(s.title)}</h2>
${s.summary ? `<p>${fmt(s.summary)}</p>` : ''}
${s.points?.length ? `<ul class="points">${s.points.map((p) => `<li>${flag(p.kind)}${p.kind === 'forecast' || p.kind === 'opinion' ? ' ' : ''}${fmt(p.text)}</li>`).join('')}</ul>` : ''}
${(s.charts ?? (s.chart ? [s.chart] : [])).map(chart).join('')}
</section>`
  )
  .join('\n');

// Body first, so citation numbers follow reading order; the source list is built last.
const bodyHtml = `
<header>
<h1>${esc(r.title)}</h1>
<p class="lede">${fmt(r.lede)}</p>
<p class="byline">Research report · <time datetime="${esc(r.date)}">${esc(longDate(r.date))}</time> · ${minutes} min read</p>
<p class="question"><span>Question</span> ${esc(r.question)}</p>
</header>

<section class="bottom" aria-labelledby="bottom-line">
<h2 id="bottom-line">Bottom line</h2>
<ol>${r.bottom_line.map((b) => `<li>${fmt(b.text)} ${conf(b.confidence)}</li>`).join('')}</ol>
</section>

${
  r.key_numbers?.length
    ? `<ul class="numbers" aria-label="Key numbers">${r.key_numbers
        .map((k) => `<li><b>${esc(k.value)}</b><span>${fmt(k.label)}${cite(k.source)}</span>${flag(k.kind) ? `<span>${flag(k.kind)}</span>` : ''}</li>`)
        .join('')}</ul>`
    : ''
}

<nav aria-label="Contents"><ol>${r.sections.map((s) => `<li><a href="#${esc(s.id)}">${esc(s.title)}</a></li>`).join('')}${
  r.tensions?.length ? '<li><a href="#tensions">Where the evidence disagrees</a></li>' : ''
}${r.watch?.length ? '<li><a href="#watch">What to watch</a></li>' : ''}<li><a href="#method">Method</a></li><li><a href="#sources">Sources</a></li></ol></nav>

${sectionsHtml()}

${r.tensions?.length ? `<section id="tensions"><h2>Where the evidence disagrees</h2>${r.tensions.map((t) => `<p class="callout">${fmt(t)}</p>`).join('')}</section>` : ''}

${r.watch?.length ? `<section id="watch"><h2>What to watch</h2><ul class="points">${r.watch.map((w) => `<li>${fmt(w)}</li>`).join('')}</ul></section>` : ''}
`;

const methodText = r.method ? fmt(r.method) : '';
const cited = order.map((id) => sourceById.get(id));
const primary = cited.filter((s) => s.type === 'primary').length;
const verified = cited.filter((s) => s.verified === 'verified').length;
const VER = { verified: 'checked', partial: 'partly checked', unchecked: 'not re-checked', failed: 'check failed' };

const html = `<!DOCTYPE html>
<html lang="${esc(r.lang ?? 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(r.title)}</title>
<style>
${css}
</style>
</head>
<body>
<main>
${bodyHtml}
<section id="method">
<h2>Method</h2>
${methodText ? `<p>${methodText}</p>` : ''}
<p>${cited.length} sources cited, ${primary} of them primary (studies, official statistics, legal texts, company filings or announcements). ${verified} were re-opened by a separate check that confirmed the quoted number or wording.</p>
<p class="legend">Points marked ${kind('forecast')} are projections and ${kind('opinion')} are views or arguments, always with who made them. Unmarked points are measured data or stated in a primary document.</p>
</section>
<section id="sources">
<h2>Sources</h2>
<ol class="sources">${cited
  .map(
    (s, i) =>
      `<li id="src-${i + 1}"><a href="${esc(s.url)}" rel="noopener noreferrer">${esc(s.title)}</a>. ${esc(s.publisher)}${s.date ? `, ${esc(s.date)}` : ''}. <span class="tag">${s.type === 'primary' ? 'Primary' : 'Secondary'} · ${VER[s.verified] ?? 'not re-checked'}${s.note ? ` · ${esc(s.note)}` : ''}</span></li>`
  )
  .join('')}</ol>
</section>
<footer>Generated with the research-report skill on ${esc(r.date)}. Every claim links to its source; check the source before you rely on a number.</footer>
</main>
</body>
</html>
`;

const unused = r.sources.filter((s) => !order.includes(s.id)).map((s) => s.id);
writeFileSync(outPath, html);
console.log(`Wrote ${outPath}: ${minutes} min read, ${cited.length} sources (${primary} primary, ${verified} verified).`);
if (unused.length) console.log(`Not cited, left out: ${unused.join(', ')}`);
