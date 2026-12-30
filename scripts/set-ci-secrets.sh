#!/bin/bash
# Uploads the release secrets to this repo's GitHub `release` environment, which only main and
# browser-v* tags can use, after an approval. Run it yourself. Values go to gh on stdin and are
# never printed.
#   scripts/set-ci-secrets.sh
# Needs in $GSB_SECRETS_DIR (default ~/gsb-secrets, outside any repository):
#   developer_id_app.p12   the "Developer ID Application" certificate and key
#   AuthKey_<id>.p8        an App Store Connect API key, for notarization
#   mar-primary.p12        the primary update signing key
# and the Safe Browsing key in ~/.config/geospoof-browser/safebrowsing.key.
set -euo pipefail
drop=${GSB_SECRETS_DIR:-$HOME/gsb-secrets}
repo=GeoSpoof/geospoof-browser
sb=$HOME/.config/geospoof-browser/safebrowsing.key
die() { echo "ERROR set-ci-secrets: $*" >&2; exit 1; }
[ -d "$drop" ] || die "no folder $drop"
if git -C "$drop" rev-parse --is-inside-work-tree >/dev/null 2>&1; then die "$drop is inside a git repository"; fi
shopt -s nullglob
keys=("$drop"/AuthKey_*.p8)
[ "${#keys[@]}" -eq 1 ] || die "need exactly one AuthKey_<id>.p8 in $drop"
for f in developer_id_app.p12 mar-primary.p12; do [ -s "$drop/$f" ] || die "missing $drop/$f"; done
[ -s "$sb" ] || die "no Safe Browsing key at $sb"
put() { gh secret set "$1" --repo "$repo" --env release >/dev/null; echo "set $1"; }
# Each .p12 is checked with the tool that made it, since the two disagree on some passwords:
# macOS's openssl for Keychain Access's export, NSS's pk12util for the update key.
pk12util=${GSB_WORK:-$HOME/Library/Caches/GeoSpoofBrowser}/obj-macos-release/dist/bin/pk12util
[ -x "$pk12util" ] || die "no pk12util at $pk12util"
opens() {
  if [ "$1" = mar-primary.p12 ]; then
    # -W shows the password to other processes on this Mac for a moment. The key itself already
    # sits unencrypted in ~/.config/geospoof-browser/mar here.
    case "$("$pk12util" -l "$drop/$1" -W "$2" 2>&1)" in *"Friendly Name"*) return 0 ;; *) return 1 ;; esac
  fi
  printf '%s\n' "$2" | /usr/bin/openssl pkcs12 -in "$drop/$1" -passin stdin -nokeys -noout >/dev/null 2>&1
}
# Ask for a .p12 password until it opens the file (3 tries), and keep it in $password.
ask() {
  for _ in 1 2 3; do
    printf 'Password for %s (Enter if none): ' "$1"
    IFS= read -rs password
    echo
    if opens "$1" "$password"; then return 0; fi
    echo "That doesn't open $1 (${#password} characters received)."
  done
  die "that password doesn't open $1; nothing was uploaded"
}
ask developer_id_app.p12; dev_password=$password
ask mar-primary.p12; mar_password=$password
base64 <"$drop/developer_id_app.p12" | tr -d '\n' | put MACOS_DEVELOPER_ID_P12
# A .p12 exported without a password has no password secret; the workflow then imports with none.
if [ -n "$dev_password" ]; then printf '%s' "$dev_password" | put MACOS_DEVELOPER_ID_P12_PASSWORD; fi
base64 <"$drop/mar-primary.p12" | tr -d '\n' | put MAR_PRIMARY_P12
printf '%s' "$mar_password" | put MAR_PRIMARY_P12_PASSWORD
base64 <"${keys[0]}" | tr -d '\n' | put ASC_API_KEY_P8
id=$(basename "${keys[0]}" .p8)
printf '%s' "${id#AuthKey_}" | put ASC_KEY_ID
tr -d '\n' <"$sb" | put SAFEBROWSING_API_KEY
openssl rand -base64 24 | tr -d '\n' | put MACOS_KEYCHAIN_PASSWORD
echo "Done. Now delete the folder: rm -r \"$drop\""
