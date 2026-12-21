# Changelog

## Unreleased

### Added

- Choose **Start** or **Center** for block equations in MathLive.
- Try **Below** or **Floating** for on-demand inline equations. Both keep the field aligned with the formula on wrapped lines.

### Improved

- In **Always visible** mode, load fields in batches after fast scrolling. Click the three dots to start editing right away.
- Speed up scrolling by skipping MathLive rule updates when a new field already uses the default macros, shortcuts or keybindings.
- In always-visible mode, edits in long notes skip scanning earlier equations when Obsidian reuses their syntax tree nodes.
- On-demand editing now looks for equations near the selection and skips panel measurements when no inline editor is open.

### Fixed

- Restore custom macros, shortcuts and keybindings when an editor field reconnects.
- Release off-screen MathLive fields when scrolling through long notes, even when Obsidian keeps the old preview line.

## 0.5.0

### Added

- Optionally sync custom MathLive macros with MathJax and display empty placeholders as squares.
- Preserve whitespace just inside block equation delimiters by default. You can turn this off under Block equations.

- Insert placeholders into inline shortcuts with **#?**, preview the empty boxes and spot conflicting shortcut prefixes.

- Edit macros and shortcuts in rows with formula previews, record key combinations and choose actions. Advanced definitions remain editable in JSON5.

- Choose a display mode separately for block and inline equations. New installations use **On demand**. Existing display preferences carry over.
- Try macros, inline shortcuts and keybindings in the settings tab with a live MathLive field and editable LaTeX source.

### Fixed

- Keep the menu button visible on editable block equations when enabled, even if MathLive hides it during rendering.

- Fixed lost input after cancelling an edit with Escape and replacing the equation using Select All or Ctrl+A. Open menus, LaTeX commands and active input methods now handle Escape first.

### Changed

- Up and Down now follow the cursor’s horizontal position through block equations. You can move through fractions and matrix rows and continue into the note without switching to the mouse.
- Updated MathLive from 0.110.0 to 0.111.4 for security and editing fixes. MathLive no longer bundles the Compute Engine or its Evaluate, Simplify, and Solve menu commands.

## 0.4.4

### Fixed

- Fixed cases where editing equations in split panes could duplicate note content, overwrite nearby text, or lose focus after the first character ([#9](https://github.com/MizarZh/mathlive-in-editor-mode/issues/9)).
- Fixed stale previews for ordinary block equations and inconsistent field placement at the end of a note.
- Pressing Escape now restores the equation as it was when editing began.

### Improved

- Reduced the work needed to update MathLive fields in large notes.
- Added a collapse button to the MathLive keyboard toolbar and improved touch input and menu dismissal.
- Clarified settings and added examples for macros, shortcuts, and keybindings.

### Known issues

- Clearing an equation in a callout before retyping can lose input. Select the expression and type over it directly.
