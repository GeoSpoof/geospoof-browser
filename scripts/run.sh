#!/bin/bash
# Launches the built app, always with -no-remote and a new throwaway profile under /tmp/gsb-*, so
# it never shares a profile or a running instance with an installed Firefox. Records each PID it
# starts in $GSB_WORK/logs/run.pids, and --stop kills only those.
#   scripts/run.sh [url ...]   start it (GUI) and return; prints the PID and profile
#   scripts/run.sh --smoke     check it starts: --version, a headless screenshot, and a GUI launch
#                              that must stay up 20 s, then quits it and deletes its profiles
#   scripts/run.sh --stop      quit every instance this script started
#   scripts/run.sh --print-bin print the app's binary path and exit (the leak suite uses it)
#   --plain (first argument)   use the plain ESR build (Nightly.app) instead of GeoSpoof Browser
#   --release (first argument) use the release build (obj-macos-release) instead of the development one
if [ "${1:-}" = --release ]; then export GSB_RELEASE=1; shift; fi
. "$(dirname "$0")/lib.sh"

pids="$GSB_WORK/logs/run.pids"
touch "$pids"

if [ "${1:-}" = --plain ]; then
  app_name=Nightly
  shift
else
  app_name=$(toml "$GSB_REPO/config/product.toml" display.name)
fi
app="$GSB_OBJ/dist/$app_name.app"
[ -d "$app" ] || die "run: no $app_name.app in $GSB_OBJ/dist; run scripts/build.sh$( [ "$app_name" = Nightly ] && echo ' --plain')"
exe=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist")
bin="$app/Contents/MacOS/$exe"
[ -x "$bin" ] || die "run: $bin is not executable"

new_profile() { mktemp -d /tmp/gsb-profile-XXXXXX; }

# ours <pid>: true if the PID is alive and is our binary (guards against PID reuse).
ours() { [ "$(ps -o comm= -p "$1" 2>/dev/null)" = "$bin" ]; }

stop_pid() { # stop_pid <pid>: TERM, then KILL after 20 s
  ours "$1" || return 0
  kill -TERM "$1"
  for _ in $(seq 20); do ours "$1" || return 0; sleep 1; done
  kill -KILL "$1" 2>/dev/null || true
}

launch() { # launch <profile> <args...>: background, PID in $launched
  "$bin" -no-remote -profile "$@" >>"$GSB_LOG" 2>&1 &
  launched=$!
  disown "$launched"  # no "Terminated" job notice when stop_pid ends it
  echo "$launched" >>"$pids"
}

case "${1:-}" in
  --print-bin)
    printf '%s\n' "$bin"
    ;;
  --stop)
    n=0
    while read -r pid; do
      if ours "$pid"; then stop_pid "$pid"; n=$((n + 1)); fi
    done <"$pids"
    : >"$pids"
    say "run: stopped $n instance(s)"
    ;;

  --smoke)
    say "run: smoke test of $app (log $GSB_LOG)"
    version=$("$bin" --version 2>>"$GSB_LOG") || die "run: --version failed"
    say "run: --version: $version"

    # Headless: start, render a page, write a screenshot, exit.
    work=$(mktemp -d /tmp/gsb-smoke-XXXXXX)
    profile=$(new_profile)
    shot="$work/screenshot.png"
    launch "$profile" --headless --window-size=1024,768 --screenshot "$shot" "about:buildconfig"
    for _ in $(seq 120); do ours "$launched" || break; sleep 1; done
    if ours "$launched"; then stop_pid "$launched"; die "run: headless screenshot didn't finish in 120 s"; fi
    [ -s "$shot" ] || die "run: headless launch wrote no screenshot"
    say "run: headless start rendered about:buildconfig ($(sips -g pixelWidth -g pixelHeight "$shot" | awk '/pixel/ {printf "%s ", $2}')px, $shot)"
    rm -rf "$profile"

    # GUI: must stay up for 20 s with its child processes running, then quit cleanly.
    profile=$(new_profile)
    launch "$profile" "about:blank"
    sleep 20
    ours "$launched" || die "run: GUI launch exited within 20 s (log $GSB_LOG)"
    children=$(pgrep -P "$launched" | wc -l | tr -d ' ')
    say "run: GUI start up 20 s, PID $launched, $children child processes"
    stop_pid "$launched"
    ours "$launched" && die "run: PID $launched didn't quit"
    rm -rf "$profile"
    say "run: smoke test passed"
    ;;

  *)
    profile=$(new_profile)
    launch "$profile" "$@"
    say "run: started PID $launched with profile $profile (scripts/run.sh --stop to quit it)"
    ;;
esac
