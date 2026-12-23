# Context compaction

[Open the live lab](https://andrewyu.co/14-context-compaction/) and drag the budget slider or type a number. At **256 proxy tokens**, recency truncation loses five of six constraints. Structured compaction keeps all six. Select **Output** to read exactly what each method would pass to the next turn.

This is a small experiment inspired by `_rehydrate`. It asks which parts of a long session survive a handoff under a fixed context budget. All 48 messages describe a fictional Kestrel Park trail guide. Everything runs in the browser with local assets, deterministic rules and synthetic data. There are no API calls, model requests, secrets or third-party runtime dependencies.

## Inspect a result

1. Under **Fact audit**, filter by **Constraint**. Select **E02** to compare the original offline requirement with the short record that preserves it. The source panel explains each method's inclusion or omission.
2. Switch to **Session log** and filter by **Superseded**. Inspect **E43**. This late replay of the original raster map decision loses to **E15**, the higher revision that chose vector tiles.
3. Set the budget to **32**. Structured compaction reports four lost constraint IDs. Try **11** to isolate the critical offline requirement. **Reset** restores 256.
4. Select any chart bar to inspect its evidence. Each chart runs from oldest to newest. Height is the original message cost, and color means its source ID survived. The arrow keys move between bars. Open **How it works** for the rules and source files.

## Mechanism

[session.mjs](./session.mjs) holds the synthetic messages and their hand-authored annotations. These include short facts, categories, a critical flag and revision numbers for decisions. [labels.mjs](./labels.mjs) separately lists the expected current IDs. The selection functions in [engine.mjs](./engine.mjs) receive only the session and the budget.

**Recency truncation** reads backward and stops at the first whole message that would exceed the remaining budget. It emits the contiguous suffix in chronological order, including any distractors and superseded material. A line has the form `[E39] original message`.

**Structured compaction** discards distractors and resolves decisions by key before spending any budget. The highest numeric revision wins. The first occurrence breaks an equal-version tie. A smaller stale version cannot fill in for an omitted current one. The engine tries the critical constraint, goal, other constraints, current decisions, open questions and findings, in that order. It preserves source order within a priority, skips lines that do not fit and continues. A line has the form `[E02] [Constraint] All maps must work offline, including on cold start.`

**Cost** is an illustrative token proxy. One whitespace-delimited unit costs one, including each bracketed ID and type tag. The counter runs on the actual output text. The complete raw session costs 1,024 units. The 18 compact current records cost 174.

**Evaluation** reads the leading IDs from the emitted lines and compares them with the independent answer key. The 18 targets are one goal, six constraints, four current decisions, three unresolved questions and four findings. Four superseded entries and 26 distractors are unscored. The exact loss count is the size of the set difference between the six expected constraint IDs and the emitted IDs. The UI in [lab.mjs](./lab.mjs) uses these same sets for the audit rows, counts and output panels.

## Reproduce the evidence

From a checkout, run the tests with Node.js 18 or newer. No installation or build step is needed.

```sh
node tests.mjs
```

Serve the directory with Python 3 and visit [localhost](http://127.0.0.1:8000/). Use HTTP so the browser can import the JavaScript modules.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

| Budget | Recency facts retained | Recency constraints lost | Structured facts retained | Structured constraints lost |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 0 | 6 | 0 | 6 |
| 11 | 0 | 6 | 1 | 5 |
| 32 | 0 | 6 | 3 | 4 |
| 256 | 4 | 5 | 18 | 0 |
| 1,024 | 18 | 0 | 18 | 0 |

At 256, the raw suffix costs 253 and omits constraints E02, E06, E11, E17 and E23. The structured output costs 174 and includes all open questions (E13, E27, E45). At 32, the structured omissions are E11, E17, E23 and E39.

[tests.mjs](./tests.mjs) checks the label inventory, replayed and reversed decisions, exact-fit boundaries, explicit losses, provenance, recency boundaries and invalid budgets. It exercises both methods at every integer budget from 0 through 1,024 and checks repeatability. The first budgets that preserve all six constraints are 72 for structured compaction and 1,001 for recency on this fixture.

## Limits

- The lab measures selection on one labeled session. A person supplied the annotations. There is no automatic fact extraction or LLM summarization.
- A source ID establishes provenance. The score cannot judge whether a paraphrase is faithful, a downstream model understands it or an obsolete claim causes confusion.
- Greedy packing can leave capacity unused. An increase from 22 to 23 lets the higher-priority goal displace a short constraint. Individual facts can disappear as the budget grows.
- Proxy counts do not predict the token usage or cost of any model tokenizer. The raw transcript and annotation costs outside the emitted handoff are excluded.
