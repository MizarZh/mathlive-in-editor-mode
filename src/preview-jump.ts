import { syntaxTree } from "@codemirror/language";
import type { StateEffect, StateField } from "@codemirror/state";
import { type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { getDisplayMode } from "./display-mode";
import type { MathLiveEditorModePluginSettings } from "./settings-model";

type Jump = { from: number; pos: number; effect: StateEffect<unknown>; timer: number };
const interrupts = ["wheel", "pointerdown", "touchstart", "keydown", "focusout"];

// A jump can reach raw Markdown before the parser reaches the target. New
// previews above the target can then push it out of the viewport. Reapply
// the original scroll request once when those previews arrive.
export function preservePreviewJump(fields: StateField<DecorationSet>, settings: MathLiveEditorModePluginSettings) {
	if (!EditorView.scrollHandler) return [];
	return ViewPlugin.fromClass(class {
		jump?: Jump;

		constructor(private view: EditorView) {}

		cancel = () => {
			if (!this.jump) return;
			window.clearTimeout(this.jump.timer);
			this.jump = undefined;
			for (const type of interrupts) this.view.dom.removeEventListener(type, this.cancel, true);
		};

		update({ view, state, docChanged, selectionSet }: ViewUpdate) {
			const jump = this.jump;
			if (!jump) return;
			if (docChanged || selectionSet) return this.cancel();
			if (syntaxTree(state).length < jump.pos) return;
			const first = state.field(fields).iter(jump.from);
			if (!first.value || first.from > jump.pos) return this.cancel();

			// Wait for the view update to finish without waiting another frame.
			queueMicrotask(() => {
				if (this.jump !== jump) return;
				this.cancel();
				if (view.state === state && view.dom.isConnected)
					view.dispatch({ effects: jump.effect });
			});
		}

		destroy() { this.cancel(); }
	}, {
		provide: plugin => EditorView.scrollHandler.of((view, range, options) => {
			const controller = view.plugin(plugin);
			if (!controller) return false;
			controller.cancel();
			if (!range.empty || (options.y !== "center" && options.y !== "nearest")) return false;
			const parsed = syntaxTree(view.state).length;
			if (parsed >= range.head || (getDisplayMode(settings, "inline") !== "always" &&
				getDisplayMode(settings, "block") !== "always")) return false;
			controller.jump = {
				from: Math.max(parsed, view.viewport.from), pos: range.head,
				effect: EditorView.scrollIntoView(range, options),
				timer: window.setTimeout(controller.cancel, 1500),
			};
			// Include the gutter and scrollbar, which are outside contentDOM.
			for (const type of interrupts)
				view.dom.addEventListener(type, controller.cancel, { capture: true, passive: true });
			return false;
		}),
	});
}
