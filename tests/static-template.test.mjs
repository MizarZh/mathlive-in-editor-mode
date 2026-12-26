import assert from "node:assert/strict";
import test from "node:test";
import { buildSync } from "esbuild";

const code = buildSync({
	entryPoints: ["src/static-template.ts"], write: false, bundle: true,
	packages: "external", format: "cjs",
}).outputFiles[0].text;
const span = value => '<span class="ML__cmr">' + value + '</span>';

function fixture({ id = false, drop = false } = {}) {
	const calls = [];
	function fragment(values) {
		const nodes = values.map(textContent => ({ textContent, childNodes: [{}], firstChild: { nodeType: 3 } }));
		return {
			nodes, querySelector: () => id, querySelectorAll: () => nodes,
			cloneNode: () => fragment(nodes.map(el => el.textContent)),
		};
	}
	const mod = {};
	new Function("module", "require", code)(mod, () => ({
		sanitizeHTMLToDom(html) {
			calls.push(html);
			return fragment(drop ? [] : Array.from(html.matchAll(/>([0-9]+)</g), m => m[1]));
		},
	}));
	return { render: mod.exports.previewFragment, calls };
}

test("numeric siblings share only the sanitized shape within one render pass", async () => {
	const { render, calls } = fixture();
	const first = render(span("1") + span("02"));
	const second = render(span("345") + span("6"));
	assert.equal(calls.length, 1);
	assert.deepEqual(second.nodes.map(x => x.textContent), ["345", "6"]);
	assert.deepEqual(first.nodes.map(x => x.textContent), ["1", "02"]);
	await Promise.resolve();
	render(span("3") + span("4"));
	assert.equal(calls.length, 2);
});

test("changed markup, non-digits and sentinel characters always go through the sanitizer", () => {
	const { render, calls } = fixture();
	for (const input of [span("1"), span("a"), span("\0"), span("1.2"),
		span("2") + "<br>", span("2").replace("cmr", "mathit"), span("2").replace(">", ' style="color:red">')]) {
		render(input);
	}
	assert.equal(calls.length, 7);
});

test("IDs and missing sanitized leaves prevent template reuse", () => {
	for (const options of [{ id: true }, { drop: true }]) {
		const { render, calls } = fixture(options);
		render(span("1"));
		render(span("2"));
		assert.equal(calls.length, 2);
	}
});
