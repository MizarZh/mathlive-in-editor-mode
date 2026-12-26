"""Summarize paired opens without dropping slow samples, including the low-pressure subset."""
import gzip
import json
from math import ceil
from pathlib import Path
from statistics import median
import sys


def compare(path):
    read = gzip.open if path.suffix == ".gz" else open
    with read(path, "rt") as data:
        rows = [json.loads(line) for line in data]
    cases = {(r["run"], r["rep"], r["stage"], r["kind"]): r for r in rows}
    pairs = [(a, cases[i ^ 1, rep, stage, kind])
             for (i, rep, stage, kind), a in cases.items() if i in (0, 3)]
    assert len(rows) == len(cases) == len(pairs)*2
    print(path.name, len(pairs), "pairs")
    for key in ("html", "boxes"):
        print(key, sum(a[key] == b[key] for a, b in pairs), "exact matches")
    print("Peak pending count", max(r["pending"] for r in rows))
    for stage in ("open", "return"):
        sides = list(zip(*[(a, b) for a, b in pairs if a["stage"] == stage]))
        for label, group in zip(("base", "final"), sides):
            moved = sum(max(x["dx"], x["dy"]) > 1 for x in group)
            p95 = sorted(x["ready"] for x in group)[ceil(.95 * len(group))-1]
            print(f"{stage} {label}: {moved}/{len(group)} moved over 1 px, p95 ready {p95:.1f} ms", end="")
            if "metrics" in group[0]:
                for key in group[0]["metrics"]:
                    print(f"  {key} {median(r['metrics'][key] for r in group):.1f}", end="")
            print()
    for run in sorted({r["run"] for r in rows}):
        group = [r for r in rows if r["run"] == run]
        psi = [median(x["pressure"][k] for x in group) if all(x["pressure"][k] is not None
                      for x in group) else None for k in ("cpu", "memory")]
        shift = [max(x[k] for x in group) for k in ("dx", "dy")]
        print(f'Run {run}, {group[0]["version"][:12]}, median CPU/memory PSI {psi}, max dx/dy {shift}')
    for low in (False, True):
        print("Both PSI readings <=10% on both sides" if low else "All pairs")
        for stage in ("open", "return"):
            for kind in ("mixed", "dense", "block", "matrix", "study", "varied", "repeat", "all"):
                group = [(a,b) for a,b in pairs if a["stage"] == stage
                         and kind in (a["kind"], "all")
                         and (not low or all(r["pressure"][k] is not None and r["pressure"][k] <= 10
                                             for r in (a,b) for k in ("cpu","memory")))]
                if not group:
                    continue
                wins = sum(b["ready"] < a["ready"] for a,b in group)
                delta = median(b["ready"] - a["ready"] for a,b in group)
                print(f"{stage} {kind} {wins}/{len(group)} earlier, paired delta {delta:.1f} ms", end="")
                for key in ("first", "ready", "settled", "peak", "mounted"):
                    if key not in rows[0]:
                        continue
                    left, right = [median(pair[i][key] for pair in group) for i in (0,1)]
                    print(f"  {key} {left:.1f} -> {right:.1f}", end="")
                print()


if __name__ == "__main__":
    for name in sys.argv[1:]:
        compare(Path(name))
