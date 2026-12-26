import { t } from "./i18n";
import { finishRenderMath, Notice, renderMath, setIcon } from "obsidian";
import type MathLiveInEditorMode from "./main";
import { readRules, ruleError, serializeRules, shortcutConflicts, shortcutPreview, type Rule, type RuleKind } from "./rule-model";
import { parseMathLiveSettings } from "./settings-model";
import { macros2newcommands } from "./utils";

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
	const groups = {
		macros: {
			title: t.macros, add: t.addMacro, columns: [t.command, t.expands],
			hint: t.macroHint,
			example: ["RR", "\\mathbb{R}"],
		},
		inlineShortcuts: {
			title: t.shortcuts, add: t.addShortcut, columns: [t.type, t.insertLatex],
			hint: t.shortcutHint,
			example: ["ifty", "\\infty"],
		},
		keybindings: {
			title: t.bindings, add: t.addBinding, columns: [t.keys, t.action],
			hint: t.bindingHint,
			example: ["ctrl+alt+a", "selectAll"],
		},
	} as const;

	const commands: Record<string, string> = {
		selectAll: t.selectAll, undo: t.undo, redo: t.redo, moveToNextPlaceholder: t.nextSlot,
		moveToPreviousPlaceholder: t.previousSlot, moveToMathfieldStart: t.equationStart,
		moveToMathfieldEnd: t.equationEnd, deleteBackward: t.backspace,
	};

	const group = groups[kind];
	const binding = kind === "keybindings";
	const panel = parent.createDiv({ cls: "mathlive-rules" });
	panel.dataset.kind = kind;
	const header = panel.createDiv({ cls: "mathlive-rules-header" });
	header.createEl("strong", { text: group.title });
	const toggle = button(header, t.raw);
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
		const copy = button(footer, t.copy);
		copy.onclick = async () => {
			if (!error.hidden) return void new Notice(t.fixBeforeCopy);
			const latex = macros2newcommands(plugin.settings.macros || "{}");
			if (!latex) return void new Notice(t.nothingToCopy);
			try {
				await navigator.clipboard.writeText(latex);
				new Notice(t.copied);
			} catch {
				new Notice(t.copyFailed);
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
		const label = (name: string) => custom.has(name) ? name : name + " " + t.builtIn;
		warning.createEl("strong", { text: t.overlap });
		const more = warning.ownerDocument.createElement("details");
		more.hidden = conflicts.length <= 3;
		if (!more.hidden) more.createEl("summary", { text: t.more.replace("{count}", String(conflicts.length - 3)) });
		for (const [index, { prefix, longer }] of conflicts.entries()) {
			const line = (index < 3 ? warning : more).createDiv();
			for (const part of t.conflict.split(/(\{short\}|\{long\})/)) {
				if (part === "{short}" || part === "{long}") {
					line.createEl("code", { text: label(part === "{short}" ? prefix : longer), attr: { dir: "ltr" } });
				} else line.appendText(part);
			}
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
		if (invalid) return showError(invalid + " " + t.unsaved);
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
			key.placeholder = t.pressKeys;
			recordKeys(key, update);
			const action = line.createDiv({ cls: "mathlive-rule-action" });
			const select = action.createEl("select", { cls: "dropdown", attr: { "aria-label": t.chooseAction } });
			for (const [id, name] of Object.entries(commands)) select.createEl("option", { text: name, value: id });
			select.createEl("option", { text: t.customCommand, value: "" });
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
				insert.setAttribute("aria-label", t.insertSlot);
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
		const remove = button(line, t.remove, "trash-2");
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
		toggle.setText(raw ? t.rows : t.raw);
		toggle.setAttribute("aria-label", raw ? t.switchRows : t.editRaw);
		help.setText(raw ? t.rawHint : group.hint);
		if (!raw && rows) {
			const labels = table.createDiv({ cls: "mathlive-rule mathlive-rule-labels" });
			for (const name of group.columns) labels.createSpan({ text: name });
			if (!binding) labels.createSpan({ text: t.preview });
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
			if (error.hidden) new Notice(t.keepRaw);
			return;
		}
		render(source.hidden);
	};
	render(!rows);
}
