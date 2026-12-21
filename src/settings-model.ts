import { parse as json5parse } from "json5";
import type {
	InlineShortcutDefinitions,
	Keybinding,
	MacroDictionary,
} from "mathlive";

export type TouchKeyboardProvider = "mathlive" | "system" | "disabled";
export type InlineWidgetPosition = "left" | "right";

export interface ParsedMathLiveSettings {
	macros: MacroDictionary | null;
	inlineShortcuts: InlineShortcutDefinitions | null;
	keybindings: Keybinding[] | null;
	errors: Partial<Record<"macros" | "inlineShortcuts" | "keybindings", string>>;
}

export interface Global {
	baseMacros: MacroDictionary;
	baseShortcuts: InlineShortcutDefinitions;
	baseKeybindings: Keybinding[];
	parsedSettings: ParsedMathLiveSettings;
}

export interface MathLiveEditorModePluginSettings {
	display: boolean;
	blockOnDemand: boolean;
	inlineOnDemand: boolean;
	blockDisplay: boolean;
	blockAlignment: "start" | "center";
	hideMathJaxBlock: boolean;
	blockMenuIcon: boolean;
	blockKeyboardIcon: boolean;
	inlineDisplay: boolean;
	inlineWidgetPosition: InlineWidgetPosition;
	inlinePanel?: "below" | "floating";
	hideMathJaxInline: boolean;
	inlineMenuIcon: boolean;
	inlineKeyboardIcon: boolean;
	macros: string;
	inlineShortcuts: string;
	keybindings: string;
	immediateUpdate: boolean;
	preserveBlockFormat: boolean;
	syncMathJaxMacros: boolean;
	touchKeyboardProvider: TouchKeyboardProvider;
	hideMathVirtualKeyboardOnBlur: boolean;
	arrowKeyNavigation: boolean;
}

export const DEFAULT_SETTINGS: MathLiveEditorModePluginSettings = {
	display: true,
	blockOnDemand: false,
	inlineOnDemand: false,
	blockDisplay: true,
	blockAlignment: "start",
	hideMathJaxBlock: false,
	blockMenuIcon: true,
	blockKeyboardIcon: true,
	inlineDisplay: false,
	inlineWidgetPosition: "left",
	hideMathJaxInline: false,
	inlineMenuIcon: false,
	inlineKeyboardIcon: false,
	macros: "",
	inlineShortcuts: "",
	keybindings: "",
	immediateUpdate: true,
	preserveBlockFormat: true,
	syncMathJaxMacros: false,
	touchKeyboardProvider: "mathlive",
	hideMathVirtualKeyboardOnBlur: false,
	arrowKeyNavigation: true,
};

function isKeybinding(value: unknown): value is Keybinding {
	if (typeof value !== "object" || value === null) return false;
	const candidate = value as Record<string, unknown>;
	const validCommand =
		(typeof candidate.command === "string" && candidate.command.length > 0) ||
		(Array.isArray(candidate.command) &&
			typeof candidate.command[0] === "string" &&
			candidate.command[0].length > 0);
	return typeof candidate.key === "string" &&
		candidate.key.trim().length > 0 && validCommand;
}

function parseDictionary(raw: string) {
	const value: unknown = json5parse(raw.trim() || "{}");
	if (value === null || typeof value !== "object" || Array.isArray(value)) {
		throw new Error("Expected a JSON5 object.");
	}
	return value;
}

export function parseMathLiveSettings(
	settings: MathLiveEditorModePluginSettings
): ParsedMathLiveSettings {
	const result: ParsedMathLiveSettings = {
		macros: null,
		inlineShortcuts: null,
		keybindings: null,
		errors: {},
	};

	try {
		result.macros = parseDictionary(settings.macros) as MacroDictionary;
	} catch {
		result.errors.macros = "Enter a valid JSON5 object that maps macro names to definitions.";
	}
	try {
		result.inlineShortcuts = parseDictionary(settings.inlineShortcuts) as InlineShortcutDefinitions;
	} catch {
		result.errors.inlineShortcuts = "Enter a valid JSON5 object that maps shortcuts to LaTeX.";
	}
	try {
		const keybindings: unknown = json5parse(settings.keybindings.trim() || "[]");
		if (!Array.isArray(keybindings) || !keybindings.every(isKeybinding)) {
			throw new Error();
		}
		result.keybindings = keybindings;
	} catch {
		result.errors.keybindings = "Enter a JSON5 array. Each keybinding needs a key and a command.";
	}

	return result;
}
