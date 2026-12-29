# shellcheck shell=bash
# Shared setup for scripts/*.sh. Source it; don't run it.
#
# Sets GSB_REPO (this checkout), GSB_WORK (the work dir, outside the repo), GSB_LOG (this script's
# log file) and the Firefox version from config/upstream.toml. Scripts print a few lines; the full
# output of every command goes to $GSB_LOG. A failure is one `ERROR <what>: <reason>` line.

set -eu

# From this file's own path, so scripts outside scripts/ (branding/, tests/update/) can source it.
GSB_REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
GSB_WORK=${GSB_WORK:-"$HOME/Library/Caches/GeoSpoofBrowser"}
export GSB_REPO GSB_WORK

# Xcode, not the Command Line Tools, for this process and its children only. Never xcode-select -s.
export DEVELOPER_DIR=${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}

# Keep Mozilla's toolchains and the compiler cache in the work dir rather than ~/.mozbuild and
# ~/Library/Caches/Mozilla.sccache, so `du -sh $GSB_WORK` is the whole cost and one folder removes it.
export MOZBUILD_STATE_PATH="$GSB_WORK/mozbuild"
export SCCACHE_DIR="$GSB_WORK/sccache"

mkdir -p "$GSB_WORK/logs"
GSB_SCRIPT=$(basename "$0" .sh)
GSB_LOG=${GSB_LOG:-"$GSB_WORK/logs/$GSB_SCRIPT-$(date +%Y%m%d-%H%M%S).log"}
export GSB_LOG

say() { printf '%s\n' "$*"; printf '%s %s\n' "$(date +%H:%M:%S)" "$*" >>"$GSB_LOG"; }
die() { printf 'ERROR %s\n' "$*" >&2; printf '%s ERROR %s\n' "$(date +%H:%M:%S)" "$*" >>"$GSB_LOG"; exit 1; }
# Run a command with its output in the log only.
logged() { printf '%s $ %s\n' "$(date +%H:%M:%S)" "$*" >>"$GSB_LOG"; "$@" >>"$GSB_LOG" 2>&1; }

# toml <file> <table.key>: print one string or integer value (python3 tomllib, 3.11+).
toml() {
  python3 - "$1" "$2" <<'PY'
import sys, tomllib
with open(sys.argv[1], "rb") as f:
    value = tomllib.load(f)
for part in sys.argv[2].split("."):
    value = value[part]
print(value)
PY
}

FF_VERSION=$(toml "$GSB_REPO/config/upstream.toml" firefox.version)
# Without the "esr" suffix, as Mozilla's tree and the built app report it.
FF_VERSION_NUMBER=${FF_VERSION%esr}
GSB_DOWNLOADS="$GSB_WORK/downloads/$FF_VERSION"
GSB_TREE="$GSB_WORK/src/firefox-$FF_VERSION"
# GSB_RELEASE=1 (scripts/build.sh --release, run.sh --release, mach.sh --release) selects the
# release build: mozconfigs/macos-release.mozconfig and its objdir.
if [ "${GSB_RELEASE:-}" = 1 ]; then
  GSB_OBJ="$GSB_WORK/obj-macos-release"
else
  GSB_OBJ="$GSB_WORK/obj-macos-aarch64"
fi
export FF_VERSION FF_VERSION_NUMBER GSB_DOWNLOADS GSB_TREE GSB_OBJ

# expand_url <template>: replace {version}.
expand_url() { printf '%s' "$1" | sed "s/{version}/$FF_VERSION/g"; }

# mach_env [--plain]: cd into the work tree and set up the environment mach needs here (MOZCONFIG,
# MOZ_UPLOAD_DIR, the macOS SDK, Python for mach, no mach telemetry). Defines `mach <args>`, which runs
# `./mach --no-interactive <args>`. Used by build.sh and mach.sh.
mach_env() {
  [ -d "$GSB_TREE/.git" ] || die "mach_env: no work tree at $GSB_TREE; run scripts/prepare-tree.sh"
  cd "$GSB_TREE"

  # GSB_MOZCONFIG picks another mozconfig; GSB_RELEASE=1 the release one.
  if [ "${GSB_RELEASE:-}" = 1 ]; then default_mozconfig=macos-release; else default_mozconfig=macos-aarch64; fi
  export MOZCONFIG="${GSB_MOZCONFIG:-$GSB_REPO/mozconfigs/$default_mozconfig.mozconfig}"
  # The updater's channel, MAR channel id and feed URL (product patch B10), from
  # config/product.toml. Only a build with the updater (the release mozconfig) uses them.
  GSB_UPDATE_CHANNEL=$(toml "$GSB_REPO/config/product.toml" release.update_channel)
  GSB_MAR_CHANNEL_ID=$(toml "$GSB_REPO/config/product.toml" release.mar_channel_id)
  export GSB_UPDATE_CHANNEL GSB_MAR_CHANNEL_ID
  if [ "${1:-}" = --plain ]; then
    unset MOZ_APPUPDATE_URL
  else
    MOZ_APPUPDATE_URL=$(toml "$GSB_REPO/config/product.toml" release.update_url)
    export MOZ_APPUPDATE_URL
  fi
  # Where a test harness's artifacts go. Without it, a mochitest timeout's profiler dump lands in
  # ~/Downloads as profile_0_<pid>.json (tools/profiler/core/platform.cpp,
  # profiler_lookup_async_signal_dump_directory, prefers MOZ_UPLOAD_DIR).
  export MOZ_UPLOAD_DIR="$GSB_WORK/logs/upload"
  mkdir -p "$MOZ_UPLOAD_DIR"
  if [ "${1:-}" = --plain ]; then export GSB_PLAIN_ESR=1; else unset GSB_PLAIN_ESR; fi
  # The macOS SDK version Mozilla's own builds use (mac_sdk_min_version in
  # build/moz.configure/toolchain.configure, 26.5 on 153.9.0; Mozilla's CI takes it from the Command
  # Line Tools package in taskcluster/kinds/toolchain/macos-sdk.yml, an internal artifact bootstrap
  # can't fetch). Looked for in Xcode, then the Command Line Tools; GSB_MACOS_SDK overrides it.
  # Newer is not better: Xcode 27.3's SDK 27.3 fails configure because its .tbd files list an
  # `arm64e.x1` architecture that ESR 153's lld rejects ("unknown architecture", measured 2026-12-27).
  # Always passed explicitly: a bare `xcrun --show-sdk-path` on the build Mac names the Command Line Tools'
  # newest SDK even with DEVELOPER_DIR set.
  if [ -z "${GSB_MACOS_SDK:-}" ]; then
    sdk_version=$(sed -n '/def mac_sdk_min_version/{n;s/.*return "\(.*\)".*/\1/p;}' build/moz.configure/toolchain.configure)
    [ -n "$sdk_version" ] || die "mach_env: can't read mac_sdk_min_version from build/moz.configure/toolchain.configure"
    for dir in "$DEVELOPER_DIR/Platforms/MacOSX.platform/Developer/SDKs" /Library/Developer/CommandLineTools/SDKs; do
      if [ -d "$dir/MacOSX$sdk_version.sdk" ]; then GSB_MACOS_SDK="$dir/MacOSX$sdk_version.sdk"; break; fi
    done
    [ -n "${GSB_MACOS_SDK:-}" ] ||
      die "mach_env: macOS SDK $sdk_version not found in Xcode or the Command Line Tools; install the Command Line Tools that carry it, or set GSB_MACOS_SDK"
  fi
  [ -d "$GSB_MACOS_SDK" ] || die "mach_env: macOS SDK $GSB_MACOS_SDK not found"
  export GSB_MACOS_SDK
  # No usage data from mach to Mozilla (python/mach/mach/telemetry.py reads this).
  export DISABLE_TELEMETRY=1

  # Python for mach: the newest version mach lists as known to work (MAX_PYTHON_VERSION_TO_CONSIDER
  # in ./mach), from uv into $GSB_WORK/python. The build Mac's python3 is 3.15, on which mach's taskgraph
  # virtualenv fails to install and so does the toolchain bootstrap (measured 2026-12-27).
  py_minor=$(sed -n 's/^MAX_PYTHON_VERSION_TO_CONSIDER = (3, \([0-9]*\))$/\1/p' mach)
  [ -n "$py_minor" ] || die "mach_env: can't read MAX_PYTHON_VERSION_TO_CONSIDER from ./mach"
  command -v uv >/dev/null 2>&1 || die "mach_env: uv not installed (brew install uv); it supplies Python 3.$py_minor for mach"
  export UV_PYTHON_INSTALL_DIR="$GSB_WORK/python"
  logged uv python install "3.$py_minor" --no-bin || die "mach_env: uv could not install Python 3.$py_minor"
  mach_python=$(uv python find --managed-python --no-project "3.$py_minor" 2>>"$GSB_LOG") ||
    die "mach_env: Python 3.$py_minor not found in $UV_PYTHON_INSTALL_DIR"
}
mach() { "$mach_python" ./mach --no-interactive "$@"; }
