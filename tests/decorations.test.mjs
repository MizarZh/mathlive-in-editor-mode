import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { buildSync } from "esbuild";

// Use real CodeMirror transactions and decorations. Only the host parser's
// token stream and Obsidian's DOM rendering API are replaced in Node.
const { outputFiles } = buildSync({
	stdin: {
		contents: `
			export * from "./src/mathlive-plugin";
			export * from "./src/display-mode";
			export * from "./src/inline-placement";
			export * from "./src/mathlive-input-sync";
			export * from "./src/editor-refresh";
		`,
		resolveDir: process.cwd(),
	},
	write: false, bundle: true, packages: "external", format: "cjs",
});
const require = createRequire(import.meta.url);
const { EditorState } = require("@codemirror/state");
const trees = new WeakMap();
// Model immutable parser chunks that can end inside a multiline equation.
const sharedText = "$x$ ".repeat(500) + "$$\na+b";
const sharedChunk = { length: sharedText.length };
let visited = 0;
function syntaxTree(state) {
	if (!trees.has(state)) {
		const tokens = [{ name: "Document", from: 0 }];
		for (const match of state.doc.toString().matchAll(/([$]{1,2})([^$]*)\1/g)) {
			const delimiter = match[1];
			tokens.push(
				{ name: "formatting-math-begin" + (delimiter === "$$" ? "_math-block" : ""), from: match.index },
				{ name: "formatting-math-end", from: match.index + match[0].length - delimiter.length },
			);
		}
		const children = state.doc.toString().startsWith(sharedText) ? [sharedChunk] : [];
		trees.set(state, { children, positions: [0], cursor() {
			let i = 0;
			return { ...tokens[0], childBefore(pos) {
				if (i !== 0) return false;
				i = tokens.findLastIndex(t => t.from < pos);
				if (i <= 0) return false;
				Object.assign(this, tokens[i]);
				return true;
			}, prev() {
				if (!i) return false;
				Object.assign(this, tokens[--i]);
				return true;
			}, next() {
				visited++;
				if (++i === tokens.length) return false;
				Object.assign(this, tokens[i]);
				return true;
			} };
		} });
	}
	return trees.get(state);
}
const mod = {};
new Function("module", "require", outputFiles[0].text)(mod, name => {
	if (name === "obsidian") return {};
	if (name === "mathlive") return {};
	if (name === "@codemirror/language") return { syntaxTree };
	return require(name);
});
const { mathliveListFieldWrapper, mathLiveInputTransaction, mathLiveSettingsChanged } = mod.exports;

function fixture(doc, overrides = {}) {
	const settings = { display: true, inlineDisplay: true, blockDisplay: true,
		inlineWidgetPosition: "left", ...overrides };
	const extensions = mathliveListFieldWrapper(settings, {});
	let state = EditorState.create({ doc, extensions });
	const snapshot = s => {
		const rows = [];
		for (const it = s.field(extensions[0]).iter(); it.value; it.next()) {
			const { widget, side } = it.value.spec;
			rows.push([it.from, side, widget.config.from, widget.config.to,
				s.sliceDoc(widget.config.from, widget.config.to)]);
		}
		return rows;
	};
	return {
		settings,
		get set() { return state.field(extensions[0]); },
		update(spec) {
			state = state.update(spec).state;
			const fresh = EditorState.create({ doc: state.doc, extensions });
			assert.deepEqual(snapshot(state), snapshot(fresh));
		},
	};
}

test("large note reuses the whole decoration set for trailing prose", () => {
	const f = fixture("$x$\n$$y$$\n".repeat(1000) + "end");
	const original = f.set;
	assert.equal(original.size, 2000);
	f.update({ changes: { from: 10002, insert: "!" } });
	assert.equal(f.set, original);
});

test("EOF, trailing text and newline choose the correct side", () => {
	const f = fixture("$$x$$");
	assert.equal(f.set.iter().value.spec.side, 10);
	f.update({ changes: { from: 5, insert: " text" } });
	assert.equal(f.set.iter().value.spec.side, -10);
	f.update({ changes: { from: 5, to: 10, insert: "\n" } });
	assert.equal(f.set.iter().value.spec.side, 10);
});

test("settings refresh discards hidden widgets and changes inline placement", () => {
	const f = fixture("$x$\n$$y$$");
	for (const [change, count] of [[{display:false},0], [{display:true,blockDisplay:false},1],
		[{inlineWidgetPosition:"right"},1], [{inlineDisplay:false},0], [{blockDisplay:true},1]]) {
		Object.assign(f.settings, change);
		f.update({ effects: mathLiveSettingsChanged.of(undefined) });
		assert.equal(f.set.size, count);
	}
});

for (const inlineWidgetPosition of ["left", "right"]) {
	test("edits preserve source ranges with " + inlineWidgetPosition + " inline placement", () => {
		const f = fixture("start\n$x$\n$$y$$\n$z$", {inlineWidgetPosition});
		f.update({ changes: { from: 1, insert: "!" } });
		for (const index of [1, 0, 2]) {
			const it = f.set.iter();
			for (let i = 0; i < index; i++) it.next();
			const { from, to } = it.value.spec.widget.config;
			f.update({ changes: { from, to, insert: "abc" },
				annotations: mathLiveInputTransaction.of(true) });
		}
		f.update({ changes: [{from: 0, insert: ">"}, {from: 9, insert: "q"}] });
		f.update({ changes: {from: 0, to: 10} });
	});
}

const { loadDisplaySettings, getDisplayMode, setDisplayMode } = mod.exports;
const modes = settings => ["block", "inline"].map(kind => getDisplayMode(settings, kind));

test("only a new install defaults to two on-demand modes", () => {
	assert.deepEqual(modes(loadDisplaySettings(null)), ["demand", "demand"]);
	assert.deepEqual(modes(loadDisplaySettings({})), ["always", "native"]);
	const saved = { onDemand: true, inlineDisplay: true, macros: "{}", custom: 7 };
	const settings = loadDisplaySettings(saved);
	assert.deepEqual(modes(settings), ["demand", "demand"]);
	assert.equal(settings.custom, 7);
	assert.equal(saved.onDemand, true);
	assert.equal(settings.onDemand, undefined);
	assert.deepEqual(modes(loadDisplaySettings({ ...saved, inlineDisplay: false })), ["demand", "native"]);
});

test("preserve legacy display combinations, including both hidden", () => {
	const legacy = [[false, false, "native"], [false, true, "hidden"],
		[true, false, "always"], [true, true, "only"]];
	for (const [blockDisplay, hideMathJaxBlock, block] of legacy) {
		for (const [inlineDisplay, hideMathJaxInline, inline] of legacy) {
			const saved = { blockDisplay, hideMathJaxBlock, inlineDisplay, hideMathJaxInline };
			const settings = loadDisplaySettings(saved);
			assert.deepEqual(modes(settings), [block, inline]);
			settings.display = false;
			assert.deepEqual(modes(settings), ["native", "native"]);
			settings.display = true;
			assert.deepEqual(modes(settings), [block, inline]);
		}
	}
});

test("independent modes survive saving and downgrade to readable legacy flags", () => {
	const values = ["native", "demand", "always", "only"];
	for (const block of values) {
		for (const inline of values) {
			const settings = loadDisplaySettings(null);
			setDisplayMode(settings, "block", block);
			setDisplayMode(settings, "inline", inline);
			assert.deepEqual(modes(loadDisplaySettings(JSON.parse(JSON.stringify(settings)))), [block, inline]);
			delete settings.blockOnDemand;
			delete settings.inlineOnDemand;
			assert.deepEqual(modes(loadDisplaySettings(settings)), [block, inline].map(
				mode => mode === "demand" ? "always" : mode));
		}
	}
});

test("block formatting defaults to on and respects an explicit opt-out", () => {
	assert.equal(loadDisplaySettings(null).preserveBlockFormat, true);
	assert.equal(loadDisplaySettings({ display: true }).preserveBlockFormat, true);
	assert.equal(loadDisplaySettings({ preserveBlockFormat: false }).preserveBlockFormat, false);
});

test("panel placement is limited to on-demand inline fields", () => {
	const settings = loadDisplaySettings(null);
	const { inlineAnchor, panelPosition } = mod.exports;
	for (const panel of ["below", "floating"]) {
		settings.inlinePanel = panel;
		setDisplayMode(settings, "inline", "demand");
		assert.equal(panelPosition(settings), panel);
		assert.equal(inlineAnchor(settings), "right");
		for (const mode of ["native", "always", "only", "hidden"]) {
			setDisplayMode(settings, "inline", mode);
			assert.equal(panelPosition(settings), undefined);
			assert.equal(inlineAnchor(settings), "left");
		}
		setDisplayMode(settings, "inline", "demand");
		assert.equal(panelPosition(settings), panel);
	}
});

test("on-demand selection stays inside one delimiter pair, including multiline blocks", () => {
	const doc = "$x$ ".repeat(2000) + "$abc$ and $$\na+b\n$$ end";
	const extensions = mathliveListFieldWrapper({ display: true, inlineDisplay: true,
		blockDisplay: true, inlineOnDemand: true, blockOnDemand: true, inlineWidgetPosition: "left" }, {});
	let state = EditorState.create({ doc, extensions });
	const select = (anchor, head = anchor) => {
		state = state.update({ selection: { anchor, head } }).state;
		const field = state.field(extensions[1]);
		assert.ok(field.size <= 1);
		const config = field.iter().value?.spec.widget.config;
		return config && state.sliceDoc(config.from, config.to);
	};
	const start = doc.indexOf("abc");
	const block = doc.indexOf("a+b");
	assert.equal(select(start - 1), undefined);
	assert.equal(select(start), "abc");
	assert.equal(select(start + 3, start), "abc");
	assert.equal(select(start + 4), undefined);
	assert.equal(select(start, block), undefined);
	assert.equal(select(block - 2), undefined);
	assert.equal(select(block - 1, block + 4), "\na+b\n");
	assert.equal(select(block + 4), "\na+b\n");
	assert.equal(select(block + 5), undefined);
	assert.equal(select(doc.length), undefined);
});

for (const side of ["left", "right"]) {
	test("persistent prefix reuse with a split block and " + side + " inline fields", () => {
		const doc = sharedText + "\n$$\n$z$";
		const settings = { display: true, inlineDisplay: true, blockDisplay: true, inlineWidgetPosition: side };
		const extensions = mathliveListFieldWrapper(settings, {});
		const state = EditorState.create({ doc, extensions });
		visited = 0;
		const changed = state.update({ changes: { from: sharedText.length, insert: "+c" } }).state;
		const fields = changed.field(extensions[0]);
		assert.equal(fields.size, 502);
		assert.ok(visited < 12, "unchanged prefix was scanned again");
		assert.equal(fields.iter(2000).value.spec.widget.equation, "\na+b+c\n");

		const f = fixture(doc, { inlineWidgetPosition: side });
		f.update({ changes: { from: sharedText.length + 1, insert: "extra\n" } });
		f.update({ changes: { from: sharedText.length + 9, insert: " text" } });
		f.update({ changes: { from: 1, to: 2, insert: "new" } });
	});
}

test("only persistent block previews use the CSS minimum as a height estimate", () => {
	const f = fixture("$x$\n$$y$$");
	const cursor = f.set.iter();
	assert.equal(cursor.value.spec.widget.estimatedHeight, -1);
	cursor.next();
	assert.equal(cursor.value.spec.widget.estimatedHeight, 44);
	f.settings.hideMathJaxBlock = true;
	f.update({ effects: mathLiveSettingsChanged.of(undefined) });
	const updated = f.set.iter();
	updated.next();
	assert.equal(updated.value.spec.widget.estimatedHeight, -1);
});
