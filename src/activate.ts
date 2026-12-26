import type { MathfieldElement } from "mathlive";

// Navigation and scroll placeholders can enter a field before a pointer event.
export const activations = new WeakMap<HTMLElement, (event?: MouseEvent) => MathfieldElement>();

export function activate(node: HTMLElement): MathfieldElement {
	return activations.get(node)?.() ?? node as MathfieldElement;
}
