# Zznv · Five-millisecond preview batches

Question: can splitting initial Always visible mounts reduce slow frames without
delaying completion, shifting text or breaking the first click? The candidate
remains experimental. The active build retains synchronous initial mounting.

Obsidian 1.16.2, MathLive 0.111.4, Linux, Xvfb, GPU disabled, one Live Preview
pane, native MathJax visible. Each run starts a new isolated profile and opens
nine previously unopened fixtures with leaf.openFile. Each fixture is opened
again after returning to test.md. The app is already running. See bench.py for
the exact 125-row inputs. The first run used the existing hybrid numeric
template build. The middle two used the candidate. The final run repeated the
baseline. Pair adjacent runs by filename and stage. All 36 pairs had matching
final expression hashes and unchanged Markdown. Pressure varied considerably
(CPU PSI some avg10 5.92–23.51%, memory 8.15–23.07%).

The candidate defers subsequent formulas with the same numeric shape once
synchronous preview work reaches 5 ms. It measures exemplars before paint and
drains queued work with a soft 5 ms budget. Unique shapes stay synchronous.
The discarded pilot sized placeholders too late and mounted 62 dense widgets
instead of 40. The measured candidate reserved 44 px and mounted 40.

Times in ms from openFile to the first animation frame with the correct
source and widgets, then to the first frame with the final preview count and
no placeholders. These are DOM samples with layout reads, not compositor
timestamps. Peak is the largest sampled interval. Six paired observations
per cell. Each column shows baseline → candidate medians.

| Fixture | First frame | All mounted previews ready | Revisit ready |
|---|---:|---:|---:|
| Mixed |119.4 → 106.2|119.4 → 179.4|64.4 → 94.5|
| Dense |140.4 → 110.6|140.4 → 251.1|100.6 → 169.0|
| Varied |89.5 → 165.4|89.5 → 165.4|76.4 → 72.9|

Dense peak fell from 139.0 to 110.6 ms, with earlier first frames in 5/6
pairs and later completion in 6/6. Across first opens peak went from 109.2 to
112.0 ms. Only one revisit and no varied first opens sampled pending items.
Those differences cannot be attributed solely to deferred work.

Compare up to 24 widget boxes against final coordinates for boxes ending
with top <760 px. Both builds showed up to 40.94 px horizontal and 25.92 px
vertical movement on the first mixed open. Dense notes showed up to 1.59 px
additional vertical movement with the candidate. No measured movement on
returns. This does not cover arbitrary wrapping, themes or touch input.

The click probe selects the last visible pending target then sends CDP mouse
press/release and q. Five simple mixed samples had already rendered before
a target was available. One converted before pointerdown. All six dense
targets were still pending. One had another pending item after 380 ms.
The early probe uses a mutation observer and heavier matrix blocks. All eight
were pending at pointerdown and drained after 1.1 s. Across both probes all
15 actual clicks focused one editor and changed only the intended range,
including 14 pending hits across light and dark body classes.

## Reproduction

From the repo root with the same hybrid sources, follow tests/README.md for
CDP dependencies and use the paths in bench.py for the AppImage and asar.
Use a disposable source copy with dependencies to build the patched variant.
The patch applies with patch -p1. Save each main.js and styles.css in the
indicated temporary subdirectory. The exact build hashes are in abba.jsonl.gz.

~~~sh
D=$(mktemp -d)
cp tests/results/budget-Zznv/* "$D/"
mkdir "$D/base" "$D/v2"
# Copy baseline main.js and styles.css into base and patched files into v2.
python3 -Bu "$D/bench.py" 3 base v2 v2 base > "$D/new.jsonl"
CLICK="$D/click.py" python3 -Bu "$D/bench.py" 6 v2
CLICK="$D/early.py" python3 -Bu "$D/blocks.py" 4 v2
gzip -dc "$D/abba.jsonl.gz" > "$D/recorded.jsonl"
python3 "$D/analyze.py" "$D/recorded.jsonl" > "$D/summary.jsonl"
python3 "$D/pairs.py" "$D/summary.jsonl"
~~~
