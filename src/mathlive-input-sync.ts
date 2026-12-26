import { inlineAnchor } from "./inline-placement";
import { Annotation } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { MathfieldElement } from "mathlive";
import { finishRenderMath, renderMath } from "obsidian";
import { preserveBlockPadding } from "./block-format";
import { dismissOpenMathLiveMenu, getOpenMenus } from "./mathlive-menu-controller";
import type { MathLiveEditorModePluginSettings } from "./settings-model";

interface InputSyncOptions {
	mfe: MathfieldElement;
	view: EditorView;
	settings: MathLiveEditorModePluginSettings;
	initialValue: string;
	getSource: () => {
		config: { from: number; to: number };
		equation: string;
		isInline: boolean;
	} | undefined;
}

export const mathLiveInputTransaction = Annotation.define<boolean>();

type CodeMirrorInputState = { composing: number };
type InputSyncCleanup = () => void;

const inputSyncCleanups = new WeakMap<MathfieldElement, InputSyncCleanup>();

function getCodeMirrorInputState(view: EditorView): CodeMirrorInputState | undefined {
	return (view as unknown as {
		inputState?: CodeMirrorInputState;
	}).inputState;
}

export function disposeMathLiveInputSync(mfe: MathfieldElement): void {
	inputSyncCleanups.get(mfe)?.();
}

function findPrecedingInlineMath(mfe: MathfieldElement): HTMLElement | null {
	const wrapper = mfe.closest(".obsidian-mathlive-codemirror-wrapper");
	const line = wrapper?.parentElement?.closest(".cm-line");
	if (!wrapper || !line) return null;

	let preceding: HTMLElement | null = null;
	for (const math of Array.from(line.querySelectorAll<HTMLElement>("span.math"))) {
		if (math.compareDocumentPosition(wrapper) & Node.DOCUMENT_POSITION_FOLLOWING) {
			preceding = math;
		}
	}
	return preceding;
}

function refreshInlineMath(math: HTMLElement | null, source: string): void {
	if (!math?.isConnected) return;
	try {
		const rendered = renderMath(source, false);
		// Preserve the MathJax container targeted by the preview visibility rules.
		math.replaceChildren(rendered);
		void finishRenderMath();
	} catch {
		// Partial LaTeX can be temporarily invalid while the user is typing.
	}
}

export function setupMathLiveInputSync(options: InputSyncOptions): void {
	disposeMathLiveInputSync(options.mfe);
	const {
		mfe,
		view,
		settings,
		initialValue,
		getSource,
	} = options;
	// A rendered callout can replace the focused field. Ordinary blocks need
	// native Live Preview updates, which Obsidian skips while composing.
	const needsGuard = () => {
		const source = getSource();
		if (!source) return false;
		if (source.isInline) return inlineAnchor(settings) === "right";
		const { doc } = view.state;
		const { from } = source.config;
		return from <= doc.length && /^\s*>/.test(doc.sliceString(doc.lineAt(from).from, from));
	};
	let editInitialValue = initialValue;
	mfe.dataset.initialValue = editInitialValue;
	let focusedPreviousComposing: number | undefined;
	const beginCompositionGuard = () => {
		editInitialValue = getSource()?.equation ?? mfe.value;
		mfe.dataset.initialValue = editInitialValue;
		if (!needsGuard() || focusedPreviousComposing !== undefined) return;
		const inputState = getCodeMirrorInputState(view);
		if (!inputState) return;
		focusedPreviousComposing = inputState.composing;
		inputState.composing = 1;
	};
	const endCompositionGuard = () => {
		if (focusedPreviousComposing === undefined) return;
		const inputState = getCodeMirrorInputState(view);
		if (inputState) inputState.composing = focusedPreviousComposing;
		focusedPreviousComposing = undefined;
	};
	mfe.addEventListener("focus", beginCompositionGuard);
	mfe.addEventListener("blur", endCompositionGuard);

	const dispatchChange = (newValue: string) => {
		const source = getSource();
		if (!source || source.equation === newValue || !mfe.isConnected) return;
		const { from, to } = source.config;
		const doc = view.state.doc;
		const delimiter = source.isInline ? "$" : "$$";
		// Never apply a delayed field event to an unrelated Markdown range.
		if (from !== Number(mfe.dataset.from) || to !== Number(mfe.dataset.to) ||
			from < delimiter.length || to < from || to + delimiter.length > doc.length ||
			doc.sliceString(from - delimiter.length, to + delimiter.length) !==
				delimiter + source.equation + delimiter) return;
		const preserveWidgetDom = needsGuard();
		const refreshInlinePreview = source.isInline && preserveWidgetDom;
		const inputState = preserveWidgetDom ? getCodeMirrorInputState(view) : undefined;
		const previousComposing = inputState?.composing;
		const inlineMath = refreshInlinePreview ? findPrecedingInlineMath(mfe) : null;
		if (preserveWidgetDom && inputState) inputState.composing = 1;
		try {
			// MathLive menu callbacks still reference this field after changing its value.
			view.dispatch({
				changes: { from, to, insert: newValue },
				annotations: mathLiveInputTransaction.of(true),
			});
			source.equation = newValue;
		} finally {
			if (preserveWidgetDom && inputState && previousComposing !== undefined) {
				inputState.composing = previousComposing;
			}
		}
		if (refreshInlinePreview) refreshInlineMath(inlineMath, newValue);
	};

	const syncFieldValue = (value: string) => {
		// Reuse the focus snapshot even after an edit clears the formula.
		const newValue = settings.preserveBlockFormat && getSource()?.isInline === false
			? preserveBlockPadding(editInitialValue, value)
			: value;
		dispatchChange(newValue);
	};

	const onInput = (event: InputEvent) => {
		const target = event.target as MathfieldElement;
		if (settings.immediateUpdate) {
			syncFieldValue(target.value);
			mfe.dataset.hasUnsavedChanges = "false";
		} else {
			mfe.dataset.hasUnsavedChanges = "true";
		}
	};
	mfe.addEventListener("input", onInput);

	const onDeferredBlur = () => {
		if (mfe.dataset.hasUnsavedChanges !== "true") return;
		syncFieldValue(mfe.value);
		mfe.dataset.hasUnsavedChanges = "false";
	};
	mfe.addEventListener("blur", onDeferredBlur);

	const onKeydown = (event: KeyboardEvent) => {
		// Leave IME and command completion alone. Obsidian may already have consumed Escape.
		if (event.key !== "Escape" || event.isComposing ||
			mfe.mode === "latex") return;
		if (event.defaultPrevented && (mfe.ownerDocument.activeElement !== mfe ||
			mfe.ownerDocument.querySelector(".modal-container,.suggestion-container"))) return;
		if (getOpenMenus(mfe).length) {
			dismissOpenMathLiveMenu(mfe);
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		const from = parseInt(mfe.dataset.from ?? "", 10);
		const to = parseInt(mfe.dataset.to ?? "", 10);
		if (
			!Number.isNaN(from) && !Number.isNaN(to) && from >= 0 &&
			to >= from && to <= view.state.doc.length &&
			view.state.doc.sliceString(from, to) !== editInitialValue
		) {
			dispatchChange(editInitialValue);
		}
		mfe.setValue(editInitialValue);
		mfe.dataset.hasUnsavedChanges = "false";
		mfe.blur();
		event.preventDefault();
		event.stopPropagation();
	};
	// Cancel before MathLive switches the field from math to LaTeX mode.
	mfe.addEventListener("keydown", onKeydown, true);

	const cleanup = () => {
		if (inputSyncCleanups.get(mfe) !== cleanup) return;
		inputSyncCleanups.delete(mfe);
		mfe.removeEventListener("focus", beginCompositionGuard);
		mfe.removeEventListener("blur", endCompositionGuard);
		mfe.removeEventListener("input", onInput);
		mfe.removeEventListener("blur", onDeferredBlur);
		mfe.removeEventListener("keydown", onKeydown, true);
		endCompositionGuard();
	};
	inputSyncCleanups.set(mfe, cleanup);
}
