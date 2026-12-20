# Issue 9 regression checks

Run in a disposable Obsidian vault. The older builds can corrupt the test note.
The 2026-12-21 runs used Linux, Obsidian 1.15.1 Live Preview, MathLive 0.110.0,
Node 22.23.4 and TypeScript 5.8.3. Bundle each revision with
`node esbuild.config.mjs production`. Enable both field types, right inline
placement, immediate updates and both native previews. Open the same note in
two vertical panes with only this community plugin enabled.

## Split pane replay

Create sample.svg (a 320 by 80 blue rectangle). Start with these four lines
and no trailing newline.

```md
![[sample.svg]]
א $a+b$
trying to replicate the bug:
$$\left|a\right|+\left|b\right|\le\sqrt2$$
```

1. Alternate panes for three rounds, starting in the second pane. Put the
   editor cursor at the start of line three. Click inside the block field,
   select its entire value with MathLive's selectAll command, press Backspace
   and type s four times (CDP key events spaced about 130 ms apart).
2. In each round focus the editor at the document end, press Enter and insert
   `cursor goes out after 1 letter` as plain text. After 400 ms send Ctrl+Z
   in round two only. Wait another 400 ms before switching.
3. Wait 2.5 seconds. Read the Markdown from disk and reload Obsidian. Compare
   both editors with the file. Expect one copy of the original three lines,
   one `$$ssss$$` block and two intentional copies of the typed sentence.

| Run | Build | Observed after reload |
| --- | --- | --- |
| body043 | 0.4.3 | Three copies of the opening content, damaged delimiters |
| bodydev | e7c9eb0 | One prefix, extra `tter` at the end |
| bodyfixed, bodyfixed2 | working tree based on e7c9eb0 | Exact expected content in both panes and on disk |

These are timing-sensitive observations. The test combines an embed, pane
switches, a body edit and undo. It does not isolate which event caused the
duplication. The shorter replay without the embed or body edits only showed
focus loss on 0.4.3.

## Focus and source checks

- Use four lines `start`, `$$x$$`, `mid`, `$$y$$`. Insert ! after the first s
  via the editor. Append abc in the first field. The second field's data-from
  must move from 19 to 22. Append q there and verify the last two lines remain
  separate and end in `$$yq$$`.
- Edit a block to ab, append z in Markdown, then delete z in the reused field.
  Expect ab in the document. Insert a and press Escape. Expect abz on disk.
- Select ssss in a final `$$ssss$$` block with and without a trailing newline.
  MathJax must precede MathLive. Also check a same-line text suffix is retained.
- With the editor cursor inside the formula, select all in MathLive, delete
  and type ss for an ordinary block and a block inside a note callout with
  another quoted line below. Check focus, source and connectivity. Ordinary
  previews must update on each edit. The callout check covers focus and
  Markdown only. Disabling all block guards disconnected the callout field.
- Append z to inline `$x$`. Check immediate mode writes xz before blur and
  deferred mode writes xz only on blur.

## Extended CDP verification, 2026-12-21

Bundle SHA-256 `a4fdd1b27365012c4a9096af1d538c2bdef22fe8c9a537e46500c592bb51abd9`.
Runs 01–10 repeated the split pane replay above. All ten matched the expected
file before and after reload and both editors after reload. All 30 field edits
ended with focus in MathLive and the value ssss. This covers one fixed sequence.

### Open regression: clearing a Callout formula in a split note

Use two Live Preview panes on the same disposable note.

```md
Live Preview
> [!note] Equation
> $$xyz$$
> End

After
```

Place the right editor cursor inside xyz, click its MathLive field, and
compare the left preview, right editor source and field, focus, and disk.
The right pane shows source and MathLive while editing, with no separate
MathJax preview. Reload and reset the note between cases.

- append and replace: type ss at the end or directly over a MathLive selectAll.
  The left preview follows each key. Both panes render xyzss or ss after exit.
- initial, clear, fast: selectAll, Backspace, then type sss. In all three
  runs focus left MathLive by the first s. The right editor showed four
  dollar signs, the left preview and disk kept xyz. Moving the cursor to
  After rendered End as math on the right. After reloading the last case both
  panes showed the original xyz in source. The shorter delay includes screenshot
  overhead. These runs do not isolate the underlying cause.
