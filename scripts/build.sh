#!/bin/bash
# Builds and packages the work tree (scripts/prepare-tree.sh makes it) with
# mozconfigs/macos-aarch64.mozconfig. Runs in the background by default and prints the PID and log;
# the log ends with `build: done` and the measurements, or an `ERROR` line.
#   scripts/build.sh               GeoSpoof Browser build (branding and patches, step 4b on)
#   scripts/build.sh --plain       plain Firefox ESR with Mozilla's unofficial branding (step 4a)
#   scripts/build.sh --faster      `mach build faster` only, no package: for JS, jar.mn and
#                                  extension changes (not components.conf, moz.build or C++)
#   scripts/build.sh --release     the release build (mozconfigs/macos-release.mozconfig, objdir
#                                  obj-macos-release): PGO and LTO, the updater. scripts/release.sh
#                                  runs it; it signs nothing.
#     --pgo-profile <merged.profdata> --pgo-jarlog <en-US.log>
#                                  with --release: reuse an earlier release build's PGO profile and
#                                  jar log (its profile run writes them to
#                                  obj-macos-release/instrumented/merged.profdata and
#                                  obj-macos-release/jarlog/en-US.log) instead of running the
#                                  instrumented build and the profile run again
#   scripts/build.sh --foreground  stay attached (what the background job runs)
# configure's --enable-bootstrap (mozconfigs/common.mozconfig) downloads Mozilla's toolchains
# (clang, cbindgen, node, nasm, sccache, ...) into $GSB_WORK/mozbuild on first use; it installs
# nothing system-wide. Rust is the one toolchain it doesn't fetch: it uses rustc and cargo from PATH
# (rustup's), and never updates them. We don't run `mach bootstrap`: with --no-system-changes it
# does the same download plus debugging tools we don't use, and without it it upgrades rustup.
case " $* " in *" --release "*) export GSB_RELEASE=1 ;; esac
. "$(dirname "$0")/lib.sh"

foreground=0
plain=0
faster=0
release=0
pgo_profile=
pgo_jarlog=
args=("$@")
while [ $# -gt 0 ]; do
  case $1 in
    --foreground) foreground=1 ;;
    --plain) plain=1 ;;
    --faster) faster=1 ;;
    --release) release=1 ;;
    --pgo-profile) pgo_profile=${2:?--pgo-profile needs a file}; shift ;;
    --pgo-jarlog) pgo_jarlog=${2:?--pgo-jarlog needs a file}; shift ;;
    *) die "build: unknown option $1" ;;
  esac
  shift
done
set -- ${args[@]+"${args[@]}"}
if [ -n "$pgo_profile$pgo_jarlog" ]; then
  [ "$release" -eq 1 ] || die "build: --pgo-profile and --pgo-jarlog go with --release"
  [ -s "$pgo_profile" ] && [ -s "$pgo_jarlog" ] || die "build: --pgo-profile and --pgo-jarlog both need an existing, non-empty file"
fi
[ "$release" -eq 0 ] || [ "$plain$faster" = 00 ] || die "build: --release doesn't go with --plain or --faster"

if [ "$foreground" -eq 0 ]; then
  pidfile="$GSB_WORK/logs/build.pid"
  if [ -f "$pidfile" ] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then
    die "build: already running as PID $(cat "$pidfile") (log $(cat "$GSB_WORK/logs/build.logpath"))"
  fi
  nohup "$0" --foreground "$@" >>"$GSB_LOG" 2>&1 &
  echo $! >"$pidfile"
  printf '%s\n' "$GSB_LOG" >"$GSB_WORK/logs/build.logpath"
  say "build: started in the background, PID $!"
  say "build: log $GSB_LOG (ends with 'build: done' or an ERROR line)"
  exit 0
fi

# shellcheck disable=SC2046 # empty must mean no argument
mach_env $( [ "$plain" -eq 1 ] && echo --plain )
if [ "$release" -eq 1 ]; then
  # Everything a release build writes to a temporary directory goes to a /tmp/gsb-* folder of its
  # own, including the PGO profile run's Firefox profile (build/pgo/profileserver.py makes it with
  # Python's TemporaryDirectory). That profile sets geo.provider.testing, which replaces the
  # CoreLocation provider before it starts (dom/geolocation/Geolocation.cpp), so the profile run
  # never asks macOS for location.
  gsb_tmp=$(mktemp -d /tmp/gsb-release-build-XXXXXX)
  export TMPDIR="$gsb_tmp"
  trap 'rm -rf "$gsb_tmp"' EXIT
  # configure records the key file's path in about:buildconfig; a link in that folder keeps the
  # home folder's path out of it. It must exist for the whole build: the PGO build runs configure
  # again for its final pass.
  sb_source=${GSB_SAFEBROWSING_KEYFILE-$HOME/.config/geospoof-browser/safebrowsing.key}
  if [ -s "$sb_source" ]; then
    mkdir -m 700 "$gsb_tmp/keys"
    ln -s "$sb_source" "$gsb_tmp/keys/safebrowsing.key"
    export GSB_SAFEBROWSING_KEYFILE="$gsb_tmp/keys/safebrowsing.key"
  fi
    # One build id for the whole build. Without it each pass of a PGO build writes its own
  # buildid.h: the binaries kept the final pass's start time while application.ini and
  # platform.ini got the packaging time (measured 2026-12-29: 20261229062604 compiled in,
  # 20261229073501 in the .ini files), and the updater asks for the compiled-in one.
  export MOZ_BUILD_DATE=${MOZ_BUILD_DATE:-$(date +%Y%m%d%H%M%S)}
  if [ -n "$pgo_profile" ]; then
    export GSB_PGO_PROFILE="$pgo_profile" GSB_PGO_JARLOG="$pgo_jarlog"
  else
    unset GSB_PGO_PROFILE GSB_PGO_JARLOG
  fi
fi

start=$(date +%s)
if [ "$faster" -eq 1 ]; then
  say "build: $FF_VERSION, mach build faster (log $GSB_LOG)"
  mach build faster || die "build: mach build faster failed; the first error is the first 'error' line in $GSB_LOG"
  say "build: done"
  say "build: mach build faster $(( $(date +%s) - start )) s"
  exit 0
fi
# Presence only, never the value: mozconfigs/common.mozconfig passes the key file to configure when
# this is yes.
if [ -s "${GSB_SAFEBROWSING_KEYFILE-$HOME/.config/geospoof-browser/safebrowsing.key}" ]; then sb_key=yes; else sb_key=no; fi
# shellcheck disable=SC2154 # mach_env (lib.sh) sets mach_python
say "build: $FF_VERSION, $( [ "$plain" -eq 1 ] && echo plain ESR || echo GeoSpoof Browser )$( [ "$release" -eq 1 ] && printf ', release build, PGO %s' "$( [ -n "$pgo_profile" ] && echo "profile reused" || echo "full" )" )$( [ "$release" -eq 1 ] && echo ", build id $MOZ_BUILD_DATE" ), Safe Browsing key: $sb_key, SDK $(basename "$GSB_MACOS_SDK"), Python $("$mach_python" -V | cut -d' ' -f2), objdir $GSB_OBJ"

mach build || die "build: mach build failed; the first error is the first 'error:' line in $GSB_LOG"
build_end=$(date +%s)
mach package || die "build: mach package failed (log $GSB_LOG)"
end=$(date +%s)

if [ "$plain" -eq 1 ]; then app_name=Nightly; else app_name=$(toml "$GSB_REPO/config/product.toml" display.name); fi
app="$GSB_OBJ/dist/$app_name.app"
dmg=$(ls -t "$GSB_OBJ"/dist/*.dmg 2>/dev/null | head -1)
size() { du -sh "$1" 2>/dev/null | cut -f1; }
say "build: done"
say "build: mach build $(( (build_end - start) / 60 )) min (with configure, and the toolchain download on first use), package $(( (end - build_end) / 60 )) min, total $(( (end - start) / 60 )) min"
say "build: app $app"
say "build: package ${dmg:-none}"
say "build: disk: objdir $(size "$GSB_OBJ"), source tree with its git history $(size "$GSB_TREE"), toolchains $(size "$MOZBUILD_STATE_PATH"), sccache $(size "$SCCACHE_DIR"), downloads $(size "$GSB_WORK/downloads"), work dir $(size "$GSB_WORK")"
