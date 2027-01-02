#!/bin/bash
# Copyright (c) 2026 GeoSpoof LLC.
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.
#
# Makes branding/assets/dsstore, the DMG window's .DS_Store, which branding/generate.sh copies into
# the branding and scripts/make-dmg.sh puts on the DMG. Run it again after changing the display name
# (config/product.toml), the background (branding/assets/dmg-background.png) or the layout in
# branding/make-dsstore.py, and commit the output, as Mozilla commits theirs.
#   branding/make-dsstore.sh
# Needs uv (scripts/doctor.sh checks it); it fetches the exact ds-store and mac-alias below into its
# own cache. Works on a scratch HFS+ image named like the DMG, because the background's alias and
# bookmark name the volume they were made on. Scratch files are under /tmp/gsb-dsstore-*.
. "$(dirname "$0")/../scripts/lib.sh"
DS_STORE_VERSION=1.3.4
MAC_ALIAS_VERSION=2.2.4
command -v uv >/dev/null || die "make-dsstore: uv not found (brew install uv)"
display_name=$(toml "$GSB_REPO/config/product.toml" display.name)
background="$GSB_REPO/branding/assets/dmg-background.png"
[ -f "$background" ] || die "make-dsstore: $background missing"
out="$GSB_REPO/branding/assets/dsstore"
work=$(mktemp -d /tmp/gsb-dsstore-XXXXXX)
mnt="$work/mnt"
attached=
cleanup() {
  [ -z "$attached" ] || hdiutil detach -force "$mnt" >>"$GSB_LOG" 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
logged hdiutil create -size 16m -fs HFS+ -volname "$display_name" -type UDIF "$work/scratch.dmg" ||
  die "make-dsstore: hdiutil create failed"
mkdir "$mnt"
logged hdiutil attach -readwrite -nobrowse -noautoopen -noverify -mountpoint "$mnt" "$work/scratch.dmg" ||
  die "make-dsstore: couldn't attach the scratch image"
attached=1
mkdir "$mnt/.background"
cp "$background" "$mnt/.background/background.png"
# The pBBk bookmark, made by macOS (NSURL), as Finder writes it.
logged osascript -l JavaScript - "$mnt/.background/background.png" "$work/bookmark" <<'JXA' ||
ObjC.import("Foundation");
function run(argv) {
  const url = $.NSURL.fileURLWithPath(argv[0]);
  const data = url.bookmarkDataWithOptionsIncludingResourceValuesForKeysRelativeToURLError(0, $(), $(), null);
  if (data.isNil() || !data.writeToFileAtomically(argv[1], true)) throw new Error("no bookmark");
}
JXA
  die "make-dsstore: couldn't make the background's bookmark"
logged uv run --no-project --with "ds-store==$DS_STORE_VERSION" --with "mac-alias==$MAC_ALIAS_VERSION" \
  python3 "$GSB_REPO/branding/make-dsstore.py" "$mnt" "$display_name.app" "$work/bookmark" "$work/DS_Store" ||
  die "make-dsstore: make-dsstore.py failed (log $GSB_LOG)"
logged hdiutil detach "$mnt" || die "make-dsstore: couldn't detach the scratch image"
attached=
cp "$work/DS_Store" "$out"
say "make-dsstore: wrote branding/assets/dsstore for '$display_name.app' and Applications"
