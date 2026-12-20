import { DEFAULT_SETTINGS, type MathLiveEditorModePluginSettings as Settings } from "./settings-model";

export type EquationKind = "block" | "inline";
export type DisplayMode = "native" | "demand" | "always" | "only" | "hidden";

const keys = {
	block: { enabled: "blockDisplay", hide: "hideMathJaxBlock", demand: "blockOnDemand" },
	inline: { enabled: "inlineDisplay", hide: "hideMathJaxInline", demand: "inlineOnDemand" },
} as const;

// Keep the old display/preview flags readable by earlier plugin versions.
export function getDisplayMode(settings: Settings, kind: EquationKind): DisplayMode {
	if (!settings.display) return "native";
	const { enabled, hide, demand } = keys[kind];
	if (!settings[enabled]) return settings[hide] ? "hidden" : "native";
	if (settings[demand]) return "demand";
	return settings[hide] ? "only" : "always";
}

export function setDisplayMode(settings: Settings, kind: EquationKind, mode: DisplayMode) {
	const { enabled, hide, demand } = keys[kind];
	settings[enabled] = mode !== "native" && mode !== "hidden";
	settings[hide] = mode === "only" || mode === "hidden";
	settings[demand] = mode === "demand";
}

export function loadDisplaySettings(saved: Record<string, unknown> | null): Settings {
	const settings = Object.assign({}, DEFAULT_SETTINGS, saved);
	for (const kind of ["block", "inline"] as const) {
		const { enabled, demand } = keys[kind];
		if (saved == null) {
			setDisplayMode(settings, kind, "demand");
		} else if (saved[demand] === undefined && saved.onDemand === true && settings[enabled]) {
			// The first prototype had a single switch for all enabled fields.
			settings[demand] = true;
		}
	}
	delete settings.onDemand;
	return settings;
}
