# Verifying a GeoSpoof Browser download

Each release comes with `SHA256SUMS`, the SHA-256 checksums of its files, and `SHA256SUMS.asc`,
GeoSpoof LLC's OpenPGP signature over that list. Checking both shows that the DMG you have is the
one we published, wherever you downloaded it from. macOS also checks Apple's notarization when you
open the app; this check doesn't depend on Apple. Updates the browser installs itself are checked
against our update key before they are applied, so this is only for a file you download.

The fingerprint of the signing key, `GeoSpoof Browser Releases <browser@geospoof.com>`:

`F28BF5B12E5227857CBDD6BFCF9AF0A673AAF9ED` (with spaces: `F28B F5B1 2E52 2785 7CBD D6BF CF9A F0A6 73AA F9ED`) <!-- checksum-key-fingerprint -->

You need GnuPG: `brew install gnupg` with [Homebrew](https://brew.sh), or
[GPG Suite](https://gpgtools.org).

## 1. Download the checksums, the signature and the key

In Terminal, in the folder that holds your download (here, Downloads):
```sh
cd ~/Downloads
curl -fsSLO https://cdn.geospoof.com/browser/SHA256SUMS
curl -fsSLO https://cdn.geospoof.com/browser/SHA256SUMS.asc
curl -fsSL https://raw.githubusercontent.com/GeoSpoof/geospoof-browser/main/config/checksum-key.asc | gpg --import
```
These are the newest release's. For an earlier release, download `SHA256SUMS` and `SHA256SUMS.asc`
from the Downloads section of its page on
[GitHub Releases](https://github.com/GeoSpoof/geospoof-browser/releases).

## 2. Check the signature

```sh
gpg --verify SHA256SUMS.asc SHA256SUMS
```
It must print `Good signature from "GeoSpoof Browser Releases <browser@geospoof.com>"`, and the
fingerprint it prints (after `using EDDSA key`, and again under the warning; some versions of gpg
add spaces) must be the one above. A warning that the key "is not certified with a trusted
signature" is expected: it means you haven't certified our key with a key of your own, and comparing
the fingerprint is what stands in for that.

## 3. Check your file

Use your file's name in place of `GeoSpoof-Browser-macOS-arm64.dmg`:
```sh
grep "^$(shasum -a 256 GeoSpoof-Browser-macOS-arm64.dmg | cut -c1-64) " SHA256SUMS
```
If the file matches, this prints its line from `SHA256SUMS` (where its name carries the version, such
as `GeoSpoof-Browser-0.1-beta-macOS-arm64.dmg`). If it prints nothing, the file isn't one we
published or it is damaged.

## If a check fails

`BAD signature`, a different fingerprint, or no line in step 3: don't open the file. Delete it and
download it again from [geospoof.com/browser](https://geospoof.com/browser). If it fails again, tell
us privately, as [SECURITY.md](../SECURITY.md) describes.
