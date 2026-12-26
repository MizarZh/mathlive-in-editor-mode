# MathLive in Editor Mode

Edit equations visually in Obsidian with [MathLive](https://github.com/arnog/mathlive).
Your equations stay in the Markdown file as LaTeX, so you can still read and
edit them with the plugin turned off.

![Editing a block equation in a MathLive field below the equation in Obsidian](./assets/example.gif)

## Edit your first equation

1. Open a note in editing mode and type `$$x^2 + y^2 = z^2$$` on its own line.
2. In Live Preview, click the rendered equation and edit it in the MathLive field.
3. Click outside the field to finish. To cancel your changes, press **Escape**
   while the field still has focus. If a menu is open, Escape closes it first.
   During LaTeX command entry or input method composition, MathLive or your
   input method handles Escape first.

By default, the plugin updates the LaTeX in your note as you type. Turn off
**Update LaTeX as you type** to write changes only when you leave the field.

By default, **Block equations → Preserve block equation formatting** keeps
spaces, line breaks and indentation just inside the `$$` delimiters.
This works in both update modes. MathLive may still change spacing,
line breaks or comments inside the expression. Edit the Markdown directly
when exact source formatting matters.

## Choose what appears in the editor

Open **Settings → MathLive in Editor Mode**. Block equations use double dollar
signs (`$$…$$`). Inline equations use single dollar signs (`$…$`).

Choose **Display mode** separately for block and inline equations.

| Mode | What appears in Live Preview |
| --- | --- |
| Obsidian default | Obsidian’s built-in preview and Markdown editing |
| On demand | A preview until you click it or move the cursor into its LaTeX |
| Always visible | A preview and a MathLive field together |
| MathLive only | A MathLive field with the native preview hidden |

New installations start with **On demand** for both types. Existing installations
keep their previous choices. If both the field and preview were disabled,
**Both hidden (legacy)** appears until you choose another mode.

In **On demand**, click the formula to edit visually. Use the `</>` button
to select the LaTeX and show MathLive without moving focus away from the
source. Click outside to dismiss the temporary field. Always-visible fields
stay in place. Rendered callouts keep their own previews and do not support
click-to-edit.

In **Always visible** mode, MathLive shows a static copy of each idle
equation. Click it or enter it with the arrow keys to edit. Equations with
`\placeholder` keep a live editor so their empty slots stay visible.

During fast scrolling, three dots may appear until scrolling pauses. Click
the dots to edit immediately. The plugin reuses recently rendered equations
and clears the preview cache when you change settings. Static previews use
the same built-in and custom macros as the editor. Your MathJax visibility
settings still apply.

Under **Block equations → Alignment**, choose **Start** (the default) or
**Center**. Center aligns the expression with the middle of the entire field
and keeps the buttons on the right. The MathJax preview is unchanged.

Under **Inline equations → On demand**, **Field position** offers two
experimental layouts in addition to Left and Right. **Below** makes room
under the equation’s visual row, even in a wrapped paragraph. **Floating**
overlays the text and can open above the equation near the bottom of the pane.
Neither layout inserts a newline into the note. Switching to Always visible
restores the previous Left or Right preference.

**Enable MathLive** and the **Toggle MathLive fields** command switch the
plugin on or off without changing either preference. **Toggle on-demand
editing** switches each enabled type between on-demand and persistent
editing. Use **Set hotkey** to bind the global switch.

## Navigation and touch input

- **Navigate with arrow keys** lets you move between the note and a MathLive
  field. At the start or end of an equation, press the left or right arrow
  to return to the note.
- **Up** and **Down** aim for the same horizontal position when entering or
  leaving a block field. Moving down through a fraction takes you through
  the numerator, the denominator, and then the text below. Moving up reverses
  the order. In Live Preview, the first Down press may reveal the LaTeX source
  before you enter the field. Wrapped lines are traversed one row at a time.
- **Keyboard for touch input** controls what opens when you tap a field.
  Choose the MathLive keyboard, the system keyboard (experimental), or
  **Do not open automatically**. Clicking a field with a mouse or entering
  it with the keyboard does not open a virtual keyboard.
- You can show the menu and keyboard buttons independently for block and
  inline equations. The keyboard button opens the MathLive keyboard even
  when automatic opening is off.

## Customize MathLive

Use **Try your settings** above the macro settings to test changes without
editing a note. Type in the math field to try a shortcut or keybinding, or
enter LaTeX without dollar signs in the **LaTeX** box. The two fields stay
in sync. For example, enter `\RR` and change the definition of `RR` below
to see the result. **Clear** resets the test equation only. Your configuration
is saved as usual, but the test equation is discarded when you leave the tab.

Add a row to try a rule. Use a single backslash in the LaTeX column.

| Group | First column | Second column | Result |
| --- | --- | --- | --- |
| Macros | Enter `RR` after the backslash | `\mathbb{R}` | Type `\RR` for ℝ |
| Inline shortcuts | `ifty` | `\infty` | Type `ifty` for ∞ |
| Keybindings | Press Ctrl+Alt+A | Choose **Select all** | Select the whole expression |

The preview column substitutes letters for argument placeholders such as
`#1` and `#2`. Use the test field for the actual MathLive behavior.
Incomplete rows and duplicate names must be fixed before saving the group.

Use **Raw** to edit advanced rules in JSON5. **Rows** switches back for simple rules.
Definitions with comments, nested objects, or command arguments stay in
JSON5 to avoid losing details. Opening a group leaves its original text
intact. Editing rows writes formatted JSON. In JSON5 strings, use two
backslashes for each LaTeX backslash, as in the examples below.

### MathLive macros

Define a command by giving its name without the leading backslash. This example
lets you type `\RR` in a MathLive field to insert the symbol for the real numbers.

```json5
{ RR: '\\mathbb{R}' }
```

Turn on **Sync macros with MathJax** under **Customization** to use your
custom MathLive commands in Obsidian previews across notes. Sync runs one
way, from the plugin settings to MathJax. It also displays empty
`\placeholder{}` slots as squares and preserves filled slots. It never
inserts definitions into Markdown. Macro sync is off by default.

Use letter-only names with string definitions or objects containing `def`
and an optional `args` count (0–9). Existing MathJax commands take priority.
Disabling sync removes only the definitions still owned by this plugin.
The definitions are local to the running app. For portable notes or an
unsupported MathJax version, use **Copy for MathJax** and paste the generated
`\newcommand` definitions into a math block before the first use.

### MathLive inline shortcuts

Type `ifty` to insert the infinity symbol. Shortcuts work in both inline and
block fields.

```json5
{ ifty: '\\infty' }
```

To create a snippet, click **#?** beside the LaTeX input. Each placeholder
appears as a box in the preview. For example, set `qbt` to
`\langle #?\mid #?\rangle`. In **Try your settings**, type `qbt`, fill the
first box, press Tab and fill the second. In a note, unfinished boxes can
appear as `\placeholder{}` in the source until you fill them.

If one shortcut starts with another, the shorter one may expand first.
The warning includes built-in shortcuts and does not prevent saving.

### MathLive keybindings

Bind a key combination to a MathLive command. This example selects the entire
expression when you press **Ctrl+Alt+A** inside a field.

```json5
[{ key: 'ctrl+alt+a', command: 'selectAll' }]
```

## Known limitations

- Inline fields appear on the left by default. Right-side placement is
  experimental and can affect focus and preview updates.
- In a callout, clearing an entire equation with Backspace before typing a
  replacement can cause the field to lose focus and discard the new input.
  Select the expression and type over it directly, or edit the LaTeX in
  Markdown. See the [reproduction steps](tests/issue-9.md).
- Touch input can be unreliable on some phones and tablets.

## Development and testing

See the [changelog](CHANGELOG.md) for release notes and the
[contributor guide](CONTRIBUTING.md) for development and release steps.
Run `pnpm check` for local checks. The [test guide](tests/README.md) covers
the isolated Obsidian replay, large-note benchmark and recorded results.

### Non-public APIs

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
