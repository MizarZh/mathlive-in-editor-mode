import { App, PluginSettingTab, Setting, Notice } from "obsidian";
import type MathLiveInEditorMode from "./main";
import { createSettingsPreview } from "./settings-preview";
import { macros2newcommands } from "./utils";
import type { TouchKeyboardProvider } from "./settings-model";

export const TOGGLE_FIELDS_NAME = "Toggle MathLive fields";

const macrosHelp = "Define LaTeX commands for MathLive in JSON5. Use the copy button to export them for MathJax.";
const shortcutsHelp = "Map typed text to LaTeX in JSON5. These shortcuts work in both inline and block fields.";
const keybindingsHelp = "Enter a JSON5 array of key combinations and the MathLive commands they run.";

export class MathLiveEditorModeSettingsTab extends PluginSettingTab {
	plugin: MathLiveInEditorMode;

	constructor(app: App, plugin: MathLiveInEditorMode) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		this.containerEl.empty();

		new Setting(this.containerEl)
			.setName("Show MathLive fields")
			.setDesc("Show editable math fields in the Markdown editor. Turn this off to hide all MathLive fields.")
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
			new Setting(this.containerEl).setName("Block equations").setHeading();

			new Setting(this.containerEl)
				.setName("Show MathLive for block equations")
				.setDesc("Show an editable field below each block equation ($$…$$).")
				.addToggle((cb) => {
					cb.setValue(this.plugin.settings.blockDisplay);
					cb.onChange(async (ev) => {
						this.plugin.settings.blockDisplay = ev;
						await this.plugin.saveSettings();
						new Notice(ev ? "Block fields enabled." : "Block fields disabled.");
					});
				});

			new Setting(this.containerEl)
				.setName("Hide the MathJax preview for block equations")
				.setDesc("Hide Obsidian’s preview of block equations in Live Preview. The LaTeX stays in your note.")
				.addToggle((cb) => {
					cb.setValue(this.plugin.settings.hideMathJaxBlock);
					cb.onChange(async (ev) => {
						this.plugin.settings.hideMathJaxBlock = ev;
						await this.plugin.saveSettings();
						new Notice(
							ev
								? "Block MathJax previews hidden."
								: "Block MathJax previews enabled."
						);
					});
				});

			new Setting(this.containerEl)
				.setName("Show the menu button for block equations")
				.addToggle((cb) => {
					cb.setValue(this.plugin.settings.blockMenuIcon);
					cb.onChange(async (ev) => {
						this.plugin.settings.blockMenuIcon = ev;
						await this.plugin.saveSettings();
						new Notice(ev ? "Block menu button shown." : "Block menu button hidden.");
					});
				});

			new Setting(this.containerEl)
				.setName("Show the keyboard button for block equations")
				.setDesc("Show a button that opens the MathLive keyboard.")
				.addToggle((cb) => {
					cb.setValue(this.plugin.settings.blockKeyboardIcon);
					cb.onChange(async (ev) => {
						this.plugin.settings.blockKeyboardIcon = ev;
						await this.plugin.saveSettings();
						new Notice(ev ? "Block keyboard button shown." : "Block keyboard button hidden.");
					});
				});

			new Setting(this.containerEl).setName("Inline equations").setHeading();

			new Setting(this.containerEl)
				.setName("Show MathLive for inline equations")
				.setDesc("Show an editable field next to each inline equation ($…$).")
				.addToggle((cb) => {
					cb.setValue(this.plugin.settings.inlineDisplay);
					cb.onChange(async (ev) => {
						this.plugin.settings.inlineDisplay = ev;
						await this.plugin.saveSettings();
						new Notice(ev ? "Inline fields enabled." : "Inline fields disabled.");
					});
				});

			new Setting(this.containerEl)
				.setName("Inline field position")
				.setDesc("Place the field to the left or right of the equation. Right-side placement is experimental.")
				.addDropdown((dropdown) => {
					dropdown
						.addOption("left", "Left")
						.addOption("right", "Right")
						.setValue(this.plugin.settings.inlineWidgetPosition)
						.onChange(async (value) => {
							if (value !== "left" && value !== "right") return;
							this.plugin.settings.inlineWidgetPosition = value;
							await this.plugin.saveSettings();
						});
				});

			new Setting(this.containerEl)
				.setName("Hide the MathJax preview for inline equations")
				.setDesc("Hide Obsidian’s preview of inline equations in Live Preview. The LaTeX stays in your note.")
				.addToggle((cb) => {
					cb.setValue(this.plugin.settings.hideMathJaxInline);
					cb.onChange(async (ev) => {
						this.plugin.settings.hideMathJaxInline = ev;
						await this.plugin.saveSettings();
						new Notice(
							ev
								? "Inline MathJax previews hidden."
								: "Inline MathJax previews enabled."
						);
					});
				});

			new Setting(this.containerEl)
				.setName("Show the menu button for inline equations")
				.addToggle((cb) => {
					cb.setValue(this.plugin.settings.inlineMenuIcon);
					cb.onChange(async (ev) => {
						this.plugin.settings.inlineMenuIcon = ev;
						await this.plugin.saveSettings();
						new Notice(ev ? "Inline menu button shown." : "Inline menu button hidden.");
					});
				});

			new Setting(this.containerEl)
				.setName("Show the keyboard button for inline equations")
				.setDesc("Show a button that opens the MathLive keyboard.")
				.addToggle((cb) => {
					cb.setValue(this.plugin.settings.inlineKeyboardIcon);
					cb.onChange(async (ev) => {
						this.plugin.settings.inlineKeyboardIcon = ev;
						await this.plugin.saveSettings();
						new Notice(ev ? "Inline keyboard button shown." : "Inline keyboard button hidden.");
					});
				});

			const customization = this.containerEl.createDiv({ cls: "mathlive-customization" });
			const refreshPreview = createSettingsPreview(customization, this.plugin);

			const macrosSetting = new Setting(customization)
				.setClass("obsidian-mathlive-codemirror-setting")
				.setName("MathLive macros")
				.setDesc(macrosHelp)
				.addButton((cb) => {
					cb.setIcon("copy");
					cb.setTooltip("Copy as LaTeX \\newcommand definitions");
					cb.onClick(async (ev) => {
						const newcommand = macros2newcommands(
							this.plugin.settings.macros
						);
						if (!newcommand) {
							new Notice("No macros to copy. Check your MathLive macro definitions.");
							return;
						}
						try {
							await navigator.clipboard.writeText(newcommand);
							new Notice("LaTeX definitions copied to the clipboard.");
						} catch {
							new Notice("Could not copy the definitions. Check clipboard access.");
						}
					});
				})
				.addTextArea((cb) => {
					cb.setPlaceholder(
						"{ RR: '\\\\mathbb{R}' }"
					);
					cb.setValue(this.plugin.settings.macros);
					cb.onChange((ev) => {
						this.plugin.settings.macros = ev;
						this.plugin.scheduleSettingsSave();
						refreshPreview();
						setValidationState(
							macrosSetting,
							this.plugin.global.parsedSettings.errors.macros,
							macrosHelp
						);
					});
				});
			setValidationState(
				macrosSetting,
				this.plugin.global.parsedSettings.errors.macros,
				macrosHelp
			);

			const shortcutsSetting = new Setting(customization)
				.setClass("obsidian-mathlive-codemirror-setting")
				.setName("MathLive inline shortcuts")
				.setDesc(shortcutsHelp)
				.addTextArea((cb) => {
					cb.setPlaceholder(
						"{ ifty: '\\\\infty' }"
					);
					cb.setValue(this.plugin.settings.inlineShortcuts);
					cb.onChange((ev) => {
						this.plugin.settings.inlineShortcuts = ev;
						this.plugin.scheduleSettingsSave();
						refreshPreview();
						setValidationState(
							shortcutsSetting,
							this.plugin.global.parsedSettings.errors.inlineShortcuts,
							shortcutsHelp
						);
					});
				});
			setValidationState(
				shortcutsSetting,
				this.plugin.global.parsedSettings.errors.inlineShortcuts,
				shortcutsHelp
			);

			const keybindingsSetting = new Setting(customization)
				.setClass("obsidian-mathlive-codemirror-setting")
				.setName("MathLive keybindings")
				.setDesc(keybindingsHelp)
				.addTextArea((cb) => {
					cb.setPlaceholder(
						"[{ key: 'ctrl+alt+a', command: 'selectAll' }]"
					);
					cb.setValue(this.plugin.settings.keybindings);
					cb.onChange((ev) => {
						this.plugin.settings.keybindings = ev;
						this.plugin.scheduleSettingsSave();
						refreshPreview();
						setValidationState(
							keybindingsSetting,
							this.plugin.global.parsedSettings.errors.keybindings,
							keybindingsHelp
						);
					});
				});
			setValidationState(
				keybindingsSetting,
				this.plugin.global.parsedSettings.errors.keybindings,
				keybindingsHelp
			);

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

function setValidationState(
	setting: Setting,
	error: string | undefined,
	defaultDescription: string
): void {
	setting.setDesc(error ?? defaultDescription);
	setting.settingEl.classList.toggle("is-invalid", error !== undefined);
}
