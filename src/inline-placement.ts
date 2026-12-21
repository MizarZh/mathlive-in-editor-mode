import type { EditorView } from "@codemirror/view";
import type { MathLiveEditorModePluginSettings } from "./settings-model";
import { getDisplayMode } from "./display-mode";

export function panelPosition(settings: MathLiveEditorModePluginSettings) {
	const panel = settings.inlinePanel;
	return (panel === "below" || panel === "floating") && getDisplayMode(settings, "inline") === "demand"
		? panel : undefined;
}

// Both panels attach at the right delimiter, but leave the ordinary position
// preference alone when switching back to a persistent display mode.
export function inlineAnchor(settings: MathLiveEditorModePluginSettings) {
	return panelPosition(settings) ? "right" : settings.inlineWidgetPosition;
}

// Measure the rendered formula on its visual row, not the logical line's end.
function measure(view: EditorView, wrapper: HTMLElement, field: HTMLElement) {
	const start = Number(field.dataset.from) - 1;
	const end = Number(field.dataset.to);
	if (start < 0 || end >= view.state.doc.length) return null;
	const line = wrapper.parentElement?.closest(".cm-line");
	if (!line) return null;
	const anchor = wrapper.getBoundingClientRect();
	const pane = view.scrollDOM.getBoundingClientRect();
	const content = view.contentDOM.getBoundingClientRect();
	const formulas = Array.from(line.querySelectorAll("span.math"));
	const math = formulas.find(node => view.posAtDOM(node) === start);
	const box = math?.getBoundingClientRect() ?? view.coordsAtPos(start, 1);
	if (!box) return null;
	const last = math ? box : view.coordsAtPos(end, -1) ?? box;
	const fieldBox = field.getBoundingClientRect();
	const left = Math.max(content.left, pane.left + 4);
	const right = Math.min(content.right, pane.left + view.scrollDOM.clientWidth - 4);
	if (right <= left) return null;
	// In source mode the editor returns a zero-width caret. Measure the
	// intrinsic expression instead, including the current toolbar and padding.
	const body = field.shadowRoot?.querySelector<HTMLElement>('[part~="content"]');
	const latex = body?.querySelector<HTMLElement>(".ML__latex");
	const natural = body && latex
		? Math.max(28, Math.max(latex.scrollWidth, latex.offsetWidth) + 12) + field.offsetWidth - body.clientWidth
		: box.right - box.left + 100;
	const width = Math.min(right - left, natural);
	const x = Math.max(left, Math.min(box.left, right - width));
	const floating = wrapper.dataset.panel === "floating";
	const gap = 5;
	// Other equations on this same wrapped row can be taller than the target.
	let bottom = Math.max(anchor.top + gap, last.bottom);
	let top = last.top;
	for (const neighbor of formulas) {
		if (neighbor === math) continue;
		const rect = neighbor.getBoundingClientRect();
		if (rect.top <= anchor.top && rect.bottom >= anchor.top) {
			bottom = Math.max(bottom, rect.bottom);
			top = Math.min(top, rect.top);
		}
	}
	let y = bottom + gap;
	if (floating && y + fieldBox.height > pane.bottom &&
		top - gap - fieldBox.height >= pane.top) {
		y = top - gap - fieldBox.height;
	}
	return {
		wrapper, width, left: x - anchor.left, top: y - anchor.top,
		space: floating ? 0 : y - anchor.top + fieldBox.height + gap,
	};
}

export class InlinePlacement {
	private field?: HTMLElement;
	private observer?: ResizeObserver;
	private mutations?: MutationObserver;
	private disposed = false;
	constructor(private view: EditorView) {}

	schedule = () => {
		this.view.requestMeasure({
			key: this,
			read: view => {
				if (this.disposed) return null;
				const wrapper = view.contentDOM.querySelector<HTMLElement>(".mathlive-temporary[data-panel]");
				const field = wrapper?.querySelector<HTMLElement>("math-field");
				if (this.field !== field) {
					this.observer?.disconnect();
					this.mutations?.disconnect();
					this.field = field ?? undefined;
					if (field) {
						this.observer ??= new ResizeObserver(this.schedule);
						this.observer.observe(field);
						const body = field.shadowRoot?.querySelector('[part~="content"]');
						if (body) {
							// MathLive replaces the formula after the CodeMirror transaction.
							// Its width can change without resizing the outer field.
							this.observer.observe(body);
							this.mutations ??= new MutationObserver(this.schedule);
							this.mutations.observe(body, { childList: true });
						}
						this.observer.observe(view.scrollDOM);
						if (wrapper?.parentElement) this.observer.observe(wrapper.parentElement);
					}
				}
				return wrapper && field ? measure(view, wrapper, field) : null;
			},
			write: layout => {
				if (this.disposed || !layout?.wrapper.isConnected) return;
				const { wrapper, width, left, top, space } = layout;
				const style = wrapper.style;
				style.setProperty("--ml-panel-width", width + "px");
				style.setProperty("--ml-panel-left", left + "px");
				style.setProperty("--ml-panel-top", top + "px");
				style.setProperty("--ml-panel-space", space + "px");
			},
		});
	};

	destroy() {
		this.disposed = true;
		this.mutations?.disconnect();
		this.observer?.disconnect();
	}
}
