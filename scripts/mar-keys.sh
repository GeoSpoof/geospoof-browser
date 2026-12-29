#!/bin/bash
# Generates the two MAR signing key pairs, once (docs/decisions.md, "MAR keys: two RSA-4096 pairs in
# NSS databases outside the repo"). The primary signs every update; the secondary is the spare the
# updater also accepts, kept offline once backed up. Firefox's updater checks a MAR against the
# public certificates built into it (patch B4), using only the public key: macOS's
# MacVerifyCrypto.cpp takes the key with SecCertificateCopyPublicKey and checks an RSA SHA-384
# signature, with no trust chain and no validity dates.
#   scripts/mar-keys.sh            create ~/.config/geospoof-browser/mar/{primary,secondary}
#                                  (refuses if mar/ exists) and export the public certificates
#   scripts/mar-keys.sh --export   only re-export the public certificates from existing databases
# The databases have no password: signmar asks for one on the terminal otherwise, which an
# unattended release can't answer. They are protected like the Safe Browsing key: directory 0700,
# files 0600, outside the repo. Public certificates go to $GSB_WORK/mar-certs/{primary,secondary}.der.
# Prints only nicknames, SHA-256 fingerprints and the backup commands; never key material.
# certutil comes from an objdir (GSB_CERTUTIL overrides): NSS's own tool, built with the browser.
. "$(dirname "$0")/lib.sh"
mar_dir=${GSB_MAR_DIR:-"$HOME/.config/geospoof-browser/mar"}
certs="$GSB_WORK/mar-certs"
export_only=0
case "${1:-}" in
  --export) export_only=1 ;;
  "") ;;
  *) die "mar-keys: unknown option $1" ;;
esac
certutil=${GSB_CERTUTIL:-}
if [ -z "$certutil" ]; then
  for obj in "$GSB_WORK/obj-macos-release" "$GSB_WORK/obj-macos-aarch64"; do
    if [ -x "$obj/dist/bin/certutil" ]; then certutil="$obj/dist/bin/certutil"; break; fi
  done
fi
[ -n "$certutil" ] && [ -x "$certutil" ] || die "mar-keys: no certutil in an objdir's dist/bin; build once with scripts/build.sh, or set GSB_CERTUTIL"
nick() { printf 'geospoof-browser-mar-%s' "$1"; }
if [ "$export_only" -eq 0 ]; then
  [ ! -e "$mar_dir" ] || die "mar-keys: $mar_dir exists; the keys are made once (use --export for the certificates)"
  umask 077
  mkdir -p "$mar_dir"
  chmod 700 "$mar_dir" "$(dirname "$mar_dir")"
  noise_dir=$(mktemp -d /tmp/gsb-mar-noise-XXXXXX)
  trap 'rm -rf "$noise_dir"' EXIT
  for role in primary secondary; do
    db="$mar_dir/$role"
    mkdir -m 700 "$db"
    logged "$certutil" -N -d "sql:$db" --empty-password || die "mar-keys: certutil -N failed for $role"
    head -c 4096 /dev/urandom >"$noise_dir/noise"
    # Self-signed, RSA-4096, SHA-384 (the updater verifies SHA-384 signatures). 360 months: the
    # updater ignores validity dates, so this only keeps NSS tools from calling it expired.
    logged "$certutil" -S -x -d "sql:$db" -k rsa -g 4096 -Z SHA384 -n "$(nick "$role")" \
      -s "CN=GeoSpoof Browser MAR $role,O=GeoSpoof LLC" -t ",," -v 360 -z "$noise_dir/noise" ||
      die "mar-keys: certutil -S failed for $role"
    rm -f "$noise_dir/noise"
    chmod 600 "$db"/*
  done
fi
for role in primary secondary; do
  [ -d "$mar_dir/$role" ] || die "mar-keys: no key database $mar_dir/$role"
done
mkdir -p "$certs"
for role in primary secondary; do
  "$certutil" -L -d "sql:$mar_dir/$role" -n "$(nick "$role")" -r >"$certs/$role.der" 2>>"$GSB_LOG" ||
    die "mar-keys: couldn't export the $role certificate"
  say "mar-keys: $(nick "$role") SHA-256 $(shasum -a 256 "$certs/$role.der" | cut -d' ' -f1)"
done
say "mar-keys: public certificates in $certs (primary.der, secondary.der)"
if [ "$export_only" -eq 0 ]; then
  cat <<EOF
mar-keys: back up both private keys now, then keep the secondary offline. Losing both means
installed copies can never be updated. Run these yourself (each asks for a password you choose;
keep it in your password manager):
  $certutil -K -d sql:$mar_dir/primary      # lists the key (no output of key material)
  $(dirname "$certutil")/pk12util -o ~/Desktop/geospoof-browser-mar-primary.p12 -n $(nick primary) -d sql:$mar_dir/primary
  $(dirname "$certutil")/pk12util -o ~/Desktop/geospoof-browser-mar-secondary.p12 -n $(nick secondary) -d sql:$mar_dir/secondary
Move the two .p12 files to offline storage (an encrypted USB drive or your password manager's
file attachments), delete them from the Desktop, and then you may delete $mar_dir/secondary
from this Mac. Restore one with: pk12util -i <file>.p12 -d sql:<new empty NSS database>.
EOF
fi
