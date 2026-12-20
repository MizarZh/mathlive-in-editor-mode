import { Notice, Plugin } from "obsidian";
import { getDisplayMode, loadDisplaySettings } from "./display-mode";
import { MathJaxSync } from "./mathjax-sync";
import { mathliveListFieldWrapper } from "./mathlive-plugin";
import { refreshMathLiveEditors } from "./editor-refresh";
import { MathfieldElement } from "mathlive";
import { disposeKeyboardCollapseManager } from "./keyboard-collapse-manager";
import {
	MathLiveEditorModePluginSettings,
	Global,
	parseMathLiveSettings,
} from "./settings-model";
import { MathLiveEditorModeSettingsTab, TOGGLE_FIELDS_NAME } from "./setting";

export default class MathLiveInEditorMode extends Plugin {
	settings: MathLiveEditorModePluginSettings;
	global: Global;
	private readonly mathJaxSync = new MathJaxSync();
	private settingsSaveTimeout: number | null = null;

	async onload() {
		// mobile mode testing
		// @ts-ignore
		// this.app.emulateMobile(true);
		// this.app.emulateMobile(false);

		await this.loadSettings();

		if (customElements.get("math-field") === undefined)
			customElements.define("math-field", MathfieldElement);

		this.addSettingTab(new MathLiveEditorModeSettingsTab(this.app, this));

		this.global = {
			baseMacros: {},
			baseShortcuts: {},
			baseKeybindings: [],
			parsedSettings: parseMathLiveSettings(this.settings),
			// forceUpdate: false,
		};

		void this.mathJaxSync.update(this.settings.syncMathJaxMacros, this.global.parsedSettings.macros);
		this.registerEditorExtension(
			mathliveListFieldWrapper(this.settings, this.global)
		);

		this.addCommand({
			id: "toggle-on-demand",
			name: "Toggle on-demand editing",
			callback: async () => {
				const s = this.settings;
				if (!s.blockDisplay && !s.inlineDisplay) {
					new Notice("Choose a MathLive display mode in settings first.");
					return;
				}
				s.display = true;
				// Flip each enabled type independently so a second toggle restores
				// mixed configurations and any previous MathLive-only preference.
				if (s.blockDisplay) s.blockOnDemand = !s.blockOnDemand;
				if (s.inlineDisplay) s.inlineOnDemand = !s.inlineOnDemand;
				await this.saveSettings();
				new Notice("Toggled on-demand editing for enabled equations.");
			},
		});

		this.addCommand({
			id: "toggle-mathfield",
			name: TOGGLE_FIELDS_NAME,
			editorCallback: async () => {
				this.settings.display = !this.settings.display;
				await this.saveSettings();
			},
		});

		this.updateMathJaxVisibility();
	}

	onunload() {
		if (this.settingsSaveTimeout !== null) {
			window.clearTimeout(this.settingsSaveTimeout);
			this.settingsSaveTimeout = null;
			void this.saveData(this.settings);
		}
		this.mathJaxSync.dispose();
		disposeKeyboardCollapseManager();
		document.body.removeClass("mathlive-demand-block", "mathlive-demand-inline");
		document.body.removeClass("mathlive-hide-mathjax-block");
		document.body.removeClass("mathlive-hide-mathjax-inline");
	}

	async loadSettings() {
		const loadedSettings = await this.loadData() as Record<string, unknown> | null;
		if (loadedSettings) delete loadedSettings.mathVirtualKeyboardMode;
		this.settings = loadDisplaySettings(loadedSettings);
	}

	async saveSettings() {
		this.updateParsedSettings();
		await this.saveData(this.settings);
		await this.mathJaxSync.update(this.settings.syncMathJaxMacros, this.global.parsedSettings.macros);
		refreshMathLiveEditors();
		// Update MathJax visibility when settings change
		this.updateMathJaxVisibility();
	}

	scheduleSettingsSave(delay = 600): void {
		this.updateParsedSettings();
		if (this.settingsSaveTimeout !== null) {
			window.clearTimeout(this.settingsSaveTimeout);
		}
		this.settingsSaveTimeout = window.setTimeout(() => {
			this.settingsSaveTimeout = null;
			void this.saveSettings();
		}, delay);
	}

	private updateParsedSettings(): void {
		const previous = this.global.parsedSettings;
		const parsed = parseMathLiveSettings(this.settings);
		if (parsed.macros === null) parsed.macros = previous.macros;
		if (parsed.inlineShortcuts === null) {
			parsed.inlineShortcuts = previous.inlineShortcuts;
		}
		if (parsed.keybindings === null) parsed.keybindings = previous.keybindings;
		this.global.parsedSettings = parsed;
	}

	updateMathJaxVisibility() {
		for (const kind of ["block", "inline"] as const) {
			const mode = getDisplayMode(this.settings, kind);
			document.body.classList.toggle("mathlive-demand-" + kind, mode === "demand");
			document.body.classList.toggle("mathlive-hide-mathjax-" + kind,
				mode === "only" || mode === "hidden");
		}
	}
}
