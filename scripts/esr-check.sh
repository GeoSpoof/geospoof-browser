#!/bin/bash
# Finds Firefox ESR releases newer than config/upstream.toml's firefox.version in Mozilla's
# product-details, and opens one GitHub issue for each, with Mozilla's security advisory and the
# release target (docs/security-releases.md). A version whose issue the workflow already opened,
# open or closed, is skipped. .github/workflows/esr-check.yml runs it daily.
#   scripts/esr-check.sh            # needs GH_TOKEN (issues: write); GITHUB_REPOSITORY picks the repo
#   scripts/esr-check.sh --dry-run  # prints the issues it would open and opens none; no token needed
#   scripts/esr-check.sh --dry-run --pinned 153.7.0esr   # as if that version were pinned (testing)
# Prints one line per version; an ERROR line and exit 1 when Mozilla or GitHub can't be read.
. "$(dirname "$0")/lib.sh"
dry_run=0
pinned=
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) dry_run=1 ;;
    --pinned) pinned=${2:?--pinned needs a version}; shift ;;
    *) die "esr-check: unknown argument $1 (want --dry-run, --pinned <version>)" ;;
  esac
  shift
done
[ -z "$pinned" ] || [ "$dry_run" -eq 1 ] || die "esr-check: --pinned only with --dry-run"
[ -n "$pinned" ] || pinned=$(toml "$GSB_REPO/config/upstream.toml" firefox.version) \
  || die "esr-check: no firefox.version in config/upstream.toml"
repo=${GITHUB_REPOSITORY:-GeoSpoof/geospoof-browser}
[ "$dry_run" -eq 1 ] || [ -n "${GH_TOKEN:-}" ] || die "esr-check: GH_TOKEN is not set (or use --dry-run)"
# The script prints its own ERROR line.
GSB_DRY_RUN=$dry_run python3 - "$pinned" "$repo" <<'PY' || exit 1
import datetime, json, os, re, sys, urllib.error, urllib.parse, urllib.request

pinned, repo = sys.argv[1], sys.argv[2]
dry_run = os.environ["GSB_DRY_RUN"] == "1"
token = os.environ.get("GH_TOKEN", "")
PD = "https://product-details.mozilla.org/1.0/"
MOZ = "https://www.mozilla.org"
INDEX = f"{MOZ}/en-US/security/advisories/"
KNOWN = f"{MOZ}/en-US/security/known-vulnerabilities/firefox-esr/"

def fetch(url, data=None, github=False):
    headers = {"User-Agent": f"{repo} esr-check"}
    if github:
        headers.update({"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"})
        if token:
            headers["Authorization"] = f"Bearer {token}"
    if data is not None:
        data = json.dumps(data).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return res.read().decode("utf-8", "replace")
    except (urllib.error.URLError, TimeoutError) as e:
        sys.exit(f"ERROR esr-check: {'POST' if data else 'GET'} {url}: {e}")

def parse(v):
    """'153.5.1esr' -> (153, 5, 1); None for anything else."""
    m = re.fullmatch(r"(\d+)\.(\d+)(?:\.(\d+))?esr", v)
    return (int(m[1]), int(m[2]), int(m[3] or 0)) if m else None

def short(v):
    """Mozilla's advisory name for a version: '153.10.0esr' -> '153.10', '153.5.1esr' -> '153.5.1'."""
    n = parse(v)
    return f"{n[0]}.{n[1]}" + (f".{n[2]}" if n[2] else "")

base = parse(pinned)
if not base:
    sys.exit(f"ERROR esr-check: config/upstream.toml's firefox.version {pinned!r} isn't an ESR version")

# Every ESR version product-details lists: the FIREFOX_ESR* keys (the current ESR, and an older one
# while two are supported) and each release in firefox.json, which also keeps a point release that
# was superseded before this ran.
versions = json.loads(fetch(PD + "firefox_versions.json"))
releases = json.loads(fetch(PD + "firefox.json"))["releases"]
found = {}
for key, r in releases.items():  # "firefox-153.5.1esr": {"version": "153.5.1", ...}
    v = key.removeprefix("firefox-")
    if r.get("category") == "esr" and parse(v):
        found[v] = r.get("date", "")
for key, v in versions.items():
    if key.startswith("FIREFOX_ESR") and isinstance(v, str) and parse(v):
        found.setdefault(v, "")
if versions.get("FIREFOX_ESR") not in found:
    sys.exit("ERROR esr-check: product-details has no FIREFOX_ESR version")
new = sorted((v for v in found if parse(v) > base), key=parse)
print(f"esr-check: pinned {pinned}, Mozilla's current ESR {versions['FIREFOX_ESR']}, {len(new)} newer")
if not new:
    sys.exit(0)

index = fetch(INDEX)

def first(v):
    """A new major's first ESR (153.0esr), whose fixes Mozilla lists under "Firefox 153"."""
    return parse(v)[1:] == (0, 0)

def advisory(v):
    """The MFSA page fixed in this ESR version, from Mozilla's advisory index, or None."""
    name = f"Firefox {parse(v)[0]}" if first(v) else f"Firefox ESR {short(v)}"
    m = re.search(r'href="(/en-US/security/advisories/(mfsa\d{4}-\d+)/)"[^>]*>(?:(?!</a>).)*?'
                  rf"fixed in {re.escape(name)}(?!\.?\d)", index, re.I | re.S)
    return (MOZ + m[1], m[2].upper().replace("MFSA", "MFSA ")) if m else None

# The titles of the issues the workflow opened before. The issue list rather than search: search is
# eventually consistent and tokenizes "153.10.0esr", and a miss would open the same issue every day.
BOT = "github-actions[bot]"
opened = set()
for page in range(1, 21):
    batch = json.loads(fetch(f"https://api.github.com/repos/{repo}/issues?" + urllib.parse.urlencode(
        {"state": "all", "creator": BOT, "per_page": 100, "page": page}), github=True))
    opened.update(i["title"] for i in batch if "pull_request" not in i)
    if len(batch) < 100:
        break
else:
    sys.exit(f"ERROR esr-check: more than 2,000 issues by {BOT}; the duplicate check stopped short")

for v in new:
    title = f"Firefox {v} is out"
    if title in opened:
        print(f"esr-check: {v}: issue already exists")
        continue
    date = found[v]
    adv = advisory(v)
    major = parse(v)[0] > base[0]
    if adv:
        url, mfsa = adv
        page = fetch(url)
        wild = re.search(r"exploited in the wild", page, re.I)
        adv_line = (f"- **Security advisory:** [{mfsa}]({url}). "
                    + ("Its text mentions **exploitation in the wild**: the target is 1 day."
                       if wild else "Its text didn't mention exploitation in the wild when this "
                       "issue was opened; read it to confirm."))
    else:
        where = ("" if first(v) else f" It will be listed under [Fixed in Firefox ESR {short(v)}]"
                 f"({KNOWN}#firefoxesr{short(v)}).")
        adv_line = (f"- **Security advisory:** not in [Mozilla's index]({INDEX}) when this issue was "
                    f"opened.{where}")
    due = ""
    if date:
        d = datetime.date.fromisoformat(date)
        due = f" (by {d + datetime.timedelta(days=3)})"
    runbook = ("This is a new ESR major: follow `docs/rebase.md`, then `docs/security-releases.md`."
               if major else "Follow `docs/security-releases.md`.")
    body = f"""Mozilla released Firefox {v}{f" on {date}" if date else ""}. GeoSpoof Browser is on \
{pinned} (`config/upstream.toml`).

{adv_line}
- **Target:** a GeoSpoof Browser release within 3 days of Mozilla's{due}, or within 1 day if the \
advisory lists a fix exploited in the wild.
- {runbook} Link this issue from the PR, and close it when the release is published.

Opened by `scripts/esr-check.sh` (`.github/workflows/esr-check.yml`) from \
[product-details]({PD}firefox_versions.json).
"""
    if dry_run:
        print(f"esr-check: {v}: would open {title!r} (dry run)")
        print("\n".join("  | " + line for line in body.splitlines()))
        continue
    res = json.loads(fetch(f"https://api.github.com/repos/{repo}/issues",
                           data={"title": title, "body": body}, github=True))
    print(f"esr-check: {v}: opened {res['html_url']}")
PY
