import assert from "node:assert/strict";
import test from "node:test";
import { buildSync } from "esbuild";
import { convertLatexToMarkup } from "mathlive";

const bundle = buildSync({
	entryPoints: ["src/static-cache.ts"], write: false, bundle: true,
	packages: "external", format: "cjs",
}).outputFiles[0].text;

function fixture() {
	const calls = [];
	const mod = {};
	const modules = {
		mathlive: {
			convertLatexToMarkup(text, options) {
				calls.push({ text, options });
				return text;
			},
		},
		obsidian: {
			sanitizeHTMLToDom(html) {
				const fragment = { clean: true, html };
				return {
					...fragment,
					querySelector: () => html === "id",
					cloneNode: deep => { assert.equal(deep, true); return { ...fragment }; },
				};
			},
		},
	};
	new Function("module", "require", bundle)(mod, name => modules[name]);
	const rules = { macros: { mine: "\\alpha" } };
	return { calls, render: (text, inline = false, config = rules) => mod.exports.staticContent(text, inline, { parsedSettings: config, baseMacros: { defaultMacro: "x" } }) };
}

test("previews reuse sanitized content without sharing live nodes or macro scopes", () => {
	const { calls, render } = fixture();
	const first = render("x");
	first.html = "edited";
	const second = render("x");
	assert.notEqual(first, second);
	assert.deepEqual(second, { clean: true, html: "x" });
	assert.equal(calls.length, 1);
	render("x", true);
	assert.equal(calls[1].text, "\\textstyle x");
	render("x", false, { macros: { mine: "\\beta" } });
	assert.equal(calls[2].options.macros.mine, "\\beta");
});

test("preview eviction refreshes recency and enforces both budgets", () => {
	const { calls, render } = fixture();
	for (let i = 0; i < 96; i++) render(String(i));
	render("0");
	render("96");
	render("0");
	assert.equal(calls.length, 97);
	render("1");
	assert.equal(calls.length, 98);
	for (let i = 0; i < 10; i++) render(String(i).repeat(15000));
	render("0".repeat(15000));
	assert.equal(calls.length, 109);
});

test("oversized and ID-bearing markup is sanitized but never cached", () => {
	const { calls, render } = fixture();
	for (const text of ["id", "x".repeat(17000)]) {
		assert.ok(render(text).clean);
		assert.ok(render(text).clean);
	}
	assert.equal(calls.length, 4);
});

// Use the installed MathLive renderer. Only model the plain numeral leaves
// inspected by the cache. The integration test uses Obsidian's real sanitizer.
function renderer(macros = {}, drop = false) {
	const calls = [];
	function fragment(html) {
		const pattern = /<span class="ML__cmr">([0-9]+)<\/span>/g;
		const leaves = Array.from(html.matchAll(pattern), match => ({
			textContent: match[1], childNodes: [{}], firstChild: { nodeType: 3 },
		}));
		return {
			get html() {
				let i = 0;
				return html.replace(pattern, () => '<span class="ML__cmr">' + leaves[i++].textContent + '</span>');
			},
			querySelector: () => null,
			querySelectorAll: () => drop ? [] : leaves,
			cloneNode() { return fragment(this.html); },
		};
	}
	const mod = {};
	new Function("module", "require", bundle)(mod, name => {
		if (name === "obsidian") return { sanitizeHTMLToDom: fragment };
		return { convertLatexToMarkup(source, options) {
			calls.push(source);
			return convertLatexToMarkup(source, options);
		} };
	});
	const global = { parsedSettings: { macros }, baseMacros: { sample: "\\beta" } };
	return { calls, render: (text, inline = false) => mod.exports.staticContent(text, inline, global) };
}

test("indexed previews match fresh MathLive markup and retain their own digits", () => {
	const { calls, render } = renderer();
	const forms = ["x_{#}+y", "a^{#}", "(u+v)*b_{#} = y", "t X_{#}=f", "x_{#}a", "kY^{#}w",
		"s_{#}+(-q)", "(b^{#})", "r_{#}*x", " T_{#}  "];
	const digits = [1, 2, 3, 4, 5];
	for (const inline of [false, true]) {
		for (const form of forms) {
			const samples = digits.flatMap(n => [
				...Array.from("0123456789", d => d.repeat(n)), "00123".slice(-n), "0".repeat(n),
			]);
			const previews = samples.map(n => render(form.replace("#", n), inline));
			previews.forEach((preview, i) => {
				const source = (inline ? "\\textstyle " : "") + form.replace("#", samples[i]);
				assert.equal(preview.html, convertLatexToMarkup(source, {
					defaultMode: inline ? "inline-math" : "math",
				}));
			});
		}
	}
	assert.equal(calls.length, 2 * forms.length * digits.length, "one conversion per style, form and digit count");
});

test("commands, unbraced indices, multiple numbers and missing leaves fall back to MathLive", () => {
	const { calls, render } = renderer();
	for (const expr of ["x_12", "x_34", "x_{12}^2", "x_{34}^2", "\\frac{x_{12}}{2}", "\\frac{x_{34}}{2}"]) {
		assert.equal(render(expr).html, convertLatexToMarkup(expr));
	}
	assert.equal(calls.length, 6);
	for (const f of [renderer({}, true), renderer({ sample: "\\alpha" })]) {
		f.render("x_{12}");
		f.render("x_{34}");
		assert.equal(f.calls.length, 2);
	}
});

test("empty overrides preserve built-ins and custom expansions can reference the base dictionary", () => {
	const builtin = "\\R+\\ket{x}+\\iff";
	const output = renderer().render(builtin).html;
	assert.equal(output, convertLatexToMarkup(builtin));
	assert.doesNotMatch(output, /ML__error/);
	const mixed = renderer({ mine: "\\sample" });
	assert.equal(mixed.render("\\mine").html, convertLatexToMarkup("\\beta"));
	assert.equal(mixed.render("\\mine").html, convertLatexToMarkup("\\beta"));
	assert.equal(mixed.calls.length, 1, "resolve against both dictionaries in one pass");
});
