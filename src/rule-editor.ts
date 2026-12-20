import { finishRenderMath, Notice, renderMath, setIcon } from "obsidian";
import type MathLiveInEditorMode from "./main";
import { readRules, ruleError, serializeRules, shortcutConflicts, shortcutPreview, type Rule, type RuleKind } from "./rule-model";
import { parseMathLiveSettings } from "./settings-model";
import { macros2newcommands } from "./utils";

const groups = {
	macros: {
		title: "Macros", add: "Add macro", columns: ["Command", "Expands to"],
		hint: "Use a single backslash in LaTeX. Previews show #1 and #2 as a and b.",
		example: ["RR", "\\mathbb{R}"],
	},
	inlineShortcuts: {
		title: "Inline shortcuts", add: "Add shortcut", columns: ["Type", "Insert LaTeX"],
		hint: "Click #? to insert a placeholder at the cursor. Press Tab in MathLive to move to the next empty box.",
		example: ["ifty", "\\infty"],
	},
	keybindings: {
		title: "Keybindings", add: "Add keybinding", columns: ["Keys", "Action"],
		hint: "Click the Keys box and press a key combination, then choose an action.",
		example: ["ctrl+alt+a", "selectAll"],
	},
} as const;

const commands: Record<string, string> = {
	selectAll: "Select all", undo: "Undo", redo: "Redo", moveToNextPlaceholder: "Next placeholder",
	moveToPreviousPlaceholder: "Previous placeholder", moveToMathfieldStart: "Start of equation",
	moveToMathfieldEnd: "End of equation", deleteBackward: "Delete backward",
};

function button(parent: HTMLElement, label: string, icon?: string) {
	const el = parent.createEl("button", { attr: { type: "button", "aria-label": label } });
	if (icon) {
		el.addClass("clickable-icon");
		setIcon(el, icon);
	} else el.setText(label);
	return el;
}

function recordKeys(input: HTMLInputElement, update: () => void) {
	input.addEventListener("keydown", event => {
		if (event.isComposing || event.key === "Tab") return;
		event.preventDefault();
		event.stopPropagation();
		if (event.key === "Escape") return input.blur();
		if (["Alt", "Control", "Meta", "Shift"].includes(event.key)) return;
		const key = event.code.startsWith("Key") ? event.code.slice(3).toLowerCase()
			: event.key.length === 1 && event.key !== " " ? event.key : "[" + event.code + "]";
		input.value = [event.ctrlKey && "ctrl", event.altKey && "alt", event.shiftKey && "shift",
			event.metaKey && "meta", key].filter(Boolean).join("+");
		update();
	});
}

function drawFormula(output: HTMLElement, value: string) {
	output.empty();
	if (!value) return;
	try {
		const sample = value.replace(/#([1-9])/g, (_, n) => String.fromCharCode(96 + Number(n)));
		output.appendChild(renderMath(sample, false));
		void finishRenderMath();
	} catch {
		output.setText("…");
	}
}

export function createRuleEditor(parent: HTMLElement, plugin: MathLiveInEditorMode,
	kind: RuleKind, refresh: () => void) {
	const group = groups[kind];
	const binding = kind === "keybindings";
	const panel = parent.createDiv({ cls: "mathlive-rules" });
	panel.dataset.kind = kind;
	const header = panel.createDiv({ cls: "mathlive-rules-header" });
	header.createEl("strong", { text: group.title });
	const toggle = button(header, "Raw");
	let rows = readRules(kind, plugin.settings[kind]);
	const help = panel.createDiv({ cls: "setting-item-description" });
	const table = panel.createDiv();
	const source = panel.createEl("textarea", { attr: { spellcheck: "false", "aria-label": group.title + " JSON5" } });
	source.value = plugin.settings[kind];
	source.placeholder = serializeRules(kind, [{ key: group.example[0], value: group.example[1] }]);
	const error = panel.createDiv({ cls: "mathlive-rule-error", attr: { role: "status" } });
	const warning = panel.createDiv({ cls: "mathlive-prefix-warning", attr: { role: "status" } });
	warning.hidden = true;
	const footer = panel.createDiv({ cls: "mathlive-rules-footer" });
	const add = button(footer, "+ " + group.add);
	if (kind === "macros") {
		const copy = button(footer, "Copy for MathJax");
		copy.onclick = async () => {
			if (!error.hidden) return void new Notice("Fix the highlighted rule before copying.");
			const latex = macros2newcommands(plugin.settings.macros || "{}");
			if (!latex) return void new Notice("No macros to copy.");
			try {
				await navigator.clipboard.writeText(latex);
				new Notice("LaTeX definitions copied.");
			} catch {
				new Notice("Could not copy the definitions. Check clipboard access.");
			}
		};
	}

	function checkPrefixes() {
		if (kind !== "inlineShortcuts") return;
		const keys = source.hidden && rows ? rows.map(row => row.key)
			: Object.keys(plugin.global.parsedSettings.inlineShortcuts ?? {});
		const conflicts = shortcutConflicts(keys, Object.keys(plugin.global.baseShortcuts));
		const involved = new Set(conflicts.flatMap(({ prefix, longer }) => [prefix, longer]));
		for (const input of Array.from(table.querySelectorAll<HTMLInputElement>(".mathlive-rule > input:first-child"))) {
			input.classList.toggle("has-prefix-conflict", involved.has(input.value));
		}
		warning.empty();
		warning.hidden = !conflicts.length;
		if (!conflicts.length) return;
		const custom = new Set(keys);
		const label = (name: string) => custom.has(name) ? name : name + " (built-in)";
		warning.createEl("strong", { text: "Shortcut overlap" });
		const more = warning.ownerDocument.createElement("details");
		more.hidden = conflicts.length <= 3;
		if (!more.hidden) more.createEl("summary", { text: "Show " + (conflicts.length - 3) + " more" });
		for (const [index, { prefix, longer }] of conflicts.entries()) {
			const line = (index < 3 ? warning : more).createDiv();
			line.createEl("code", { text: label(prefix) });
			line.appendText(" may expand before you finish typing ");
			line.createEl("code", { text: label(longer) });
			line.appendText(".");
		}
		warning.appendChild(more);
	}

	function showError(message = "") {
		error.setText(message);
		error.hidden = !message;
		panel.classList.toggle("is-invalid", !!message);
		checkPrefixes();
	}
	function apply() {
		const invalid = parseMathLiveSettings({ ...plugin.settings, [kind]: source.value }).errors[kind];
		if (invalid) return showError(invalid + " Changes have not been saved.");
		plugin.settings[kind] = source.value;
		plugin.scheduleSettingsSave();
		refresh();
		showError(plugin.global.parsedSettings.errors[kind]);
	}
	function saveRows() {
		if (!rows) return;
		const message = ruleError(kind, rows);
		if (message) {
			showError(message);
			return;
		}
		source.value = serializeRules(kind, rows);
		apply();
	}
	function makeRow(rule: Rule) {
		const line = table.createDiv({ cls: "mathlive-rule" });
		const makeInput = (i: 0 | 1) => {
			const input = line.createEl("input", { type: "text", placeholder: group.example[i],
				attr: { "aria-label": group.columns[i], spellcheck: "false", autocomplete: "off" } });
			input.value = i ? rule.value : rule.key;
			return input;
		};
		const key = makeInput(0);
		const value = makeInput(1);
		const update = () => {
			rule.key = key.value;
			rule.value = value.value;
			saveRows();
		};
		key.oninput = update;
		value.oninput = update;
		if (binding) {
			key.placeholder = "Press keys…";
			recordKeys(key, update);
			const action = line.createDiv({ cls: "mathlive-rule-action" });
			const select = action.createEl("select", { cls: "dropdown", attr: { "aria-label": "Choose action" } });
			for (const [id, name] of Object.entries(commands)) select.createEl("option", { text: name, value: id });
			select.createEl("option", { text: "Custom command…", value: "" });
			select.value = Object.prototype.hasOwnProperty.call(commands, value.value) ? value.value : "";
			action.appendChild(value);
			value.hidden = !!select.value;
			select.onchange = () => {
				value.hidden = !!select.value;
				value.value = select.value;
				if (!select.value) value.focus();
				update();
			};
		} else {
			if (kind === "macros") {
				const command = line.createDiv({ cls: "mathlive-rule-command" });
				line.prepend(command);
				command.createSpan({ text: "\\" });
				command.appendChild(key);
			}
			if (kind === "inlineShortcuts") {
				const editor = line.createDiv({ cls: "mathlive-shortcut-editor" });
				editor.appendChild(value);
				const insert = button(editor, "#?");
				insert.setAttribute("aria-label", "Insert placeholder");
				insert.onmousedown = event => event.preventDefault();
				insert.onclick = () => {
					value.focus();
					value.setRangeText("#?", value.selectionStart ?? value.value.length,
						value.selectionEnd ?? value.value.length, "end");
					value.dispatchEvent(new Event("input", { bubbles: true }));
				};
			}
			const output = line.createDiv({ cls: "mathlive-rule-result" });
			const draw = () => drawFormula(output,
				kind === "inlineShortcuts" ? shortcutPreview(value.value) : value.value);
			draw();
			value.oninput = () => { update(); draw(); };
		}
		const remove = button(line, "Remove row", "trash-2");
		remove.onclick = () => {
			if (!rows) return;
			rows.splice(rows.indexOf(rule), 1);
			line.remove();
			saveRows();
		};
		return key;
	}

	function render(raw: boolean) {
		table.empty();
		source.hidden = !raw;
		table.hidden = raw;
		add.hidden = raw;
		footer.hidden = raw && kind !== "macros";
		toggle.setText(raw ? "Rows" : "Raw");
		toggle.setAttribute("aria-label", raw ? "Switch to rows" : "Edit raw JSON5");
		help.setText(raw ? "Use JSON5 with escaped backslashes. Advanced rules and comments stay in this editor." : group.hint);
		if (!raw && rows) {
			const labels = table.createDiv({ cls: "mathlive-rule mathlive-rule-labels" });
			for (const name of group.columns) labels.createSpan({ text: name });
			if (!binding) labels.createSpan({ text: "Preview" });
			for (const rule of rows) makeRow(rule);
		}
		showError(plugin.global.parsedSettings.errors[kind]);
	}
	add.onclick = () => {
		if (!rows) return;
		const rule = { key: "", value: binding ? "selectAll" : "" };
		rows.push(rule);
		makeRow(rule).focus();
	};
	source.oninput = () => {
		apply();
		rows = readRules(kind, source.value);
	};
	toggle.onclick = () => {
		if (source.hidden && rows && ruleError(kind, rows)) return showError(ruleError(kind, rows));
		if (!source.hidden && !rows) {
			if (error.hidden) new Notice("Keep this configuration in JSON5 to preserve comments or advanced options.");
			return;
		}
		render(source.hidden);
	};
	render(!rows);
}
