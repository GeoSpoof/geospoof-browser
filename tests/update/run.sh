#!/bin/bash
# Exercises an automatic update from one release build to a newer one against a local test feed
# (docs/release.md; tests/update/README.md). Nothing touches an installed app or the user's
# profiles: the older app is copied out of its DMG into /tmp/gsb-update-*/, with a throwaway
# profile beside it, and the feed is served on 127.0.0.1.
#   tests/update/run.sh --from <older release dir> --to <newer release dir>
# 1. Writes the newer release's feed (scripts/update-feed.sh) with the older build as the previous
#    one and the MAR URL on 127.0.0.1, and serves it with python3 -m http.server.
# 2. Launches it untouched, with a throwaway profile and CoreLocation off, and points its updater
#    at that feed (tests/update/stage.mjs: the AppUpdateURL policy, returned by the running
#    browser's policy service, because a policies.json in the bundle breaks its signature and
#    Gatekeeper then stops the launch with a prompt). Starts a background check and waits until the
#    updater has downloaded, verified and staged the update: update.status reads "applied".
# 3. Quits it and launches it again without WebDriver: Firefox applies the staged update and
#    restarts. Waits until the app's application.ini has the newer build id, then quits every
#    process running from the test folder.
# 4. codesign --verify --deep --strict and spctl -a -t exec on the updated app: it must be the
#    newer build, signed and notarized, with nothing added to the bundle.
# Prints the build ids before and after and each check; the full log is in $GSB_WORK/logs/.
. "$(dirname "$0")/../../scripts/lib.sh"
from=
to=
while [ $# -gt 0 ]; do
  case $1 in
    --from) from=${2:?}; shift ;;
    --to) to=${2:?}; shift ;;
    *) die "update-test: unknown option $1" ;;
  esac
  shift
done
[ -f "$from/release.json" ] && [ -f "$to/release.json" ] || die "update-test: --from and --to must be release folders (scripts/release.sh)"
rj() { python3 -c 'import json, sys; v = json.load(open(sys.argv[1])); [v := v[k] for k in sys.argv[2].split(".")]; print(v)' "$1/release.json" "$2"; }
from_id=$(rj "$from" build_id)
to_id=$(rj "$to" build_id)
[ "$from_id" -lt "$to_id" ] || die "update-test: the --from build ($from_id) must be older than the --to build ($to_id)"
display_name=$(toml "$GSB_REPO/config/product.toml" display.name)
test_dir=$(cd "$(mktemp -d /tmp/gsb-update-XXXXXX)" && pwd -P)
app="$test_dir/app/$display_name.app"
bin=
server_pid=
launched=
update_dir=
cleanup() {
  stop_all
  [ -z "$server_pid" ] || kill "$server_pid" 2>/dev/null || true
  if [ -d "$test_dir/mnt" ] && mount | grep -qF " on $test_dir/mnt "; then hdiutil detach -quiet "$test_dir/mnt" || true; fi
  # Firefox keeps a staged update under ~/Library/Caches/<vendor>/updates/<the app's path>; this
  # test's is keyed by its /private/tmp/gsb-update-* path, so it is ours alone. The older build
  # and the updated one can name different vendors (0.1's first builds said Mozilla, B14 says
  # GeoSpoof), so the folder is removed under every vendor.
  case "$test_dir" in
    /private/tmp/gsb-update-*)
      for d in "$HOME"/Library/Caches/*/updates/private/tmp/"${test_dir##*/}" "$HOME"/Library/Caches/*/updates/tmp/"${test_dir##*/}"; do
        [ ! -d "$d" ] || rm -rf "$d"
      done
      rm -rf "$test_dir" ;;
  esac
}
# Every process whose executable is inside the test folder: the app we launched and the one the
# updater relaunched, and their child processes.
ours() { ps -axo pid=,comm= | awk -v d="$test_dir/" 'index($0, d) { print $1 }'; }
stop_all() {
  local pids
  pids=$(ours)
  [ -n "$pids" ] || return 0
  kill -TERM $pids 2>/dev/null || true
  for _ in $(seq 20); do [ -n "$(ours)" ] || return 0; sleep 1; done
  pids=$(ours)
  [ -z "$pids" ] || kill -KILL $pids 2>/dev/null || true
}
trap cleanup EXIT
say "update-test: $from_id -> $to_id in $test_dir (log $GSB_LOG)"
# --- The older app, out of its DMG.
from_dmg="$from/$(rj "$from" dmg.file)"
mkdir -p "$test_dir/mnt" "$test_dir/app"
logged hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$test_dir/mnt" "$from_dmg" || die "update-test: couldn't attach $from_dmg"
logged ditto "$test_dir/mnt/$display_name.app" "$app" || die "update-test: couldn't copy the app"
logged hdiutil detach "$test_dir/mnt" || die "update-test: couldn't detach $from_dmg"
bin="$app/Contents/MacOS/$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist")"
ini_build() { sed -n 's/^BuildID=//p' "$app/Contents/Resources/application.ini"; }
[ "$(ini_build)" = "$from_id" ] || die "update-test: the copied app is build $(ini_build), not $from_id"
say "update-test: before: build $(ini_build)"
# --- The feed, on a free local port.
port=$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')
feed="$test_dir/feed"
logged "$GSB_REPO/scripts/update-feed.sh" --release "$to" --previous "$from/release.json" --base-url "http://127.0.0.1:$port" --out "$feed" ||
  die "update-test: update-feed.sh failed"
to_slug=$(rj "$to" slug)
mar=$(rj "$to" mar.file)
mkdir -p "$feed/browser/releases/$to_slug"
ln -s "$(cd "$to" && pwd -P)/$mar" "$feed/browser/releases/$to_slug/$mar"
python3 -m http.server --bind 127.0.0.1 --directory "$feed" "$port" >>"$GSB_LOG" 2>&1 &
server_pid=$!
for _ in $(seq 20); do curl -sf "http://127.0.0.1:$port/" >/dev/null && break; sleep 0.5; done
channel=$(rj "$to" update_channel)
target=$(rj "$to" build_target)
curl -sf "http://127.0.0.1:$port/browser/update/$channel/$target/$from_id/update.xml" >>"$GSB_LOG" || die "update-test: the local feed doesn't serve $from_id's update.xml"
# --- The profile.
profile="$test_dir/profile"
mkdir -p "$profile"
cat >"$profile/user.js" <<EOF
// CoreLocation is never asked: the network provider, pointed at nothing.
user_pref("geo.provider.use_corelocation", false);
user_pref("geo.provider.testing", true);
user_pref("geo.provider.network.url", "http://127.0.0.1:$port/no-geo");
// Quiet first run.
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.aboutwelcome.enabled", false);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("datareporting.policy.dataSubmissionEnabled", false);
// The remote agent's recommended prefs turn the updater off (app.update.disabledForTesting).
user_pref("remote.prefs.recommended", false);
user_pref("app.update.log", true);
EOF
browser_log="$GSB_WORK/logs/update-test-$(date +%Y%m%d-%H%M%S)-browser.log"
# --- 1. Download, verify, stage.
say "update-test: launching build $from_id to check the local feed (browser log $browser_log)"
staged=$(node "$GSB_REPO/tests/update/stage.mjs" "$bin" "$profile" \
  "http://127.0.0.1:$port/browser/update/%CHANNEL%/%BUILD_TARGET%/%BUILD_ID%/update.xml" "$browser_log") || true
printf 'update-test: stage.mjs: %s\n' "$staged" >>"$GSB_LOG"
update_dir=$(printf '%s' "$staged" | python3 -c 'import json, sys; print(json.loads(sys.stdin.read() or "{}").get("updateDir") or "")' 2>/dev/null || true)
status=$(printf '%s' "$staged" | python3 -c 'import json, sys; print(json.loads(sys.stdin.read() or "{}").get("status") or "")' 2>/dev/null || true)
stop_all
grep -E 'AUS:|update' "$browser_log" >>"$GSB_LOG" 2>/dev/null || true
[ "$status" = applied ] || die "update-test: the update wasn't staged: $staged (browser log $browser_log)"
say "update-test: downloaded, verified and staged (update.status applied, $update_dir)"
launch() { "$bin" -no-remote -profile "$profile" about:blank >>"$browser_log" 2>&1 & launched=$!; disown "$launched"; }
# --- 2. Restart: the staged update is applied and the app relaunches itself.
stop_all
launch
say "update-test: relaunched, PID $launched"
for _ in $(seq 60); do
  [ "$(ini_build)" = "$to_id" ] && break
  sleep 5
done
[ "$(ini_build)" = "$to_id" ] || die "update-test: after 5 min the app is still build $(ini_build) (update.status $(cat "$update_dir/updates/0/update.status" 2>/dev/null || echo absent))"
sleep 10
say "update-test: after: build $(ini_build), running $(ours | wc -l | tr -d ' ') processes from the test folder"
stop_all
[ -z "$(ours)" ] || die "update-test: processes from the test folder are still running"
# --- 3. The updated app is the newer release, intact.
logged codesign --verify --deep --strict --verbose=2 "$app" || die "update-test: the updated app's signature doesn't verify"
say "update-test: codesign --verify --deep --strict: valid"
result=$(spctl -a -t exec -vv "$app" 2>&1) || die "update-test: Gatekeeper rejected the updated app: $result"
printf '%s\n' "$result" >>"$GSB_LOG"
printf '%s\n' "$result" | grep -q 'source=Notarized Developer ID' || die "update-test: Gatekeeper: $result"
say "update-test: Gatekeeper: accepted, Notarized Developer ID"
say "update-test: passed ($from_id -> $to_id)"
