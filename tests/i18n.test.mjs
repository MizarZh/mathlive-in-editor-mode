import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const mod = {};
const { outputFiles } = buildSync({
	stdin: { contents: 'export * from "./src/i18n"; export * from "./src/rule-model"; export * from "./src/settings-model";', resolveDir: process.cwd() },
	write: false, bundle: true, format: "cjs",
});
new Function("module", outputFiles[0].text)(mod);
const { languages, resolveLocale, setLanguage, ruleError, parseMathLiveSettings, DEFAULT_SETTINGS } = mod.exports;

test("Obsidian language tags map to supported MathLive locales", () => {
	for (const [input, expected] of Object.entries({
		zh: "zh-cn", "zh-Hans-HK": "zh-cn", zh_TW: "zh-tw", "zh-Hant": "zh-tw",
		"zh-HK": "zh-tw", "iw-IL": "he", "he-IL": "he", "fr-CA": "fr", "es-MX": "es",
		it: "en", "": "en", constructor: "en",
	})) assert.equal(resolveLocale(input), expected);
});

test("all locales preserve placeholders, command syntax and localized validation", () => {
	const tokens = text => [...new Set(text.match(/\{\w+\}|#\?|\$\$|#[12]/g) ?? [])].sort();
	assert.equal(Object.keys(languages).length, 9);
	for (const [locale, messages] of Object.entries(languages)) {
		assert.equal(setLanguage(locale), locale);
		assert.deepEqual(Object.keys(messages).sort(), Object.keys(languages.en).sort());
		for (const [key, value] of Object.entries(messages)) {
			assert.ok(value.trim());
			assert.doesNotMatch(value, /\p{Regional_Indicator}/u);
			assert.deepEqual(tokens(value), tokens(languages.en[key]), locale + "." + key);
		}
		assert.equal(ruleError("macros", [{ key: "\\R", value: "R" }]), messages.macroSlash);
		assert.equal(parseMathLiveSettings({ ...DEFAULT_SETTINGS, macros: "{" }).errors.macros, messages.invalidMacros);
	}
	setLanguage("en");
});
