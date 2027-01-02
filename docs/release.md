# Release runbook (macOS, built on the build Mac)

How a GeoSpoof Browser release is built, signed, notarized and checked, and what publishing it
takes. For 0.1 everything runs on the build Mac by `scripts/release.sh`; no release step runs on
GitHub Actions (`docs/decisions.md`, "0.1 is built, signed and notarized on the build Mac by
scripts/release.sh"). Copy the checklist into the release PR and tick it (AGENTS.md rule 10).
An ESR point release also follows `docs/security-releases.md`.

## What `scripts/release.sh` does

From a clean commit, in the background (log in `$GSB_WORK/logs/release-<time>.log`, last line
`release: done <dir>` or one `ERROR` line):

1. Preflight: a clean checkout, the Safe Browsing key file, the MAR key databases, exactly one
   `Developer ID Application` identity for `config/product.toml`'s `apple.team_id` in the keychain
   (`GSB_SIGN_IDENTITY` overrides), `asc auth status`, `xz`, 80 GB free.
2. `fetch-source.sh`, `prepare-tree.sh --replace`, `build-extension.sh`, then
   `build.sh --release`: `mozconfigs/macos-release.mozconfig`, objdir `obj-macos-release`, PGO
   (instrumented build, profile run, final build) and thin LTO, the updater on the `esr` channel
   with MAR channel `geospoof-browser-esr` and our feed URL.
3. The app out of the build's DMG; `mach macos-sign -e production-without-restricted -c release`
   with the Developer ID (Mozilla's hardened-runtime entitlements less the two only Apple grants);
   `codesign --verify --deep --strict`; notarized with `asc notarization submit --wait` and stapled.
4. The complete update: `tools/update-packaging/make_full_update.sh` on the stapled app, signed with
   the primary MAR key (`signmar`), verified against the certificate built into the updater (B4).
5. The DMG, made by `scripts/make-dmg.sh` in Mozilla's layout (the app, an `Applications` link to
   /Applications, the branding's `.DS_Store`, background and volume icon, from `branding/assets/`),
   with `hdiutil create -srcfolder -fs HFS+` because Mozilla's
   macOS path (`hdiutil makehybrid`) gives every file Finder info that `codesign --verify --strict`
   rejects in any copy of the app; signed, notarized and stapled; Gatekeeper (`spctl`) must accept the app, the DMG and the app inside the DMG as
   "Notarized Developer ID"; `stapler validate` on both; `syspolicy_check distribution`.
   `make-dmg.sh` then attaches the image read-write (`-nobrowse`) to set the volume's custom-icon
   flag, and converts it to UDBZ. On 2027-01-01 that path kept a signed app valid: the app from the
   build's DMG, signed ad hoc with `mach macos-sign -e developer -c release`, passed
   `codesign --verify --deep --strict` before `make-dmg.sh` and inside its DMG, with no Finder info
   on any file. The Developer ID signature, notarization and Gatekeeper on that DMG are first
   proven by the next `release.sh` run, whose checks above fail closed.
6. `release.json` (versions, build id, commit, hashes, notarization ids), `SHA256SUMS`, the update
   feed (`scripts/update-feed.sh`, earlier builds from `config/releases.json`), the source archive
   (`scripts/source-tarball.sh`), `publish-steps.md` (`scripts/publish-steps.sh`), and
   `scripts/check-key-absent.sh` on the log and the output folder.

It never uploads, tags or pushes, and it doesn't sign `SHA256SUMS`: that takes the checksum signing
key's passphrase, which a background job can't ask for (`publish-steps.md` step 0). Output: `$GSB_WORK/release/<label slug>-<build id>/`, or `--out`.
`--pgo-profile <merged.profdata> --pgo-jarlog <en-US.log>` reuses an earlier build's PGO profile
(the update test's second build); a shipped release runs the full PGO. `--package-only` signs and
packages the release build already in the objdir again, after a failure past the build; it refuses
unless the build's inputs (`patches/`, `additions/`, `branding/`, `extension/`, `mozconfigs/`, the
two config files and the build scripts) are the same at HEAD as at the commit the build was made
from (`obj-macos-release/gsb-release-build.json`), and `release.json` records both commits.

## Checklist

- [ ] Branch from `main`. In `config/product.toml`, set `release.version`, `release.label` and
      `release.number` (a respin of the same Firefox version bumps `number`; a new Firefox version
      resets it to 1, `docs/security-releases.md`).
- [ ] Commit. `scripts/release.sh`, then wait for `release: done <dir>`
      (`tail -3 "$(cat "$GSB_WORK/logs/release.logpath")"`). A full PGO build took 142 min on the build
      Mac (2026-12-29, Apple M4, 10 cores), then about 8 min to sign, notarize and package, and
      needs about 80 GB in the work folder.
- [ ] The log has `Gatekeeper: the app accepted, Notarized Developer ID`, the same for the DMG and
      for the app in the DMG, and `syspolicy_check distribution passed`.
- [ ] Copy the app out of the DMG into `/tmp/gsb-*` and run
      `node tests/release/check-app.mjs "<app>/Contents/MacOS/geospoof"`: official build, telemetry
      reporting off, add-on signing required, channel `esr`, our update URL and label, no Terms of
      Use prompt, no connection to Mozilla's telemetry or update servers.
- [ ] The full leak suite on the same app: `node tests/leaks/run.mjs --app "<app>/Contents/MacOS/geospoof"`.
      `tests/leak-matrix.json` unchanged, or each change carries the run as evidence.
- [ ] The update test from the newest shipped build: `tests/update/run.sh --from <its release dir>
      --to <this release dir>`. It must print both build ids and `passed`.
- [ ] `scripts/check-key-absent.sh "$GSB_WORK/logs" tests/leaks/results <the release dir>`. An HTTP
      log of a keyed build (`MOZ_LOG=nsHttp`) holds the key in Safe Browsing's URLs; check-app reads
      its own in `/tmp/gsb-*` and deletes it (found 2026-12-29: two such logs, deleted).
- [ ] The release notes: `docs/release-notes/<label slug>.md` (`0.1-beta.md` for "0.1 beta"),
      from the template under "Release notes" below, in the release PR.
- [ ] A separate reviewer reads the PR with `release.json`, the log's Gatekeeper lines, the
      check-app and update-test output, the leak-suite summary and the release notes.
- [ ] **The maintainer:** sign the checksums, `publish-steps.md` step 0
      (`scripts/sign-checksums.sh <the release dir>`, in a terminal). It must print
      `SHA256SUMS.asc verified`.
- [ ] **The maintainer's go-ahead:** publish, by `publish-steps.md` in the release folder, in its order:
      source archive first, then the DMG and MAR, the stable download link, the feed, the
      invalidation and the checks. Each command uses the `geospoof-prod` admin profile.
- [ ] **The maintainer's go-ahead:** the PR that appends the build to `config/releases.json`, so the next
      release's feed offers it the update, and the signed tag `browser-v<firefox version>-<number>`.
- [ ] **The maintainer's go-ahead:** the GitHub Release, `publish-steps.md` step 8, which publishes the
      notes with the download links added. Close the ESR check's issue for this Firefox version.

## Release notes

Each release has a GitHub Release on its tag, made by `publish-steps.md` step 8. geospoof.com's
`/changelog/browser` is built from those releases and shows only their `## Highlights` section: a
release without one isn't shown (`scripts/fetch-changelog.mjs` in the site repository). The release is
titled with `release.version` ("0.1"), the version customers see on geospoof.com, and marked as a
prerelease while the label says beta.

The notes live in `docs/release-notes/<label slug>.md`. Step 8 adds a `## Downloads` section after
them, with the DMG, its SHA-256, `SHA256SUMS`, its signature `SHA256SUMS.asc`, a link to
`docs/verify-download.md` and the source archive on cdn.geospoof.com, because
those paths carry the build id, which isn't known until the build. The site reads Highlights up to
the next heading: write paragraphs, not bullet lists (it joins a paragraph's lines into one), with
inline links, and keep the `**Upgrade impact:**` line inside the section. Customers read it, so no
PR list and no build detail. Template:

```markdown
## Highlights

<One or two short paragraphs: what is new or fixed, in the words the browser and geospoof.com use.
For an ESR update with no change of ours: "This update brings Mozilla's security fixes in Firefox
<153.10.0esr>.">

**Upgrade impact:** <None. Installed copies update themselves. | What someone updating must know.>

## Firefox and security

Built on Firefox <153.10.0esr>, which carries Mozilla's security fixes up to
[MFSA <2027-n>](https://www.mozilla.org/en-US/security/advisories/mfsa<2027-n>/), "Security
Vulnerabilities fixed in Firefox ESR <153.10>". <If the advisory says a fix was exploited in the
wild, say so here.>

## What websites can still notice

<The gaps that changed, if any.> The list is in
[docs/gaps.md](https://github.com/GeoSpoof/geospoof-browser/blob/<tag>/docs/gaps.md).
```

The advisory is the one Mozilla's index lists as fixed in that ESR version
(`https://www.mozilla.org/en-US/security/advisories/`); the ESR check's issue links it.

## The MAR keys

Updates are trusted because they are signed with GeoSpoof LLC's MAR key, whose certificate is built
into every copy (patch B4). Made once by `scripts/mar-keys.sh` (2026-12-29):

- **Where:** `~/.config/geospoof-browser/mar/primary` and `…/secondary`, NSS databases with no
  password (so `signmar` runs unattended), folder mode 0700, files 0600. Public certificates:
  `$GSB_WORK/mar-certs/{primary,secondary}.der`, the same files the work tree's
  `toolkit/mozapps/update/updater/release_{primary,secondary}.der` hold. SHA-256 fingerprints:
  primary `64cd587bfdb8791e300f3927ea2463505d7da873dc1d9a8dbebed08757c2251d`, secondary
  `998be362f6784e5d09379cb086da459b06bd275d646d70a8dafff699d933237e`.
- **The primary signs every update.** The updater accepts either key, so the secondary is the
  spare: if the primary is lost or exposed, a release signed with the secondary can ship a build
  that trusts a new pair.
- **Back them up** (the maintainer, once; each command asks for a password you choose):
  ```sh
  P=~/Library/Caches/GeoSpoofBrowser/obj-macos-release/dist/bin
  $P/pk12util -o ~/Desktop/geospoof-browser-mar-primary.p12 -n geospoof-browser-mar-primary -d sql:$HOME/.config/geospoof-browser/mar/primary
  $P/pk12util -o ~/Desktop/geospoof-browser-mar-secondary.p12 -n geospoof-browser-mar-secondary -d sql:$HOME/.config/geospoof-browser/mar/secondary
  ```
  Keep both `.p12` files offline (an encrypted drive, or your password manager's attachments) with
  their passwords in the password manager, delete them from the Desktop, then delete
  `~/.config/geospoof-browser/mar/secondary` from the Mac. Restore with
  `pk12util -i <file>.p12 -d sql:<empty NSS database>`.
- **Losing both keys** means no installed copy can ever be updated again: each would need a manual
  download of a build that trusts new keys. Exposing one means someone else could sign updates our
  feed would never offer, but a tampered feed could; rotate with the other key at once.

## The checksum signing key

Each release's `SHA256SUMS` is signed with GeoSpoof LLC's OpenPGP key, as `SHA256SUMS.asc`, and
`docs/verify-download.md` tells users how to check a download with it (`docs/decisions.md`,
"Download checksums are signed with OpenPGP"). Only the maintainer holds it; agents never create,
read or copy the private key.

- **Create it once** (the maintainer, in a terminal): `scripts/checksum-key.sh`. gpg asks for a
  passphrase; keep it in your password manager. It makes an Ed25519 key,
  `GeoSpoof Browser Releases <browser@geospoof.com>`, valid for 3 years, in its own GnuPG home,
  `~/.config/geospoof-browser/gnupg` (folder 0700), never `~/.gnupg`. It writes the public key to
  `config/checksum-key.asc` and the fingerprint into `docs/verify-download.md`: commit both in a PR
  before the first release. Whether it exists yet: `ls config/checksum-key.asc`.
- **Back it up** with the two commands the script prints: the private key, exported under its
  passphrase, and the revocation certificate gpg wrote to `openpgp-revocs.d/`. Keep both offline (an
  encrypted drive, or your password manager's attachments) and delete them from the Desktop.
- **Sign** each release with `scripts/sign-checksums.sh <release dir>` (`publish-steps.md` step 0).
  It checks the files against `SHA256SUMS`, signs, then verifies with `gpgv` against
  `config/checksum-key.asc` alone and refuses unless `docs/verify-download.md` shows that key's
  fingerprint. `--verify` checks without the private key; step 3 runs it before uploading.
- **Before it expires** (3 years after creation; `gpg --homedir ~/.config/geospoof-browser/gnupg -K`
  shows the date): `gpg --homedir ~/.config/geospoof-browser/gnupg --quick-set-expire <fingerprint> 3y`,
  then `scripts/checksum-key.sh --export` and a PR with `config/checksum-key.asc`. The fingerprint
  doesn't change.
- **If it is lost**, make a new one (move the old GnuPG home aside first) and say so in the next
  release's notes: users can only trust the new key through its fingerprint in this repository.
  **If it is exposed**, also import the revocation certificate into the GnuPG home
  (`gpg --homedir ~/.config/geospoof-browser/gnupg --import <the .rev file>`), run
  `scripts/checksum-key.sh --export`, and publish the revoked key before the new one.

## Known limits of the 0.1 release

- **Passkeys through macOS** need `com.apple.developer.web-browser.public-key-credential`, a
  restricted entitlement Apple grants with a provisioning profile; 0.1 is signed without it.
  What a page can see of that is in `docs/gaps.md`.
- **Updates on a Mac where the user can't write to the app** (installed by another account) need
  Firefox's elevated updater, whose privileged-helper requirement names Mozilla's team ID
  (`build/moz.configure/update-programs.configure`, `mac_prod_requirements_string`, read). For
  such installs the update can't be applied and the browser offers the manual download link
  (`app.update.url.manual`, geospoof.com/browser); inferred from the code, not measured.
- **Complete updates only.** Each MAR is the whole app (about 100 MB); partial updates come later.
- **The update folder**: Firefox keeps a downloaded update in
  `~/Library/Caches/<Vendor>/updates/<the app's path>`, and our Vendor is `GeoSpoof` since
  2026-12-31 (patch B14; `Mozilla` before), so it is
  `~/Library/Caches/GeoSpoof/updates/Applications/GeoSpoof Browser` for an app in `/Applications`.
- **Launching a release app from a test folder leaves an update folder**: Firefox makes
  `~/Library/Caches/GeoSpoof/updates/<the app's path>/` (a `.parentlock`) for every app it runs with
  the updater (`~/Library/Caches/Mozilla/updates/` for builds before B14). `tests/update/run.sh`
  deletes its own; after `check-app.mjs` or the leak suite on a copy in `/tmp/gsb-*`, delete
  `~/Library/Caches/GeoSpoof/updates/tmp/gsb-*` (only those).
- **Never add a file to a signed app to test it** (a `policies.json`, a `user.js` default): it breaks
  the signature, and Gatekeeper stops the launch with a prompt on the screen.
- **about:buildconfig shows build-machine paths** (the work folder under the build user's home
  folder) for the compilers and the source; pages can't open it. Building as a separate macOS user,
  or on the planned runner, removes the personal path.
