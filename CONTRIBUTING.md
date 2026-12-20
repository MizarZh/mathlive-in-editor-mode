# Contributing to MathLive in Editor Mode

## Everyday changes

Use Node.js 22 and the pnpm version pinned in `package.json`. Install with
`pnpm install --frozen-lockfile`. Run `pnpm dev` while editing the plugin.

Maintainers commit directly to `master`. Keep `dev` as a historical branch,
both locally and on GitHub. Leave it unchanged. Start any temporary branches
from `master`. External contributors can open a pull request against `master`.

1. Keep each commit focused. Use an English Conventional Commit subject such
   as `fix(editor): keep the cursor in the equation after deletion`.
2. Add a user-facing bullet under `## Unreleased` in [CHANGELOG.md](CHANGELOG.md)
   for each visible change. Group related bullets under headings such as
   `### Fixed` or `### Added`. Include an issue link when useful.
3. Run `pnpm check`. This validates the version files and current release
   notes, runs ESLint and the Node tests, and builds the plugin.
4. For editor changes, use the [CDP replay](tests/README.md) and test the
   affected behavior in a disposable vault. Run the benchmark for performance
   changes. CI runs the local checks on pushes and pull requests to `master`.
   The desktop tests run locally.

## Prepare a release

Start on a clean, up-to-date `master`. Fetch tags and check for conflicting
versions before preparing the release. Review the Unreleased section because
its contents will become the GitHub release body.

```sh
git fetch origin --tags
git status --short --branch
pnpm release patch
```

Use `minor` or `major` instead of `patch` for a larger version change.
The command updates the package, manifest, compatibility map and changelog.
It runs the checks, commits those four files and creates an annotated local
tag such as `0.4.5`. It does not contact GitHub to publish anything.

Inspect the commit, preview the release notes and run the CDP test before
publishing. Supply the path to a trusted Linux AppImage.

```sh
version=$(node -p 'require("./manifest.json").version')
git show --stat HEAD
node scripts/check-version.mjs --tag "$version"
pnpm test:integration --obsidian "$HOME/Applications/obsidian.appimage"
```

## Publish after approval

Push the branch and that one tag together from the reviewed release commit.

```sh
git push --atomic origin master "refs/tags/$version"
```

GitHub Actions checks that the tag points to a commit on `master`, matches
the manifest and package version, and has release notes. It repeats the checks
and publishes the verified bundle, manifest, CSS and ZIP. Confirm the release
body and all four downloads on GitHub. If a run fails, inspect the failed step
before retrying. Do not move a published tag.

New tags use plain `X.Y.Z`, following the [Obsidian plugin template](https://github.com/obsidianmd/obsidian-sample-plugin#releasing-new-releases).
The historical `v0.4.4` tag is unchanged. The compatibility map records
versions whose tagged manifest has the current plugin ID. Earlier IDs and
the unrelated manifest in tag `0.3.2` are excluded. The original
`1.0.0` entry belonged to the sample plugin.
