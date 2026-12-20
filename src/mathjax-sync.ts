import { finishRenderMath, loadMathJax, Notice, renderMath } from "obsidian";
import type { MacroDictionary } from "mathlive";
import { macroDefinition } from "./utils";

// Obsidian has no public macro removal API. Keep the version-dependent
// MathJax adapter here, and never register anything we cannot remove.
interface Parser {
	GetBrackets(name: string): string | null;
	GetArgument(name: string): string;
}
type Handler = (parser: Parser, name: string, body: string, args: number) => void;
interface CommandMap {
	lookup(name: string): object | undefined;
	add(name: string, entry: object): void;
	remove(name: string): void;
}
interface MathJaxHost {
	startup?: { document?: { inputJax?: {
		name: string;
		parseOptions?: { handlers?: {
			get(name: string): { contains(name: string): boolean };
			retrieve(name: string): CommandMap;
		} };
	}[] } };
	_?: { input?: { tex?: {
		Token?: { Macro?: new (name: string, fn: Handler, args?: unknown[]) => object };
		base?: { BaseMethods?: { default?: { Macro?: Handler } } };
	} } };
}

function registry() {
	const host = (window as Window & { MathJax?: MathJaxHost }).MathJax;
	const handlers = host?.startup?.document?.inputJax?.find(item => item.name === "TeX")?.parseOptions?.handlers;
	const tex = host?._?.input?.tex;
	const Macro = tex?.Token?.Macro;
	const expand = tex?.base?.BaseMethods?.default?.Macro;
	const commands = handlers?.retrieve?.("new-Command");
	const macros = handlers?.get?.("macro");
	if (typeof Macro !== "function" || typeof expand !== "function" ||
		typeof macros?.contains !== "function" || typeof commands?.lookup !== "function" ||
		typeof commands.add !== "function" || typeof commands.remove !== "function") return null;
	return { Macro, expand, commands, macros };
}

function refreshPreviews(names: Set<string>) {
	if (!names.size) return;
	for (const container of Array.from(document.querySelectorAll(".math > mjx-container"))) {
		const source = container.querySelector("mjx-math")?.getAttribute("data-latex");
		if (!source || !source.match(/\\[a-zA-Z]+/g)?.some(command => names.has(command.slice(1)))) continue;
		// Replaying a definition could overwrite another plugin's macros.
		if (/\\(?:def|gdef|let|newcommand|renewcommand|newenvironment|renewenvironment)\b/.test(source)) continue;
		try {
			container.replaceWith(renderMath(source, container.getAttribute("display") === "true"));
		} catch {
			// Keep the old preview if this expression is incomplete.
		}
	}
	void finishRenderMath();
}

export class MathJaxSync {
	private owned = new Map<string, { map: CommandMap; entry: object }>();
	private revision = 0;
	private signature?: string;

	private release() {
		const changed = new Set<string>();
		for (const [name, { map, entry }] of this.owned) {
			if (map.lookup(name) === entry) {
				map.remove(name);
				changed.add(name);
			}
		}
		this.owned.clear();
		return changed;
	}

	dispose() {
		this.revision++;
		this.signature = undefined;
		refreshPreviews(this.release());
	}

	async update(enabled: boolean, definitions: MacroDictionary | null) {
		if (!enabled) {
			this.dispose();
			return;
		}
		const signature = JSON.stringify(definitions);
		if (signature === this.signature) return;
		this.signature = signature;
		const revision = ++this.revision;
		try {
			await loadMathJax();
			if (revision !== this.revision) return;
			const api = registry();
			if (!api) throw new Error("Unsupported MathJax command registry");
			const { commands, macros, Macro, expand } = api;
			const changed = this.release();
			const skipped: string[] = [];
			const register = (name: string, entry: object) => {
				if (macros.contains(name) || commands.lookup(name)) {
					skipped.push(name);
					return;
				}
				commands.add(name, entry);
				this.owned.set(name, { map: commands, entry });
				changed.add(name);
			};
			// MathLive emits optional ID, correctness and lock markers.
			if (!Object.prototype.hasOwnProperty.call(definitions ?? {}, "placeholder")) {
				register("placeholder", new Macro("placeholder", (parser, name) => {
					for (let i = 0; i < 3; i++) {
						if (parser.GetBrackets(name) == null) break;
					}
					const body = parser.GetArgument(name);
					expand(parser, name, body.trim() ? "{" + body + "}" : "\\square", 0);
				}));
			}
			for (const [name, value] of Object.entries(definitions ?? {})) {
				const macro = macroDefinition(name, value);
				if (!macro) {
					skipped.push(name);
					continue;
				}
				register(name, new Macro(name, expand, [macro.def, macro.args]));
			}
			refreshPreviews(changed);
			if (skipped.length) new Notice("MathJax skipped existing or unsupported commands: " + skipped.join(", "));
		} catch (error) {
			if (revision !== this.revision) return;
			this.dispose();
			console.warn("MathLive macro sync failed", error);
			new Notice("MathJax sync is unavailable. Use Copy for MathJax instead.");
		}
	}
}
