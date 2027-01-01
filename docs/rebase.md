# Rebase runbook

For moving the patch set to a new Firefox ESR major version (for example 153 → the next ESR).
Copy this checklist into the PR description and tick it, as Tor Browser does with its "Rebase"
issue template. Point releases on the same ESR use `security-releases.md` instead.

Mozilla keeps the old ESR patched for about ten weeks after the new one ships (read: 140.17.0 on
2026-09-29, ten weeks after 153.0). Rebase inside that window and ship on the new ESR before the
old one's last release.

`scripts/rebase.sh` does not exist yet; it arrives with the release automation step. Until then
the steps below are done by hand with `prepare-tree.sh` and `export-patches.sh`.

## Checklist

- [ ] Read the new ESR's release date and the old ESR's last planned release on
      whattrainisitnow.com. Write both in the PR.
- [ ] Branch from `main`. Bump `firefox.version` and `sha512` in `config/upstream.toml`; check the
      signing key fingerprint still matches Mozilla's `KEY` file.
- [ ] `scripts/fetch-source.sh` (verifies GPG and SHA-512).
- [ ] The macOS langpacks come with it: `fetch-source.sh` downloads every `mac/xpi/*.xpi` the new
      `SHA512SUMS` lists and checks each, and `prepare-tree.sh` packages their page-visible strings
      (B9). Check the count it prints against the new ESR's locales, and that the files it extracts
      (`dom.properties`, `HtmlForm.properties`, `MediaDocument.properties`, `xmlparser.properties`,
      `dom/xslt.ftl`, `dom/XMLPrettyPrint.ftl`) still exist under those paths in en-US.
- [ ] The reference builds follow the version: move the old version's apps out of the work
      directory's `reference/` folder first (`fetch-references.sh` skips any app already there),
      then `scripts/fetch-references.sh` (English, Japanese and the French and regional ones in
      `REFERENCES`, `tests/leaks/lib/session.mjs`); it refuses an app whose version isn't the new one.
- [ ] The Safe Browsing key needs no change: it is GeoSpoof LLC's, not tied to a Firefox version.
      Check `scripts/build.sh` prints `Safe Browsing key: yes`.
- [ ] `scripts/rebase.sh` (or `prepare-tree.sh`): record each patch in `patches/series` as clean,
      fuzzed or failed, in a table in the PR.
- [ ] For each fuzzed or failed patch: fix it in the work tree's git history, re-read the
      upstream code it touches (function names and line references in the blueprint are from
      153.9.0), and note what changed upstream.
- [ ] `scripts/export-patches.sh`; never hand-edit a hunk.
- [ ] Review every patch with `git range-diff <old-upstream>..<old-tip> <new-upstream>..<new-tip>`
      in the work tree. Paste anything other than context changes into the PR.
- [ ] Check upstream for bugs that make a patch unnecessary (E5's bugs 2039330 and 2040904, E7's
      2103073). Drop a patch Mozilla's fix replaces, with a `docs/decisions.md` entry.
- [ ] `scripts/prepare-tree.sh --check-locales` (`prepare-tree.sh` runs it too): `SHIPPED_LOCALES`
      in `additions/browser/components/geospoof/FirefoxLocales.sys.mjs` must be the new ESR's
      `browser/locales/l10n-changesets.json` keys plus `en-US`; update the list and the version in
      its header, and re-read `intl/locale/rust/locale_service_glue/src/lib.rs` for E9's test values.
- [ ] Bump `extension.commit` if the extension needs it; `scripts/build-extension.sh`.
- [ ] Rebuild the built-in add-on's manifest checks and the extension's tests (part of
      `build-extension.sh`).
- [ ] `scripts/build.sh`; record build time and disk use.
- [ ] Each patch's own test with `./mach test <path>`; the engine module's xpcshell tests.
- [ ] Full leak suite, `node tests/leaks/run.mjs`, against the new stock ESR as the oracle. Any
      change in `tests/leak-matrix.json` carries the run as evidence.
- [ ] Recursion depth (E18, B16): read the crash reporter's environment variables and child
      arguments in the new tree (`SetRestartArgs`, `SetupExtraData` and `SetCrashEventsDir` in
      `toolkit/crashreporter/nsExceptionHandler.cpp`, `RegisterChildIPCChannel`'s arguments
      after `MapChildLogging()` in `ipc/glue/GeckoChildProcessHost.cpp`) and change E18 if a
      name, value or argument changed. If the new ESR's `browser/app/macbuild/Contents/Info.plist.in`
      sets `NSPrefersDisplaySafeAreaCompatibilityMode` (Firefox 155 sets it to NO, bug 1737953), drop
      B16. Then `node tests/leaks/run.mjs recursion-depth` on a release build (`scripts/build.sh
      --release`; a development build only checks the stack top), against the new stock ESR.
- [ ] Patch budgets still hold (engine patches under 2,050 changed code lines, none over 400), or a
      decision is written.
- [ ] A separate reviewer reads the range-diff, the leak report and the matrix diff.
- [ ] The maintainer's go-ahead before anything is released.
