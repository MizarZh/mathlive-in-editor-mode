import { parse } from "json5";

export type RuleKind = "macros" | "inlineShortcuts" | "keybindings";
export interface Rule {
	key: string;
	value: string;
}

// Keep comments, duplicate keys, multi-line strings and richer definitions
// in the source editor. Merely opening a setting must not serialize it.
export function readRules(kind: RuleKind, raw: string): Rule[] | null {
	if (!raw.trim()) return [];
	try {
		const data = parse(raw);
		const structure = raw.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, "");
		if (/\/[/*]/.test(structure)) return null;
		const rows: Rule[] = [];
		if (kind === "keybindings") {
			if (!Array.isArray(data)) return null;
			for (const item of data) {
				if (!item || typeof item.key !== "string" || typeof item.command !== "string" ||
					Object.keys(item).length !== 2) return null;
				rows.push({ key: item.key, value: item.command });
			}
		} else {
			if (!data || typeof data !== "object" || Array.isArray(data)) return null;
			for (const [key, value] of Object.entries(data)) {
				if (typeof value !== "string") return null;
				rows.push({ key, value });
			}
		}
		const expected = rows.length * (kind === "keybindings" ? 2 : 1);
		if (structure.split(":").length - 1 !== expected) return null;
		if (rows.some(row => /[\r\n]/.test(row.key + row.value))) return null;
		return rows;
	} catch {
		return null;
	}
}

export function serializeRules(kind: RuleKind, rows: Rule[]): string {
	const data = kind === "keybindings"
		? rows.map(({ key, value }) => ({ key, command: value }))
		: Object.fromEntries(rows.map(row => [row.key, row.value]));
	return JSON.stringify(data, null, 2);
}

export function ruleError(kind: RuleKind, rows: Rule[]): string {
	const keys = new Set<string>();
	for (const { key, value } of rows) {
		if (!key.trim() || !value.trim()) return "Fill in both fields or remove the unfinished row.";
		if (kind === "macros" && key.startsWith("\\")) return "Enter the macro name without the backslash.";
		if (keys.has(key)) return "Each row needs a different name or key combination.";
		keys.add(key);
	}
	return "";
}
