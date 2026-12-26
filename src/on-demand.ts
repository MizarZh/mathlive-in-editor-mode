import { t } from "./i18n";
import { InlinePlacement, panelPosition } from "./inline-placement";
import { getDisplayMode } from "./display-mode";
import { EditorSelection, StateEffect, type StateField } from "@codemirror/state";
import { setIcon } from "obsidian";
import { type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { MathfieldElement } from "mathlive";
import type { MathLiveEditorModePluginSettings } from "./settings-model";

// Use the content position so opening a preview never moves the Markdown
// selection. null dismisses the editor without changing the document.
export const showEquation = StateEffect.define<number | null>();

export function onDemandEditing(settings: MathLiveEditorModePluginSettings, temporary: StateField<DecorationSet>) {
	return ViewPlugin.fromClass(class {
		private generation = 0;
		private placement?: InlinePlacement;

		private hovered?: HTMLElement;
		private button?: HTMLButtonElement;

		// Keep the control outside CodeMirror's managed content. MathJax can
		// replace its own DOM whenever the preview is refreshed.
		private hideButton = () => {
			this.button?.remove();
			this.hovered = undefined;
		};

		private hover = (event: MouseEvent) => {
			const target = event.target as Element;
			if (this.button?.contains(target)) return;
			const math = target.closest<HTMLElement>("span.math");
			if (getDisplayMode(settings, "inline") !== "demand" ||
				this.view.state.readOnly || !math || !this.view.contentDOM.contains(math) ||
				math.closest(".callout")) return this.hideButton();
			if (this.hovered === math) return;
			this.hovered = math;
			if (!this.button) {
				const button = this.view.dom.ownerDocument.createElement("button");
				button.type = "button";
				button.className = "clickable-icon mathlive-edit-source";
				button.setAttribute("aria-label", t.editSource);
				setIcon(button, "code-2");
				button.addEventListener("mousedown", ev => ev.preventDefault());
				button.addEventListener("click", this.editSource);
				this.button = button;
			}
			const button = this.button;
			this.view.dom.appendChild(button);
			const rect = math.getBoundingClientRect();
			const parent = this.view.dom.getBoundingClientRect();
			const left = Math.min(rect.right - parent.left - button.offsetWidth,
				parent.width - button.offsetWidth);
			button.style.left = Math.max(0, left) + "px";
			button.style.top = Math.max(0, rect.top - parent.top - button.offsetHeight + 3) + "px";
		};

		private editSource = (event: MouseEvent) => {
			event.preventDefault();
			event.stopPropagation();
			const { view, hovered } = this;
			this.hideButton();
			if (!hovered?.isConnected || view.state.readOnly) return;
			const active = view.dom.ownerDocument.activeElement;
			if (active?.tagName === "MATH-FIELD") (active as HTMLElement).blur();
			const line = hovered.parentElement;
			if (!line || !view.contentDOM.contains(hovered)) return;
			const index = Array.from(line.childNodes).indexOf(hovered);
			const from = view.posAtDOM(hovered) + 1;
			const to = view.posAtDOM(line, index + 1) - 1;
			if (to < from || view.state.sliceDoc(from - 1, from) !== "$" ||
				view.state.sliceDoc(to, to + 1) !== "$") return;
			this.generation++;
			view.focus();
			view.dispatch({ selection: EditorSelection.range(from, to), scrollIntoView: true });
		};

		update(update: ViewUpdate) {
			const active = update.state.field(temporary);
			if (active.size && panelPosition(settings) && active.iter().value?.spec.widget?.isInline) {
				this.placement ??= new InlinePlacement(this.view);
				this.placement.schedule();
			} else if (this.placement) {
				this.placement.destroy();
				this.placement = undefined;
			}
			if (this.hovered && (update.docChanged || update.selectionSet || getDisplayMode(settings, "inline") !== "demand" || !this.hovered.isConnected)) this.hideButton();
		}

		private scroll = () => {
			this.hideButton();
			if (panelPosition(settings) === "floating") this.placement?.schedule();
		};

		constructor(private view: EditorView) {
			view.dom.addEventListener("mousedown", this.open, true);
			view.dom.addEventListener("click", this.open, true);
			view.dom.addEventListener("focusout", this.leave);
			view.dom.addEventListener("mouseover", this.hover);
			view.dom.addEventListener("mouseleave", this.hideButton);
			view.scrollDOM.addEventListener("scroll", this.scroll);
		}

		private open = (event: MouseEvent) => {
			const { view } = this;
			if (!settings.display || view.state.readOnly ||
				event.button !== 0 || event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return;
			const target = event.target as Element;
			if (target.closest(".embed-actions, button, a")) return;
			const math = target.closest(".math");
			if (!math || !view.contentDOM.contains(math) || math.closest(".callout")) return;
			const block = math.classList.contains("math-block");
			if (getDisplayMode(settings, block ? "block" : "inline") !== "demand") return;

			// Suppress Obsidian's source selection. Wait for click so moving
			// the previous field doesn't change the target under the pointer.
			event.preventDefault();
			event.stopPropagation();
			if (event.type !== "click") return;
			const active = view.dom.ownerDocument.activeElement;
			if (active?.tagName === "MATH-FIELD") (active as HTMLElement).blur();
			if (!math.isConnected) return;
			// Blur commits deferred changes, which can move the next equation.
			const start = view.posAtDOM(math);
			const delimiter = block ? "$$" : "$";
			const opening = view.state.sliceDoc(start, start + delimiter.length) === delimiter;
			// A block preview next to expanded source is anchored after the closing $$.
			const from = opening ? start + delimiter.length : start - delimiter.length;
			if (!opening && view.state.sliceDoc(Math.max(0, from), start) !== delimiter) return;
			view.dispatch({ effects: showEquation.of(from) });
			const generation = ++this.generation;
			view.dom.ownerDocument.defaultView?.requestAnimationFrame(() => {
				if (generation !== this.generation) return;
				const field = view.contentDOM.querySelector<MathfieldElement>(".mathlive-temporary > math-field[data-from]");
				if (!field?.isConnected) return;
				field.focus();
				field.position = field.lastOffset;
			});
		};

		private leave = (event: FocusEvent) => {
			const { view, generation } = this;
			const field = view.contentDOM.querySelector(".mathlive-temporary > math-field[data-from]");
			if (!field) return;
			const leavingField = event.target === field;
			view.dom.ownerDocument.defaultView?.requestAnimationFrame(() => {
				if (generation !== this.generation || !field.isConnected ||
					field.matches(":focus-within")) return;
				if (!leavingField && view.hasFocus) return;
				if (view.dom.ownerDocument.activeElement?.closest(".ML__keyboard")) return;
				view.dispatch({ effects: showEquation.of(null) });
			});
		};

		destroy() {
			this.placement?.destroy();
			this.generation++;
			this.hideButton();
			this.view.dom.removeEventListener("mousedown", this.open, true);
			this.view.dom.removeEventListener("click", this.open, true);
			this.view.dom.removeEventListener("focusout", this.leave);
			this.view.dom.removeEventListener("mouseover", this.hover);
			this.view.dom.removeEventListener("mouseleave", this.hideButton);
			this.view.scrollDOM.removeEventListener("scroll", this.scroll);
		}
	});
}
