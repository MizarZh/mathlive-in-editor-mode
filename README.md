# MathLive in Editor Mode

**English** · [简体中文](README.zh-CN.md)

Edit equations visually in Obsidian’s Live Preview with [MathLive](https://github.com/arnog/mathlive). Fractions, powers and matrices appear as you write them. Your notes still contain plain LaTeX.

Requires Obsidian 1.12.7 or later.

[Install in Obsidian](https://obsidian.md/plugins?id=mathlive-in-editor-mode) · [Display modes](#display-modes) · [Shortcuts](#inline-shortcuts) · [Changelog](CHANGELOG.md)

![Editing a block equation in Obsidian’s Live Preview](assets/block-equation.gif)

## Display modes

Inline equations (`$…$`) and block equations (`$$…$$`) have separate display settings.

| Mode | What you see |
| --- | --- |
| **On demand** (default) | Obsidian’s preview until you click the equation or move the cursor into its LaTeX. |
| **Always visible** | Both the Obsidian preview and the MathLive field. |
| **MathLive only** | Just the MathLive field. |
| **Obsidian default** | Obsidian’s usual preview and LaTeX editing. |

Upgrades preserve your preferences. **Both hidden (legacy)** is available only if you previously hid both the field and the preview. It disappears once you choose another mode.

### Field position

Inline fields appear to the left of the equation by default. **On demand** adds two experimental layouts. **Below** makes room under the equation. **Floating** opens over the text without shifting the paragraph. Both follow the equation as text wraps, without adding line breaks to the note.

![An inline field below the equation in dark mode](assets/inline-below.gif)

Block equations can align to the start of the line or the center of the field. This setting leaves Obsidian’s preview unchanged.

During fast scrolling, three clickable dots take the place of a field while it loads. In the development version, **Always visible** uses static previews until you enter an equation. Equations containing `\placeholder` stay editable so the empty slots remain visible.

## Inline shortcuts

Inline shortcuts expand typed text into LaTeX templates in both inline and block equations. Each `#?` marks an empty slot. <kbd>Tab</kbd> moves between slots.

![A custom shortcut expands qfr into a fraction with empty slots for the numerator and denominator](assets/fraction-shortcut.gif)

The plugin supports three kinds of custom rules.

| Rule | Purpose | Example |
| --- | --- | --- |
| Macros | Define LaTeX commands | `\RR` stands for `\mathbb{R}` |
| Inline shortcuts | Expand text as you type | `qfr` expands to `\frac{#?}{#?}` |
| Keybindings | Run a command | `Ctrl+Alt+A` selects the entire equation |

The settings preview keeps the visual field and LaTeX in sync. Valid rules save automatically. The test equation is temporary. The plugin also flags shortcuts that might expand too early, including conflicts with built-in shortcuts.

<details>
<summary>MathJax macro sync</summary>

By default, custom macros work only in MathLive. **Sync macros with MathJax** makes them available in Obsidian previews throughout the vault and displays empty `\placeholder{}` slots as squares. Existing MathJax commands take priority.

Sync runs one way, from MathLive to MathJax, and leaves notes untouched. Turning it off removes only the definitions the plugin added, leaving any replacements intact. **Copy for MathJax** exports `\newcommand` definitions for sharing.

Macro names can contain letters only. Definitions can be strings or objects with a `def` property and an optional `args` count from 0 to 9.

</details>

<details>
<summary>Raw JSON5</summary>

Simple rules support both **Rows** and **Raw**. A single backslash in the table corresponds to two in a JSON5 string. Editing a row saves that group as formatted JSON. Rules with comments, nested objects or command arguments stay in **Raw** to preserve those details.

</details>

## Editing and navigation

MathLive updates the note as you type by default. Updates can also wait until you leave the field. The `</>` button beside an equation selects its LaTeX source.

Block equations preserve spaces, indentation and line breaks just inside the `$$` delimiters by default. MathLive may still rewrite formatting and comments within the expression.

Arrow keys move the cursor between the note and the equation. <kbd>Esc</kbd> cancels the current edit. Open menus, LaTeX command entry and input method composition take precedence.

The command palette includes **Toggle MathLive fields** for showing or hiding all fields and **Toggle on-demand editing** for switching each enabled equation type between on-demand and persistent editing.

Touch input supports the MathLive keyboard, the experimental system keyboard or no automatic keyboard. Inline and block equations have separate settings for the menu and keyboard buttons.

## Known limitations

- Equations in rendered callouts don’t support click-to-edit. Clearing an equation with Backspace inside a callout can also cause the field to lose focus. [Reproduction steps](tests/issue-9.md)
- With the experimental **Right** placement, inline fields can lose focus or the preview can fall behind.
- Touch input can be unreliable on some phones and tablets.

## Interface language

The development version follows Obsidian’s language setting. It supports English, Simplified and Traditional Chinese, Japanese, Korean, German, Spanish, French and Hebrew. Other languages fall back to English.

## Development

See the [contributor guide](CONTRIBUTING.md) for setup and releases. Run `pnpm run check` for local checks. The [test guide](tests/README.md) covers isolated Obsidian replays, performance measurements and appearance checks.

<details>
<summary>Non-public APIs and upgrade checks</summary>

Some features depend on implementation details of Obsidian, CodeMirror and MathJax.

- Optional macro sync uses MathJax’s internal TeX handlers, the `new-Command`
  map, `Token.Macro` and `BaseMethods.Macro` in `src/mathjax-sync.ts`.
  It checks for these interfaces before registering commands. If unavailable,
  the manual copy option still works.

- In `src/mathlive-input-sync.ts`, the plugin temporarily sets CodeMirror’s
  private `EditorView.inputState.composing` property for right-side inline
  fields and block fields on quoted lines, including callouts. This helps
  keep the focused field attached during editor updates. The public
  `EditorView.composing` getter is read-only. The plugin checks for the
  private state before using it, restores the previous value after each
  transaction, and restores the original value when the field loses focus.
- In `src/setting.ts`, **Set hotkey** opens and filters Obsidian’s Hotkeys
  tab using `app.setting`, `openTabById()`, `activeTab`,
  `activeTab.headerComponent.components` and `activeTab.updateHotkeyVisibility()`.
  The search field lookup depends on the order of the header components.
  If the button stops working, open **Settings → Hotkeys** and search for
  **Toggle MathLive fields**.

The plugin uses public MathLive methods and events. It also relies on DOM
structure and CSS selectors that can change between releases.

After an upgrade, check continuous input, focus retention, callout editing,
navigation to text after a block equation on the same line, menu selection
and dismissal, preview updates, and **Set hotkey** in Obsidian. A successful
build alone cannot verify these interactions.

</details>

[MIT License](LICENSE) · [Report an issue](https://github.com/MizarZh/mathlive-in-editor-mode/issues)
