# MathLive in Editor Mode · Contributor guide

This repository contains **MathLive in Editor Mode**, an Obsidian plugin that adds interactive [MathLive](https://github.com/arnog/mathlive) math fields to Obsidian's Markdown editor. It lets users edit the LaTeX inside inline (`$...$`) and block (`$$...$$`) equations through a visual math editor while keeping the Markdown source as the canonical document content.

Leave a reproducible example of the behavior you changed. The [issue #9 replay](tests/issue-9.md) shows why checking the saved note matters even when the equation looks right on screen.

## Main Features

- Detects inline and block math nodes from Obsidian's CodeMirror syntax tree.
- Adds MathLive fields as CodeMirror decorations without replacing the underlying Markdown.
- Synchronizes MathLive edits back to the exact LaTeX source range, either immediately or when the field loses focus.
- Supports global, block, and inline MathLive visibility controls.
- Can independently hide Obsidian's original MathJax rendering for block and inline equations.
- Supports custom MathLive macros, inline shortcuts, and keybindings written as JSON5.
- Can convert configured MathLive macros into LaTeX `\newcommand` declarations for the clipboard.
- Supports touch-specific MathLive, system, and no-auto-open keyboard behavior, independent manual keyboard icons, and a keyboard-toolbar collapse action.
- Supports arrow-key navigation between CodeMirror and MathLive fields, including wrapped and folded block-math lines.
- Allows `Escape` to discard the current field edit and restore its initial value.
- Provides an Obsidian command, `Toggle MathLive fields`, which can be assigned a hotkey.
- Runs on desktop and mobile according to the manifest, although the README records unresolved tablet/phone input issues.

## Architecture

Obsidian owns the note and its MathJax preview. CodeMirror tracks the document, selection, and positions of the editable fields. MathLive handles input inside each field. Both the preview and the field read from the same Markdown document.

```text
Markdown note ──► CodeMirror document ──► Obsidian Live Preview (MathJax)
                       │      ▲
              syntax tree     │ transaction replacing the LaTeX
                       ▼      │
                 decorations  │
                       │      │
                       ▼      │
                 MathLive ────┘
```

### Editor and plugin lifecycle

- `src/main.ts`: plugin lifecycle, settings persistence, command registration, custom element registration, editor extension setup, and MathJax visibility classes.
- `src/mathlive-plugin.ts`: CodeMirror StateField composition and decoration rebuild policy.
- `src/editor-math-navigation.ts`: CodeMirror arrow-key entry into MathLive, including folded and wrapped block handling.
- `src/mathlive-decorations.ts`: syntax-tree scanning and MathLive decoration construction.
- `src/vertical-navigation.ts`: viewport coordinates for block entry, stacked math hit testing, and caret alignment after CodeMirror regains focus.
- `src/editor-refresh.ts`: settings refresh effect, live EditorView registry and scroll queue teardown.
- `src/static-cache.ts`: bounded cache of sanitized, detached fragments by parsed settings and display style. Keys use exact LaTeX except for a single plain, braced numeric script with matching digit count and no custom macros. Update only the cloned text leaf.
- `src/static-template.ts`: same-pass reuse after MathLive conversion. Only plain numeric spans may vary. New markup goes through Obsidian’s sanitizer.
- `src/activate.ts`: shared entry point for idle previews, arrow navigation and scroll placeholders.
- `src/scroll-mount.ts`: per-view fast-scroll detection, bounded size caches, MathJax preview measurements, static placeholders and click-to-mount behavior for always-visible fields.
- `src/preview-jump.ts`: restores a pending CodeMirror scroll request once when a late parse inserts previews above its target. Input, edits and a new request cancel the old one.
- `src/mathlive-widget.ts`: MathLive field creation, source synchronization, cancellation, navigation back to CodeMirror, styling, and controller composition.
- `src/mathlive-settings-applier.ts`: applies parsed macros, shortcuts, and keybindings while preserving MathLive defaults.
- `src/mathlive-input-sync.ts`: immediate/deferred source synchronization and Escape cancellation.
- `src/mathlive-menu-controller.ts`: document-level outside-click dismissal for MathLive shadow-DOM menus and listener cleanup.
- `src/touch-keyboard-controller.ts`: Android backslash handling and touch/system/MathLive keyboard behavior.
- `src/math-boundaries.ts`: shared inline and block formula navigation and decoration positions.
- `src/keyboard-collapse-manager.ts`: virtual-keyboard toolbar collapse-action injection, bounded retries, observation, and disposal.

### Settings, assets, and build

- `src/display-mode.ts`: per-type display modes, new-install defaults and compatibility with legacy display flags.
- `src/i18n/`: UI messages keyed by the English catalog and locale mapping for Obsidian and MathLive. Keep saved values and command IDs language-independent.
- `src/settings-model.ts`: settings schema, defaults, JSON5 parsing, validation, and parsed runtime cache types.
- `src/settings-preview.ts`: disposable math field and linked LaTeX input in the settings window. Reuse the editor configuration without connecting the preview to a note.
- `src/setting.ts`: Obsidian settings UI, field-level validation display, and debounced save triggers.
- `src/block-format.ts`: preserve whitespace around block content without rewriting the inner expression.
- `src/mathjax-sync.ts`: opt-in, one-way macro registration, conflict checks, cleanup and preview refresh.
- `src/utils.ts`: JSON5 macro conversion to LaTeX `\newcommand` declarations.
- `styles.css`: plugin UI rules, MathJax visibility rules, scoped MathLive part visibility, and bundled KaTeX font data for offline loading.
- `manifest.json` and `versions.json`: Obsidian plugin metadata and compatibility data.
- `esbuild.config.mjs`: TypeScript bundling into `main.js`; Obsidian, Electron, CodeMirror, and Node built-ins remain external.

## How edits reach the note

- **Typing in Markdown.** The editor extension checks the new syntax tree. It can reuse an unchanged prefix of fields before the first edit. A closing `$$` at the end of a line needs special care because adding text after it can change the field’s placement.
- **Typing in MathLive.** The input handler checks the current widget’s source range, delimiters, and previous LaTeX against the document. It replaces only the text between the delimiters. The annotated transaction maps the existing decorations and updates affected source ranges so the focused field can stay mounted.
- **Reusing a field.** CodeMirror can keep a DOM element when it replaces the widget that owns it. Event handlers look up the current owner through `fieldOwners`. Capturing the original widget can send an edit to the wrong equation.
- **Changing settings.** Saving settings refreshes the registered editor views. Disabled fields are omitted. Hiding a MathJax preview is a separate CSS change. A new `parsedSettings` object tells reused fields to reapply their settings.

## Settings

New installs use on-demand editing for both equation types. The plugin places inline widgets on the left, keeps original MathJax visible, updates source immediately, opens the MathLive keyboard after touch focus only, and enables arrow-key navigation. Mouse and keyboard focus never open a virtual keyboard automatically. Menu and manual MathLive keyboard icons are configurable separately for block and inline fields. Right-side inline placement enables the experimental private CodeMirror focus-preservation path.

Macro, shortcut, and keybinding settings are parsed with JSON5. The settings tab shows validation errors beside the affected field. Macro sync is off by default. Users can also copy generated `\newcommand` declarations when MathJax also needs them.

## Git workflow

Commit directly to `master` by default. Keep local and remote `dev` for history.
Do not delete, update, merge into, or branch from `dev`. For an isolated
experiment or parallel work, use a short-lived branch based on `master`.
Do not require a pull request for normal maintainer work.

- Use focused Conventional Commits in English. Include the issue number when relevant.
- Record user-visible changes under `## Unreleased` in `CHANGELOG.md`.
- Run `pnpm check` before committing. Use the [test guide](tests/README.md)
  for editor regressions and performance work.
- Follow [CONTRIBUTING.md](CONTRIBUTING.md) for releases. Prepare a release
  only when requested. Get explicit authorization before merging, pushing,
  publishing, or changing an existing tag or release.

## Local development vault

Keep the Git checkout outside the vault. Set `OBSIDIAN_PLUGIN_DIR` in the
ignored `.env.local` to the absolute path of the existing runtime directory
under the vault's `.obsidian/plugins`. Its name and manifest ID must match this
plugin. Use Node 22 and the pinned pnpm. `pnpm build` only builds locally.
`pnpm run deploy` builds and copies the manifest, stylesheet and bundle,
in that order. The development watcher syncs successful builds automatically
when configured. Restart the watcher after configuring the target.
Keep `data.json` in the vault and preserve the `.hotreload` marker.
Never copy dependencies, Git metadata or the entire checkout into the vault.

## Development

- Install dependencies with `pnpm install --frozen-lockfile`.
- Start the development watcher with `pnpm dev`.
- Run `pnpm check` for version checks, lint, tests, type checking and a production build.
- Run `pnpm build` to bundle `src/main.ts` into `main.js` before local CDP tests.
- Use `pnpm release patch`, `minor` or `major` on a clean `master` for a local
  release commit and an unprefixed tag. The script never pushes.

## Implementation Notes

- Preserve Markdown as the source of truth; widgets must remain editor decorations.
- Keep position metadata (`data-from` and `data-to`) correct after every source edit.
- Avoid replacing a focused MathLive value from CodeMirror updates, because that interrupts active input.
- Map every MathLive source transaction through the existing decoration set so a focused `math-field` is not disconnected while MathLive menu callbacks are active.
- Arrow navigation depends on exact delimiter-relative positions and special handling for folded or wrapped block equations.
- Settings objects are shared with editor extensions and checked at runtime, allowing most toggles to take effect without re-registering the extension.
- Body classes used to hide MathJax must be removed during plugin unload.

## Non-Public APIs

Only classify a member as non-public here when it is absent from the corresponding public API declarations. HTML structure, CSS selectors, DOM queries/mutations, and shadow-DOM access may be fragile, but are not non-public methods under this definition.

- For right-side inline widgets and block widgets in quoted lines (including callouts), `src/mathlive-input-sync.ts` mutates private CodeMirror property `EditorView.inputState.composing` for the MathLive focus lifetime and around source transactions. This helps keep the field mounted when Obsidian renders a callout. Clearing a callout equation before retyping can still cause focus loss. See the [known regression](tests/issue-9.md). Public CodeMirror only exposes read-only `EditorView.composing`. Keep feature detection, preserve both prior numeric values, restore on blur and in transaction `finally`, and never leave CodeMirror in composing state.
- `src/setting.ts` uses Obsidian settings internals `app.setting`, `openTabById()`, `activeTab`, `activeTab.headerComponent.components`, and `activeTab.updateHotkeyVisibility()`. None are in the official Obsidian API. Keep failures isolated to the Set hotkey convenience action.

- The opt-in MathJax adapter uses the TeX input jax’s `parseOptions.handlers`, the `new-Command` map, internal `Token.Macro` and `base.BaseMethods.default.Macro`, and parser methods `GetBrackets` and `GetArgument`. Keep registration reversible and never replace an existing command. Test cleanup and conflicts after upgrades.

No non-public MathLive method is currently used. `window.mathVirtualKeyboard`, Mathfield APIs, Obsidian `renderMath()`/`finishRenderMath()`, and Obsidian's declared global DOM/string helpers are public for this classification. The commented `app.emulateMobile()` example is not runtime usage.

When adding or removing a non-public member, update this section, `README.md`, and `design.md` together. After Obsidian or CodeMirror upgrades, runtime-test the affected behavior, including MathLive menu selection and dismissal; lint and TypeScript success are insufficient. Prefer a public-API overlay/portal if `inputState.composing` stops working.
