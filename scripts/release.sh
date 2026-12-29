#!/bin/bash
# The local release pipeline for macOS on Apple silicon (docs/release.md is its checklist;
# docs/decisions.md, "0.1 is built, signed and notarized on the build Mac by scripts/release.sh").
# From a clean commit it builds the release configuration, signs the app with the Developer ID,
# notarizes and staples it, makes the complete update (MAR) signed with the MAR key, packages and
# notarizes the DMG, checks Gatekeeper, and writes the update feed, the source archive and the
# publish steps. It never uploads, tags or pushes anything: publishing is the maintainer's go-ahead
# (publish-steps.md in the output folder).
#   scripts/release.sh [--out <dir>] [--pgo-profile <merged.profdata> --pgo-jarlog <en-US.log>]
#   scripts/release.sh --package-only [--out <dir>]
#                                         sign and package the existing release build again (after
#                                         a failure past the build): only if the build's inputs at
#                                         HEAD equal those of the commit it was built from
#   scripts/release.sh --foreground ...   stay attached (what the background job runs)
# Runs in the background like scripts/build.sh: prints the PID and the log, whose last line is
# `release: done <dir>` or an `ERROR` line. The output folder defaults to
# $GSB_WORK/release/<label slug>-<build id>/:
#   GeoSpoof-Browser-<label>-macOS-arm64.dmg          signed, notarized, stapled
#   GeoSpoof-Browser-<label>-<build id>-macOS-arm64.complete.mar   signed with the primary MAR key
#   release.json, SHA256SUMS, feed/ (scripts/update-feed.sh), source/ (scripts/source-tarball.sh),
#   pgo/ (the PGO profile and jar log, for reuse with --pgo-profile), publish-steps.md
# Needs (checked first): a clean checkout, the Safe Browsing key file, the MAR key databases
# (scripts/mar-keys.sh), one "Developer ID Application" identity for config/product.toml's team in
# the keychain (or GSB_SIGN_IDENTITY), asc signed in (`asc auth status`), xz, and 80 GB free.
export GSB_RELEASE=1
. "$(dirname "$0")/lib.sh"
foreground=0
package_only=0
out=
pgo_profile=
pgo_jarlog=
args=("$@")
while [ $# -gt 0 ]; do
  case $1 in
        --foreground) foreground=1 ;;
    --package-only) package_only=1 ;;
    --out) out=${2:?--out needs a folder}; shift ;;
    --pgo-profile) pgo_profile=${2:?--pgo-profile needs a file}; shift ;;
    --pgo-jarlog) pgo_jarlog=${2:?--pgo-jarlog needs a file}; shift ;;
    *) die "release: unknown option $1" ;;
  esac
  shift
done
set -- ${args[@]+"${args[@]}"}
product="$GSB_REPO/config/product.toml"
display_name=$(toml "$product" display.name)
label=$(toml "$product" release.label)
slug=$(printf '%s' "$label" | tr ' ' '-')
file_label=$(printf '%s' "$display_name" | tr ' ' '-')-$slug
team_id=$(toml "$product" apple.team_id)
mar_channel=$(toml "$product" release.mar_channel_id)
update_channel=$(toml "$product" release.update_channel)
mar_dir=${GSB_MAR_DIR:-"$HOME/.config/geospoof-browser/mar"}
mar_nick=geospoof-browser-mar-primary
sb_key=${GSB_SAFEBROWSING_KEYFILE-$HOME/.config/geospoof-browser/safebrowsing.key}
# --- Preflight: everything that can fail without a build fails here, before hours of building.
[ -z "$(git -C "$GSB_REPO" status --porcelain)" ] || die "release: $GSB_REPO has uncommitted or untracked files; a release is built from a commit"
# prepare-tree.sh rsyncs all of additions/ and build-extension.sh copies all of extension/additions/,
# tracked or not, while the source archive is git archive of the commit. So no file there may be
# outside git, ignored ones (a .DS_Store) included.
stray=$(git -C "$GSB_REPO" ls-files --others -- additions extension/additions)
[ -z "$stray" ] || die "release: files in additions/ or extension/additions/ that git doesn't track would ship but not be in the source archive: $(printf '%s' "$stray" | tr '\n' ' ')"
commit=$(git -C "$GSB_REPO" rev-parse HEAD)
branch=$(git -C "$GSB_REPO" rev-parse --abbrev-ref HEAD)
[ -s "$sb_key" ] || die "release: no Safe Browsing key at $sb_key (docs/decisions.md, 'The Safe Browsing key goes in at configure time')"
[ -d "$mar_dir/primary" ] || die "release: no MAR key database at $mar_dir/primary; run scripts/mar-keys.sh"
[ "$(stat -f %Lp "$mar_dir")" = 700 ] || die "release: $mar_dir must be mode 700"
if [ -n "${GSB_SIGN_IDENTITY:-}" ]; then
  identity=$GSB_SIGN_IDENTITY
else
  identities=$(security find-identity -v -p codesigning 2>>"$GSB_LOG" | sed -n "s/.*\"\(Developer ID Application: .* ($team_id)\)\".*/\1/p" | sort -u)
  [ "$(printf '%s\n' "$identities" | grep -c .)" = 1 ] || die "release: expected one 'Developer ID Application: … ($team_id)' identity in the keychain, found $(printf '%s\n' "$identities" | grep -c .); set GSB_SIGN_IDENTITY"
  identity=$identities
fi
asc auth status >>"$GSB_LOG" 2>&1 || die "release: asc isn't signed in (asc auth status); notarization needs it"
command -v xz >/dev/null || die "release: xz not installed (brew install xz); the MAR tools compress with it"
free_gb=$(df -g "$GSB_WORK" | awk 'NR == 2 { print $4 }')
[ "$free_gb" -ge 80 ] || die "release: $free_gb GB free in $GSB_WORK; a release build needs 80"
if [ -n "$pgo_profile$pgo_jarlog" ]; then
  [ "$package_only" -eq 0 ] || die "release: --pgo-profile doesn't go with --package-only"
  [ -s "$pgo_profile" ] && [ -s "$pgo_jarlog" ] || die "release: --pgo-profile and --pgo-jarlog both need an existing, non-empty file"
fi
# What the release build in the objdir was built from (written after each build). Everything that
# goes into a build: the patches, the files copied into the tree, the branding, the configuration
# and the scripts that make the tree and build it.
build_marker="$GSB_OBJ/gsb-release-build.json"
build_inputs=(patches additions branding extension mozconfigs config/product.toml config/upstream.toml
  scripts/lib.sh scripts/prepare-tree.sh scripts/build-extension.sh scripts/build.sh scripts/fetch-source.sh)
if [ "$package_only" -eq 1 ]; then
  [ -f "$build_marker" ] || die "release: --package-only needs a release build in $GSB_OBJ (no $build_marker)"
  build_commit=$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["commit"])' "$build_marker")
  git -C "$GSB_REPO" diff --quiet "$build_commit" HEAD -- "${build_inputs[@]}" ||
    die "release: the build inputs changed since $build_commit, which the objdir's build is from; build again"
fi
[ -z "$out" ] || [ ! -e "$out" ] || [ -z "$(ls -A "$out")" ] || die "release: $out exists and isn't empty"
if [ "$foreground" -eq 0 ]; then
  pidfile="$GSB_WORK/logs/release.pid"
  if [ -f "$pidfile" ] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then
    die "release: already running as PID $(cat "$pidfile") (log $(cat "$GSB_WORK/logs/release.logpath"))"
  fi
  nohup "$0" --foreground "$@" >>"$GSB_LOG" 2>&1 &
  echo $! >"$pidfile"
  printf '%s\n' "$GSB_LOG" >"$GSB_WORK/logs/release.logpath"
  say "release: started in the background, PID $!"
  say "release: log $GSB_LOG (ends with 'release: done <dir>' or an ERROR line)"
  exit 0
fi
start=$(date +%s)
say "release: $display_name $label from $branch at $commit, signing as $identity"
# step <what> <command...>: run a repo script with its output in this log.
step() {
  local what=$1; shift
  say "release: $what"
  "$@" >>"$GSB_LOG" 2>&1 || die "release: $what failed (log $GSB_LOG)"
}
work=$(mktemp -d "$GSB_WORK/release-work-XXXXXX")
mnt=
cleanup() {
  if [ -n "$mnt" ] && [ -d "$mnt" ] && mount | grep -qF " on $mnt "; then hdiutil detach -quiet "$mnt" || true; fi
  case "$work" in "$GSB_WORK"/release-work-*) rm -rf "$work" ;; esac
}
trap cleanup EXIT
# --- Build.
if [ "$package_only" -eq 0 ]; then
  rm -f "$build_marker"
  step "fetch the Firefox source" "$GSB_REPO/scripts/fetch-source.sh"
  step "prepare the work tree" "$GSB_REPO/scripts/prepare-tree.sh" --replace
  step "build the built-in add-on" env VITEST_MAX_WORKERS=3 "$GSB_REPO/scripts/build-extension.sh"
  build_args=(--release --foreground)
  [ -z "$pgo_profile" ] || build_args+=(--pgo-profile "$pgo_profile" --pgo-jarlog "$pgo_jarlog")
  step "release build ($( [ -n "$pgo_profile" ] && echo "PGO profile reused" || echo "full PGO" ), LTO)" "$GSB_REPO/scripts/build.sh" "${build_args[@]}"
  build_commit=$commit
  pgo=$( [ -n "$pgo_profile" ] && echo "profile reused" || echo full )
  printf '{"commit": "%s", "pgo": "%s", "built_at": "%s"}\n' "$build_commit" "$pgo" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$build_marker"
else
  pgo=$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["pgo"])' "$build_marker")
  say "release: packaging the existing release build, built from $build_commit ($pgo PGO)"
fi
build_end=$(date +%s)
mach_env
mar_tool="$GSB_OBJ/dist/host/bin/mar"
signmar="$GSB_OBJ/dist/bin/signmar"
[ -x "$mar_tool" ] && [ -x "$signmar" ] || die "release: the build has no mar or signmar (is the updater on?)"
build_dmg=$(ls -t "$GSB_OBJ"/dist/*.dmg 2>/dev/null | head -1)
[ -n "$build_dmg" ] || die "release: mach package wrote no DMG in $GSB_OBJ/dist"
# --- The app, out of the build's DMG (mach macos-sign needs a packaged app, not the objdir's).
mnt="$work/mnt"
mkdir -p "$mnt" "$work/app"
logged hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$mnt" "$build_dmg" || die "release: couldn't attach $build_dmg"
app="$work/app/$display_name.app"
logged ditto "$mnt/$display_name.app" "$app" || die "release: couldn't copy the app out of $build_dmg"
logged hdiutil detach "$mnt" || die "release: couldn't detach $build_dmg"
mnt=
[ -s "$app/Contents/Resources/precomplete" ] || die "release: the app has no Contents/Resources/precomplete; complete updates need it"
ini="$app/Contents/Resources/application.ini"
ini_value() { sed -n "s/^$1=//p" "$ini" | head -1; }
build_id=$(ini_value BuildID)
app_version=$(ini_value Version)
update_url=$(ini_value URL)
[ -n "$build_id" ] && [ -n "$app_version" ] || die "release: no BuildID or Version in application.ini"
# The build id compiled into the binaries is the one the updater sends; it must be application.ini's.
for binary in "$app/Contents/MacOS/XUL" "$app/Contents/MacOS/$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist")"; do
  strings -a "$binary" | grep -qx "$build_id" || die "release: $(basename "$binary") doesn't contain application.ini's build id $build_id (MOZ_BUILD_DATE not fixed for the build?)"
done
[ "$update_url" = "$(toml "$product" release.update_url)" ] || die "release: application.ini's update URL is '$update_url', not config/product.toml's"
build_target=$(python3 -c 'import json, sys; s = json.load(open(sys.argv[1]))["substs"]; print(s["OS_TARGET"] + "_" + s["TARGET_XPCOM_ABI"])' "$GSB_OBJ/config.status.json")
release_slug="$slug-$build_id"
[ -n "$out" ] || out="$GSB_WORK/release/$release_slug"
[ ! -e "$out" ] || [ -z "$(ls -A "$out")" ] || die "release: $out exists and isn't empty"
mkdir -p "$out"
say "release: build $build_id (Firefox $app_version, $build_target) into $out"
# The profile and jar log of a full PGO build, for a later --pgo-profile.
if [ "$pgo" = full ] && [ -s "$GSB_OBJ/instrumented/merged.profdata" ]; then
  mkdir -p "$out/pgo"
  cp "$GSB_OBJ/instrumented/merged.profdata" "$out/pgo/merged.profdata"
  [ ! -s "$GSB_OBJ/jarlog/en-US.log" ] || cp "$GSB_OBJ/jarlog/en-US.log" "$out/pgo/en-US.log"
fi
# --- Sign, with Mozilla's hardened-runtime entitlements less the two only Apple can grant
# (com.apple.application-identifier and the passkey entitlement; docs/decisions.md).
say "release: signing the app"
logged mach macos-sign -a "$app" -s "$identity" -e production-without-restricted -c release || die "release: mach macos-sign failed (log $GSB_LOG)"
logged codesign --verify --deep --strict --verbose=2 "$app" || die "release: codesign --verify failed on the signed app"
codesign -dvv "$app" 2>&1 | grep -q '^Timestamp=' || die "release: the app's signature has no secure timestamp; notarization needs one"
restricted=$(codesign -d --entitlements - --xml "$app" 2>/dev/null | grep -c 'com.apple.application-identifier\|public-key-credential' || true)
[ "$restricted" = 0 ] || die "release: the app is signed with a restricted entitlement"
# notarize <file>: submit and wait; prints the submission id. On anything but Accepted, writes
# Apple's log into this log and fails.
notarize() {
  local json id status
  json=$(asc notarization submit --file "$1" --wait --timeout 1h --output json 2>>"$GSB_LOG") || {
    printf '%s\n' "$json" >>"$GSB_LOG"
    die "release: notarization submit of $(basename "$1") failed (log $GSB_LOG)"
  }
  printf '%s\n' "$json" >>"$GSB_LOG"
  read -r id status < <(printf '%s' "$json" | python3 -c '
import json, sys
d = json.load(sys.stdin)
found = {}
def walk(v):
    if isinstance(v, dict):
        for k, x in v.items():
            if k in ("id", "status") and isinstance(x, str) and k not in found:
                found[k] = x
            walk(x)
    elif isinstance(v, list):
        for x in v:
            walk(x)
walk(d)
print(found.get("id", "-"), found.get("status", "-"))')
  if [ "$status" != Accepted ]; then
    [ "$id" = - ] || asc notarization log --id "$id" >>"$GSB_LOG" 2>&1 || true
    die "release: notarization of $(basename "$1") ended '$status' (submission $id; Apple's log is in $GSB_LOG)"
  fi
  printf '%s\n' "$id"
}
say "release: notarizing the app"
logged ditto -c -k --keepParent "$app" "$work/app.zip" || die "release: couldn't zip the app"
app_notarization=$(notarize "$work/app.zip") || exit 1
logged xcrun stapler staple "$app" || die "release: stapling the app failed"
# --- The complete update, signed with the primary MAR key.
mar_name="$file_label-$build_id-macOS-arm64.complete.mar"
say "release: making and signing the complete update"
logged env MAR="$mar_tool" MOZ_PRODUCT_VERSION="$app_version" MAR_CHANNEL_ID="$mar_channel" XZ="$(command -v xz)" \
  "$GSB_TREE/tools/update-packaging/make_full_update.sh" -q "$work/unsigned.mar" "$app" || die "release: make_full_update.sh failed"
logged "$signmar" -d "sql:$mar_dir/primary" -n "$mar_nick" -s "$work/unsigned.mar" "$out/$mar_name" || die "release: signmar couldn't sign the MAR"
logged "$signmar" -D "$GSB_TREE/toolkit/mozapps/update/updater/release_primary.der" -v "$out/$mar_name" ||
  die "release: the signed MAR doesn't verify against the certificate built into the updater"
logged "$mar_tool" -T "$out/$mar_name" || die "release: mar -T can't read the MAR"
# --- The DMG, signed and notarized. Mozilla's layout (python/mozbuild/mozpack/dmg.py: the app, a
# " " link to /Applications, the branding's .DS_Store, background and volume icon, the custom-icon
# flag, Mozilla's permissions), but made with `hdiutil create -srcfolder`: dmg.py's macOS path
# (`hdiutil makehybrid`) gives every file a Finder-info record, which `codesign --verify --strict`
# rejects as detritus in the app in the DMG and in any copy of it (measured 2026-12-29).
dmg_name="$file_label-macOS-arm64.dmg"
say "release: packaging, signing and notarizing the DMG"
stage="$work/dmg"
brand="$GSB_TREE/browser/branding/geospoof"
mkdir -p "$stage/.background"
logged ditto "$app" "$stage/$display_name.app" || die "release: couldn't stage the app for the DMG"
cp "$brand/dsstore" "$stage/.DS_Store" && cp "$brand/background.png" "$stage/.background/background.png" &&
  cp "$brand/disk.icns" "$stage/.VolumeIcon.icns" && ln -s /Applications "$stage/ " || die "release: couldn't stage the DMG's layout"
logged chmod -R a+rX,a-st,u+w,go-w "$stage" || die "release: chmod of the DMG's contents failed"
logged SetFile -a C "$stage" || die "release: SetFile couldn't set the volume's custom-icon flag"
logged hdiutil create -volname "$display_name" -srcfolder "$stage" -fs HFS+ -format UDBZ -ov "$out/$dmg_name" || die "release: hdiutil create failed"
logged codesign --force --timestamp --sign "$identity" "$out/$dmg_name" || die "release: signing the DMG failed"
dmg_notarization=$(notarize "$out/$dmg_name") || exit 1
logged xcrun stapler staple "$out/$dmg_name" || die "release: stapling the DMG failed"
# --- Gatekeeper, on the app and on the app as the DMG delivers it.
say "release: Gatekeeper checks"
gatekeeper() { # gatekeeper <what> <spctl args...>: the assessment must be accepted, as Notarized Developer ID
  local result
  result=$(spctl "${@:2}" 2>&1) || { printf '%s\n' "$result" >>"$GSB_LOG"; die "release: Gatekeeper rejected $1: $result"; }
  printf '%s: %s\n' "$1" "$result" >>"$GSB_LOG"
  printf '%s\n' "$result" | grep -q 'source=Notarized Developer ID' || die "release: Gatekeeper accepted $1 but not as Notarized Developer ID: $result"
  say "release: Gatekeeper: $1 accepted, Notarized Developer ID"
}
gatekeeper "the app" -a -t exec -vv "$app"
gatekeeper "the DMG" -a -t open --context context:primary-signature -vv "$out/$dmg_name"
logged xcrun stapler validate "$app" || die "release: stapler validate failed on the app"
logged xcrun stapler validate "$out/$dmg_name" || die "release: stapler validate failed on the DMG"
mnt="$work/mnt"
logged hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$mnt" "$out/$dmg_name" || die "release: couldn't attach the release DMG"
gatekeeper "the app in the DMG" -a -t exec -vv "$mnt/$display_name.app"
logged codesign --verify --deep --strict "$mnt/$display_name.app" || die "release: the app in the DMG doesn't verify"
if command -v syspolicy_check >/dev/null; then
  logged syspolicy_check distribution "$mnt/$display_name.app" || die "release: syspolicy_check distribution failed (log $GSB_LOG)"
  say "release: syspolicy_check distribution passed"
fi
logged hdiutil detach "$mnt" || die "release: couldn't detach the release DMG"
mnt=
# --- What is published, and how.
say "release: release.json, the feed, the source archive and the publish steps"
python3 - "$out" "$dmg_name" "$mar_name" <<PY || die "release: couldn't write release.json"
import hashlib, json, os, sys
out, dmg, mar = sys.argv[1:]
def digest(name, algo):
    h = hashlib.new(algo)
    with open(os.path.join(out, name), "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()
def entry(name):
    return {"file": name, "size": os.path.getsize(os.path.join(out, name)),
            "sha256": digest(name, "sha256"), "sha512": digest(name, "sha512")}
release = {
    "product": "$display_name", "label": "$label", "version": "$(toml "$product" release.version)",
    "number": $(toml "$product" release.number), "firefox_version": "$FF_VERSION",
    "app_version": "$app_version", "build_id": "$build_id", "build_target": "$build_target",
    "update_channel": "$update_channel", "mar_channel_id": "$mar_channel", "slug": "$release_slug",
        "commit": "$build_commit", "packaged_from": "$commit", "branch": "$branch", "pgo": "$pgo",
    "signing_identity": "$identity",
    "notarization": {"app": "$app_notarization", "dmg": "$dmg_notarization"},
    "dmg": entry(dmg), "mar": entry(mar),
}
with open(os.path.join(out, "release.json"), "w") as f:
    json.dump(release, f, indent=2)
    f.write("\n")
PY
(cd "$out" && shasum -a 256 "$dmg_name" "$mar_name" >SHA256SUMS) || die "release: couldn't write SHA256SUMS"
step "write the update feed" "$GSB_REPO/scripts/update-feed.sh" --release "$out" --previous "$GSB_REPO/config/releases.json" \
  --base-url https://cdn.geospoof.com --out "$out/feed"
step "write the source archive" "$GSB_REPO/scripts/source-tarball.sh" "$build_commit" "$out/source"
"$GSB_REPO/scripts/publish-steps.sh" "$out" >"$out/publish-steps.md" 2>>"$GSB_LOG" || die "release: couldn't write publish-steps.md"
end=$(date +%s)
cleanup
trap - EXIT
step "check that the Safe Browsing key is in no log or output file" "$GSB_REPO/scripts/check-key-absent.sh" "$GSB_LOG" "$out"
say "release: build $(( (build_end - start) / 60 )) min, signing to publish steps $(( (end - build_end) / 60 )) min, total $(( (end - start) / 60 )) min; output $(du -sh "$out" | cut -f1)"
say "release: done $out"
