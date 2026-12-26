import type { EditorView } from "@codemirror/view";
import { activate as activatePreview } from "./activate";

type Size = { width: number; height: number };
type Sample = { field: Size; preview: Size };
type FieldInfo = { key: string; before: boolean };
type Measure = () => (() => void) | null;

const queues = new WeakMap<EditorView, ScrollMounts>();
const cancellations = new WeakMap<HTMLElement, () => void>();
const idleMs = 90;

export function cancelPending(dom: HTMLElement) {
	cancellations.get(dom)?.();
}

export function releaseField(view: EditorView, field: HTMLElement) {
	queues.get(view)?.forget(field);
}

export function disposeScrollMounts(view: EditorView) {
	queues.get(view)?.destroy();
}

export function scrollMounts(view: EditorView) {
	let queue = queues.get(view);
	if (!queue) {
		queue = new ScrollMounts(view);
		queues.set(view, queue);
	}
	return queue;
}

function remember<T>(cache: Map<string, T>, key: string, value: T, limit: number) {
	cache.delete(key);
	cache.set(key, value);
	if (cache.size > limit) {
		const first = cache.keys().next();
		if (!first.done) cache.delete(first.value);
	}
}

// Only generalize numeric runs. Keep commands, operators and script positions.
function family(key: string) {
	return key.replace(/[0-9]+/g, "#");
}

function previewSize(wrapper: Element, before: boolean): Size | null {
	const next = (el: Element) => before ? el.previousElementSibling : el.nextElementSibling;
	let sibling = next(wrapper);
	while (sibling?.classList.contains("cm-widgetBuffer")) sibling = next(sibling);
	if (!sibling?.classList.contains("math")) return null;
	const rect = sibling.querySelector("mjx-container > mjx-math")?.getBoundingClientRect();
	if (!rect?.width || !rect.height) return null;
	return { width: rect.width, height: rect.height };
}

function applySize(el: HTMLElement, size: Size, inline: boolean) {
	el.style.height = size.height + "px";
	if (inline) el.style.width = size.width + "px";
}

class ScrollMounts {
	private sizes = new Map<string, Size>();
	private samples = new Map<string, Sample>();
	private fields = new WeakMap<Element, FieldInfo>();
	private pending = new Map<HTMLElement, () => void>();
	private estimates = new Map<HTMLElement, Measure>();
	private measureFrame = 0;
	private timer = 0;
	private frame = 0;
	private fast = false;
	private lastY: number;
	private lastTime = -Infinity;
	private win: Window;

	constructor(private view: EditorView) {
		this.win = view.dom.ownerDocument.defaultView ?? window;
		this.lastY = view.scrollDOM.scrollTop;
		view.scrollDOM.addEventListener("scroll", this.scroll, true);
	}

	private observer = new ResizeObserver(entries => {
		for (const entry of entries) {
			const info = this.fields.get(entry.target);
			const rect = entry.borderBoxSize[0];
			if (!info || !rect?.blockSize || !rect.inlineSize) continue;
			const field = { width: rect.inlineSize, height: rect.blockSize };
			remember(this.sizes, info.key, field, 256);
			const wrapper = entry.target.parentElement;
			const preview = wrapper && previewSize(wrapper, info.before);
			if (preview) remember(this.samples, family(info.key), { field, preview }, 128);
		}
	});

	observe(field: HTMLElement, text: string, inline: boolean, before: boolean) {
		const key = (inline ? "i" : "b") + text;
		const old = this.fields.get(field);
		if (old?.key === key && old.before === before) return;
		this.observer.unobserve(field);
		const info = { key, before };
		this.fields.set(field, info);
		if (!field.style.height) {
			this.observer.observe(field);
			return;
		}
		// Wait until the temporary dimensions have been removed before sampling.
		this.win.requestAnimationFrame(() => this.win.requestAnimationFrame(() => {
			this.win.requestAnimationFrame(() => {
				if (field.isConnected && this.fields.get(field) === info && queues.get(this.view) === this)
					this.observer.observe(field);
			});
		}));
	}

	private scroll = () => {
		const y = this.view.scrollDOM.scrollTop;
		const now = performance.now();
		const delta = Math.abs(y - this.lastY);
		this.lastY = y;
		if (delta >= 180 || (delta >= 60 && now - this.lastTime < idleMs)) this.fast = true;
		this.lastTime = now;
		if (!this.fast) return;
		this.win.cancelAnimationFrame(this.frame);
		this.win.clearTimeout(this.timer);
		this.timer = this.win.setTimeout(() => {
			this.fast = false;
			this.drain();
		}, idleMs);
	};

	private drain = () => {
		for (let i = 0; i < 2; i++) {
			const next = this.pending.values().next();
			if (next.done) return;
			next.value();
		}
		if (this.pending.size) this.frame = this.win.requestAnimationFrame(this.drain);
	};

	// Batch layout reads before writes. Missing or stale MathJax previews
	// fall back to real fields after four frames.
	private measure = () => {
		this.measureFrame = 0;
		const writes: (() => void)[] = [];
		for (const [div, read] of this.estimates) {
			const write = read();
			if (write) {
				this.estimates.delete(div);
				writes.push(write);
			}
		}
		for (const write of writes) write();
		if (this.estimates.size) this.measureFrame = this.win.requestAnimationFrame(this.measure);
	};

	mount(div: HTMLDivElement, text: string, inline: boolean, before: boolean, make: () => HTMLElement) {
		if (!this.fast || /\\placeholder\b/.test(text)) {
			this.observe(make(), text, inline, before);
			return;
		}
		const key = (inline ? "i" : "b") + text;
		const exact = this.sizes.get(key);
		const sample = exact ? undefined : this.samples.get(family(key));
		let size = exact ?? sample?.field;
		const run = () => {
			const delayed = cancellations.has(div);
			cancelPending(div);
			const field = make();
			if (delayed && size) {
				applySize(field, size, inline);
				this.win.requestAnimationFrame(() => this.win.requestAnimationFrame(() => {
					field.style.removeProperty("height");
					if (inline) field.style.removeProperty("width");
				}));
			}
			this.observe(field, text, inline, before);
			return field;
		};
		if (!size) {
			run();
			return;
		}

		const stub = div.ownerDocument.createElement("span");
		stub.textContent = "\u200b"; // Retain the inline baseline.
		stub.dataset.pendingMath = inline ? "inline" : "block";
		const dots = stub.createSpan({ cls: "ml-scroll-dots" });
		dots.setAttribute("aria-hidden", "true");
		for (let i = 0; i < 3; i++) dots.createSpan();
		if (inline) div.addClass("inline");
		applySize(stub, size, inline);
		stub.style.lineHeight = size.height - 2 + "px";
		div.appendChild(stub);

		let attempts = 0;
		this.estimates.set(div, () => {
			if (!div.isConnected) return () => cancelPending(div);
			const preview = previewSize(div, before);
			if (!preview || (sample && Math.abs(preview.height - sample.preview.height) > 3))
				return ++attempts < 4 ? null : run;
			return () => {
				if (sample && inline) {
					const width = sample.field.width + preview.width - sample.preview.width;
					if (width < 8) {
						run();
						return;
					}
					size = { width, height: sample.field.height };
					applySize(stub, size, inline);
				}
			};
		});
		if (!this.measureFrame) this.measureFrame = this.win.requestAnimationFrame(this.measure);

		const activate = (event: MouseEvent) => {
			if (event.button !== 0) return;
			event.preventDefault();
			event.stopPropagation();
			const field = activatePreview(run());
			// A deferred focus() may send the first character to Markdown.
			const sink = field.shadowRoot?.querySelector<HTMLElement>('[part="keyboard-sink"]');
			if (sink) sink.focus({ preventScroll: true });
			else field.focus();
			const offset = field.getOffsetFromPoint(event.clientX, event.clientY);
			if (offset >= 0 && offset <= field.lastOffset) field.position = offset;
		};
		const press = (event: PointerEvent) => {
			// Allow a finger to scroll without activating the field on touch-down.
			if (event.pointerType !== "touch") activate(event);
		};
		// Keep the pointer target alive through mouseup. Removing the target
		// on press suppresses the click MathLive uses to release focus listeners.
		div.addEventListener("pointerdown", press);
		div.addEventListener("click", activate);
		cancellations.set(div, () => {
			cancellations.delete(div);
			this.pending.delete(div);
			this.estimates.delete(div);
			div.removeEventListener("pointerdown", press);
			div.removeEventListener("click", activate);
			stub.remove();
		});
		this.pending.set(div, () => {
			if (div.isConnected) run();
			else cancelPending(div);
		});
	}

	forget(field: HTMLElement) {
		this.fields.delete(field);
		this.observer.unobserve(field);
	}

	destroy() {
		this.view.scrollDOM.removeEventListener("scroll", this.scroll, true);
		queues.delete(this.view);
		this.win.clearTimeout(this.timer);
		this.win.cancelAnimationFrame(this.frame);
		this.win.cancelAnimationFrame(this.measureFrame);
		this.observer.disconnect();
		for (const dom of this.pending.keys()) cancelPending(dom);
	}
}
