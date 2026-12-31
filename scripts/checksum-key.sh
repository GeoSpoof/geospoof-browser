#!/bin/bash
# Creates the OpenPGP key that signs each release's SHA256SUMS, once (docs/decisions.md, "Download
# checksums are signed with OpenPGP"). The maintainer runs it in a terminal; gpg asks for a
# passphrase to protect the private key. An Ed25519 key for signing, valid for 3 years, in a GnuPG home
# of its own (never ~/.gnupg). Then exports the public key into config/checksum-key.asc and its
# fingerprint into docs/verify-download.md: commit both in a PR.
#   scripts/checksum-key.sh            create the key (refuses if the home already holds a private
#                                      key), then export
#   scripts/checksum-key.sh --export   only export again, after extending the expiry
#                                      (docs/release.md, "The checksum signing key")
# GSB_CHECKSUM_GNUPGHOME overrides the home, default ~/.config/geospoof-browser/gnupg (folder 0700).
# Prints only the fingerprint, file paths and the backup commands; never key material.
. "$(dirname "$0")/lib.sh"
command -v gpg >/dev/null 2>&1 || die "checksum-key: gpg not installed (brew install gnupg)"
home=${GSB_CHECKSUM_GNUPGHOME:-"$HOME/.config/geospoof-browser/gnupg"}
pub="$GSB_REPO/config/checksum-key.asc"
doc="$GSB_REPO/docs/verify-download.md"
uid="GeoSpoof Browser Releases <browser@geospoof.com>"
export_only=0
case "${1:-}" in
  --export) export_only=1 ;;
  "") ;;
  *) die "checksum-key: unknown option $1" ;;
esac
export GNUPGHOME="$home"
# secret_fprs: the fingerprints of the primary keys this home holds a private key for.
secret_fprs() {
  gpg --batch --with-colons --list-secret-keys 2>>"$GSB_LOG" |
    awk -F: '$1=="sec"{want=1; next} $1=="fpr" && want {print $10; want=0}'
}
if [ "$export_only" -eq 0 ]; then
  umask 077
  mkdir -p "$home"
  chmod 700 "$home" "$(dirname "$home")"
  [ -z "$(secret_fprs)" ] || die "checksum-key: $home already holds a private key; the key is made once (use --export)"
  say "checksum-key: creating '$uid' (Ed25519, valid 3 years); gpg asks for a passphrase"
  gpg --quick-generate-key "$uid" ed25519 sign 3y || die "checksum-key: gpg couldn't create the key"
fi
[ -d "$home" ] || die "checksum-key: no GnuPG home at $home; run scripts/checksum-key.sh"
[ "$(stat -f %Lp "$home")" = 700 ] || die "checksum-key: $home must be mode 700"
fprs=$(secret_fprs)
[ "$(printf '%s\n' "$fprs" | grep -c .)" = 1 ] || die "checksum-key: expected one private key in $home, found $(printf '%s\n' "$fprs" | grep -c .)"
fpr=$fprs
logged gpg --batch --yes --armor --export-options export-minimal --output "$pub" --export "$fpr" ||
  die "checksum-key: couldn't export the public key"
chmod 644 "$pub"
grouped=$(printf '%s' "$fpr" | sed 's/..../& /g; s/ $//')
python3 - "$doc" "$fpr" "$grouped" <<'PY' || die "checksum-key: couldn't write the fingerprint into $doc"
import sys
path, fpr, grouped = sys.argv[1:]
marker = "<!-- checksum-key-fingerprint -->"
lines = open(path, encoding="utf-8").read().split("\n")
hits = [i for i, l in enumerate(lines) if marker in l]
if len(hits) != 1:
    sys.exit(f"{path}: expected one line with {marker}, found {len(hits)}")
lines[hits[0]] = f"`{fpr}` (with spaces: `{grouped}`) {marker}"
open(path, "w", encoding="utf-8").write("\n".join(lines))
PY
say "checksum-key: fingerprint $grouped"
say "checksum-key: public key in config/checksum-key.asc, fingerprint in docs/verify-download.md; commit both"
if [ "$export_only" -eq 0 ]; then
  cat <<EOF
checksum-key: back up the private key and the revocation certificate now. Losing the key means
the next release's signature comes from a new key, which users can only trust through a new
fingerprint. Run these yourself:
  gpg --homedir "$home" --armor --export-secret-keys $fpr > ~/Desktop/geospoof-browser-checksum-key.asc
  cp "$home/openpgp-revocs.d/$fpr.rev" ~/Desktop/geospoof-browser-checksum-key.rev
The exported private key is protected by the passphrase you chose; keep the passphrase in your
password manager. Move both files to offline storage (an encrypted drive, or your password
manager's file attachments) and delete them from the Desktop. Restore with
  gpg --homedir "$home" --import <the .asc file>
EOF
fi
