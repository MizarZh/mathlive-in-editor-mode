import { inlineAnchor } from "./inline-placement";
import { getDisplayMode } from "./display-mode";
/** Build MathLive widget decorations from Markdown math syntax nodes. */
import { syntaxTree } from "@codemirror/language";
import { EditorState, RangeSetBuilder } from "@codemirror/state";
import { Decoration, DecorationSet } from "@codemirror/view";
import { getMathNavigationPositions } from "./math-boundaries";
import { MathLiveWidget } from "./mathlive-widget";
import type { Global, MathLiveEditorModePluginSettings } from "./settings-model";

// Only trust a prefix when the exact same parser nodes supplied its widgets.
// Mapped decorations from MathLive input may not reflect a complete parse.
type Parse = ReturnType<typeof syntaxTree>;
const parsedSets = new WeakMap<DecorationSet, Parse>();

function sharedPrefix(tree: Parse, previous: Parse | undefined, limit: number) {
	if (!previous || !tree.children || tree.type !== previous.type) return 0;
	let end = 0;
	for (let i = 0; i < tree.children.length; i++) {
		const start = tree.positions[i];
		const child = tree.children[i];
		if (!child || start === undefined) break;
		if (start >= limit || start !== previous.positions[i] ||
			tree.children[i] !== previous.children[i]) break;
		end = Math.min(limit, start + child.length);
	}
	return end;
}

export function buildMathLiveDecorations(
	state: EditorState,
	settings: MathLiveEditorModePluginSettings,
	global: Global,
	previous: DecorationSet = Decoration.none,
	firstChange = 0,
	target: { from: number; to: number } | null = null
): DecorationSet {
	// Permanent and temporary fields live in separate decoration sets.
	const matches = (mode: ReturnType<typeof getDisplayMode>) =>
		target ? mode === "demand" : mode === "always" || mode === "only";
	const inline = matches(getDisplayMode(settings, "inline"));
	const block = matches(getDisplayMode(settings, "block"));
	if (!inline && !block) return Decoration.none;

	// Temporary fields only need the delimiter pair around the selection.
	// Walk back from the preceding token (including gaps such as blank lines
	// inside a block). A closer before the selection rules out a match.
	const tree = syntaxTree(state);
	const cursor = tree.cursor();
	if (target) {
		if (!cursor.childBefore(target.from)) return Decoration.none;
		while (cursor.childBefore(target.from)) { /* descend to the preceding leaf */ }
		while (!cursor.name.includes("formatting-math-begin")) {
			if (cursor.name.includes("formatting-math-end") || !cursor.prev()) return Decoration.none;
		}
	}

	// Persistent fields must still follow the complete parse, since changing a
	// fence or a delimiter can affect other lines.
	let resume = 0;
	if (!target && previous.size) {
		const end = sharedPrefix(tree, parsedSets.get(previous), firstChange);
		// Resume at an opener, never in the middle of a multiline equation.
		// Leave room for a block's closing delimiter and its following character.
		if (end > 3 && cursor.childBefore(end - 2)) {
			while (cursor.childBefore(end - 2)) { /* descend */ }
			while (!cursor.name.includes("formatting-math-begin") && cursor.prev()) { /* seek */ }
			resume = cursor.from;
		}
	}
	const old = previous.iter();
	const builder = new RangeSetBuilder<Decoration>();
	while (old.value && old.value.spec.widget.config.to < resume) {
		builder.add(old.from, old.to, old.value);
		old.next();
	}
	let unchanged = true;
	let begin = -1;
	let isInline = false;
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
		if (target) {
			if (from > target.from) break;
			if (target.to > to) return Decoration.none;
		}
		if (isInline ? !inline : !block) {
			if (target) return Decoration.none;
			continue;
		}

		// Reuse only at identical source coordinates. A block's side depends
		// on the character following its closing delimiter.
		const widget = old.value?.spec.widget as MathLiveWidget | undefined;
		if (unchanged && old.value && widget && widget.isInline === isInline &&
			widget.config.from === from && widget.config.to === to &&
			(isInline ? to : to + 2) < firstChange) {
			if (target) return previous;
			builder.add(old.from, old.to, old.value);
			old.next();
			continue;
		}

		unchanged = false;
		const positions = getMathNavigationPositions(state.doc, { from, to, isInline },
			inlineAnchor(settings));
		const anchor = positions.decorationPosition;
		builder.add(anchor, anchor, Decoration.widget({
			widget: new MathLiveWidget({ from, to }, state.sliceDoc(from, to), settings, isInline, global),
			block: !isInline,
			side: positions.decorationSide,
		}));
		if (target) break;
	} while (cursor.next());

	const result = unchanged && !old.value ? previous : builder.finish();
	if (!target && result.size) parsedSets.set(result, tree);
	return result;
}
