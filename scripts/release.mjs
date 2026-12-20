import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { notesFor, readMetadata, validate } from "./check-version.mjs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const json = data => JSON.stringify(data, null, "\t") + "\n";

export function prepare(data, bump) {
	validate(data);
	const parts = data.pkg.version.split(".").map(Number);
	const index = ["major", "minor", "patch"].indexOf(bump);
	if (index < 0) throw new Error("Usage: pnpm release patch|minor|major");
	parts[index]++;
	parts.fill(0, index + 1);
	const version = parts.join(".");
	if (Object.hasOwn(data.versions, version)) throw new Error("Version already recorded: " + version);
	notesFor(data.changelog, "Unreleased");
	const next = {
		pkg: { ...data.pkg, version },
		manifest: { ...data.manifest, version },
		versions: { ...data.versions, [version]: data.manifest.minAppVersion },
		changelog: data.changelog.replace(/^## Unreleased[ \t]*$/m, "## Unreleased\n\n## " + version),
	};
	validate(next);
	return next;
}

function release(bump) {
	if (git("branch", "--show-current") !== "master" || git("status", "--porcelain")) {
		throw new Error("Start on master with a clean working tree.");
	}
	const next = prepare(readMetadata(), bump);
	const version = next.pkg.version;
	if (git("tag", "--list", version, "v" + version)) throw new Error("Tag already exists: " + version);

	const files = {
		"package.json": json(next.pkg),
		"manifest.json": json(next.manifest),
		"versions.json": json(next.versions),
		"CHANGELOG.md": next.changelog,
	};
	const paths = Object.keys(files);
	const original = new Map(paths.map(path => [path, readFileSync(path, "utf8")]));
	const head = git("rev-parse", "HEAD");
	try {
		for (const path of paths) writeFileSync(path, files[path]);
		execFileSync("pnpm", ["check"], { stdio: "inherit" });
		if (git("rev-parse", "HEAD") !== head || git("branch", "--show-current") !== "master" ||
			paths.some(path => readFileSync(path, "utf8") !== files[path])) {
			throw new Error("Release inputs changed during checks.");
		}
		git("commit", "--only", "-m", "chore(release): " + version, "--", ...paths);
	} catch (error) {
		// Leave edits by the maintainer or a Git hook intact.
		if (git("rev-parse", "HEAD") === head) {
			for (const path of paths) {
				if (readFileSync(path, "utf8") === files[path]) writeFileSync(path, original.get(path));
			}
		}
		throw error;
	}
	git("tag", "-a", version, "-m", next.manifest.name + " " + version);
	console.log("Prepared local release " + version + ". Review and test before publishing.");
	console.log("git push --atomic origin master refs/tags/" + version);
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	if (process.argv.length !== 3) throw new Error("Usage: pnpm release patch|minor|major");
	release(process.argv[2]);
}
