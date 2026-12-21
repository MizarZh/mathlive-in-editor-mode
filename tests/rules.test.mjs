import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";

const mod = {};
const { outputFiles } = buildSync({
	stdin: { contents: 'export * from "./src/mathlive-settings-applier"; export * from "./src/utils"; export * from "./src/rule-model"; export * from "./src/settings-model";', resolveDir: process.cwd() },
	write: false, bundle: true, packages: "external", format: "cjs",
});
new Function("module", "require", outputFiles[0].text)(mod, createRequire(import.meta.url));
const { readRules, serializeRules, ruleError, parseMathLiveSettings, DEFAULT_SETTINGS } = mod.exports;

test("legacy JSON5 rules round-trip through rows with literal LaTeX", () => {
	const examples = {
		macros: "{fff: '\\\\alpha', bbbb: 'test', smallfrac: '{}^{#1}\\\\!\\\\!/\\\\!{}_{#2}',}",
		inlineShortcuts: "{ifty: '\\\\infty', ket: '|\\\\rangle',}",
		keybindings: "[{key:'ctrl+alt+a',command:'selectAll'}]",
	};
	for (const [kind, example] of Object.entries(examples)) {
		const rows = readRules(kind, example);
		assert.equal(ruleError(kind, rows), "");
		const saved = serializeRules(kind, rows);
		assert.deepEqual(readRules(kind, saved), rows);
		assert.deepEqual(parseMathLiveSettings({...DEFAULT_SETTINGS, [kind]: saved})[kind],
			parseMathLiveSettings({...DEFAULT_SETTINGS, [kind]: example})[kind]);
	}
});

test("keep advanced definitions and comments in JSON5", () => {
	for (const raw of ["{x:{args:1,def:'#1'}}", "{x:'a',x:'b'}", "{/* details */ x:'a'}", "{", "null"]) {
		assert.equal(readRules("macros", raw), null);
	}
	assert.equal(readRules("keybindings", "[{key:'a', command:['insert','b']}]"), null);
	assert.equal(readRules("keybindings", "[{key:'a', command:'undo', ifMode:'math'}]"), null);
	assert.ok(parseMathLiveSettings({...DEFAULT_SETTINGS, macros:"[]"}).errors.macros);
});

test("incomplete rows and duplicate names are rejected", () => {
	const rule = { key: "fty", value: "\\infty" };
	assert.ok(ruleError("inlineShortcuts", [rule,rule]));
	assert.ok(ruleError("inlineShortcuts", [{ key:"", value:"abc" }]));
	assert.ok(ruleError("macros", [{ key:"\\RR", value:"abc" }]));
	assert.deepEqual(readRules("inlineShortcuts", ""), []);
});

const { shortcutPreview, shortcutConflicts } = mod.exports;

test("shortcut previews replace each slot without altering escaped hashes or arguments", () => {
	assert.equal(shortcutPreview("\\lvert#?\\rangle"), "\\lvert{\\square}\\rangle");
	assert.equal(shortcutPreview("\\frac{#?}{#?}"), "\\frac{{\\square}}{{\\square}}");
	assert.equal(shortcutPreview("\\#? #1 \\placeholder{}"), "\\#? #1 {\\square}");
	assert.equal(shortcutPreview("x^#?"), "x^{\\square}");
});

test("prefix warnings are case-sensitive and include built-ins only for custom overlaps", () => {
	assert.deepEqual(shortcutConflicts(["ket", "bra", "braket"], []),
		[{ prefix: "bra", longer: "braket" }]);
	assert.deepEqual(shortcutConflicts(["Bra", "braket", "", "ket", "ket"], ["a", "ab"]), []);
	assert.deepEqual(shortcutConflicts(["intx"], ["int"]), [{ prefix: "int", longer: "intx" }]);
	assert.deepEqual(shortcutConflicts(["fr"], ["frac"]), [{ prefix: "fr", longer: "frac" }]);
	assert.deepEqual(shortcutConflicts(["frac"], ["frac"]), []);
});

test("sync and clipboard infer arguments and handle explicit macro objects", () => {
	const { macroDefinition, macros2newcommands } = mod.exports;
	assert.deepEqual(macroDefinition("pair", "#2+#1"), { def: "#2+#1", args: 2 });
	assert.equal(macroDefinition("literal", "\\#1").args, 0);
	assert.equal(macroDefinition("bad name", "a"), null);
	assert.equal(macroDefinition("invalid", {args: 1, def: "#2"}), null);
	assert.equal(macroDefinition("bundle", {package: {a:"b"}}), null);
	assert.equal(macros2newcommands("{pair:'(#1,#2)',id:{args:1,def:'#1'},test:'q'}"),
		"\\newcommand{\\pair}[2]{(#1,#2)}\n\\newcommand{\\id}[1]{#1}\n\\newcommand{\\test}{q}");
});

test("skip default setters on fresh fields and restore defaults on reused fields", () => {
	const defaults = {
		macros: { builtin: "x" },
		inlineShortcuts: { pi: "\\pi" },
		keybindings: [{ key: "left", command: "moveToPreviousChar" }],
	};
	const global = { baseMacros: {}, baseShortcuts: {}, baseKeybindings: [] };
	const writes = [];
	const field = new Proxy({ ...defaults, dataset: {} }, {
		set(target, name, value) {
			writes.push(name);
			return Reflect.set(target, name, value);
		},
	});
	function apply(rules) {
		const settings = { ...DEFAULT_SETTINGS, ...rules };
		global.parsedSettings = parseMathLiveSettings(settings);
		mod.exports.applyMathLiveSettings(field, settings, global);
	}
	apply({});
	apply({ macros: "{ }", inlineShortcuts: "{}", keybindings: "[]" });
	assert.deepEqual(writes, []);
	apply({ macros: "{demo:'y'}" });
	assert.deepEqual(writes, ["macros"]);
	const custom = { macros: "{demo:'y'}", inlineShortcuts: "{foo:'z'}",
		keybindings: "[{key:'ctrl+alt+a', command:'selectAll'}]" };
	apply(custom);
	apply(custom);
	assert.deepEqual(writes, Object.keys(defaults));
	assert.equal(field.macros.demo, "y");
	assert.equal(field.inlineShortcuts.foo, "z");
	assert.equal(field.keybindings.length, 2);
	apply({});
	for (const key of Object.keys(defaults)) assert.deepEqual(field[key], defaults[key]);
	apply({});
	assert.equal(writes.length, 6);
});
