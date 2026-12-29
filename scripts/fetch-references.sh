#!/bin/bash
# Fetches Mozilla's own Firefox ESR builds for macOS, the references the leak suite compares
# GeoSpoof Browser with (tests/leaks/lib/session.mjs, REFERENCES):
#   scripts/fetch-references.sh [locale ...]
# Default: en-US ja-JP-mac fr en-GB es-MX es-ES pt-PT zh-TW sv-SE nb-NO. For each locale whose app
# isn't in $GSB_WORK/reference/ yet: download mac/<locale>/Firefox <version>.dmg from
# archive.mozilla.org, check its SHA-512 against the line for it in the SHA512SUMS that
# scripts/fetch-source.sh verified with Mozilla's GPG key (run that first), mount it read-only at
# /tmp/gsb-ref-<locale>, copy the app out, detach and delete the dmg. Nothing is installed.
# Apps: en-US is "Firefox ESR.app", ja-JP-mac "Firefox ESR ja.app", any other "Firefox ESR <locale>.app".
. "$(dirname "$0")/lib.sh"
sums="$GSB_DOWNLOADS/SHA512SUMS"
[ -f "$GSB_DOWNLOADS/verified" ] && [ -f "$sums" ] ||
  die "fetch-references: no verified SHA512SUMS in $GSB_DOWNLOADS; run scripts/fetch-source.sh"
ref_dir="$GSB_WORK/reference"
mkdir -p "$ref_dir"
[ "$#" -gt 0 ] || set -- en-US ja-JP-mac fr en-GB es-MX es-ES pt-PT zh-TW sv-SE nb-NO
app_name() {
  case "$1" in
    en-US) printf 'Firefox ESR.app' ;;
    ja-JP-mac) printf 'Firefox ESR ja.app' ;;
    *) printf 'Firefox ESR %s.app' "$1" ;;
  esac
}
mount=""
dmg=""
cleanup() {
  if [ -n "$mount" ] && [ -d "$mount" ]; then hdiutil detach -quiet "$mount" >>"$GSB_LOG" 2>&1 || hdiutil detach -force "$mount" >>"$GSB_LOG" 2>&1 || true; fi
  if [ -n "$dmg" ]; then rm -f "$dmg"; fi
}
trap cleanup EXIT
for locale in "$@"; do
  case "$locale" in
    *[!A-Za-z0-9-]* | "") die "fetch-references: bad locale '$locale'" ;;
  esac
  app="$ref_dir/$(app_name "$locale")"
  if [ -d "$app" ]; then
    say "fetch-references: $locale: $(basename "$app") already present"
    continue
  fi
  file="mac/$locale/Firefox $FF_VERSION.dmg"
  # SHA512SUMS lines are "<sha512>  <path>", and the path has a space in it.
  want=$(awk -v f="$file" '{ sha = $1; sub(/^[0-9a-f]+  /, ""); if ($0 == f) print sha }' "$sums")
  [ -n "$want" ] || die "fetch-references: SHA512SUMS lists no $file"
  dmg="$ref_dir/.fetch-$locale.dmg"
  rm -f "$dmg"
  url="https://archive.mozilla.org/pub/firefox/releases/$FF_VERSION/mac/$locale/Firefox%20$FF_VERSION.dmg"
  say "fetch-references: $locale: downloading (log $GSB_LOG)"
  logged curl --fail --location --retry 3 --output "$dmg" "$url" || die "fetch-references: download failed: $url"
  got=$(shasum -a 512 "$dmg" | awk '{print $1}')
  [ "$got" = "$want" ] || die "fetch-references: $file SHA-512 is $got, SHA512SUMS lists $want"
  mount="/tmp/gsb-ref-$locale"
  [ ! -e "$mount" ] || die "fetch-references: $mount already exists; detach it (hdiutil detach $mount) or remove it"
  logged hdiutil attach -nobrowse -readonly -noautoopen -mountpoint "$mount" "$dmg" ||
    die "fetch-references: hdiutil could not mount $dmg"
  src=$(find "$mount" -maxdepth 1 -name '*.app' -type d | head -1)
  [ -n "$src" ] || die "fetch-references: no .app in $file"
  rm -rf "$app.tmp"
  logged ditto "$src" "$app.tmp" || die "fetch-references: could not copy $(basename "$src") out of $file"
  logged hdiutil detach "$mount" || die "fetch-references: hdiutil could not detach $mount"
  mount=""
  rm -f "$dmg"
  dmg=""
  version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app.tmp/Contents/Info.plist" 2>>"$GSB_LOG" || true)
  if [ "$version" != "$FF_VERSION_NUMBER" ]; then
    rm -rf "$app.tmp"
    die "fetch-references: $file holds version ${version:-unknown}, not $FF_VERSION_NUMBER"
  fi
  mv "$app.tmp" "$app"
  say "fetch-references: $locale: $(basename "$app") $version, SHA-512 matches the signed SHA512SUMS"
done
