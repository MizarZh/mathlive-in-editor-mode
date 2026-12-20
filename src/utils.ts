import { parse as json5parse } from "json5";
import type { MacroDictionary } from "mathlive";

export function macroDefinition(name: string, value: unknown) {
	if (!/^[A-Za-z]+$/.test(name)) return null;
	const macro = typeof value === "string" ? { def: value } : value as { def?: unknown; args?: unknown };
	if (typeof macro?.def !== "string") return null;
	let required = 0;
	for (const match of macro.def.replace(/\\./g, "").matchAll(/#([1-9])/g)) {
		required = Math.max(required, Number(match[1]));
	}
	const args = Number(macro.args ?? required);
	if (!Number.isInteger(args) || args < required || args > 9) return null;
	return { def: macro.def, args };
}

export function macros2newcommands(macros: string): string {
	try {
		const result: string[] = [];
		for (const [name, value] of Object.entries(json5parse(macros) as MacroDictionary)) {
			const macro = macroDefinition(name, value);
			if (!macro) continue;
			const args = macro.args ? "[" + macro.args + "]" : "";
			result.push("\\newcommand{\\" + name + "}" + args + "{" + macro.def + "}");
		}
		return result.join("\n");
	} catch (e) {
		console.error(e);
		return "";
	}
}
