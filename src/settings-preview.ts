import type { MathfieldElement } from "mathlive";
import type MathLiveInEditorMode from "./main";
import { applyMathLiveSettings } from "./mathlive-settings-applier";

// Obsidian can render settings in a separate window. Construct the registered
// element in the main document and copy its sheets into the target document.
function mountField(parent: HTMLElement): MathfieldElement {
	const field = document.createElement("math-field") as MathfieldElement;
	const sheets = Array.from(field.shadowRoot?.adoptedStyleSheets ?? []);
	field.setAttribute("aria-label", "Try MathLive");
	field.setAttribute("placeholder", "\\text{Type an equation here}");
	field.mathVirtualKeyboardPolicy = "manual";
	parent.appendChild(field);
	const target = parent.ownerDocument.defaultView;
	if (target && target !== window && field.shadowRoot && sheets.length) {
		field.shadowRoot.adoptedStyleSheets = sheets.map(sheet => {
			const copy = new target.CSSStyleSheet();
			copy.replaceSync(Array.from(sheet.cssRules, rule => rule.cssText).join("\n"));
			return copy;
		});
	}
	return field;
}

export function createSettingsPreview(parent: HTMLElement, plugin: MathLiveInEditorMode) {
	const panel = parent.createDiv({ cls: "mathlive-preview" });
	// Obsidian offsets sticky children by the settings pane's top padding.
	const pane = parent.parentElement;
	const padding = pane && pane.ownerDocument.defaultView?.getComputedStyle(pane).paddingTop;
	if (padding) panel.style.setProperty("--mathlive-pane-padding", padding);
	const header = panel.createDiv({ cls: "mathlive-preview-header" });
	header.createEl("strong", { text: "Try your settings" });
	const clear = header.createEl("button", { text: "Clear", attr: { type: "button" } });
	panel.createDiv({
		cls: "setting-item-description",
		text: "Try a shortcut or enter LaTeX below. The test equation is never saved.",
	});
	const status = panel.createDiv({ cls: "mathlive-preview-status", attr: { role: "status" } });
	const field = mountField(panel);
	const label = panel.createEl("label", { cls: "mathlive-preview-source" });
	label.createSpan({ text: "LaTeX" });
	const source = label.createEl("input", {
		type: "text",
		placeholder: "Type LaTeX without dollar signs",
		attr: { spellcheck: "false", autocomplete: "off" },
	});

	field.addEventListener("input", () => { source.value = field.value; });
	source.addEventListener("input", () => field.setValue(source.value));
	clear.addEventListener("click", () => {
		source.value = "";
		field.setValue("");
		field.focus();
	});

	const refresh = () => {
		if (!field.isConnected) return;
		const errors = plugin.global.parsedSettings.errors;
		const invalid = Object.keys(errors).length > 0;
		status.hidden = !invalid;
		status.setText(invalid ? "Invalid settings are ignored until corrected." : "");
		const lastMacros = field.dataset.macros;
		applyMathLiveSettings(field, plugin.settings, plugin.global);
		// MathLive ignores setValue with identical LaTeX, even after redefining a macro.
		if (!errors.macros && lastMacros !== field.dataset.macros && source.value) {
			field.setValue("");
			field.setValue(source.value);
		}
	};
	refresh();
	return refresh;
}
