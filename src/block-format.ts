/** Place MathLive's serialized LaTeX between the existing block's padding. */
export function preserveBlockPadding(original: string, latex: string): string {
	if (latex === original) return original;
	const leadingLength = original.length - original.trimStart().length;
	if (leadingLength === original.length) {
		// A blank multiline block has no body to mark the split. Start on
		// its first interior line and preserve every character of padding.
		const indentation = original.match(/^[^\S\r\n]*(?:\r\n|[\r\n])[^\S\r\n]*/)?.[0] ?? original;
		return indentation + latex + original.slice(indentation.length);
	}
	return original.slice(0, leadingLength) + latex + original.slice(original.trimEnd().length);
}
