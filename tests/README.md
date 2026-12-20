# Editor tests

Run from the repository root with the project dependencies installed.

```sh
pnpm check
```

Release tests check version bumps, tag matching and changelog extraction.
Editor tests use real CodeMirror state, transactions and decoration sets with
a synthetic stream of simple math delimiters. They compare incremental
updates to a fresh rebuild. The actual Obsidian parser runs in the CDP tests.

## Linux CDP runs

Requires Python 3.10+, the Python package `websocket-client`, Xvfb,
`xvfb-run`, xauth, an executable Obsidian AppImage and an English first-run
dialog. Build the current checkout first. Each script copies the existing
bundle to its own temporary profile and vault, uses a loopback debugging port
and exits the instance on completion. Use a trusted local build. The optional
`--asar` argument selects a locally installed Obsidian update.

```sh
app="$HOME/Applications/obsidian.appimage"
asar="$HOME/.config/obsidian/obsidian-1.15.1.asar"
pnpm test:integration --obsidian "$app" --asar "$asar"
pnpm bench --obsidian "$app" --asar "$asar"
```

The [issue 9 replay](issue-9.md) checks three rounds of split-pane edits,
focus, undo, saved Markdown, reload and live display toggles. The Callout
clear-and-retype case in that document remains a separate manual test.

## 2026-12-21 benchmark

Linux, Obsidian 1.15.1, MathLive 0.110.0, Node 22.23.4, Xvfb, GPU disabled.
Each fixture contains equal numbers of inline and block formulas. Each position
gets a one-second settling period, six warm-up edits and 30 timed edits,
alternating one-character insertion and deletion. The benchmark checks the
final Markdown and visible field ranges. Results measure synchronous
CodeMirror dispatch, excluding subsequent paint and asynchronous parsing.
Obsidian can parse different amounts of the note at different scroll positions.
Compare the same position and size across builds. One run per build cannot
establish a general latency bound.

Median milliseconds per edit, before → after.

| Formulas | Start | Middle | End |
| ---: | ---: | ---: | ---: |
| 20 | 9.05 → 2.90 | 8.85 → 2.00 | 5.75 → 1.70 |
| 100 | 5.45 → 3.05 | 6.65 → 2.90 | 3.45 → 1.35 |
| 500 | 5.95 → 4.15 | 9.25 → 6.40 | 4.65 → 2.20 |
| 2,000 | 5.40 → 3.65 | 10.75 → 6.65 | 12.55 → 6.20 |

Raw samples, p95 and bundle hashes are in [before (cd77089)](results/2026-12-21-before.jsonl),
[prefix reuse](results/2026-12-21-prefix.jsonl) and [after](results/2026-12-21-after.jsonl).
Prefix reuse alone raised the 2,000-formula start median to 7.70 ms. The final
build also skips reapplying unchanged settings to reused DOM fields.
