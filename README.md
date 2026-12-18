# hstack

The [Claude Code](https://code.claude.com) skills I use myself, packaged as a plugin. There is the first public one so far, more will follow.

| Skill | Use it when |
| :-- | :-- |
| [`/hstack:research-report`](./skills/research-report/SKILL.md) | You have a question and want a researched answer you can send to someone: one HTML file, every claim linked to its source, sources re-checked. |

The layout is inspired by [pstack](https://github.com/cursor/plugins/tree/main/pstack).

## Install

In Claude Code:

```
/plugin marketplace add hanniel/hstack
/plugin install hstack@hstack
```

You need Node 18 or newer. There is nothing else to install and no API key to set up.

To update later, run `claude plugin marketplace update hstack`, then `claude plugin update hstack@hstack`, and restart Claude Code.

<details>
<summary>Without the plugin system</summary>

Clone the repo and link the skill into your skills folder. The command is then `/research-report`, without the prefix.

```bash
git clone https://github.com/hanniel/hstack.git
mkdir -p ~/.claude/skills
ln -s "$PWD/hstack/skills/research-report" ~/.claude/skills/research-report
```

</details>

## research-report

```
/hstack:research-report How will ecommerce change with the rise of AI agents?
```

What happens:

1. **Frame.** Claude picks 4-6 perspectives on the question. One is always a skeptic that looks for counter-evidence.
2. **Research.** One subagent per perspective works in parallel. Each must open every source it cites and record the exact quote or number.
3. **Verify.** Separate subagents open the sources again and check that the quote or number is really there.
4. **Write.** The main model writes the answer from the findings, with the bottom line first and a confidence level on each point.
5. **Render and check.** A script turns the result into HTML. A second script rejects the report if a citation is broken, a source that failed the check is cited, or a chart or key number rests on a source that was not verified.

The report has no scripts and loads no fonts or images. It opens offline, works on a phone and in dark mode, and can be sent as an attachment.

To see the format, download [`examples/demo-report.html`](./examples/demo-report.html) and open it. Its numbers and sources are invented.

### Where reports go

Reports are saved as `research-reports/<date>-<slug>.html` in the folder you started Claude Code in. To keep them all in one place, set `RESEARCH_REPORT_DIR` in `~/.claude/settings.json`:

```json
{
  "env": {
    "RESEARCH_REPORT_DIR": "/absolute/path/to/reports"
  }
}
```

Next to the reports, `_work/<slug>/` keeps the findings, the verdicts and `report.json`, so you can trace where a sentence came from.

### Good to know

- A run starts about 7-9 subagents, so it uses noticeably more of your plan than a normal question.
- The check confirms that a source says what the report claims. It does not confirm that the source is right. Open the source before you rely on a number.
- Some pages block automated access. Those sources are marked "not re-checked" in the source list.
- Reports are written in English.

### Make it yours

Everything is in [`skills/research-report/`](./skills/research-report). Change the look in `report.css`, the research rules in `researcher.md` and the checks in `check.mjs`. After a change, render the demo and check it:

```bash
node skills/research-report/render.mjs examples/demo-report.json examples/demo-report.html
node skills/research-report/check.mjs examples/demo-report.json examples/demo-report.html
```

## License

[MIT](./LICENSE)
