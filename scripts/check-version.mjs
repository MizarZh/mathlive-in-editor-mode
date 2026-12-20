import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function readMetadata() {
	const read = path => JSON.parse(readFileSync(path, "utf8"));
	return {
		pkg: read("package.json"),
		manifest: read("manifest.json"),
		versions: read("versions.json"),
		changelog: readFileSync("CHANGELOG.md", "utf8").replaceAll("\r\n", "\n"),
	};
}

export function notesFor(changelog, version) {
	const sections = changelog.split(/^## /m).slice(1);
	const matches = sections.filter(section => section.split("\n", 1)[0].trim() === version);
	if (matches.length !== 1) throw new Error("Expected exactly one changelog section for " + version);
	const notes = matches[0].slice(matches[0].indexOf("\n") + 1).trim();
	if (!/^[-*] +\S/m.test(notes)) throw new Error("Add a release note under ## " + version);
	return notes;
}

export function validate({ pkg, manifest, versions, changelog }, tag = pkg.version) {
	if (!stable.test(tag) || tag !== pkg.version || tag !== manifest.version) {
		throw new Error("Use matching X.Y.Z versions in the tag, package.json and manifest.json.");
	}
	if (pkg.name !== manifest.id || !stable.test(manifest.minAppVersion) ||
		versions[tag] !== manifest.minAppVersion) {
		throw new Error("Check the plugin ID and the minimum Obsidian version in versions.json.");
	}
	return notesFor(changelog, tag);
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const data = readMetadata();
	const args = process.argv.slice(2);
	if (args.length === 0) {
		validate(data);
		console.log("Version metadata and changelog match " + data.pkg.version);
	} else if (args.length === 2 && args[0] === "--tag") {
		console.log(validate(data, args[1]));
	} else {
		throw new Error("Usage: node scripts/check-version.mjs [--tag X.Y.Z]");
	}
}
