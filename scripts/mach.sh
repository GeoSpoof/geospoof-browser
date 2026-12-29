#!/bin/bash
# Runs ./mach in the work tree with the environment scripts/build.sh uses (MOZCONFIG, the macOS
# SDK, Python 3.12 from uv, no mach telemetry). Output goes to the terminal, unlike the other
# scripts, because mach's own commands (xpcshell-test, test, configure) are the thing being read;
# redirect it yourself when it's long.
#   scripts/mach.sh xpcshell-test browser/components/geospoof/test/xpcshell
#   scripts/mach.sh --plain configure      the plain ESR configuration (GSB_PLAIN_ESR=1)
#   scripts/mach.sh --release configure    the release configuration (GSB_RELEASE=1)
if [ "${1:-}" = --release ]; then export GSB_RELEASE=1; shift; fi
. "$(dirname "$0")/lib.sh"
plain=
if [ "${1:-}" = --plain ]; then plain=--plain; shift; fi
[ $# -gt 0 ] || die "mach: no mach command given"
mach_env $plain
# shellcheck disable=SC2154 # mach_env (lib.sh) sets mach_python
exec "$mach_python" ./mach --no-interactive "$@"
