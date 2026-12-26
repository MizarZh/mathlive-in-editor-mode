import { activate } from "./activate";
import { inlineAnchor } from "./inline-placement";
/** CodeMirror navigation into MathLive widgets. */
import {
	EditorSelection,
	Prec,
	Extension,
} from "@codemirror/state";
import { EditorView, keymap, type KeyBinding } from "@codemirror/view";
import { getMathNavigationPositions } from "./math-boundaries";
import type { MathLiveEditorModePluginSettings } from "./settings-model";
import { enterBlock } from "./vertical-navigation";

type MathFieldEntry = {
	mfe: HTMLElement;
	from: number;
	to: number;
	isInline: boolean;
};

function isFocusInMathField(): boolean {
	const active = document.activeElement as HTMLElement | null;
	if (active?.closest?.("math-field")) return true;
	if (active?.getRootNode() instanceof ShadowRoot) {
		const host = (active.getRootNode() as ShadowRoot).host;
		if (host?.tagName === "MATH-FIELD") return true;
	}
	return false;
}

function getMathFieldEntries(view: EditorView): MathFieldEntry[] {
	const list = view.dom.querySelectorAll<HTMLElement>(
		"math-field[data-from][data-to], .obsidian-mathlive-codemirror-wrapper > .stat[data-from]"
	);
	const entries: MathFieldEntry[] = [];
	for (const mfe of Array.from(list)) {
		const from = parseInt(mfe.dataset.from ?? "", 10);
		const to = parseInt(mfe.dataset.to ?? "", 10);
		if (Number.isNaN(from) || Number.isNaN(to)) continue;
		const wrapper = mfe.closest(".obsidian-mathlive-codemirror-wrapper");
		const isInline = wrapper?.classList.contains("inline") ?? false;
		entries.push({ mfe, from, to, isInline });
	}
	return entries;
}

function horizontal(view: EditorView, right: boolean, settings: MathLiveEditorModePluginSettings): boolean {
	const { doc, selection } = view.state;
	for (const entry of getMathFieldEntries(view)) {
		const pos = getMathNavigationPositions(doc, entry, inlineAnchor(settings));
		if (selection.main.head !== (right ? pos.backwardBoundary : pos.forwardBoundary)) continue;
		const field = activate(entry.mfe);
		field.focus();
		field.position = right ? 0 : field.lastOffset;
		return true;
	}
	return false;
}

function vertical(view: EditorView, down: boolean): boolean {
	const { doc, selection } = view.state;
	const before = selection.main;
	const blocks = getMathFieldEntries(view).filter(entry => !entry.isInline);
	if (!blocks.length || !before.empty || selection.ranges.length > 1) return false;

	const line = doc.lineAt(before.head).number;
	const next = view.moveVertically(before, down);
	const nextLine = doc.lineAt(next.head).number;
	let skipped: number | undefined;
	let enteringSource = false;
	for (const entry of blocks) {
		const { owningPosition, forwardBoundary } = getMathNavigationPositions(doc, entry);
		const owner = doc.lineAt(owningPosition).number;
		if (!down) {
			// Only the first visual row after the field can enter it from below.
			if (line !== doc.lineAt(forwardBoundary).number || before.head < forwardBoundary) continue;
			if (next.head < before.head && next.head >= forwardBoundary) return false;
			return enterBlock(view, activate(entry.mfe), false);
		}

		// Walk wrapped source lines first. Text after $$ can share the source
		// line even though its visual position is below the field.
		const split = owningPosition === forwardBoundary;
		if (owner === line && (!split || before.head < owningPosition) &&
			(nextLine !== line || next.head === before.head || (split && next.head >= owningPosition))) {
			return enterBlock(view, activate(entry.mfe), true);
		}
		if (owner === nextLine && owner > line) enteringSource = true;
		if (owner > line && owner < nextLine && (skipped === undefined || owner < skipped)) {
			skipped = owner;
		}
	}

	// Live Preview can fold a formula into one replacement. Reveal the source
	// first, keeping the target column for the next vertical movement.
	if (skipped === undefined && !enteringSource) return false;
	const cursor = skipped === undefined ? next :
		EditorSelection.cursor(doc.line(skipped).from, 1, undefined, next.goalColumn);
	view.dispatch({ selection: selection.replaceRange(cursor), scrollIntoView: true });
	return true;
}

export function createMathNavigation(settings: MathLiveEditorModePluginSettings): Extension {
	function bind(key: string, move: (view: EditorView) => boolean): KeyBinding {
		return {
			key,
			run: view => settings.arrowKeyNavigation && !isFocusInMathField() && move(view),
		};
	}
	return Prec.highest(keymap.of([
		bind("ArrowRight", view => horizontal(view, true, settings)),
		bind("ArrowLeft", view => horizontal(view, false, settings)),
		bind("ArrowDown", view => vertical(view, true)),
		bind("ArrowUp", view => vertical(view, false)),
	]));
}
