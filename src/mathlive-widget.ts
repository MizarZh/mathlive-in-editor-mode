import { scrollMounts, cancelPending, releaseField } from "./scroll-mount";
import { inlineAnchor, panelPosition } from "./inline-placement";
import { getDisplayMode } from "./display-mode";
import { ChangeDesc, EditorSelection } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import { MathfieldElement } from "mathlive";
import type { MathLiveEditorModePluginSettings, Global } from "./settings-model";
import { getMathNavigationPositions } from "./math-boundaries";
import { alignEditorCaret, fieldCaretX } from "./vertical-navigation";
import { applyMathLiveSettings } from "./mathlive-settings-applier";
import {
	disposeMathLiveInputSync,
	setupMathLiveInputSync,
} from "./mathlive-input-sync";
import {
	dismissOpenMathLiveMenu,
	disposeMathLiveMenuDismissal,
	setupMathLiveMenuDismissal,
} from "./mathlive-menu-controller";
import {
	configureTouchKeyboard,
	setupBackslashCommandInput,
	setupKeyboardCollapseButton,
	setupTouchKeyboard,
} from "./touch-keyboard-controller";
interface WidgetConfig {
	from: number;
	to: number;
}

function placeSelectionAfterBlockWidget(view: EditorView, widgetDom: HTMLElement): void {
	let nextLine = widgetDom.nextElementSibling;
	while (nextLine && !nextLine.classList.contains("cm-line")) {
		nextLine = nextLine.nextElementSibling;
	}
	if (!nextLine) return;

	const rootSelection = (view.root as DocumentOrShadowRoot & {
		getSelection?: () => Selection | null;
	}).getSelection?.();
	const selection = rootSelection ?? view.dom.ownerDocument.getSelection();
	if (!selection) return;
	const range = view.dom.ownerDocument.createRange();
	range.selectNodeContents(nextLine);
	range.collapse(true);
	selection.removeAllRanges();
	selection.addRange(range);
}

// CodeMirror can keep the field and its listeners while replacing the widget.
const fieldOwners = new WeakMap<MathfieldElement, MathLiveWidget>();

// The DOM can outlive its original widget when CodeMirror calls updateDOM.
const wrapperCleanups = new WeakMap<HTMLElement, () => void>();

// saveSettings replaces parsedSettings even for display-only changes.
const appliedSettings = new WeakMap<MathfieldElement, Global["parsedSettings"]>();

export class MathLiveWidget extends WidgetType {
	equation: string;
	config: WidgetConfig;
	settings: MathLiveEditorModePluginSettings;
	isInline: boolean;
	global: Global;
	private mathfield?: WeakRef<MathfieldElement>;

	constructor(
		config: WidgetConfig,
		equation: string,
		settings: MathLiveEditorModePluginSettings,
		isInline: boolean,
		global: Global
	) {
		super();
		this.config = config;
		this.equation = equation;
		this.settings = settings;
		this.isInline = isInline;
		this.global = global;
	}
	toDOM(view: EditorView): HTMLElement {
		const div = view.dom.ownerDocument.createElement("div");
		div.addClass("obsidian-mathlive-codemirror-wrapper");
		div.addClass("cm-line");
		if (this.hasPreview()) {
			scrollMounts(view).mount(div, this.equation, this.isInline, this.previewBefore(),
				() => this.mount(view, div));
		} else {
			this.mount(view, div);
		}
		return div;
	}

	private hasPreview() {
		return getDisplayMode(this.settings, this.isInline ? "inline" : "block") === "always";
	}

	private previewBefore() {
		return !this.isInline || inlineAnchor(this.settings) === "right";
	}

	private mount(view: EditorView, div: HTMLDivElement) {
		const mfe = div.ownerDocument.createElement("math-field") as MathfieldElement;
		this.mathfield = new WeakRef(mfe);
		fieldOwners.set(mfe, this);

		setupMathLiveMenuDismissal(mfe);
		mfe.defaultMode = this.isInline ? "inline-math" : "math";
		mfe.addClass("obsidian-mathlive-codemirror-math-field");
		mfe.setValue(this.equation);
		mfe.dataset.from = `${this.config.from}`;
		mfe.dataset.to = `${this.config.to}`;
		setupBackslashCommandInput(mfe);
		setupTouchKeyboard(mfe, this.settings, this.isInline);

		// have to put them in setTimeout, mfe is somehow not initialized
		let initializationTimeout: number | null = window.setTimeout(() => {
			initializationTimeout = null;
			if (!mfe.isConnected) return;

			applyMathLiveSettings(mfe, this.settings, this.global);
			configureTouchKeyboard(mfe, this.settings, this.isInline);
			appliedSettings.set(mfe, this.global.parsedSettings);

			// Add the collapse action to the MathLive keyboard toolbar.
			setupKeyboardCollapseButton(mfe);
		}, 0);

		// Reconnected fields may keep the DOM dataset but lose MathLive's
		// non-attribute options. Only restore rules after a real unmount.
		let disconnected = false;
		const onUnmount = () => { disconnected = true; };
		const onMount = () => {
			if (!disconnected || !mfe.isConnected || !fieldOwners.has(mfe)) return;
			disconnected = false;
			delete mfe.dataset.macros;
			delete mfe.dataset.shortcuts;
			delete mfe.dataset.keybindings;
			applyMathLiveSettings(mfe, this.settings, this.global);
		};
		mfe.addEventListener("unmount", onUnmount);
		mfe.addEventListener("mount", onMount);
		this.style(mfe, div);
		setupMathLiveInputSync({
			mfe,
			view,
			settings: this.settings,
			initialValue: this.equation,
			getSource: () => fieldOwners.get(mfe),
		});

		// Arrow keys at boundaries: exit to LaTeX (on wrapper, capture phase, so we run before MathLive)
		const exitToEditor = (
			cursorPos: number,
			assoc = 0,
			placeAfterBlock = false
		) => {
			const docLen = view.state.doc.length;
			if (cursorPos < 0 || cursorPos > docLen) return;
			view.focus();
			view.dispatch({ selection: EditorSelection.cursor(cursorPos, assoc) });
			if (placeAfterBlock) {
				placeSelectionAfterBlockWidget(view, div);
				view.requestMeasure({
					read: () => null,
					write: () => {
						if (
							div.isConnected && view.hasFocus &&
							view.state.selection.main.head === cursorPos
						) placeSelectionAfterBlockWidget(view, div);
					},
					key: div,
				});
			}
		};
		const currentPositions = () => getMathNavigationPositions(view.state.doc, {
			from: Number(mfe.dataset.from),
			to: Number(mfe.dataset.to),
			isInline: this.isInline,
		}, inlineAnchor(this.settings));

		// Wait for MathLive to exhaust internal rows (fractions, matrices, etc.).
		let verticalKey: string | undefined;
		const resetVerticalKey = () => { verticalKey = undefined; };
		mfe.addEventListener("keyup", resetVerticalKey, true);
		mfe.addEventListener("blur", resetVerticalKey);
		mfe.addEventListener("move-out", (event) => {
			const direction = event.detail.direction;
			const down = direction === "downward";
			if (direction !== "upward" && !down) return;
			if (verticalKey !== (down ? "ArrowDown" : "ArrowUp")) return;
			event.preventDefault();
			const x = fieldCaretX(mfe);
			// A deferred edit can change the closing delimiter position on blur.
			if (mfe.dataset.hasUnsavedChanges === "true") mfe.blur();
			const positions = currentPositions();
			const boundary = down ? positions.forwardBoundary : positions.backwardBoundary;
			const afterBlock = down && boundary === positions.decorationPosition;
			exitToEditor(boundary, afterBlock ? 1 : 0, afterBlock);
			if (x !== undefined) alignEditorCaret(view, boundary, x, down);
		});
		const onKeyDown = (ev: KeyboardEvent) => {
			verticalKey = undefined;
			if (document.activeElement !== mfe && !mfe.contains(document.activeElement)) return;
			if (!this.settings.arrowKeyNavigation || ev.isComposing || ev.shiftKey ||
				ev.altKey || ev.metaKey || ev.ctrlKey) return;
			if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight" &&
				ev.key !== "ArrowUp" && ev.key !== "ArrowDown") return;
			if (!this.isInline && (ev.key === "ArrowUp" || ev.key === "ArrowDown")) {
				verticalKey = ev.key;
				return;
			}
			const positions = currentPositions();
			const atStart = mfe.position === 0;
			const atEnd = mfe.position === mfe.lastOffset;
			const rightInline = this.isInline &&
				inlineAnchor(this.settings) === "right";
			const exitsAfterBlock = !this.isInline &&
				positions.forwardBoundary === positions.decorationPosition;
			if (ev.key === "ArrowLeft" && atStart) {
				ev.preventDefault();
				ev.stopPropagation();
				exitToEditor(positions.backwardBoundary, rightInline ? -1 : 0);
				return;
			}
			if (ev.key === "ArrowRight" && atEnd) {
				ev.preventDefault();
				ev.stopPropagation();
				exitToEditor(
					positions.forwardBoundary,
					rightInline || exitsAfterBlock ? 1 : 0,
					exitsAfterBlock
				);
				return;
			}

			// Inline fields retain their existing delimiter-relative exits.
			if (mfe.getElementInfo(mfe.position)?.depth !== 0) return;
			if (ev.key === "ArrowUp" || ev.key === "ArrowDown") {
				ev.preventDefault();
				ev.stopPropagation();
				const down = ev.key === "ArrowDown";
				exitToEditor(down ? positions.forwardBoundary : positions.backwardBoundary,
					rightInline ? (down ? 1 : -1) : 0);
			}

		};
		div.addEventListener("keydown", onKeyDown, true);
		wrapperCleanups.set(div, () => {
			if (initializationTimeout !== null) window.clearTimeout(initializationTimeout);
			div.removeEventListener("keydown", onKeyDown, true);
			mfe.removeEventListener("unmount", onUnmount);
			mfe.removeEventListener("mount", onMount);
			releaseField(view, mfe);
		});

		div.appendChild(mfe);
		return mfe;
	}
	updateDOM(dom: HTMLElement, view: EditorView): boolean {
		// editor -> mfe
		const mfe = dom.getElementsByTagName(
			"math-field"
		)[0] as MathfieldElement;

		if (!mfe?.isConnected || fieldOwners.get(mfe)?.isInline !== this.isInline) return false;
		this.mathfield = new WeakRef(mfe);
		fieldOwners.set(mfe, this);
		if (appliedSettings.get(mfe) !== this.global.parsedSettings) {
			applyMathLiveSettings(mfe, this.settings, this.global);
			configureTouchKeyboard(mfe, this.settings, this.isInline);
			this.style(mfe, dom as HTMLDivElement);
			appliedSettings.set(mfe, this.global.parsedSettings);
		}

		mfe.dataset.from = `${this.config.from}`;
		mfe.dataset.to = `${this.config.to}`;

		// Only update value when not focused and value differs (avoid interrupting input)
		const isFocused = document.activeElement === mfe ||
			(document.activeElement instanceof Node && mfe.contains(document.activeElement));
		if (!isFocused && mfe.value !== this.equation) {
			mfe.setValue(this.equation);
		}

		if (this.hasPreview()) {
			scrollMounts(view).observe(mfe, this.equation, this.isInline, this.previewBefore());
		} else {
			releaseField(view, mfe);
		}
		return true;
	}
	destroy(dom: HTMLElement): void {
		cancelPending(dom);
		wrapperCleanups.get(dom)?.();
		wrapperCleanups.delete(dom);
		const mfe = dom.querySelector<MathfieldElement>("math-field");
		if (!mfe) return;
		if (this.mathfield?.deref() === mfe) this.mathfield = undefined;
		fieldOwners.delete(mfe);
		appliedSettings.delete(mfe);
		dismissOpenMathLiveMenu(mfe);
		disposeMathLiveMenuDismissal(mfe);
		disposeMathLiveInputSync(mfe);
		mfe.blur();
		mfe.dataset.macros = "";
		mfe.dataset.shortcuts = "";
		// Obsidian can retain the detached line through its MathJax preview.
		mfe.remove();
	}
	mapSourceRange(changes: ChangeDesc): void {
		this.config = {
			from: changes.mapPos(this.config.from, -1),
			to: changes.mapPos(this.config.to, 1),
		};
		const field = this.mathfield?.deref();
		if (field?.isConnected && fieldOwners.get(field) === this) {
			field.dataset.from = String(this.config.from);
			field.dataset.to = String(this.config.to);
		}
	}
	style(mfe: MathfieldElement, div: HTMLDivElement) {
		const mode = getDisplayMode(this.settings, this.isInline ? "inline" : "block");
		const panel = this.isInline && panelPosition(this.settings);
		if (panel) div.dataset.panel = panel;
		else delete div.dataset.panel;
		div.classList.toggle("inline", this.isInline);
		div.classList.toggle("mathlive-centered", !this.isInline && this.settings.blockAlignment === "center");
		div.classList.toggle("hidden", mode === "native" || mode === "hidden");
		div.classList.toggle("mathlive-temporary", mode === "demand");
		this.changeCSSClass(this.isInline ? this.settings.inlineKeyboardIcon : this.settings.blockKeyboardIcon,
			mfe, "hide-keyboard");
		this.changeCSSClass(this.isInline ? this.settings.inlineMenuIcon : this.settings.blockMenuIcon,
			mfe, "hide-menu");
	}

	changeCSSClass(c: boolean, elem: HTMLElement, className: string) {
		if (c) {
			elem.removeClass(className);
		} else {
			elem.addClass(className);
		}
	}

	eq(other: MathLiveWidget): boolean {
		if (
			!this.isInline || !other.isInline ||
			this.config.from !== other.config.from ||
			this.equation === other.equation
		) return false;

		let active = document.activeElement;
		if (active?.getRootNode() instanceof ShadowRoot) {
			active = (active.getRootNode() as ShadowRoot).host;
		}
		if (!(active instanceof HTMLElement) || active.tagName !== "MATH-FIELD") {
			return false;
		}

		return parseInt(active.dataset.from ?? "", 10) === this.config.from;
	}
}
