# Changelog

## Unreleased

## 0.6.1

### Faster previews in long notes

- **Always visible** now shows a static MathLive preview until you click an equation or move into it with the arrow keys. Equations with empty slots stay editable so the placeholders remain visible.
- Opening a note with many block equations now loads fewer previews outside the visible area. Scrolling back reuses recently viewed equations.

### Interface and documentation

- The plugin now follows Obsidian’s language setting. It supports English, Simplified and Traditional Chinese, Japanese, Korean, German, Spanish, French and Hebrew. Other languages fall back to English.
- The [English](https://github.com/MizarZh/mathlive-in-editor-mode/blob/0.6.1/README.md) and [简体中文](https://github.com/MizarZh/mathlive-in-editor-mode/blob/0.6.1/README.zh-CN.md) READMEs include GIFs of block editing, inline fields and custom shortcuts.

### Fixes

- Jumping to a distant line keeps it in view while equations load. Scrolling manually cancels the adjustment.
- Static previews now recognize MathLive’s built-in macros such as `\R`, `\iff` and `\ket` alongside your own definitions. Editing a macro refreshes the affected previews.

## 0.6.0

### New layout options

- In **Inline equations → On demand → Field position**, try two experimental layouts. **Below** makes room under the formula, even when the paragraph wraps. **Floating** opens over the text and can move above the formula near the bottom of the pane. Neither adds a line break to your note.
- In **Block equations → Alignment**, choose **Start** (the default) or **Center**. Centering keeps the keyboard and menu buttons on the right.

### Smoother editing in long notes

- In **Always visible** mode, Obsidian’s preview stays visible while you scroll quickly. New MathLive fields may briefly show three dots. Click the dots to edit immediately, or pause scrolling to let the fields load in small batches.
- Moving the cursor in **On demand** mode and typing near the end of a long note now take less work. MathLive also skips redundant setup when you use the default macros, shortcuts and keybindings.

### Fixes

- Short inline equations now use less space. Wide formulas and matrices fit within the editor pane and scroll horizontally when needed.
- MathLive now releases off-screen fields that could accumulate as you scrolled through a long note.
- Custom macros, inline shortcuts and keybindings now stay active when Obsidian reattaches an equation field.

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
