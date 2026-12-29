#!/bin/bash
# Checks this Mac has what the build needs and prints what's missing. Changes nothing.
#   scripts/doctor.sh
# Exit status 1 if anything required is missing.
. "$(dirname "$0")/lib.sh"

missing=0
ok() { say "ok      $1"; }
bad() { say "MISSING $1"; missing=1; }

if [ -d "$DEVELOPER_DIR" ]; then ok "Xcode at $DEVELOPER_DIR"; else bad "Xcode (install Xcode.app; scripts use DEVELOPER_DIR=$DEVELOPER_DIR)"; fi
if sdk=$(xcrun --sdk macosx --show-sdk-path 2>>"$GSB_LOG") && [ -d "$sdk" ]; then
  ok "Xcode macOS SDK $(xcrun --sdk macosx --show-sdk-version 2>>"$GSB_LOG") (not the one the build uses; see below)"
else
  bad "macOS SDK (xcrun --sdk macosx found none under $DEVELOPER_DIR)"
fi
# The SDK the build uses is the version Mozilla pins (scripts/build.sh); check it once the tree exists.
if [ -f "$GSB_TREE/build/moz.configure/toolchain.configure" ]; then
  want=$(sed -n '/def mac_sdk_min_version/{n;s/.*return "\(.*\)".*/\1/p;}' "$GSB_TREE/build/moz.configure/toolchain.configure")
  if [ -d "$DEVELOPER_DIR/Platforms/MacOSX.platform/Developer/SDKs/MacOSX$want.sdk" ] ||
     [ -d "/Library/Developer/CommandLineTools/SDKs/MacOSX$want.sdk" ]; then ok "macOS SDK $want (the version Mozilla builds $FF_VERSION with)"; else
    bad "macOS SDK $want in Xcode or the Command Line Tools (scripts/build.sh; or set GSB_MACOS_SDK)"
  fi
else
  say "later   macOS SDK version Mozilla pins: checked once scripts/prepare-tree.sh has made the tree"
fi
[ "$(uname -m)" = arm64 ] && ok "Apple silicon" || bad "Apple silicon (mozconfigs/macos-aarch64.mozconfig targets aarch64)"

for tool in git python3 curl gpg uv node gitleaks; do
  if command -v "$tool" >/dev/null 2>&1; then ok "$tool"; else
    case $tool in
      gpg) bad "gpg (brew install gnupg)" ;;
      gitleaks) bad "gitleaks (brew install gitleaks)" ;;
      uv) bad "uv (brew install uv; scripts/build.sh uses it to get the Python mach supports)" ;;
      node) bad "node (needed for the extension and leak suite)" ;;
      *) bad "$tool" ;;
    esac
  fi
done
if python3 -c 'import tomllib' 2>>"$GSB_LOG"; then ok "python3 tomllib"; else bad "python3 3.11 or newer"; fi

if [ "$(git -C "$GSB_REPO" config --get core.hooksPath || true)" = .githooks ]; then ok "pre-commit hook"; else
  bad "pre-commit hook (git config core.hooksPath .githooks)"
fi

# The first plain build left $GSB_WORK at 24 GB (2026-12-27, docs/blueprint.md section 7); ask for 60 GB so a second
# objdir and the branded rebuild fit.
free_gb=$(df -g "$GSB_WORK" | awk 'NR==2 {print $4}')
if [ "$free_gb" -ge 60 ]; then ok "disk: ${free_gb} GB free for $GSB_WORK"; else bad "disk: ${free_gb} GB free, want 60 GB"; fi

if [ -d "$MOZBUILD_STATE_PATH" ]; then ok "Mozilla toolchains in $MOZBUILD_STATE_PATH"; else
  say "later   Mozilla toolchains: scripts/build.sh runs mach bootstrap on first use"
fi

[ "$missing" -eq 0 ] || die "doctor: something required is missing (above)"
say "doctor: all required tools present (log $GSB_LOG)"
