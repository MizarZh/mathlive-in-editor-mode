import { locale, t } from "./i18n";
import { App, PluginSettingTab, Setting, Notice } from "obsidian";
import { getDisplayMode, setDisplayMode, type DisplayMode, type EquationKind } from "./display-mode";
import type MathLiveInEditorMode from "./main";
import { createSettingsPreview } from "./settings-preview";
import { createRuleEditor } from "./rule-editor";
import type { TouchKeyboardProvider } from "./settings-model";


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
			native: t.nativeHelp,
			demand: t.demandHelp,
			always: t.alwaysHelp,
			only: t.onlyHelp,
			hidden: t.hiddenHelp,
		};
		new Setting(this.containerEl).setName(kind === "block" ? t.block : t.inline).setHeading();
		new Setting(this.containerEl)
			.setName(t.mode)
			.setDesc(descriptions[mode])
			.addDropdown(dropdown => {
				dropdown.addOptions({
					native: t.native,
					demand: t.demand,
					always: t.always,
					only: t.only,
				});
				if (mode === "hidden") dropdown.addOption("hidden", t.hidden);
				dropdown.setValue(mode).onChange(async value => {
					setDisplayMode(settings, kind, value as DisplayMode);
					await this.plugin.saveSettings();
					this.display();
				});
			});
		if (mode === "native" || mode === "hidden") return;

		if (kind === "block") {
			new Setting(this.containerEl)
				.setName(t.alignment)
				.setDesc(t.alignmentHelp)
				.addDropdown(dropdown => dropdown.addOptions({ start: t.start, center: t.center })
					.setValue(settings.blockAlignment).onChange(async value => {
						if (value !== "start" && value !== "center") return;
						settings.blockAlignment = value;
						await this.plugin.saveSettings();
					}));

			new Setting(this.containerEl)
				.setName(t.preserve)
				.setDesc(t.preserveHelp)
				.addToggle(toggle => toggle.setValue(settings.preserveBlockFormat)
					.onChange(async enabled => {
						settings.preserveBlockFormat = enabled;
						await this.plugin.saveSettings();
					}));
		}

		if (kind === "inline" && mode !== "only") {
			new Setting(this.containerEl)
				.setName(t.position)
				.setDesc(mode === "demand"
					? t.panelHelp
					: t.rightHelp)
				.addDropdown(dropdown => {
					dropdown.addOptions({ left: t.left, right: t.right });
					if (mode === "demand") dropdown.addOptions({ below: t.below, floating: t.floating });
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
			[kind === "block" ? "blockMenuIcon" : "inlineMenuIcon", t.menuButton],
			[kind === "block" ? "blockKeyboardIcon" : "inlineKeyboardIcon", t.keyboardButton],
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
		this.containerEl.dir = locale === "he" ? "rtl" : "ltr";

		new Setting(this.containerEl)
			.setName(t.enable)
			.setDesc(t.enableHelp)
			.addToggle((cb) => {
				cb.setValue(this.plugin.settings.display);
				cb.onChange(async (ev) => {
					this.plugin.settings.display = ev;
					await this.plugin.saveSettings();
					this.display();
					new Notice(ev ? t.enabled : t.disabled);
				});
			})
			.addButton((cb) => {
				cb.setButtonText(t.hotkey)
					.setTooltip(t.hotkeyHelp)
					.onClick(() => {
						// Obsidian does not expose the Hotkeys search field through its public API.
						// @ts-ignore
						this.app.setting.openTabById("hotkeys");
						// @ts-ignore
						const tab = this.app.setting.activeTab;
						tab.headerComponent.components[1].inputEl.value = t.toggleFields;
						tab.updateHotkeyVisibility();
					});
			});

		if (this.plugin.settings.display) {
			this.equationSettings("block");
			this.equationSettings("inline");

			new Setting(this.containerEl).setName(t.customization).setHeading();
			new Setting(this.containerEl)
				.setName(t.sync)
				.setDesc(t.syncHelp)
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

			new Setting(this.containerEl).setName(t.navigation).setHeading();

			new Setting(this.containerEl)
				.setName(t.touch)
				.setDesc(t.touchHelp)
				.addDropdown((cb) => {
					cb.addOptions({
						"mathlive": "MathLive",
						"system": t.system,
						"disabled": t.manual,
					});
					cb.setValue(this.plugin.settings.touchKeyboardProvider);
					cb.onChange(async (ev) => {
						this.plugin.settings.touchKeyboardProvider = ev as TouchKeyboardProvider;
						await this.plugin.saveSettings();
						this.display();
					});
				});

			new Setting(this.containerEl)
				.setName(t.hideKeyboard)
				.setDesc(t.hideKeyboardHelp)
				.addToggle((cb) => {
					cb.setValue(this.plugin.settings.hideMathVirtualKeyboardOnBlur);
					cb.onChange(async (ev) => {
						this.plugin.settings.hideMathVirtualKeyboardOnBlur = ev;
						await this.plugin.saveSettings();
					});
				});

			new Setting(this.containerEl)
				.setName(t.arrows)
				.setDesc(t.arrowsHelp)
				.addToggle((cb) => {
					cb.setValue(this.plugin.settings.arrowKeyNavigation);
					cb.onChange(async (ev) => {
						this.plugin.settings.arrowKeyNavigation = ev;
						await this.plugin.saveSettings();
					});

				});

			new Setting(this.containerEl).setName(t.advanced).setHeading();

			new Setting(this.containerEl)
				.setName(t.immediate)
				.setDesc(t.immediateHelp)
				.addToggle((cb) => {
					cb.setValue(this.plugin.settings.immediateUpdate);
					cb.onChange(async (ev) => {
						this.plugin.settings.immediateUpdate = ev;
						await this.plugin.saveSettings();
						new Notice(ev ? t.updating : t.deferred);
					});
				});
		}
	}
}
