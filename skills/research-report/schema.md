# report.json

The input of `render.mjs`. Written by the main model in the synthesis step. Text fields may use `**bold**`, code in backticks (commands, function names) and citation markers: `[pay-s1]` or `[pay-s1, reg-s2]` (source IDs from `sources`). Sources are numbered in order of first citation; uncited sources are left out of the HTML.

```json
{
  "title": "Short headline that states the answer, not the topic",
  "question": "The question as asked",
  "date": "YYYY-MM-DD",
  "lang": "en",
  "lede": "One or two sentences: the answer in plain words.",
  "bottom_line": [
    { "text": "Insight with citation [cons-s1].", "confidence": "high | medium | low" }
  ],
  "key_numbers": [
    { "value": "4,700%", "label": "What the number means, short", "kind": "data | forecast", "source": "disc-s1" }
  ],
  "sections": [
    {
      "id": "kebab-id",
      "title": "Section title",
      "summary": "1-3 sentences.",
      "points": [{ "text": "Point with citation [merch-s2].", "kind": "data | fact | forecast | opinion" }],
      "charts": [
        {
          "type": "bar | line",
          "title": "What it shows",
          "unit": "% of respondents (use exactly '%' for percent formatting of values)",
          "kind": "data | forecast",
          "source": ["cons-s3"],
          "caption": "One sentence: how to read it and who measured it.",
          "data": [{ "label": "Groceries", "value": 32, "forecast": false, "display": "optional preformatted value" }],
          "series": [{ "name": "Line charts only, max 2", "data": [{ "label": "2024", "value": 1 }] }]
        }
      ]
    }
  ],
  "tensions": ["Where the evidence disagrees, with citations on both sides."],
  "watch": ["Concrete signal to watch, with citation where there is one."],
  "method": "Perspectives used and anything notable about how the evidence was gathered.",
  "sources": "sources.json",
  "_sources_inline_alternative": [
    {
      "id": "cons-s1",
      "title": "", "publisher": "", "url": "https://...", "date": "YYYY-MM-DD",
      "type": "primary | secondary",
      "verified": "verified | partial | failed | unchecked",
      "note": "Optional, shown in the source list."
    }
  ]
}
```

Normally `sources` is the string `"sources.json"`: the file `merge.mjs` wrote next to `report.json`, with verification status merged in. A page cited by several agents is listed once; the other agents' IDs are in its `aliases` and still work as citations. An inline array of the shape above also works.

Rules enforced by `check.mjs`: one h1, nothing loaded from outside the file, no em or en dashes, every citation resolves, no `failed` source cited, every bottom-line item cited, key numbers and charts from `verified` sources only.

For `percent` units, set `"unit": "%"` so values render as `32%`; put the longer description in the caption. For a bar chart with a mix of measured and projected values, set `"forecast": true` on the projected bars (drawn as a dashed outline).
