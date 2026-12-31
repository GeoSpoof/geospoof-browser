# Security release runbook

For each Firefox ESR point release on the current ESR, and for emergency dot releases. Copy this
checklist into the PR description and tick it.

Target: a GeoSpoof Browser release within 3 days of Mozilla's ESR release, within 1 day when its
advisory lists a vulnerability exploited in the wild. We ship what Mozilla ships in ESR; we don't
backport Rapid Release fixes (blueprint section 10).

Releases are built, signed and notarized on the build Mac by `scripts/release.sh`
(`docs/release.md`); CI on the self-hosted runner comes later. Publishing is the maintainer's go-ahead.

## Checklist

- [ ] New version found: the daily ESR check (`.github/workflows/esr-check.yml`) opens an issue
      "Firefox <version> is out" with Mozilla's advisory, or read `FIREFOX_ESR` in
      `https://product-details.mozilla.org/1.0/firefox_versions.json` (`scripts/esr-check.sh
      --dry-run` does). Link the issue and Mozilla's security advisory in the PR, and say whether
      any fix is marked exploited in the wild.
- [ ] Branch from `main`. Bump `firefox.version` and `sha512` in `config/upstream.toml` (the
      `source/…source.tar.xz` line of the release's `SHA512SUMS`). Reset `release.number` to 1 in
      `config/product.toml`.
- [ ] `scripts/fetch-source.sh` (verifies GPG and SHA-512; never skip the check).
- [ ] It also downloads and checks the new version's macOS langpacks (the page-visible strings,
      B9). Then move the old reference apps out of the work directory's `reference/` folder
      (`fetch-references.sh` skips apps already there) and run `scripts/fetch-references.sh` for the
      matching builds the leak suite compares with. The Safe Browsing key needs no change (`scripts/build.sh` prints
      `Safe Browsing key: yes`).
- [ ] `scripts/prepare-tree.sh`: every patch applies. If one doesn't, follow `rebase.md` for that
      patch.
- [ ] `scripts/build-extension.sh` and `scripts/build.sh`.
- [ ] Each patch's own test and the engine module's xpcshell tests.
- [ ] Full leak suite against the matching stock ESR; `tests/leak-matrix.json` unchanged, or each
      change carries the run as evidence.
- [ ] A separate reviewer checks the PR.
- [ ] Release notes (`docs/release-notes/<label slug>.md`, the template in `docs/release.md`) link
      Mozilla's advisory and name the Firefox version.
- [ ] The release: `docs/release.md`'s checklist (`scripts/release.sh`, check-app, the leak suite
      on the release build, the update test from the newest shipped build), then, with the maintainer's
      go-ahead, the publish steps it writes (source archive first) and the tag
      `browser-v<version>-<release>`.

A respin of the same Firefox version (our own fix) bumps `release.number` instead of the Firefox
version and follows the same checklist from the build on.
