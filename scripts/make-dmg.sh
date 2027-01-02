#!/bin/bash
# Copyright (c) 2026 GeoSpoof LLC.
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.
#
# Makes the unsigned DMG: the app, an "Applications" link to /Applications, and the generated
# branding's .DS_Store, background and volume icon (branding/generate.sh, from branding/assets/),
# with the volume's custom-icon flag and Mozilla's permissions (python/mozbuild/mozpack/dmg.py).
# scripts/release.sh runs it, then signs, notarizes and staples the DMG.
#   scripts/make-dmg.sh <app> <out.dmg>
# Made with `hdiutil create -srcfolder`, not Mozilla's `hdiutil makehybrid`, which gives every file a
# Finder-info record that `codesign --verify --strict` rejects in the app in the DMG and in any copy
# of it (measured 2026-12-29). The link is named Applications, not Mozilla's " ", because the
# background has no text: Finder's label under the link is the only one.
. "$(dirname "$0")/lib.sh"
app=${1:?usage: scripts/make-dmg.sh <app> <out.dmg>}
dmg=${2:?usage: scripts/make-dmg.sh <app> <out.dmg>}
[ -d "$app/Contents" ] || die "make-dmg: $app is not an app"
display_name=$(toml "$GSB_REPO/config/product.toml" display.name)
brand="$GSB_TREE/browser/branding/geospoof"
for f in dsstore background.png disk.icns; do
  [ -f "$brand/$f" ] || die "make-dmg: $brand/$f missing; run branding/generate.sh"
done
mkdir -p "$(dirname "$dmg")"
work=$(mktemp -d /tmp/gsb-dmg-stage-XXXXXX)
trap 'rm -rf "$work"' EXIT
stage="$work/dmg"
mkdir -p "$stage/.background"
logged ditto "$app" "$stage/$display_name.app" || die "make-dmg: couldn't stage the app"
cp "$brand/dsstore" "$stage/.DS_Store" && cp "$brand/background.png" "$stage/.background/background.png" &&
  cp "$brand/disk.icns" "$stage/.VolumeIcon.icns" && ln -s /Applications "$stage/Applications" ||
  die "make-dmg: couldn't stage the DMG's layout"
logged chmod -R a+rX,a-st,u+w,go-w "$stage" || die "make-dmg: chmod of the DMG's contents failed"
logged hdiutil create -volname "$display_name" -srcfolder "$stage" -fs HFS+ -format UDRW "$work/rw.dmg" ||
  die "make-dmg: hdiutil create failed"
# The custom-icon flag belongs on the volume's root, which -srcfolder doesn't copy from the stage
# folder (GetFileInfo -a showed it clear, 2026-12-31), so set it on the attached image, then compress.
mnt="$work/mnt"
mkdir "$mnt"
logged hdiutil attach -readwrite -nobrowse -noautoopen -noverify -mountpoint "$mnt" "$work/rw.dmg" ||
  die "make-dmg: couldn't attach the read-write image"
set_icon_flag() {
  SetFile -a C "$mnt" && rm -rf "$mnt/.fseventsd" "$mnt/.Trashes" && GetFileInfo -a "$mnt" | grep -q C
}
if ! logged set_icon_flag; then
  hdiutil detach -force "$mnt" >>"$GSB_LOG" 2>&1 || true
  die "make-dmg: couldn't set the volume's custom-icon flag"
fi
logged hdiutil detach "$mnt" || die "make-dmg: couldn't detach the read-write image"
logged hdiutil convert "$work/rw.dmg" -format UDBZ -ov -o "$dmg" || die "make-dmg: hdiutil convert failed"
say "make-dmg: $dmg"
