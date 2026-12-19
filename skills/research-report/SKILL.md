---
name: research-report
description: Research a question with parallel subagents from several perspectives and write the findings as one self-contained, shareable HTML report (English, primary sources first, every claim linked, sources re-checked, charts only where they help). Use when the user types /research-report or asks for a research report, briefing or deep dive delivered as an HTML file.
---

# Research report

Turns a question into one self-contained HTML file. It has inline CSS and no scripts, fonts or images from outside, so it opens offline and travels as an attachment.

Arguments: the question. If none, ask for it in one line.

Files this skill uses (all in the same folder as this SKILL.md):

| File | Role |
| :-- | :-- |
| `researcher.md` | Brief for each research subagent. Fill its `{{placeholders}}`. |
| `verifier.md` | Brief for the verification subagents. |
| `schema.md` | Shape of `report.json`, the input of the renderer. |
| `merge.mjs` | Merges findings, writes verification checklists and `digest.md`. |
| `page-text.mjs` | Reads the full text of long pages, which fetch tools cut off. Used by both kinds of subagent. |
| `render.mjs` | `report.json` to HTML, inlines `report.css`. |
| `check.mjs` | Gate before the report counts as done. |

## Steps

Settle these four values first and use them as absolute paths everywhere below. Shell variables may not survive between commands and subagents don't see them, so write the full path into every command and every subagent prompt, quoted if it has spaces.

- `S`: the folder this SKILL.md is in (the skill's base directory, shown when the skill loads). Read-only: never write reports there, a plugin update replaces it.
- `R`: the reports folder. `$RESEARCH_REPORT_DIR` if that environment variable is set, otherwise `research-reports/` in the current working directory.
- `slug`: date + 3-5 word kebab summary (`2026-12-15-ecommerce-ai-agents`).
- `W`: `$R/_work/<slug>`. Create it with `mkdir -p`.

The scripts need Node 18 or newer and nothing else. If `node` is missing, say so and stop before spending tokens on research.

1. **Frame.** Restate the question in one sentence. Pick 4-6 perspectives that together cover it, always including one skeptic lens (counter-evidence, failures, slower-than-forecast case) and, where it applies, a regulation/trust lens. Give each a short ID prefix (lowercase letters) and a focus line naming what to look at and which primary sources are likely. Tell the user the perspectives in one short list and go on; don't wait for approval unless the question is ambiguous.
2. **Research in parallel.** Spawn one `general-purpose` subagent per perspective, `model: sonnet`, `run_in_background: true`, all in one message. Prompt: "Read `$S/researcher.md` first and follow it exactly", then the placeholder values (QUESTION, PERSPECTIVE, FOCUS, OUT=`$W/findings-<prefix>.json`, PREFIX, DATE, PAGE_TEXT=`$S/page-text.mjs`), and "Do not write any other file." Wait for all to finish. If one reports that it lacks WebSearch/WebFetch, stop and tell the user.
3. **Merge.** `node $S/merge.mjs $W 3`. Read its counts. A page cited by several agents becomes one source; use the IDs shown in `digest.md`.
4. **Verify in parallel.** One `general-purpose` subagent per `checklist-<n>.json`, `model: haiku`, background: "Read `$S/verifier.md` first and follow it exactly. CHECKLIST=`$W/checklist-<n>.json`, OUT=`$W/verdicts-<n>.json`, PAGE_TEXT=`$S/page-text.mjs`. Do not write any other file." Then run `merge.mjs` again; `sources.json` now carries `verified` per source. If a source you need for a key number or chart is only `partial`, read `missing` in its verdict. Move the findings that rest on the missing evidence into a `dropped` array in their findings file, remove that source's verdict, run `merge.mjs` and have the new checklist verified into the next free `verdicts-<n>.json`. Never change a verdict yourself.
5. **Synthesise (main model, not a subagent).** Read `$W/digest.md` and `$W/sources.json`. Write `$W/report.json` per `schema.md`, with `"sources": "sources.json"` (never copy or edit source status by hand):
   - Lead with the answer. Bottom line: 3-5 items, each with confidence and at least one citation.
   - Organise sections by what the reader needs to understand, not necessarily one per perspective. Each section: 1-3 sentence summary, 3-6 points.
   - Cite sources whose status is `verified` or `partial`. A `failed` source is never cited. An `unchecked` one (unreachable for the verifier) only when the research agent's evidence is plausible and nothing contradicts it; the source list shows "not re-checked".
   - Key numbers and charts: verified sources only, and never mix sources or methods in one chart. Forecasts are labelled forecast, always with who made them. Add a chart only if it shows a comparison or trend faster than a sentence would; 0-3 charts per report.
   - If the answer rests on one long paper, read its relevant sections yourself with `node $S/page-text.mjs '<url>'` before you write. If you use something no agent recorded, add it as `$W/findings-lead.json` (same shape, prefix `lead`), run `merge.mjs` again and have the source verified like the others.
   - Name disagreements honestly in `tensions`. Concise: aim for a 6-10 minute read.
   - Copy: plain English, no em or en dashes (use a comma, colon or new sentence; ranges with a hyphen). Never add a number that is not in the findings.
6. **Render and check.** `node $S/render.mjs $W/report.json $R/<slug>.html`, then `node $S/check.mjs $W/report.json $R/<slug>.html`. Fix every FAIL in `report.json` and re-render. Look at the WARNs and fix what you can.
7. **Look at it.** If you have a browser tool, open the report at about 390px and at desktop width, light and dark. Check: no sideways scroll, charts readable, citation links jump to the source list. If the tool refuses `file://` URLs, serve `$R` with `python3 -m http.server <free port> --bind 127.0.0.1` (check the port is free first) and stop the server afterwards. If resizing the window does not shrink the viewport, load the report in a 390px-wide iframe on the same origin; for dark mode, copy the `prefers-color-scheme: dark` rule's contents into a `<style>` in that iframe. Without a browser tool, skip this step and say in the report back that the page was not looked at.
8. **Report back** in a few lines: path of the HTML, the bottom line in one sentence, counts (sources, primary share, verified), and what could not be verified.

The work folder stays as the audit trail: findings, verdicts and report.json show where every sentence came from.
