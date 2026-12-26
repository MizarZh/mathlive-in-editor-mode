# VXFG · Mounting static previews

Can Always visible show the whole viewport sooner without new
loading indicators, shifted equations or lost input? The baseline is the
synchronous hybrid build after DcMm (5482a064908e). The published 0.6.0
editor predates both builds.

The [5 ms batching experiment](../budget-Zznv/README.md) improved the first
sample on dense pages, but delayed completion on all six dense opens. Its
median completion time rose from 140.4 to 251.1 ms. The implementation here
keeps initial mounting synchronous. Only fast scrolling uses temporary dots.

## Final build

The [final ABBA run](final.jsonl.gz) compared 5482a064908e and 61f187895a95
in four fresh profiles, with three repetitions per fixture per profile
and a 90 s wait budget. All 84 pairs met the CPU and memory pressure
threshold. All final visible expression hashes and rectangles matched.
There were no pending dots at any sampled point on open or return.

| Action | First median | Ready median | Settled median | Faster Ready | Paired Ready difference | Ready p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Open | 78.1 → 64.0 | 78.1 → 68.6 | 78.6 → 70.8 | 24/42 | −1.9 | 165.5 → 214.4 |
| Return | 51.5 → 42.1 | 51.5 → 42.1 | 51.5 → 42.1 | 25/42 | −3.1 | 106.9 → 136.4 |

Times are in milliseconds. The two medians in a cell describe separate
distributions. The paired difference compares the same note and repetition.
The medians improved in this run, while p95 was worse for both actions.
Median memory pressure by profile was 4.60, 7.14, 5.67 and 1.11%.
The smaller number of off-screen blocks and the savings in indexed
formula conversion are reproducible. End-to-end latency varies with the
workload and host. Keep the synchronous changes for the work they avoid
and the jump fix. Do not promise faster opens for every note.

On open, 10/42 baseline and 12/42 final samples moved over 1 px. Both
builds reached 53.45 px horizontally and 57.50 px vertically. Neither
showed movement on return. The additional cases occurred in the third
study fixture in each candidate profile, with an 11.53 px vertical shift.

### Cold MathJax layout

[Six fresh profiles](cold.jsonl.gz) traced this extra movement to the
first display integral in the study fixture. Without any plugin, the
native block went from 56 to 67.53 px. Both hybrid builds showed the
same change on an isolated cold open, moving the next text line from
321.67 to 333.20 px. All revisits started at the final height.

Opening the block fixture first changed the result. The earlier build
mounted 11 equations there, including the same integral. The final build
mounted seven and never reached that integral. The height change then
occurred only on the final build. Opening just the integral first also
eliminated the shift on that build. Rendering fewer off-screen blocks can
delay the first native typesetting of an expression until it comes into
view. This test isolated the cause of the 11.53 px shift. The other
cold-open shifts were measured separately.

## What changed

- CodeMirror uses the 44 px minimum height of a static block until the browser
  measures it. This reduces the number of off-screen previews built on open.
- For a short expression with one braced decimal superscript or subscript on
  a letter, the cache can clone the sanitized fragment and update a plain
  numeral text node. The digit count, inline or display mode, and all other
  characters must match. Commands, multiple numbers and user macro dictionaries
  take the normal conversion path. Cache limits are unchanged.
- Ordinary previews skip the fast-scroll size lookup and start observing
  their real size immediately. A temporarily sized field still waits for
  its inline styles to clear.
- Omitting an empty macro dictionary preserves MathLive defaults. With
  custom macros, read the defaults from a mounted field once and merge the
  user definitions. If no previous field supplied the defaults, the plugin
  mounts and removes one hidden field. This has a one-time cost for users
  with custom macros. The timing fixtures use the default macro settings.
- A pending jump into a part of the note that CodeMirror has yet to parse
  gets one correction when new previews appear above the target.

## Method

Linux, Obsidian 1.16.2, MathLive 0.111.4, Node 22.23.4, Xvfb, GPU disabled,
1200 × 800 window, one Live Preview pane, both native previews visible,
right-hand inline positioning, both toolbar buttons and centered blocks.
Each new process opens a disposable test profile. The test starts after
Obsidian loads. No user notes or app startup time are included.

[Seven synthetic fixtures](../../preview_notes.py) each have 125 rows.
They include ordinary Chinese text with equations, two recurring indexed
forms per line, mixed inline and block equations, different inline formulas,
different display formulas, matrices and exact repetitions. Opening uses
WorkspaceLeaf.openFile. A revisit follows a switch back to test.md.
Only the first visit to a file is called an open. Caches may already contain
parts of other files in the same production run.

[The benchmark](../../preview_benchmark.py) waits for the target file and
exact editor content before accepting a sample. First is the first sampled
animation frame with visible widgets. Ready requires the final mounted count,
the final visible source ranges and zero pending dots. Peak is the longest
observed interval, including the time to the first sample. Values include
layout reads. They measure DOM readiness. The compositor can paint later. Geometry
compares visible source ranges, x, y, width and height. HTML hashes cover
those same visible expressions. Movement compares each visible equation
against its own final position. Native previews can shift during loading in
both builds. A final geometry match alone does not imply zero motion.
The two later production runs also report Settled, the start of the final
uninterrupted sequence of identical visible boxes and mounted counts.

Build order for independent profiles is baseline, candidate, candidate,
baseline (ABBA). Pair runs 0/1 and 3/2 by fixture, repetition and
stage. The first two runs used five repetitions per fixture per profile.
The second allowed 90 seconds per profile for waiting when CPU or
memory PSI some avg10 exceeded 10%. Every observation is retained even if
that budget ran out. The summary separately selects pairs in which both
readings were at most 10% before **both** opens. Host load can still change
during a sample. The number of independent processes is small.

## Experimental controls

The preliminary timing runs informed the design. They should be read
separately from the final paired results.

- [Initial ABBA](initial.jsonl.gz) used candidate 23726ab84691. It only
  restored the full macro dictionary on a visible error. That misses silent
  differences in commands such as `\limsup`. No custom macros were used in
  these timings. Median readiness went from 95.2 to 77.6 ms on open and from
  64.5 to 58.3 ms on return.
- [Production ABBA](production.jsonl.gz) used 284484b1d25b, including the
  full default dictionary for custom macros. All 140 pairs had identical
  final visible markup and boxes. No placeholders appeared. The candidate
  had worse median times, 90.6 to 150.1 ms on open and 62.8 to 122.5 ms on
  return. Median memory PSI by process was 23.68, 29.20, 45.52 and 2.07%.
  **No pair** had both profiles below the pressure threshold. This result
  confounds the change with substantial host load differences.
- [Repeat ABBA](normal.jsonl.gz) used the same production builds for
  three rounds, with a 150 s wait budget per profile. All 84 pairs met
  the threshold and matched in HTML and geometry. Median Ready was
  66.2 → 75.6 ms for opens and 55.5 → 53.8 ms on return. The median
  paired differences were +2.2 and +0.4 ms. Median Settled was
  69.3 → 86.5 ms on open and 55.5 → 53.8 ms on return. CPU pressure
  varied by profile even within the threshold. This run did not show
  a speedup across notes.

The opposite timing results motivated a same-process control. [patch.py](patch.py)
selects the two code paths in a temporary bundle. [pairs.py](pairs.py)
uses separate files with identical contents. It alternates which path goes
first by fixture and repetition. Both exact caches are cleared before each
initial open. A neutral note separates operations. There are eight repetitions
per fixture, and up to 300 seconds of pressure gating across the process.
Use the same-process comparison to assess the effect of the code. Use the
production runs to check that the release-style build behaves correctly.
None of the instrumentation is part of the plugin.

## Within-process results

All [112 matched pairs](paired.jsonl.gz) met the pressure threshold, with
identical final visible formula HTML and boxes. No pending dots appeared.
The two rows below include all seven workloads. Times are milliseconds.
The paired difference is the median of individual differences. The p95
uses the nearest rank, so three slow samples can move it considerably.

| Action | Ready median | Faster pairs | Paired difference | Ready p95 | Largest frame interval, median |
| --- | ---: | ---: | ---: | ---: | ---: |
| Open | 65.4 → 56.7 | 40/56 | −7.3 | 155.4 → 165.2 | 65.4 → 56.1 |
| Return | 51.5 → 48.3 | 32/56 | −3.7 | 92.0 → 136.2 | 51.5 → 48.3 |

The candidate mounted a median of 10 previews per note, down from 15.
For mixed notes this changed from 15 to 10, for matrices from 9 to 6 and
for display-only notes from 11 to 7. In the four fixtures that contain
blocks, 27/32 opens and 23/32 returns finished earlier. This grouping is
exploratory. Inline-only fixtures mounted the same number of elements.
In the dense fixture the candidate won just 4/8 opens and 3/8 returns.
The median ready times there rose from 88.1 to 92.7 and 75.5 to 85.0 ms.
The long tail and uneven results rule out a general responsiveness claim.

The baseline had three opens with visible movement over 1 px, the
candidate two. They all occurred on the first repetition. The largest
vertical change was 25.9 px for the baseline and 57.5 px for the candidate.
In separate profiles both builds reached 57.5 px. In the same process
the first path to use a fixture can pay shared MathJax startup costs.
Neither path moved any measured formula by more than a pixel on return.

## Dense inline control

The dense result prompted a [follow-up](dense.jsonl.gz) with four paths
in a disposable bundle (`bfb1c7d99ffd`). Each of 12 rounds used four
files with identical content. Rotate the order by the four sequences in
[dense.py](dense.py), with a 120 s wait budget. Reset the caches before
each open. Revisit the same file after a neutral note. Widget time sums
the synchronous work inside MathLiveWidget.toDOM. The remaining work
includes the editor, native math, layout and frame scheduling.

| Path | Ready on open | Widget work on open | Return | Mounted |
| --- | ---: | ---: | ---: | ---: |
| 0. Earlier hybrid | 89.9 | 17.0 | 71.5 | 40 |
| 1. New renderer | 77.4 | 4.9 | 78.0 | 40 |
| 2. Delay observation by three frames | 80.4 | 5.5 | 69.5 | 40 |
| 3. Also estimate 44 px for inline fields | 82.1 | 6.1 | 79.8 | 46 |

Path 1 won 11/12 opens and 5/12 returns against path 0. Its median
widget work on return was 3.0 ms against 2.9 ms. Reuse saves conversion
work primarily on the first visit. All four paths had identical final
visible HTML and boxes. Keep the height estimate limited to blocks.

## Long-note jumps

[First click run](interaction-first.jsonl) exposed a separate problem.
After 32 scroll steps of 180 px in a note with 1,000 equations, jumping
to row 498 left the target below the viewport. A CDP trace showed that
CodeMirror scrolled to the requested position with only raw text visible.
The parser then reached the target and the extra rows pushed it down.

[Controls](control.jsonl.gz) use four fresh notes per build, five jumps per
note, in order 400, 100, 498, 1, 498. Two notes use setCursor followed by
centered scrollIntoView, one only centers, and one only sets the cursor.
The native run removes the fixture plugin from the vault before launch.
Each jump logs frame samples and a final reading after at least 1.1 s.
Displacement is the largest difference in the target's y coordinate from
its first measured position. Rows are zero-based fixture IDs.

| Build | Visible at end | Max centered displacement | Max cursor-only displacement |
| --- | ---: | ---: | ---: |
| Obsidian alone | 18/20 | 163.1 px | 286.2 px |
| Earlier hybrid (5482a064908e) | 14/20 | 409.7 px | 744.4 px |
| New renderer (284484b1d25b) | 14/20 | 410.3 px | 743.0 px |
| [With jump correction](jumps.jsonl.gz) (61f187895a95) | 20/20 | 1.3 px | 2.0 px |

The correction uses the syntax tree associated with the actual editor
state. A background parse can already be available before the transaction
that installs the new decorations. Replay only an empty centered or
nearest scroll target with new persistent previews before it. Drop the
request after 1.5 s, on edits, selection changes, new scroll requests,
input, focus loss or teardown. The test covers desktop Live Preview.

[Wheel input](wheel.jsonl) used six 2,600-equation notes. Four trusted
CDP wheel events arrived before row 1290 rendered. Two landed in the text
and two in the gutter. All four cancelled the jump. Two uninterrupted
controls stayed centered. An [earlier prototype](wheel-first.jsonl) only
watched the content area and incorrectly restored both gutter jumps.

## Correctness checks

- [Click and scroll](interaction.jsonl) activated 14/14 previews selected
  on the first sampled frame across both themes. Each click immediately
  followed by a typed q focused the right field and changed only the
  intended source range. The scroll route used 28 inline and 28 block
  placeholders. All cleared. Four centered jumps preserved the cursor
  and source. The first row is too close to the start to center fully.
- [Static cache tests](../../static-cache.test.mjs) compare 1,200 outputs
  with fresh MathLive markup using ten expressions, both display styles,
  one to five digits, repeated values and leading zeros. Separate tests
  cover unsafe shapes, absent leaves, IDs, cache budgets and macros.
- [Integration](integration.txt) covers 15 groups including split-pane
  edits, saved Markdown, Escape, menu selection, keyboard navigation, DOM
  reuse and macros. The macro test checks built-ins such as `\limsup`
  alongside user definitions. The existing manual Callout case is separate.
- [Appearance](appearance.txt) compares six preview/editor pairs. Inline,
  block and matrix boxes match in both default themes. The test checks
  dimensions and computed styles, not every glyph pixel.
- [Final retention run](retention-final.jsonl) followed 910 previews,
  2,465 temporary placeholders and four live editors through scrolling.
  All four clicks on dots changed the intended formula. The last blurred
  field was still reachable after focus returned to the note. After changing
  the document and collecting garbage, none of the tracked elements remained.
  The [earlier run](retention.jsonl) followed 902 previews, 2,472 placeholders
  and four editors with the same outcome.
- [Final edit run](edits-final.jsonl) took median 5.5, 9.5 and 6.5 ms at
  the start, middle and end of a 2,000-equation note (p95 10.2, 17.9 and
  9.0 ms). [Before the jump correction](edits.jsonl) the medians were
  4.10, 6.65 and 6.00 ms. These are single-profile synchronous CodeMirror
  timings. They exclude painting. The runs were not interleaved, so the
  difference cannot be attributed to a specific change.

## Reproducing the builds

Start at the repository root with dependencies installed. Rebuild the
earlier hybrid, the renderer before the jump correction and the instrumented
comparison in a disposable directory. Use the same stylesheet, fonts and
dependencies. The diagnostic scripts below use the local Obsidian paths
shown in the commands. Do not deploy any of the diagnostic bundles.

```sh
record="$PWD/tests/results/preview-VXFG"
work=$(mktemp -d)
for build in base renderer paired; do
  mkdir "$work/$build"
  cp -r src scripts package.json manifest.json styles.css esbuild.config.mjs "$work/$build/"
  ln -s "$PWD/node_modules" "$work/$build/node_modules"
  (cd "$work/$build" && patch -R -p1 < "$record/jump.diff")
done
(cd "$work/base" && patch -R -p1 < "$record/change.diff" && node esbuild.config.mjs production)
(cd "$work/renderer" && node esbuild.config.mjs production)
cp "$work/base/src/static-cache.ts" "$work/paired/src/static-before.ts"
cp "$record"/{patch,pairs}.py "$work/paired/"
(cd "$work/paired" && python3 patch.py && node esbuild.config.mjs production)
python3 -B "$record/dense.py" "$work/paired" "$work/dense"
(cd "$work/dense" && node esbuild.config.mjs production)
pnpm run build
sha256sum main.js "$work"/{base,renderer,paired,dense}/main.js
python3 -Bu tests/preview_benchmark.py --baseline "$work/base" --rounds 3 --wait-budget 90 \
  --obsidian "$HOME/Applications/obsidian.appimage" \
  --asar "$HOME/.config/obsidian/obsidian-1.16.2.asar" > "$work/final.jsonl"
python3 -Bu "$work/paired/pairs.py" > "$work/paired.jsonl"
python3 -B "$record/summary.py" "$work/final.jsonl" "$work/paired.jsonl"
python3 -Bu "$work/dense/pairs.py" > "$work/dense.jsonl"
python3 -B "$record/dense-summary.py" "$work/dense.jsonl"
python3 -Bu "$record/controls.py" "$work/base" > "$work/jumps.jsonl"
python3 -Bu "$record/manual.py" > "$work/wheel.jsonl"
python3 -B "$record/check-jumps.py" "$work/jumps.jsonl" "$work/wheel.jsonl"
python3 -Bu "$record/cold.py" "$work/base" > "$work/cold.jsonl"
```
