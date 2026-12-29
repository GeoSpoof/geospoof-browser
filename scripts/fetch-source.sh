#!/bin/bash
# Downloads the Firefox ESR source tarball named in config/upstream.toml and verifies it:
#   1. KEY's primary key fingerprint equals firefox.gpg_fingerprint,
#   2. SHA512SUMS.asc is a good signature over SHA512SUMS by that key,
#   3. SHA512SUMS's line for the tarball equals firefox.sha512,
#   4. the tarball's own SHA-512 equals firefox.sha512.
# Then 5. every macOS langpack (mac/xpi/<locale>.xpi) that signed SHA512SUMS lists, into xpi/, each
# checked against its line: scripts/prepare-tree.sh packages their page-visible strings
# (docs/decisions.md, "Mozilla's page-visible strings come from its signed macOS langpacks").
# Any mismatch stops with ERROR and leaves the tarball unmarked; nothing skips a check.
#   scripts/fetch-source.sh
# Output: $GSB_WORK/downloads/<version>/ with the tarball, a `verified` marker and xpi/.
. "$(dirname "$0")/lib.sh"

command -v gpg >/dev/null 2>&1 || die "fetch-source: gpg not installed (brew install gnupg)"

cfg="$GSB_REPO/config/upstream.toml"
want_sha=$(toml "$cfg" firefox.sha512)
want_fpr=$(toml "$cfg" firefox.gpg_fingerprint)
tarball_name="firefox-$FF_VERSION.source.tar.xz"
tarball="$GSB_DOWNLOADS/$tarball_name"
marker="$GSB_DOWNLOADS/verified"

mkdir -p "$GSB_DOWNLOADS"
fetch() { # fetch <url> <file>: resumes a partial download
  logged curl --fail --location --retry 3 --continue-at - --output "$2" "$1" || die "fetch-source: download failed: $1"
}
# 5. The langpacks, each against its line in SHA512SUMS (whose signature step 2 checked, now or on
# the run that wrote the marker). A complete earlier download is kept and checked again; a partial
# one is resumed; one that still doesn't match is deleted and is an error.
fetch_langpacks() {
  local dir="$GSB_DOWNLOADS/xpi" base n=0 want path file
  base=$(dirname "$(expand_url "$(toml "$cfg" firefox.sums_url)")")
  mkdir -p "$dir"
  while read -r want path; do
    file="$dir/$(basename "$path")"
    if ! { [ -f "$file" ] && [ "$(shasum -a 512 "$file" | awk '{print $1}')" = "$want" ]; }; then
      fetch "$base/$path" "$file"
      if [ "$(shasum -a 512 "$file" | awk '{print $1}')" != "$want" ]; then
        rm -f "$file"
        die "fetch-source: $path SHA-512 doesn't match SHA512SUMS's line for it"
      fi
    fi
    n=$((n + 1))
  done < <(awk '$2 ~ /^mac\/xpi\/[A-Za-z0-9-]+\.xpi$/ {print $1, $2}' "$GSB_DOWNLOADS/SHA512SUMS")
  [ "$n" -gt 0 ] || die "fetch-source: SHA512SUMS lists no mac/xpi/*.xpi langpacks"
  say "fetch-source: $n macOS langpacks verified against SHA512SUMS ($dir)"
}
if [ -f "$marker" ] && [ "$(cat "$marker")" = "$want_sha" ] && [ -f "$tarball" ]; then
  say "fetch-source: $tarball_name already verified ($GSB_DOWNLOADS)"
  fetch_langpacks
  exit 0
fi
rm -f "$marker"

say "fetch-source: downloading $FF_VERSION (log $GSB_LOG)"
fetch "$(expand_url "$(toml "$cfg" firefox.key_url)")" "$GSB_DOWNLOADS/KEY.tmp"
mv "$GSB_DOWNLOADS/KEY.tmp" "$GSB_DOWNLOADS/KEY"
for f in sums sums_signature; do
  url=$(expand_url "$(toml "$cfg" "firefox.${f}_url")")
  out="$GSB_DOWNLOADS/$(basename "$url")"
  rm -f "$out"
  fetch "$url" "$out"
done
# A complete earlier download is kept (curl's resume fails on a file that's already whole); it is
# still checked against the signed list below.
if ! { [ -f "$tarball" ] && [ "$(shasum -a 512 "$tarball" | awk '{print $1}')" = "$want_sha" ]; }; then
  fetch "$(expand_url "$(toml "$cfg" firefox.tarball_url)")" "$tarball"
fi

# A keyring of our own in the work dir, never the user's ~/.gnupg.
export GNUPGHOME="$GSB_WORK/gnupg"
mkdir -p "$GNUPGHOME"; chmod 700 "$GNUPGHOME"

# 1. Every primary key in KEY must be Mozilla's release key.
primaries=$(gpg --batch --with-colons --show-keys "$GSB_DOWNLOADS/KEY" 2>>"$GSB_LOG" |
  awk -F: '$1=="pub"{want=1; next} $1=="fpr" && want {print $10; want=0}')
[ -n "$primaries" ] || die "fetch-source: KEY holds no public key"
for fpr in $primaries; do
  [ "$fpr" = "$want_fpr" ] || die "fetch-source: KEY primary fingerprint $fpr is not $want_fpr"
done
logged gpg --batch --import "$GSB_DOWNLOADS/KEY" || die "fetch-source: gpg could not import KEY"

# 2. The signature must be good and made by that key (VALIDSIG's last field is the primary key).
status=$(gpg --batch --status-fd 1 --verify "$GSB_DOWNLOADS/SHA512SUMS.asc" "$GSB_DOWNLOADS/SHA512SUMS" 2>>"$GSB_LOG" || true)
printf '%s\n' "$status" >>"$GSB_LOG"
printf '%s\n' "$status" | grep -q '^\[GNUPG:\] GOODSIG ' || die "fetch-source: SHA512SUMS signature is not good"
sig_primary=$(printf '%s\n' "$status" | awk '$2=="VALIDSIG" {print $NF}')
[ "$sig_primary" = "$want_fpr" ] || die "fetch-source: SHA512SUMS signed by $sig_primary, not $want_fpr"

# 3. The signed list must carry the checksum we pinned.
listed=$(awk -v f="source/$tarball_name" '$2==f {print $1}' "$GSB_DOWNLOADS/SHA512SUMS")
[ "$listed" = "$want_sha" ] || die "fetch-source: SHA512SUMS lists ${listed:-nothing} for source/$tarball_name, config pins $want_sha"

# 4. The tarball must match it.
got=$(shasum -a 512 "$tarball" | awk '{print $1}')
[ "$got" = "$want_sha" ] || die "fetch-source: $tarball_name SHA-512 is $got, expected $want_sha"

printf '%s\n' "$want_sha" >"$marker"
say "fetch-source: $tarball_name verified: key $want_fpr, signature good, SHA-512 matches ($(du -h "$tarball" | cut -f1))"
fetch_langpacks
