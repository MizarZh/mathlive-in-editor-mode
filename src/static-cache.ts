import { convertLatexToMarkup, type MacroDictionary, type MathfieldElement } from "mathlive";
import { previewFragment } from "./static-template";
import type { Global } from "./settings-model";

type Entry = { fragment: DocumentFragment; weight: number; index?: string };
type Cache = {
	entries: Map<string, Entry>;
	weight: number;
	macros?: MacroDictionary;
};

// Settings saves replace the parsed rules object. Never reuse a previous macro expansion.
const caches = new WeakMap<Global["parsedSettings"], Cache>();
const maxEntries = 96;
const maxCharacters = 256_000;

// Only one braced, decimal script on a letter. No commands, second number,
// unbraced scripts (x_12 means x_1 followed by 2), or user macro expansion.
const indexed = /^[A-Za-z +()=*-]*[A-Za-z][_^]\{([0-9]+)\}[A-Za-z +()=*-]*$/;

function indexLeaf(fragment: DocumentFragment, digits: string) {
	return Array.from(fragment.querySelectorAll("span.ML__cmr:not([style])"))
		.find(el => el.childNodes.length === 1 && el.firstChild?.nodeType === 3 && el.textContent === digits);
}

function previewMacros(global: Global) {
	const overrides = global.parsedSettings.macros;
	// Even an empty dictionary replaces the built-ins. Missing macros can
	// silently change spacing or limits without producing an error node.
	if (!overrides || !Object.keys(overrides).length) return undefined;
	// MathLive exposes the defaults only on a mounted field. Usually an
	// earlier edit has already supplied them. Never keep the probe in the DOM.
	if (!Object.keys(global.baseMacros).length) {
		const probe = document.createElement("math-field") as MathfieldElement;
		probe.hidden = true;
		try {
			document.body.appendChild(probe);
			global.baseMacros = probe.macros;
		} finally {
			probe.remove();
		}
	}
	return { ...global.baseMacros, ...overrides };
}

export function staticContent(text: string, inline: boolean, global: Global): Node {
	const rules = global.parsedSettings;
	let cache = caches.get(rules);
	if (!cache) {
		cache = { entries: new Map(), weight: 0, macros: previewMacros(global) };
		caches.set(rules, cache);
	}

	const { entries } = cache;
	const index = !cache.macros && text.length < 256 ? indexed.exec(text)?.[1] : undefined;
	// Treat zero as an ordinary member of the same group. Preserve the
	// digit count, placement, whitespace and inline vs display style.
	const key = (inline ? "i" : "b") + (index ? text.replace(index, "0".repeat(index.length)) : text);
	const hit = entries.get(key);
	if (hit) {
		entries.delete(key);
		const copy = hit.fragment.cloneNode(true) as DocumentFragment;
		if (index && hit.index && index !== hit.index) {
			// The cache holds only detached originals with a verified text leaf.
			// Only the clone receives the new digits, never markup from the note.
			indexLeaf(copy, hit.index)!.textContent = index;
		}
		entries.set(key, hit);
		return copy;
	}

	// MathLive 0.111.4 needs explicit textstyle for inline fractions.
	const html = convertLatexToMarkup((inline ? "\\textstyle " : "") + text, {
		defaultMode: inline ? "inline-math" : "math",
		macros: cache.macros,
	});
	const fragment = previewFragment(html);
	// Bound both the entry count and approximate markup size. Never cache connected nodes.
	const weight = html.length + key.length;
	if (weight > 32_000 || fragment.querySelector("[id]")) return fragment;
	if (index && !indexLeaf(fragment, index)) return fragment;
	while (entries.size >= maxEntries || cache.weight + weight > maxCharacters) {
		const oldest = entries.keys().next();
		if (oldest.done) break;
		cache.weight -= entries.get(oldest.value)!.weight;
		entries.delete(oldest.value);
	}
	entries.set(key, { fragment, weight, index });
	cache.weight += weight;
	return fragment.cloneNode(true);
}
