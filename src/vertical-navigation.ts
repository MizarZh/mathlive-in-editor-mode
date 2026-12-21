import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { MathfieldElement } from "mathlive";

function editorGoalX(view: EditorView): number | undefined {
	const cursor = view.state.selection.main;
	if (cursor.goalColumn !== undefined) {
		return view.contentDOM.getBoundingClientRect().left + cursor.goalColumn;
	}
	return view.coordsAtPos(cursor.head, cursor.assoc || -1)?.left;
}

// MathLive can report offset zero for a point in the gap between matrix
// cells. Compare actual caret stops on stacked expressions, limiting layout
// queries for large formulas. Each offset sits just after its atom.
function stackedOffset(field: MathfieldElement, x: number, down: boolean): number | undefined {
	if (field.lastOffset > 128 || !field.shadowRoot?.querySelector(".ML__mfrac, .ML__mtable")) {
		return undefined;
	}
	const stops: { offset: number; x: number; y: number }[] = [];
	for (let offset = 0; offset <= field.lastOffset; offset++) {
		const box = field.getElementInfo(offset)?.bounds;
		if (box?.height) stops.push({ offset, x: box.right, y: (box.top + box.bottom) / 2 });
	}
	if (!stops.length) return undefined;
	const rows = stops.map(stop => stop.y);
	const edge = down ? Math.min(...rows) : Math.max(...rows);
	const distance = (stop: typeof stops[number]) => (stop.x - x) ** 2 + (stop.y - edge) ** 2;
	return stops.reduce((best, stop) => distance(stop) < distance(best) ? stop : best).offset;
}

// A column in the empty left margin of a centered block is relative to
// the expression. Remember that origin for the trip back to Markdown.
const relativeEntry = new WeakSet<MathfieldElement>();

function expressionInset(field: MathfieldElement) {
	const container = field.shadowRoot?.querySelector('[part="container"]');
	const content = field.shadowRoot?.querySelector('[part="content"]');
	if (!container || !content) return 0;
	const padding = parseFloat(getComputedStyle(container).paddingLeft) || 0;
	return Math.max(0, content.getBoundingClientRect().left - container.getBoundingClientRect().left - padding);
}

// Measure before focus changes which source lines Obsidian renders.
export function enterBlock(view: EditorView, field: MathfieldElement, down: boolean): boolean {
	let x = editorGoalX(view);
	relativeEntry.delete(field);
	const bounds = field.shadowRoot?.querySelector(".ML__latex")?.getBoundingClientRect();
	let offset = down ? 0 : field.lastOffset;
	if (x !== undefined && bounds?.width && bounds.height) {
		const inset = field.parentElement?.classList.contains("mathlive-centered") ? expressionInset(field) : 0;
		if (x < bounds.left && inset > 0) {
			relativeEntry.add(field);
			field.addEventListener("blur", () => relativeEntry.delete(field), { once: true });
			x += inset;
		}
		const clamped = Math.max(bounds.left, Math.min(bounds.right, x));
		const y = bounds.top + bounds.height * (down ? 0.2 : 0.8);
		const hit = stackedOffset(field, clamped, down) ?? field.getOffsetFromPoint(x, y);
		if (hit >= 0 && hit <= field.lastOffset) offset = hit;
	}
	field.focus();
	field.position = offset;
	return true;
}

export function fieldCaretX(field: MathfieldElement): number | undefined {
	const caret = field.shadowRoot?.querySelector(".ML__caret, .ML__text-caret, .ML__latex-caret");
	const x = caret?.getBoundingClientRect().left ?? field.getElementInfo(field.position)?.bounds?.right;
	if (relativeEntry.delete(field) && x !== undefined) {
		return x - expressionInset(field);
	}
	return x;
}

// The source may still be folded until CodeMirror regains focus. Resolve the
// column on the target visual line after the preview has been replaced.
export function alignEditorCaret(view: EditorView, boundary: number, x: number, down: boolean): void {
	const state = view.state;
	view.dom.ownerDocument.defaultView?.requestAnimationFrame(() => {
		if (!view.hasFocus || state.doc !== view.state.doc ||
			view.state.selection.main.head !== boundary) return;
		const box = view.coordsAtPos(boundary, down ? 1 : -1);
		if (!box) return;
		const line = state.doc.lineAt(boundary);
		const point = view.posAtCoords({ x, y: (box.top + box.bottom) / 2 });
		if (point === null || point < line.from || point > line.to) return;
		const pos = down ? Math.max(boundary, point) : Math.min(boundary, point);
		const goal = x - view.contentDOM.getBoundingClientRect().left;
		view.dispatch({
			selection: view.state.selection.replaceRange(EditorSelection.cursor(pos, down ? 1 : -1, undefined, goal)),
			scrollIntoView: true,
		});
	});
}
