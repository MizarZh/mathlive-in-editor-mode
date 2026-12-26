import { getDisplayMode } from "./display-mode";
import { syntaxTree } from "@codemirror/language";
import { Extension, StateField, Transaction } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView } from "@codemirror/view";
import { buildMathLiveDecorations } from "./mathlive-decorations";
import { mathLiveInputTransaction } from "./mathlive-input-sync";
import { MathLiveWidget } from "./mathlive-widget";
import { onDemandEditing, showEquation } from "./on-demand";
import { createMathNavigation } from "./editor-math-navigation";
import { preservePreviewJump } from "./preview-jump";
import {
	mathLiveSettingsChanged,
	trackMathLiveEditorViews,
} from "./editor-refresh";
import type { Global, MathLiveEditorModePluginSettings } from "./settings-model";

export const mathliveListFieldWrapper = (
	settings: MathLiveEditorModePluginSettings,
	global: Global
): Extension => {
	// Selection changes only update the temporary field. Persistent fields
	// keep their DOM and focus when another type uses on-demand editing.
	const field = (temporary: boolean) => StateField.define<DecorationSet>({
		create(state) {
			return temporary ? Decoration.none : buildMathLiveDecorations(state, settings, global);
		},
		update(oldState, transaction: Transaction) {
			const settingsChanged = transaction.effects.some(effect => effect.is(mathLiveSettingsChanged));
			if (temporary && (settingsChanged || transaction.state.readOnly ||
				(getDisplayMode(settings, "inline") !== "demand" &&
				getDisplayMode(settings, "block") !== "demand"))) return Decoration.none;
			let firstChange = transaction.startState.doc.length + 1;
			transaction.changes.iterChangedRanges((from) => {
				firstChange = Math.min(firstChange, from);
			});
			if (transaction.annotation(mathLiveInputTransaction)) {
				const mappedWidgets = new Set<MathLiveWidget>();
				// Left inline fields are anchored one character before their source.
				oldState.between(Math.max(0, firstChange - 1), transaction.startState.doc.length, (_from, _to, decoration) => {
					const widget = decoration.spec.widget;
					if (!(widget instanceof MathLiveWidget) || mappedWidgets.has(widget)) return;
					mappedWidgets.add(widget);
					widget.mapSourceRange(transaction.changes);
				});
				return oldState.map(transaction.changes);
			}
			if (temporary) {
				const request = transaction.effects.find(effect => effect.is(showEquation));
				const { state, selection } = transaction;
				if (request) {
					const pos = request.value;
					if (pos === null) return Decoration.none;
					return buildMathLiveDecorations(state, settings, global, undefined, 0, { from: pos, to: pos });
				}
				if (!selection && !transaction.docChanged) return oldState;
				if (state.selection.ranges.length !== 1 || (!selection && !oldState.size)) return Decoration.none;
				if (!transaction.docChanged && oldState.size &&
					syntaxTree(transaction.startState) === syntaxTree(state)) {
					const active = oldState.iter().value?.spec.widget as MathLiveWidget | undefined;
					if (active && active.config.from <= state.selection.main.from &&
						active.config.to >= state.selection.main.to) return oldState;
				}
				return buildMathLiveDecorations(state, settings, global, oldState, firstChange, state.selection.main);
			}
			const syntaxTreeChanged =
				syntaxTree(transaction.startState) !== syntaxTree(transaction.state);
			if (!transaction.docChanged && !settingsChanged && !syntaxTreeChanged) {
				return oldState;
			}
			return buildMathLiveDecorations(transaction.state, settings, global,
				settingsChanged ? undefined : oldState, firstChange);
		},
		provide: f => EditorView.decorations.from(f),
	});
	const persistent = field(false);
	const temporary = field(true);
	return [persistent, temporary, preservePreviewJump(persistent, settings), createMathNavigation(settings),
		trackMathLiveEditorViews, onDemandEditing(settings, temporary)];
};
