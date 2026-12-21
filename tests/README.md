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

## MathLive 0.111.4 compatibility check (2026-12-21)

Compared 0.110.0 and 0.111.4 in separate Linux Xvfb Obsidian 1.15.1
profiles with the integration fixture. The initial plugin bundle was
`43bf323da1048f07affadbe3b0b2f3c9e93205d6d643175b2026f5f5db9c36b3`.
The upgraded bundle was
`c1ed34657c192f1370b3b08d5e9ac073f0a155b823ab94fcf2acd07ab4cf6678`.
The issue 9 replay passed on the upgrade, including settings and reload.

Additional CDP checks used a single pane with four lines, `Start`, `$a+b$`,
`$$xyz$$`, and `End`. Both versions behaved alike for outside-click menu
dismissal, opening and collapsing the virtual keyboard, leaving the block
with Right and returning with Left, typing and cancelling with Escape,
inline editing on both sides, and deferred writeback on blur.

Two failures reproduced on both builds:

- After the navigation and Escape sequence, click inside the block, open
  its menu, choose Select All and type s. The selection covered xyz but
  the source became `$$$$`. The field remained empty even after two seconds.
- In a note callout with a quoted line below the equation, select all in
  the field, press Backspace, wait 800 ms and type sss. The field detached
  and Obsidian logged an error reading nodeType. See [issue 9 tests](issue-9.md).

These extra checks used a desktop keyboard and mouse. They do not cover
physical Android devices, mobile IMEs or separate pop-out windows.

## Escape regression (MathLive 0.111.4)

The CDP replay also checks Escape in an ordinary block after typing a character.
It verifies the restored LaTeX and math mode, then reopens the field, selects
the expression via the menu or Ctrl+A, and checks the next character in both
MathLive and the note. A plain Select All without a preceding edit and Escape
does not reproduce the original failure.

Separate cases check that Escape closes a menu without reverting the edit,
lets MathLive complete `\frac`, and preserves the field while an IME is active.
The IME test uses CDP `Input.imeSetComposition`, verifies `isComposing` on the
Escape event, then explicitly cancels the preedit. This does not test an OS
candidate window or a mobile keyboard.

## Arrow navigation

The CDP replay sends real arrow keys through a fraction and a two-row matrix
in both directions. It checks the row, the return column (within one character
in the fixture), and the unchanged Markdown. It also covers folded equations,
wrapped source, text after the closing delimiter and both horizontal exits.
For manual testing, try a long wrapped paragraph below a block and verify
that Up walks the paragraph before entering the field. With deferred updates,
type in a block and press Down to check that the cursor follows the new range.

## Settings preview

The CDP replay opens the real plugin settings, redefines a macro, tests
invalid JSON5 and recovery, checks shortcut and keybinding registration,
and verifies that clearing and editing the preview leave the note unchanged.
To check physical input, use the README examples, type `ifty` in the math
field and press Ctrl+Alt+A. The infinity symbol should be selected.

## Display mode compatibility

The Node suite covers all 16 combinations of the four legacy visibility
flags, the global switch, and round trips through the new mode controls.
The CDP suite checks mixed modes, selection, switching with pending edits,
and restoring previews after toggling the plugin.

On 2026-12-21, a separate Obsidian 1.15.1 replay checked legacy defaults,
MathLive-only blocks with both types enabled, hidden blocks, a disabled
global switch, the single-switch prototype and an absent data.json.
For each case the first load left the file untouched. Saving and reloading
preserved the expected fields in both panes, MathJax visibility, and custom
settings. An older installation without a settings file cannot be
distinguished from a new installation.

## On-demand selection benchmark (2026-12-21)

Run `pnpm bench --obsidian <AppImage> --asar <asar>` after building each
revision. Use the same benchmark script for both. On Linux with Obsidian
1.15.1 and MathLive 0.111.4, compare 7dc8aac with the selection lookup change.
Run order was before1, after1, after2, before2. See
`results/2026-12-21-demand-*.jsonl` for bundle hashes and samples.

With both equation types on demand and Below selected, alternate between
two cursor positions or insert/delete a character with an explicit selection
at the end of a mixed note. Discard six warmups and time 40 synchronous
CodeMirror dispatches per action. Verify unchanged text, a rendered equation
and no open field. This excludes deferred rendering and paint.

Median / p95 in ms for 2,000 equations, including the persistent control.

| Action | Before 1 | After 1 | After 2 | Before 2 |
| --- | --- | --- | --- | --- |
| Persistent start | 3.65 / 5.9 | 3.6 / 5.4 | 3.85 / 6 | 3.9 / 6.3 |
| Persistent middle | 5.8 / 8.8 | 7.1 / 11.4 | 6.55 / 9.4 | 6.1 / 9 |
| Persistent end | 5.65 / 8.2 | 6.95 / 10.2 | 6.4 / 9.2 | 6.05 / 7.6 |
| cursor | 4.9 / 6.3 | 4.05 / 4.9 | 4.1 / 5.3 | 4.9 / 6.4 |
| typing | 7.3 / 9.6 | 5.05 / 6.5 | 5.55 / 7.5 | 5.7 / 7.2 |

Both standalone pairs showed slower persistent middle/end edits. A separate
experiment moved the backward seek into a helper and restored the original
persistent loop. Even the start control slowed to 6.4 ms under varying load.
The experiment was discarded. See `2026-12-21-demand-split.{diff,jsonl}`
for the change relative to the candidate and the raw run.

For a same-window control, save the 7dc8aac bundle outside the vault, build
the candidate and run the following from the checkout used for these results.
Use only a trusted local baseline. The runner reloads the plugin in an isolated
vault in before/after/after/before order, using only the 2,000-equation fixture.
The first attempt stopped on a repeated JavaScript declaration before the first
candidate measurement. The corrected runner scopes the declaration locally.

```sh
patch -o tests/paired.py tests/benchmark.py < tests/results/2026-12-21-demand-paired.diff
python3 -B tests/paired.py --baseline "$baseline" --obsidian "$app" --asar "$asar"
```

Same-window medians in run order, in milliseconds (raw data in
`2026-12-21-demand-paired.jsonl`).

| Action | Before 1 | After 1 | After 2 | Before 2 |
| --- | --- | --- | --- | --- |
| Persistent start | 6.05 | 5.3 | 4.6 | 4.25 |
| Persistent middle | 10.4 | 8.6 | 8.2 | 8.1 |
| Persistent end | 10.5 | 7.7 | 7.0 | 6.95 |
| Cursor | 5.9 | 4.4 | 4.9 | 5.4 |
| Typing | 7.45 | 6.2 | 6.4 | 6.5 |

On-demand cursor medians improved in every pair. Typing gains varied.
Persistent controls drifted with run order. These measurements cannot
rule out a persistent-mode regression or establish a general speedup.
