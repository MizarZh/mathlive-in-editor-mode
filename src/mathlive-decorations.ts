/** Build MathLive widget decorations from Markdown math syntax nodes. */
import { syntaxTree } from "@codemirror/language";
import { EditorState, RangeSetBuilder } from "@codemirror/state";
import { Decoration, DecorationSet } from "@codemirror/view";
import { getMathNavigationPositions } from "./math-boundaries";
import { MathLiveWidget } from "./mathlive-widget";
import type { Global, MathLiveEditorModePluginSettings } from "./settings-model";

export function buildMathLiveDecorations(
	state: EditorState,
	settings: MathLiveEditorModePluginSettings,
	global: Global,
	previous: DecorationSet = Decoration.none,
	firstChange = 0
): DecorationSet {
	if (!settings.display || (!settings.blockDisplay && !settings.inlineDisplay)) {
		return Decoration.none;
	}

	// Always consult the new parse: fences, delimiters and background parsing
	// can change which formulas exist far outside the edited line.
	const old = previous.iter();
	const builder = new RangeSetBuilder<Decoration>();
	let unchanged = true;
	let begin = -1;
	let isInline = false;
	const cursor = syntaxTree(state).cursor();
	do {
		const name = cursor.name;
		if (name.includes("formatting-math-begin")) {
			isInline = !name.includes("math-block");
			begin = cursor.from + (isInline ? 1 : 2);
			continue;
		}
		if (begin < 0 || !name.includes("formatting-math-end")) continue;
		const from = begin;
		const to = cursor.from;
		begin = -1;
		if (isInline ? !settings.inlineDisplay : !settings.blockDisplay) continue;

		// Reuse only at identical source coordinates. A block's side depends
		// on the character following its closing delimiter.
		const widget = old.value?.spec.widget as MathLiveWidget | undefined;
		if (unchanged && old.value && widget && widget.isInline === isInline &&
			widget.config.from === from && widget.config.to === to &&
			(isInline ? to : to + 2) < firstChange) {
			builder.add(old.from, old.to, old.value);
			old.next();
			continue;
		}

		unchanged = false;
		const positions = getMathNavigationPositions(state.doc, { from, to, isInline },
			settings.inlineWidgetPosition);
		const anchor = positions.decorationPosition;
		builder.add(anchor, anchor, Decoration.widget({
			widget: new MathLiveWidget({ from, to }, state.sliceDoc(from, to), settings, isInline, global),
			block: !isInline,
			side: positions.decorationSide,
		}));
	} while (cursor.next());

	return unchanged && !old.value ? previous : builder.finish();
}
