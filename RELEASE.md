# Release process

Steer releases are built and published by
[`.github/workflows/release.yml`](.github/workflows/release.yml). Pushing a tag
that matches the version in `manifest.json` starts the workflow.

## Prepare the release

Choose a semantic version without a `v` prefix:

```sh
version=0.1.1
npm version "${version}" --no-git-tag-version
```

Update the remaining release metadata:

1. Set `version` in `manifest.json` to the same value.
2. Set `minAppVersion` in `manifest.json` to the oldest supported Obsidian
   version.
3. Add the version and minimum Obsidian version to `versions.json`.
4. Add a dated entry to `CHANGELOG.md` describing user-facing changes.

Run the complete check suite and review the release diff:

```sh
npm run check
git diff --check
git diff
```

Commit the prepared release:

```sh
git add package.json package-lock.json manifest.json versions.json CHANGELOG.md
git commit -F - <<EOF
prepare ${version} release

Update version metadata and release notes for ${version}.
EOF
```

## Publish the release

Tag the release and push the commit followed by the tag:

```sh
git tag "${version}"
git push origin main
git push origin "${version}"
```

The workflow verifies that the tag matches `manifest.json`, installs locked
dependencies, runs all checks, and builds the plugin. It publishes these GitHub
release assets:

- `main.js`, `manifest.json`, and `styles.css` for BRAT
- `steer.zip` with a `steer/` plugin directory for manual installation

Check the workflow and published release:

```sh
gh run list --workflow release.yml --limit 1
gh release view "${version}"
```

## Handle a failed release

If the workflow fails before creating a GitHub release, fix and commit the
problem, delete the tag locally and remotely, then tag the corrected commit:

```sh
git tag -d "${version}"
git push origin ":refs/tags/${version}"
git tag "${version}"
git push origin main
git push origin "${version}"
```

Treat a published release as immutable. If its files or behavior are wrong,
prepare a new patch version rather than replacing the existing release.
