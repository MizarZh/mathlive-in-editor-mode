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
asar="$HOME/.config/obsidian/obsidian-1.16.2.asar"
pnpm test:integration --obsidian "$app" --asar "$asar"
pnpm bench --obsidian "$app" --asar "$asar"
python3 -B tests/retention.py --obsidian "$app" --asar "$asar"
python3 -B tests/appearance.py --obsidian "$app" --asar "$asar" --require-static --out /tmp/mathlive-appearance
```

The [issue 9 replay](issue-9.md) checks three rounds of split-pane edits,
focus, undo, saved Markdown, reload and live display toggles. The Callout
clear-and-retype case in that document remains a separate manual test.

## Hybrid rendering

The current **Always visible** tests distinguish static previews, transient
dots and live editors. The retention run tracks all three with weak references.
It requires at least 500 previews across the scroll route, no idle editor for
ordinary equations, and successful first input on four pending equations.
The older live-field counts below describe runs before hybrid rendering.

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

## Persistent fields (2026-12-21)

Linux, Node 22.23.4, Obsidian 1.15.1, MathLive 0.111.4, Xvfb. See
`results/2026-12-21-persistent-*` for run IDs, raw samples and replay patches.
For **dispatch**, use the same single-pane 2,000-equation fixture and the
30-edit protocol above. Reload builds in mirrored order in one window.
The fixture checks visible field ranges and the final document after each batch.

| Median ms | 7dc8aac | 9e9c837 | Candidate | Candidate | 9e9c837 | 7dc8aac |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Start | 5.85 | 4.85 | 4.80 | 4.65 | 4.55 | 4.00 |
| Middle | 7.60 | 7.90 | 7.55 | 7.10 | 7.25 | 7.45 |
| End | 7.20 | 7.25 | 6.85 | 7.20 | 7.60 | 7.20 |

**Profile** timed 9e9c837's decoration build inside dispatch. In the last edit
at each position the parsed tree covered 2,160, 13,621 and 23,009 characters
with 187, 1,184 and 2,000 fields. Median build times were 0.2, 0.5 and 0.6 ms.
The JSON arrays contain position, upper median, and the last edit's dispatch
time, build time, field count, tree length, child count, first child type and
length, and first/last child identity checks.

**Build** isolates the decoration function. In each position all three
implementations receive the same old and new editor states for a single
insertion. Rotate order, warm up for six rounds and keep 18 rounds of ten
calls each, preparing independent old sets outside the timer. Array order
is 7dc8aac, 9e9c837, candidate. Median milliseconds per call follow.

| Position | 7dc8aac | 9e9c837 | Candidate |
| --- | ---: | ---: | ---: |
| Start | 0.260 | 0.315 | 0.310 |
| Middle | 0.475 | 0.450 | 0.245 |
| End | 0.620 | 0.660 | 0.170 |

The earlier standalone slowdown did not repeat at its previous magnitude.
Even the same build changed across runs. The isolated code difference at
the end is small relative to the prior dispatch gap. Background parse
extent and run order vary, so these tests cannot assign a single cause.
Only matching parser nodes at the same offsets are skipped. Cost still
depends on how much the parser replaces and how many widgets remain.

### Replay

Use a disposable copy of this checkout with dependencies installed.
Prepare trusted production bundles of 7dc8aac and 9e9c837 at `../before.js`
and `../prev.js` respectively. Generate paired.py as above. Set app and
asar to the local AppImage and archive paths.

```sh
for run in persist probe profilebench; do
  patch -o tests/$run.py tests/paired.py < tests/results/2026-12-21-persistent-$run.diff
done
node esbuild.config.mjs production
python3 -B tests/persist.py --baseline ../prev.js --obsidian "$app" --asar "$asar"
```

For the isolated build run, put the src trees of 7dc8aac and 9e9c837 in
oldsrc/ and prevsrc/ alongside src/. Append this temporary probe to src/main.ts
in the disposable copy, rebuild with the same esbuild command and run probe.py
with the same arguments. Keep instrumented bundles out of the development vault.

```ts
import {buildMathLiveDecorations as origBuild} from "../oldsrc/mathlive-decorations";
import {buildMathLiveDecorations as prevBuild} from "../prevsrc/mathlive-decorations";
import {buildMathLiveDecorations as newBuild} from "./mathlive-decorations";
import {syntaxTree as profileTree} from "@codemirror/language";
globalThis.probe = (cm,pos,settings) => {
 const a=cm.state, b=a.update({changes:{from:pos,insert:"a"}}).state;
 const fns=[origBuild,prevBuild,newBuild];
 const sets=fns.map(fn=>fn(a,settings,{}));
 const tree=profileTree(b);
 const rows=[[],[],[]];
 for(let i=0;i<24;i++) for(let j=0;j<3;j++){
  const n=(i+j)%3,fn=fns[n],inputs=Array.from({length:10},()=>fn(a,settings,{})),t=performance.now();
  let result;
  for(let k=0;k<10;k++)result=fn(b,settings,{},inputs[k],pos);
  const elapsed=(performance.now()-t)/10;
  if(i>=6) rows[n].push(+elapsed.toFixed(3));
  if(result.size!==sets[n].size && tree.length===a.doc.length+1) throw Error("unexpected count");
 }
 return {length:tree.length,count:sets[0].size,samples:rows}
}
```

For the profile run, use a clean 9e9c837 copy and apply the instrumentation
below with Python before bundling. Run profilebench.py with the same arguments.

```python
from pathlib import Path
p=Path("src/mathlive-plugin.ts")
s=p.read_text().replace("return buildMathLiveDecorations(transaction.state", """const t=performance.now()
            const out=buildMathLiveDecorations(transaction.state""").replace("oldState, firstChange);","""oldState, firstChange);
            const end=performance.now();
            const tree=syntaxTree(transaction.state);
            const prev=syntaxTree(transaction.startState);
            if(transaction.docChanged) globalThis.stats=[end-t, out.size,tree.length,tree.children.length,tree.children[0]?.constructor.name,tree.children[0]?.length,tree.children[0]===prev.children[0],tree.children.at(-1)===prev.children.at(-1)]
            return out;""")
p.write_text(s)
```

Integration run preg stopped during mixed-mode settings save with CDP
"Promise was collected". A fresh disposable vault (preg2) passed the full
suite on the same candidate bundle, including the mixed-mode check.

## Detached MathLive fields (2026-12-21)

After building, run `python3 -B tests/retention.py --obsidian "$app" --asar "$asar"`.
This optional CDP test uses a disposable vault, a single Live Preview pane
and 2,000 alternating inline and block equations. It tracks newly created
math-field elements with WeakRef. Each segment scrolls 32 frames at 180 px
per frame, settles for 500 ms, checks the Markdown and forces GC twice.
Ten segments down and eleven up allow for layout changes. If deferred
mounting creates fewer than 500 fields, repeat the same round trip once
to keep the minimum number of actual field creations unchanged. After
the memory measurements, click two inline and two block placeholders
and type immediately. Check that all three dots are visible without
animation and that the first character reaches only the target formula.
After returning focus to Markdown, check that earlier clicked fields can
be collected. Click back into the editor to release MathLive's last
one-shot click listener, then replace the document and wait three seconds.

[Field counts and bundle hashes](results/2026-12-21-retention.jsonl)
from the original scroll probe on Linux, Obsidian 1.15.1 and MathLive 0.111.4.
The standalone test keeps the same scroll path and drops the frame timing
instrumentation. Both original runs created 1,156 fields. Returning to the
top left 17 mounted in each run. On d075509 another 309 detached fields
survived collection. With wrapper cleanup and weak widget references, zero
detached fields survived at any checkpoint. Both reached zero after replacing
the document. These counts cover tracked elements, not total renderer memory.

The integration suite checks DOM identity after moving source offsets,
keyboard focus, both writeback modes and final detachment for both equation types.

## Default rule setup and scrolling (2026-12-21)

[Production scroll samples and hashes](results/2026-12-21-scroll.jsonl).
Linux Xvfb, GPU disabled, Obsidian 1.15.1, MathLive 0.111.4. Use the same
single-pane 2,000-equation fixture as the retention test with no custom
rules. In one disposable window, load 3b137ae, candidate, candidate, 3b137ae.
For each load, discard one warmup trip, then record four trips of 96 animation
frame callbacks each. Move scrollTop 120 px per frame to 5,760 px and back.
Wait 500 ms, verify Markdown and collect garbage twice between trips.

| Per build, 768 intervals | 3b137ae | Candidate |
| --- | ---: | ---: |
| Mean callback rate per second | 46.2 | 52.5 |
| P95 callback interval (ms) | 59.4 | 43.6 |
| Intervals over 33.33 ms | 137 | 125 |
| Long tasks | 14 | 5 |
| New math fields | 824 | 824 |
| Detached fields after GC (peak) | 0 | 0 |

Separate instrumented runs timed the deferred settings callback including
keyboard setup. Over 416 new fields per build the mean fell from 1.697 to
0.236 ms. MathLive's connected callback still averaged 3.83 ms on the
candidate. These are synchronous timings. Results depend on the host and
do not estimate physical display FPS or gains with all overrides active.

## Fast scroll and first click (2026-12-21)

Linux Xvfb, Obsidian 1.15.1, MathLive 0.111.4. With the temporary child
handling pointerdown, all four edits succeeded but four detached fields
survived blur and note replacement. A heap snapshot showed MathLive focus
listeners waiting for the next click. Keeping the wrapper as the pointer
target let those clicks complete. The final retention run on bundle
`c8a989de899c9c693ec6928d93be53a4b3035f215ceaa61b80dedfd1a57f7239`
created 834 fields over two round trips and 913 including click tests.
All four first characters reached their intended equations. No detached
field survived any checkpoint. The full integration replay also passed.
These checks cover desktop mouse input and tracked fields only.

## Light and dark appearance

For editor UI changes, compare idle and focused fields in both default themes.
After building, run the following with the same local Obsidian paths as the
integration suite. Add `--require-static` when testing a static preview bundle.

```sh
python3 tests/appearance.py --obsidian "$OBSIDIAN" --asar "$ASAR" --out /tmp/mathlive-appearance
```

The disposable vault uses CDP media emulation, Obsidian theme classes and
the CSS color scheme. Inspect the 12 PNGs for inline math, a centered
fraction and a matrix. Checks cover the default Linux Electron field colors,
position and size within 1 CSS pixel, focus and unchanged Markdown.

## Comparing two builds

Use a trusted baseline folder containing main.js, styles.css and manifest.json.
The benchmark shares the checkout's fonts between builds. Run it separately
from the other CDP tests.

```sh
python3 -Bu tests/compare.py --baseline "$BASELINE" --obsidian "$app" --asar "$asar" > /tmp/mathlive-comparison.jsonl
```

The order is baseline, current, current, baseline in fresh profiles. Each
profile opens synthetic notes of 100, 500 and 1,000 formulas and then revisits
them in reverse order. The numbers in each note occupy distinct ranges.
The `open` metric covers setValue to the second animation frame in ms, excluding
disk I/O. `heap` measures JS MiB after GC. `edit` is time to the next frame
for ten prefix inserts, and `cpu` is their synchronous elapsed time. `frames`
records 32 frame intervals in each direction at 130 px per frame. Use
1,000 divided by the mean frame interval for FPS. Keep pressure readings
with each sample. The CPU and memory fields record Linux PSI some avg10
percentages and load is the one-minute load average.

### KUU8 · Hybrid rendering against 0.6.0

Obsidian 1.16.2, MathLive 0.111.4, Linux, 16 logical CPUs, Xvfb 1200 × 800
window with GPU disabled. Both builds used the same fonts and version string.
The SHA-256 in each record identifies the bundle. Settings include right-side
inline fields with both controls, centered blocks and visible MathJax.

- [Full ABBA run](results/hybrid-KUU8-abba.jsonl) with 12 loads per build.
  Median time to second frame was 262.6 vs 102.6 ms and pooled FPS was
  45.9 vs 53.9. Baseline memory pressure was higher (median 17.6 vs 12.3%).
- [Lower-pressure follow-up](results/hybrid-KUU8-gated.jsonl) used the same
  sample function with CPU and memory PSI some avg10 each at most 10%
  immediately before each sample. Run the baseline then the candidate,
  polling every 3 seconds before calling sample. Pressure can rise during
  measurement. The last baseline case timed out waiting for lower pressure.
  Compare rep 0–4 only, retaining the unmatched sixth candidate for inspection.
  Median load was 149.2 vs 117 ms, pooled FPS 55.7 vs 53.9, frame intervals
  over 25 ms 3.44% vs 7.81%. First visits varied widely, including a 439 ms
  candidate load. The two matched revisits per build had medians of 147.7
  vs 102.4 ms. These small samples do not establish a general scrolling gain.
- [Retention run](results/hybrid-KUU8-retention.jsonl) recorded 933 previews,
  2,449 stubs and four editors. MathLive retained only the most recently
  blurred field until the next document click. All counts reached zero on
  teardown. All four clicks wrote to the expected source ranges.

### DcMm · Cold static previews

[Paired timings](results/preview-DcMm.jsonl) compare the pre-change hybrid build
(36894815) with same-pass numeral reuse on Obsidian 1.16.2, MathLive 0.111.4,
Linux Xvfb, GPU disabled. Both paths ran in the same instrumented bundle.
Four pairs per fixture in ab2 and eight in third, alternating order each
round. Before each load, clear the exact cache, reset the editor to "start",
wait 250 ms and replace the note at the next animation frame. For each
pair, compare every rendered .stat .expr innerHTML and the unchanged Markdown.
The 48 pairs matched. 250 rows per note, with four-digit indices:

- mixed: indexed variable inline and a display fraction per row.
- dense: two indexed variables inline per row.
- matrix: two-by-three display matrix with one changing number.
- varied: 20 distinct structures with a numeric suffix, 15 visible.

All durations are milliseconds. render and filter are aggregate synchronous
times for MathLive conversion and sanitized fragment preparation per load.
The latter includes template lookup and text substitution when enabled.
dom measures creation/assembly inside the widget, excluding CodeMirror's
own work. LayoutDuration and RecalcStyleDuration are renderer-wide CDP
Performance deltas over 12 frames, including Obsidian and MathJax. Don't add
these measures together. peak is the longest animation-frame interval and
first the first interval after setValue. PSI memory avg10 ranged from 7.5 to
48.95%, so absolute frame times are noisy.

Median filter times fell from 40.85 to 7.25 ms in dense notes and from
18.4 to 2.8 ms for matrices. No reuse occurred in varied notes, where the
median rose from 13.15 to 15.3 ms. The pooled median peak changed only
from 136.75 to 134.90 ms. 33 of 48 pairs improved, including 11 of 12
matrix pairs. This is evidence for reducing repeated sanitation work,
not a general reduction in time to paint.

### VXFG · Opening notes with Always visible

These checks use real files in a disposable vault. The click test selects a
visible preview on the first available animation frame in both themes, sends
a mouse click and a keystroke, and checks focus and the original source
range. It also scrolls through previously unseen numeric indices and checks
the cursor, centering and source at four positions in a 1,000-equation note.
The [jump controls](results/preview-VXFG/README.md#long-note-jumps) also
test wheel input in the content area and gutter during a pending jump.

```sh
python3 -B tests/preview_interaction.py --obsidian "$app" --asar "$asar"
python3 -Bu tests/preview_benchmark.py --baseline /path/to/previous-hybrid-build \
  --obsidian "$app" --asar "$asar" --rounds 5 --wait-budget 90 > /tmp/ml-opens.jsonl
python3 -B tests/results/preview-VXFG/summary.py /tmp/ml-opens.jsonl
```

Use a trusted local build with static previews as the baseline. The
[experiment record](results/preview-VXFG/README.md) describes the fixtures,
builds, timings and limitations. A smaller mounted count is only useful
when visible formula markup and geometry still match.
