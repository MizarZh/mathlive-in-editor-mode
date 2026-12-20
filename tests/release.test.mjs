import test from "node:test";
import assert from "node:assert/strict";
import { notesFor, validate } from "../scripts/check-version.mjs";
import { prepare } from "../scripts/release.mjs";

const fixture = {
	pkg: { name: "example", version: "0.4.4" },
	manifest: { id: "example", version: "0.4.4", minAppVersion: "1.12.7" },
	versions: { "0.4.4": "1.12.7" },
	changelog: "# Changelog\n\n## Unreleased\n\n### Fixed\n\n- New fix\n\n## 0.4.4\n\n- Old fix\n",
};

for (const [bump, version] of [["patch", "0.4.5"], ["minor", "0.5.0"], ["major", "1.0.0"]]) {
	test("prepare " + bump + " and preserve earlier release notes", () => {
		const next = prepare(fixture, bump);
		assert.equal(validate(next, version), "### Fixed\n\n- New fix");
		assert.equal(notesFor(next.changelog, "0.4.4"), "- Old fix");
		assert.equal(next.versions["0.4.4"], "1.12.7");
		assert.equal(next.versions[version], "1.12.7");
		assert.throws(() => prepare(next, "patch"), /Add a release note/);
	});
}

test("reject incompatible tags, mismatched metadata and missing notes", () => {
	for (const tag of ["v0.4.4", "0.4.5", "0.4.4-beta", ""]) {
		assert.throws(() => validate(fixture, tag));
	}
	assert.throws(() => validate({ ...fixture, versions: {} }));
	assert.throws(() => validate({ ...fixture, manifest: { ...fixture.manifest, version: "0.4.5" } }));
	assert.throws(() => prepare({ ...fixture, changelog: fixture.changelog + "## Unreleased\n" }, "patch"));
	assert.throws(() => prepare(fixture, "beta"));
});
