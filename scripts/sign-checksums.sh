#!/bin/bash
# Signs a release folder's SHA256SUMS with the checksum signing key (scripts/checksum-key.sh) and
# checks the signature the way docs/verify-download.md tells users to (docs/decisions.md, "Download
# checksums are signed with OpenPGP"). The maintainer runs it in a terminal before publishing
# (publish-steps.md step 0): gpg asks for the key's passphrase, which scripts/release.sh, running in
# the background, couldn't answer.
#   scripts/sign-checksums.sh <release dir>            sign, writing SHA256SUMS.asc, then verify
#   scripts/sign-checksums.sh --verify <release dir>   only verify; needs no private key
# Before signing, every file SHA256SUMS lists must be in the folder and match it. The check uses
# gpgv with a keyring holding only config/checksum-key.asc, whose fingerprint must be the one
# docs/verify-download.md shows: a good signature by that key over SHA256SUMS. Any failure is one
# ERROR line, and a failed signing leaves no SHA256SUMS.asc.
# GSB_CHECKSUM_GNUPGHOME overrides the key's GnuPG home, default ~/.config/geospoof-browser/gnupg.
. "$(dirname "$0")/lib.sh"
verify_only=0
if [ "${1:-}" = --verify ]; then verify_only=1; shift; fi
dir=${1:?usage: scripts/sign-checksums.sh [--verify] <release dir>}
command -v gpg >/dev/null 2>&1 || die "sign-checksums: gpg not installed (brew install gnupg)"
command -v gpgv >/dev/null 2>&1 || die "sign-checksums: gpgv not installed (brew install gnupg)"
pub="$GSB_REPO/config/checksum-key.asc"
doc="$GSB_REPO/docs/verify-download.md"
sums="$dir/SHA256SUMS"
sig="$dir/SHA256SUMS.asc"
[ -s "$pub" ] || die "sign-checksums: no public key at config/checksum-key.asc; the maintainer runs scripts/checksum-key.sh"
[ -s "$sums" ] || die "sign-checksums: no SHA256SUMS in $dir"
tmp=$(mktemp -d /tmp/gsb-sums-XXXXXX) || die "sign-checksums: mktemp failed"
trap 'rm -rf "$tmp"' EXIT
# The published key: exactly one primary key, shown in the user guide.
fpr=$(GNUPGHOME="$tmp" gpg --batch --with-colons --show-keys "$pub" 2>>"$GSB_LOG" |
  awk -F: '$1=="pub"{want=1; next} $1=="fpr" && want {print $10; want=0}')
[ "$(printf '%s\n' "$fpr" | grep -c .)" = 1 ] || die "sign-checksums: config/checksum-key.asc must hold one primary key"
grouped=$(printf '%s' "$fpr" | sed 's/..../& /g; s/ $//')
grep -qF "\`$fpr\` (with spaces: \`$grouped\`) <!-- checksum-key-fingerprint -->" "$doc" ||
  die "sign-checksums: docs/verify-download.md doesn't show the key's fingerprint $grouped (scripts/checksum-key.sh --export)"
# A signing run replaces any earlier signature, or leaves none if it fails.
[ "$verify_only" -eq 1 ] || rm -f "$sig"
# Every listed file is here and matches: sign only what was built.
(cd "$dir" && shasum -a 256 --check --strict SHA256SUMS) >>"$GSB_LOG" 2>&1 ||
  die "sign-checksums: the files in $dir don't match SHA256SUMS (log $GSB_LOG)"
listed=$(grep -c . "$sums")
if [ "$verify_only" -eq 0 ]; then
  home=${GSB_CHECKSUM_GNUPGHOME:-"$HOME/.config/geospoof-browser/gnupg"}
  [ -d "$home" ] || die "sign-checksums: no GnuPG home at $home; the maintainer runs scripts/checksum-key.sh"
  [ "$(stat -f %Lp "$home")" = 700 ] || die "sign-checksums: $home must be mode 700"
  GNUPGHOME="$home" gpg --batch --with-colons --list-secret-keys "$fpr" >>"$GSB_LOG" 2>&1 ||
    die "sign-checksums: $home has no private key for $grouped"
  say "sign-checksums: signing SHA256SUMS ($listed files) with $grouped; gpg asks for the passphrase"
  # Not --batch, so gpg's pinentry can ask. The ! makes gpg sign with this key, not a subkey of its choice.
  GNUPGHOME="$home" gpg --local-user "$fpr!" --armor --detach-sign --output "$tmp/SHA256SUMS.asc" "$sums" ||
    die "sign-checksums: gpg couldn't sign SHA256SUMS"
  check="$tmp/SHA256SUMS.asc"
else
  [ -s "$sig" ] || die "sign-checksums: no SHA256SUMS.asc in $dir; sign it first (scripts/sign-checksums.sh $dir)"
  check=$sig
fi
# Verify against the published key alone, in a keyring of its own.
mkdir -m 700 "$tmp/verify"
GNUPGHOME="$tmp/verify" gpg --batch --dearmor --output "$tmp/verify/key.gpg" "$pub" 2>>"$GSB_LOG" ||
  die "sign-checksums: couldn't read config/checksum-key.asc"
status=$(GNUPGHOME="$tmp/verify" gpgv --status-fd 1 --keyring "$tmp/verify/key.gpg" "$check" "$sums" 2>>"$GSB_LOG") || {
  printf '%s\n' "$status" >>"$GSB_LOG"
  die "sign-checksums: SHA256SUMS.asc is not a good signature over SHA256SUMS by $grouped (log $GSB_LOG)"
}
printf '%s\n' "$status" >>"$GSB_LOG"
printf '%s\n' "$status" | grep -q '^\[GNUPG:\] GOODSIG ' || die "sign-checksums: SHA256SUMS signature is not good"
sig_primary=$(printf '%s\n' "$status" | awk '$2=="VALIDSIG" {print $NF}')
[ "$sig_primary" = "$fpr" ] || die "sign-checksums: SHA256SUMS signed by ${sig_primary:-nothing}, not $fpr"
[ "$verify_only" -eq 1 ] || mv "$check" "$sig"
say "sign-checksums: SHA256SUMS.asc verified: good signature by $grouped over $listed files, each matching"
