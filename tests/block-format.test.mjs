import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { EditorState } from "@codemirror/state";
import { buildSync } from "esbuild";

const mod = {};
const { outputFiles } = buildSync({
	entryPoints: ["src/mathlive-input-sync.ts"],
	write: false, bundle: true, packages: "external", format: "cjs",
});
const require = createRequire(import.meta.url);
new Function("module", "require", outputFiles[0].text)(mod,
	(name) => name === "obsidian" ? {} : require(name));
const { setupMathLiveInputSync } = mod.exports;

class Field extends EventTarget {
	isConnected = true;
	mode = "math";

	setValue(value) {
		this.value = value;
	}

	blur() {
		this.dispatchEvent(new Event("blur"));
	}
}

function openField(equation, { isInline = false, preserveBlockFormat = true, immediateUpdate = true } = {}) {
	const delimiter = isInline ? "$" : "$$";
	const source = { config: { from: delimiter.length, to: delimiter.length + equation.length }, equation, isInline };
	const mfe = new Field();
	mfe.dataset = { from: String(source.config.from), to: String(source.config.to) };
	mfe.value = equation;
	const view = {
		state: EditorState.create({ doc: delimiter + equation + delimiter }),
		dispatch(spec) {
			const transaction = this.state.update(spec);
			this.state = transaction.state;
			source.config.to = transaction.changes.mapPos(source.config.to, 1);
			mfe.dataset.to = String(source.config.to);
		},
	};
	setupMathLiveInputSync({
		mfe, view, settings: { inlineWidgetPosition: "left", preserveBlockFormat, immediateUpdate },
		initialValue: equation,
		getSource: () => source,
	});
	mfe.dispatchEvent(new Event("focus"));
	return {
		document: () => view.state.doc.toString(),
		input(value) {
			mfe.value = value;
			mfe.dispatchEvent(new Event("input"));
		},
		blur: () => mfe.blur(),
		escape: () => mfe.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { key: "Escape" })),
	};
}

test("block padding survives repeated edits and clearing, and Escape restores the original source", () => {
	const original = "$$\n\n  x +\ny\t\n $$";
	const field = openField(original.slice(2, -2));
	field.input("x+y+z");
	assert.equal(field.document(), "$$\n\n  x+y+z\t\n $$");
	field.input("");
	assert.equal(field.document(), "$$\n\n  \t\n $$");
	field.input("z");
	assert.equal(field.document(), "$$\n\n  z\t\n $$");
	field.escape();
	assert.equal(field.document(), original);
});

test("an empty multiline block keeps its padding when deferred input commits on blur", () => {
	const field = openField("\n \t\n", { immediateUpdate: false });
	field.input("q");
	assert.equal(field.document(), "$$\n \t\n$$");
	field.blur();
	assert.equal(field.document(), "$$\n \tq\n$$");
});

test("Escape discards pending deferred input", () => {
	const field = openField("  x + y\t", { immediateUpdate: false });
	field.input("x+y+z");
	field.escape();
	assert.equal(field.document(), "$$  x + y\t$$");
});

test("inline math and blocks with preservation disabled use MathLive's value directly", () => {
	const inline = openField("  x\t", { isInline: true });
	inline.input("y");
	assert.equal(inline.document(), "$y$");
	const block = openField("\n x\t\n", { preserveBlockFormat: false });
	block.input("y");
	assert.equal(block.document(), "$$y$$");
});

test("an unchanged MathLive value does not duplicate whitespace", () => {
	const original = "\n  x  \n";
	const field = openField(original);
	field.input(original);
	assert.equal(field.document(), "$$" + original + "$$");
});
