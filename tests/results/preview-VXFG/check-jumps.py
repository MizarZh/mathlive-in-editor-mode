"""Validate the jump route and trusted wheel interruptions in the CDP recordings."""
import gzip
import json
from pathlib import Path
import sys


def rows(name):
    path = Path(name)
    with (gzip.open if path.suffix == ".gz" else open)(path, "rt") as stream:
        return [json.loads(line) for line in stream]


route = [r for r in rows(sys.argv[1]) if r["edition"] == "final"]
assert [r["i"] for r in route] == [400, 100, 498, 1, 498] * 4
assert any(not r["samples"][0]["block"] for r in route), "No late previews sampled"
for row in route:
    last = row["samples"][-1]
    assert last["visible"] and last["block"] and not last["pending"], row
    if row["mode"] != "cursor" and row["i"] != 1:
        # coordsAtPos stores the caret's top, about 11 px above its center.
        assert abs(last["y"] + 11 - last["height"]/2) < 6, row
print("PASS: all 20 jump targets remained visible after the previews loaded.")

wheel = rows(sys.argv[2])
assert [r["index"] for r in wheel] == list(range(6))
locations = set()
for row in wheel:
    assert row["unchanged"], row
    start, end = row["initial"], row["after"]
    if row["index"] < 4:
        assert row["trusted"], row
        if not row["wheel"]["ready"]:
            locations.add(row["inContent"])
        # Scrolling up by 260 px must move the old target down or out of view.
        assert end["y"] is None or end["y"] > start["y"] + 100, row
    else:
        assert end["ready"] and abs(end["y"] - start["y"]) < 6, row
assert locations == {True, False}, "Missing an in-flight wheel over the text or gutter"
print("PASS: wheel input cancelled the pending jump over both the text and the gutter.")
