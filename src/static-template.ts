import { sanitizeHTMLToDom } from "obsidian";

// Only the text of plain MathLive numeral spans may vary. The key retains
// every tag, attribute, style and other character of the rendered markup.
const numeral = /(<span class="ML__cmr">)([0-9]+)<\/span>/g;
type Template = { fragment: DocumentFragment; labels: string[] };
const batch = new Map<string, Template>();

export function previewFragment(html: string): DocumentFragment {
	if (html.length > 32_000 || html.includes("\0")) return sanitizeHTMLToDom(html);
	const labels: string[] = [];
	const shape = html.replace(numeral, (_, tag: string, value: string) => {
		labels.push(value);
		return tag + "\0</span>";
	});
	if (!labels.length) return sanitizeHTMLToDom(html);

	const template = batch.get(shape);
	if (template) {
		const copy = template.fragment.cloneNode(true) as DocumentFragment;
		const nodes = Array.from(copy.querySelectorAll("span.ML__cmr:not([style])"))
			.filter(el => el.childNodes.length === 1 && el.firstChild?.nodeType === 3 &&
				/^[0-9]+$/.test(el.textContent ?? ""));
		// Sanitization can remove or restructure elements. Fail closed on any mismatch.
		if (nodes.length === labels.length && nodes.every((el, i) => el.textContent === template.labels[i])) {
			nodes.forEach((el, i) => {
				if (labels[i] !== template.labels[i]) el.textContent = labels[i]!;
			});
			return copy;
		}
	}

	const fragment = sanitizeHTMLToDom(html);
	// Borrow the detached cache entry only during this synchronous mount pass.
	if (batch.size < 16 && !fragment.querySelector("[id]")) {
		if (!batch.size) queueMicrotask(() => batch.clear());
		batch.set(shape, { fragment, labels });
	}
	return fragment;
}
