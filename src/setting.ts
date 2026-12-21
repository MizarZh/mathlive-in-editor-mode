import { App, PluginSettingTab, Setting, Notice } from "obsidian";
import { getDisplayMode, setDisplayMode, type DisplayMode, type EquationKind } from "./display-mode";
import type MathLiveInEditorMode from "./main";
import { createSettingsPreview } from "./settings-preview";
import { createRuleEditor } from "./rule-editor";
import type { TouchKeyboardProvider } from "./settings-model";

export const TOGGLE_FIELDS_NAME = "Toggle MathLive fields";

export class MathLiveEditorModeSettingsTab extends PluginSettingTab {
	plugin: MathLiveInEditorMode;

	constructor(app: App, plugin: MathLiveInEditorMode) {
		super(app, plugin);
		this.plugin = plugin;
	}

	private equationSettings(kind: EquationKind) {
		const settings = this.plugin.settings;
		const mode = getDisplayMode(settings, kind);
		const descriptions: Record<DisplayMode, string> = {
			native: "Use Obsidian’s built-in equation editor and preview.",
			demand: "Click a preview or edit its LaTeX to show a MathLive field.",
			always: "Show the MathLive field alongside Obsidian’s preview.",
			only: "Show the MathLive field and hide the MathJax preview.",
			hidden: "Your previous settings hide both the field and the preview.",
		};
		new Setting(this.containerEl).setName(kind === "block" ? "Block equations" : "Inline equations").setHeading();
		new Setting(this.containerEl)
			.setName("Display mode")
			.setDesc(descriptions[mode])
			.addDropdown(dropdown => {
				dropdown.addOptions({
					native: "Obsidian default",
					demand: "On demand",
					always: "Always visible",
					only: "MathLive only",
				});
				if (mode === "hidden") dropdown.addOption("hidden", "Both hidden (legacy)");
				dropdown.setValue(mode).onChange(async value => {
					setDisplayMode(settings, kind, value as DisplayMode);
					await this.plugin.saveSettings();
					this.display();
				});
			});
		if (mode === "native" || mode === "hidden") return;

		if (kind === "block") {
			new Setting(this.containerEl)
				.setName("Alignment")
				.setDesc("Align the equation inside the MathLive field.")
				.addDropdown(dropdown => dropdown.addOptions({ start: "Start", center: "Center" })
					.setValue(settings.blockAlignment).onChange(async value => {
						if (value !== "start" && value !== "center") return;
						settings.blockAlignment = value;
						await this.plugin.saveSettings();
					}));

			new Setting(this.containerEl)
				.setName("Preserve block equation formatting")
				.setDesc("Keep spaces and line breaks just inside $$, including indentation. MathLive may reformat the formula itself.")
				.addToggle(toggle => toggle.setValue(settings.preserveBlockFormat)
					.onChange(async enabled => {
						settings.preserveBlockFormat = enabled;
						await this.plugin.saveSettings();
					}));
		}

		if (kind === "inline" && mode !== "only") {
			new Setting(this.containerEl)
				.setName("Field position")
				.setDesc(mode === "demand"
					? "Below makes room under the equation. Floating opens over the text without moving it."
					: "Right-side placement is experimental.")
				.addDropdown(dropdown => {
					dropdown.addOptions({ left: "Left", right: "Right" });
					if (mode === "demand") dropdown.addOptions({ below: "Below", floating: "Floating" });
					const panel = mode === "demand" ? settings.inlinePanel : undefined;
					dropdown.setValue(panel ?? settings.inlineWidgetPosition).onChange(async value => {
						if (value === "left" || value === "right") {
							settings.inlineWidgetPosition = value;
							if (mode === "demand") delete settings.inlinePanel;
						} else if (mode === "demand" && (value === "below" || value === "floating")) {
							settings.inlinePanel = value;
						} else return;
						await this.plugin.saveSettings();
					});
				});
		}
		for (const [key, label] of [
			[kind === "block" ? "blockMenuIcon" : "inlineMenuIcon", "Show menu button"],
			[kind === "block" ? "blockKeyboardIcon" : "inlineKeyboardIcon", "Show keyboard button"],
		] as const) {
			new Setting(this.containerEl).setName(label)
				.addToggle(toggle => toggle.setValue(settings[key]).onChange(async enabled => {
					settings[key] = enabled;
					await this.plugin.saveSettings();
				}));
		}
	}

	display(): void {
		this.containerEl.empty();

		new Setting(this.containerEl)
			.setName("Enable MathLive")
			.setDesc("Turn off to use Obsidian’s default display without changing your preferences.")
			.addToggle((cb) => {
				cb.setValue(this.plugin.settings.display);
				cb.onChange(async (ev) => {
					this.plugin.settings.display = ev;
					await this.plugin.saveSettings();
					this.display();
					new Notice(ev ? "MathLive fields enabled." : "MathLive fields disabled.");
				});
			})
			.addButton((cb) => {
				cb.setButtonText("Set hotkey")
					.setTooltip("Assign a hotkey to show or hide MathLive fields")
					.onClick(() => {
						// Obsidian does not expose the Hotkeys search field through its public API.
						// @ts-ignore
						this.app.setting.openTabById("hotkeys");
						// @ts-ignore
						const tab = this.app.setting.activeTab;
						tab.headerComponent.components[1].inputEl.value = TOGGLE_FIELDS_NAME;
						tab.updateHotkeyVisibility();
					});
			});

		if (this.plugin.settings.display) {
			this.equationSettings("block");
			this.equationSettings("inline");

			new Setting(this.containerEl).setName("Customization").setHeading();
			new Setting(this.containerEl)
				.setName("Sync macros with MathJax")
				.setDesc("Use custom MathLive macros and show empty placeholders as squares in Obsidian previews across notes. Existing MathJax commands take priority.")
				.addToggle(toggle => toggle.setValue(this.plugin.settings.syncMathJaxMacros)
					.onChange(async enabled => {
						this.plugin.settings.syncMathJaxMacros = enabled;
						await this.plugin.saveSettings();
					}));

			const customization = this.containerEl.createDiv({ cls: "mathlive-customization" });
			const refreshPreview = createSettingsPreview(customization, this.plugin);

			for (const kind of ["macros", "inlineShortcuts", "keybindings"] as const) {
				createRuleEditor(customization, this.plugin, kind, refreshPreview);
			}

			new Setting(this.containerEl).setName("Keyboard and navigation").setHeading();

			new Setting(this.containerEl)
				.setName("Keyboard for touch input")
				.setDesc("Choose which keyboard opens when you tap a MathLive field. This setting only applies to touch input.")
				.addDropdown((cb) => {
					cb.addOptions({
						"mathlive": "MathLive",
						"system": "System (experimental)",
						"disabled": "Do not open automatically",
					});
					cb.setValue(this.plugin.settings.touchKeyboardProvider);
					cb.onChange(async (ev) => {
						this.plugin.settings.touchKeyboardProvider = ev as TouchKeyboardProvider;
						await this.plugin.saveSettings();
						this.display();
					});
				});

			new Setting(this.containerEl)
				.setName("Hide the MathLive keyboard when leaving a field")
				.setDesc("Close the keyboard when you move outside MathLive fields and keyboard controls.")
				.addToggle((cb) => {
					cb.setValue(this.plugin.settings.hideMathVirtualKeyboardOnBlur);
					cb.onChange(async (ev) => {
						this.plugin.settings.hideMathVirtualKeyboardOnBlur = ev;
						await this.plugin.saveSettings();
					});
				});

			new Setting(this.containerEl)
				.setName("Navigate with arrow keys")
				.setDesc("Move between your note and MathLive fields. Up and Down keep the cursor near the same column in block equations.")
				.addToggle((cb) => {
					cb.setValue(this.plugin.settings.arrowKeyNavigation);
					cb.onChange(async (ev) => {
						this.plugin.settings.arrowKeyNavigation = ev;
						await this.plugin.saveSettings();
					});

				});

			new Setting(this.containerEl).setName("Advanced").setHeading();

			new Setting(this.containerEl)
				.setName("Update LaTeX as you type")
				.setDesc("Write changes to the Markdown source as you type. Turn this off to update the source when you leave the field.")
				.addToggle((cb) => {
					cb.setValue(this.plugin.settings.immediateUpdate);
					cb.onChange(async (ev) => {
						this.plugin.settings.immediateUpdate = ev;
						await this.plugin.saveSettings();
						new Notice(ev ? "LaTeX updates as you type." : "LaTeX updates when you leave the field.");
					});
				});
		}
	}
}
