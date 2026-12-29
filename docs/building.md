# Building and testing GeoSpoof Browser

## Building

Requirements:

- A Mac with Apple silicon.
- Xcode, and the macOS SDK version Mozilla builds this ESR with (`scripts/doctor.sh` names it once
  the tree exists; the build passes it explicitly, so it can sit beside a newer default SDK).
- Rust from rustup (`rustc` and `cargo` on `PATH`). The build downloads Mozilla's other toolchains
  itself, into the work folder.
- Homebrew's `gnupg`, `uv` and `gitleaks`, plus `git`, `curl`, Python 3.11 or newer and Node 24.
- About 60 GB free disk. A first build takes most of an hour.

```sh
git config core.hooksPath .githooks   # once per clone: the gitleaks pre-commit check
scripts/doctor.sh            # checks the requirements above and prints what's missing
scripts/fetch-source.sh      # download Firefox ESR and verify it (GPG-signed SHA512SUMS)
scripts/prepare-tree.sh      # extract it, apply patches/series, copy additions/, generate branding
scripts/build-extension.sh   # build the built-in add-on from the pinned extension commit
scripts/build.sh             # mach build and package, in the background; the log ends with "build: done"
scripts/run.sh               # launch it with -no-remote and a throwaway profile under /tmp
scripts/run.sh --smoke       # check that it starts
```

`scripts/fetch-source.sh` also downloads Mozilla's signed macOS language packs for the same version
(103 files, about 50 MB, each checked against the GPG-signed `SHA512SUMS`). `prepare-tree.sh` takes
from them only the strings a page can read (form messages and labels, image document titles, parse
errors, the XSLT error and XML pretty-print text) and packages them inside the app, so those strings
follow the language GeoSpoof sets.

**Safe Browsing key (optional).** Safe Browsing needs a Google Safe Browsing API key. If
`~/.config/geospoof-browser/safebrowsing.key` exists and isn't empty, the build passes it to
configure (`--with-google-safebrowsing-api-keyfile`) and Safe Browsing is on with Google's public
lists; `GSB_SAFEBROWSING_KEYFILE` names another file, and `GSB_SAFEBROWSING_KEYFILE=` (empty)
builds without one. Without a key the build works and Safe Browsing is off, so the leak suite's two
Safe Browsing entries differ from stock (measured 2026-12-29). `scripts/build.sh` prints
`Safe Browsing key: yes` or `no`, never the key; `scripts/check-key-absent.sh <path>…` reports any
file that contains it. Keep the file private (mode 0600): the key is GeoSpoof LLC's, and a fork
needs its own, under Google's terms.

Everything is built in a work folder outside the repository, `~/Library/Caches/GeoSpoofBrowser/`
unless `GSB_WORK` names another. The app is `obj-macos-aarch64/dist/GeoSpoof Browser.app` there.
`scripts/build.sh --faster` rebuilds after a change to JavaScript only. `scripts/build.sh` and
`scripts/mach.sh` use `mozconfigs/macos-aarch64.mozconfig`; with `--release` they use
`mozconfigs/macos-release.mozconfig` and the `obj-macos-release` objdir (`GSB_MOZCONFIG` names any
other),
and send test-harness artifacts, such as a timed-out test's profiler dump, to `logs/upload/` in the
work folder (`MOZ_UPLOAD_DIR`) rather than `~/Downloads`.

**Releases** are built by `scripts/release.sh` (`docs/release.md` is the checklist): the release
configuration (PGO, thin LTO, the updater with GeoSpoof's own feed and MAR keys), signed with a
Developer ID, notarized and stapled, a signed complete update (MAR), the DMG, the update feed, the
source archive and the steps to publish them, which it never runs. It needs the signing identity,
`asc` for notarization, the MAR keys (`scripts/mar-keys.sh`, made once) and the Safe Browsing key.
`tests/update/run.sh` checks an update from one release build to a newer one against a local feed,
and `tests/release/check-app.mjs` checks a release build's settings (`tests/update/README.md`).

**Building your own copy.** The development build above needs nothing of GeoSpoof's: no key, no
account. A release build needs your own Apple Developer ID and notarization credentials, your own
MAR keys (`scripts/mar-keys.sh`) and, for Safe Browsing, your own Google key. Its name, identifiers,
team and update feed come from [`config/product.toml`](../config/product.toml); a fork changes all of
them, since GeoSpoof's names and icon are reserved ([README](../README.md#licence-and-trademarks)) and an update feed must be one you
control. `AGENTS.md` mentions `.kiro/steering/`: that is the coding agents' local notes on
GeoSpoof's machines, not part of the repository; the rules that matter are in `AGENTS.md` and
`docs/`. `scripts/check-public.sh` is the check run before the repository is published (no private
paths, names or addresses, and no gitleaks finding).

The Firefox source in the work folder is a git repository: upstream as one commit, then one commit
per patch. Change a patch there and regenerate `patches/` with `scripts/export-patches.sh`; never
edit a patch file by hand. [`docs/rebase.md`](rebase.md) covers moving to a new ESR version.

## Testing

```sh
scripts/mach.sh test --headless <test file>     # a patch's own test, in Mozilla's harness
scripts/mach.sh xpcshell-test <test path>       # xpcshell tests (engine module, E9, B7)
node tests/leaks/run.mjs                        # the leak suite; writes docs/leak-report.md
node tests/leaks/run.mjs runtime-switch         # one leak test
scripts/fetch-references.sh                     # Mozilla's ESR builds the leak suite compares with
```

Each patch names its tests in its header (`Tests:`). Run browser-chrome tests one file per run.
The leak suite needs Node 24 and no npm packages. It also needs Mozilla's own Firefox ESR 153.9.0
builds as references: English, and for `language-parity` and `regional-language-parity` the
Japanese, French, British English, Spanish (Mexico and Spain), Portuguese (Portugal), Traditional
Chinese, Swedish and Norwegian Bokmål ones. `scripts/fetch-references.sh` downloads them from
archive.mozilla.org, checks each against Mozilla's GPG-signed `SHA512SUMS` (run
`scripts/fetch-source.sh` first) and puts the apps in the work directory's `reference/` folder
([`tests/leaks/lib/session.mjs`](../tests/leaks/lib/session.mjs), `REFERENCES`); nothing is installed. How it drives the browser and what
each test shows is in [`tests/leaks/README.md`](../tests/leaks/README.md), and every surface's
expected result is in [`tests/leak-matrix.json`](../tests/leak-matrix.json).

## The look

Set `geospoof.look.enabled` to `false` in `about:config` to turn the tabs and icons off; the window
changes at once. It applies with Firefox's built-in themes and horizontal tabs. Its files are in
[`additions/browser/components/geospoof/look/`](../additions/browser/components/geospoof/look/).

## Repository layout

| Path | What |
| --- | --- |
| [`config/`](../config) | the Firefox ESR version and checksum, the extension commit, the product name and identifiers |
| [`mozconfigs/`](../mozconfigs) | build options |
| [`patches/`](../patches) | patches to Mozilla's files, applied in the order of `patches/series` (`product/`, `engine/`) |
| [`additions/`](../additions) | new files copied into the Firefox tree: the engine module, the built-in add-on's build files, tests |
| [`extension/`](../extension) | patches and new files applied to the GeoSpoof extension at build time |
| [`branding/`](../branding) | the icon and the branding generator |
| [`scripts/`](../scripts) | fetch, prepare, build, run, export patches |
| [`tests/`](../tests) | the leak suite and the leak matrix |
| [`docs/`](../docs) | design, decisions, gaps, Mozilla's services, rebasing, security releases |
