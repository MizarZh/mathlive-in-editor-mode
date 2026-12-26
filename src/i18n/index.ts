import { en, type Messages } from "./en";
import { zhCN } from "./zhCN";
import { zhTW } from "./zhTW";
import { ja } from "./ja";
import { ko } from "./ko";
import { fr } from "./fr";
import { de } from "./de";
import { es } from "./es";
import { he } from "./he";

export const languages = { en, "zh-cn": zhCN, "zh-tw": zhTW, ja, ko, de, es, fr, he };
type Locale = keyof typeof languages;

export function resolveLocale(tag: string): Locale {
	const [base, ...parts] = tag.trim().toLowerCase().split(/[-_]/);
	if (base === "zh") {
		if (parts.includes("hans")) return "zh-cn";
		return parts.some(p => ["hant", "tw", "hk", "mo"].includes(p)) ? "zh-tw" : "zh-cn";
	}
	if (base === "iw") return "he";
	return base && Object.prototype.hasOwnProperty.call(languages, base) ? base as Locale : "en";
}

export let t: Messages = en;
export let locale: Locale = "en";

export function setLanguage(tag: string) {
	locale = resolveLocale(tag);
	t = languages[locale];
	return locale;
}
