#!/bin/bash
# The gate before the repository is published (docs/decisions.md, "Tracked text loses private
# paths and names for publication"). Scans every file git would publish (tracked, and untracked
# but not ignored) for what must not go public: absolute home paths, pointers into agents' run
# notes (the dot-agents folder), IP addresses other than loopback and documentation ranges, e-mail
# addresses outside the allowed domains, and the maintainer's private words. Then runs gitleaks over
# the same files.
#   scripts/check-public.sh
# The private words (a personal name, unpublished repositories and folders) are regexes kept outside
# the repo, since listing them here would publish them: GSB_PUBLIC_WORDS, default
# ~/.config/geospoof-browser/public-words.txt, one `<rule> <regex>` per line (Python syntax, `#`
# comments). Without that file the check fails; GSB_PUBLIC_WORDS= (empty) runs it without them.
# Prints one `ERROR <file>:<line> <rule>` per hit (never the matched text, which may be private) and
# exits 1 if there is any hit, any unused allowlist entry, or a gitleaks finding.
# Reviewed exceptions are in config/public-allowlist.txt, one per line:
#   <path>:<regex> # <reason>
# The regex (Python syntax) must match a span of the line that contains the hit, so an entry
# allows one kind of text on that file's lines and nothing else on them.
. "$(dirname "$0")/lib.sh"
command -v gitleaks >/dev/null 2>&1 || die "check-public: gitleaks not installed (brew install gitleaks)"
cd "$GSB_REPO" || die "check-public: no $GSB_REPO"
files=$(mktemp "${TMPDIR:-/tmp}/gsb-public-files.XXXXXX") || die "check-public: mktemp failed"
copy=$(mktemp -d "${TMPDIR:-/tmp}/gsb-public-copy.XXXXXX") || die "check-public: mktemp failed"
trap 'rm -rf "$files" "$copy"' EXIT
# Files deleted in the working tree but still in the index are not published by the next commit.
git ls-files -z --cached --others --exclude-standard | python3 -c '
import os, sys
names = [n for n in sys.stdin.buffer.read().split(b"\0") if n]
sys.stdout.buffer.write(b"\0".join(n for n in names if os.path.isfile(n)) + b"\0")
' >"$files"
words=${GSB_PUBLIC_WORDS-"$HOME/.config/geospoof-browser/public-words.txt"}
if [ -n "$words" ]; then
  [ -s "$words" ] || die "check-public: no private-words file at $words (see the header of $0)"
else
  words=/dev/null
  say "check-public: GSB_PUBLIC_WORDS is empty: private words not checked"
fi
hits=0
python3 - "$files" config/public-allowlist.txt "$words" <<'PY' || hits=1
import ipaddress, re, sys

files = [n.decode() for n in open(sys.argv[1], "rb").read().split(b"\0") if n]
RULES = [
    ("home-path", re.compile(r"(?<![\w.-])/(?:Users|home)/")),
    ("agents-notes", re.compile(r"[.]agents/")),
]
for no, raw in enumerate(open(sys.argv[3], encoding="utf-8"), 1):
    line = raw.strip()
    if not line or line.startswith("#"):
        continue
    rule, _, rx = line.partition(" ")
    if not rx.strip():
        print(f"ERROR private-words:{no} malformed line (want <rule> <regex>)")
        sys.exit(1)
    RULES.append((rule, re.compile(rx.strip())))
IPV4 = re.compile(r"(?<![\w.-])(?:\d{1,3}\.){3}\d{1,3}(?![\w.])")
IPV6 = re.compile(r"(?<![\w:.])[0-9A-Fa-f:]{2,39}(?![\w:])")
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)")
# Addresses that are not anyone's: Mozilla's add-on and test ids, reserved names (RFC 2606, 6761),
# GeoSpoof's own add-on id, and image names with a resolution suffix (about-logo@2x.png).
EMAIL_OK = re.compile(r"(?:^|\.)(?:mozilla\.org|mozilla\.com|example\.(?:com|net|org)|geospoof\.com"
                      r"|[a-z0-9-]+\.(?:invalid|test|example|localhost))$|\.(?:png|svg|jpg|webp)$", re.I)
DOC_NETS = [ipaddress.ip_network(n) for n in ("192.0.2.0/24", "198.51.100.0/24", "203.0.113.0/24",
                                              "2001:db8::/32")]

def ip_ok(addr):
    return addr.is_loopback or addr.is_unspecified or any(addr in n for n in DOC_NETS
                                                          if n.version == addr.version)

def hits_in(text, svg=False):
    for name, rx in RULES:
        for m in rx.finditer(text):
            yield name, m.span()
    if svg:
        return  # SVG path data is runs of decimals written together, not addresses
    for m in IPV4.finditer(text):
        parts = m.group().split(".")
        if any(len(p) > 1 and p[0] == "0" for p in parts):
            continue  # leading zeros: a number in an SVG path or a version, not an address
        try:
            addr = ipaddress.IPv4Address(m.group())
        except ValueError:
            continue
        if not ip_ok(addr):
            yield "ip-address", m.span()
    for m in IPV6.finditer(text):
        s = m.group()
        if s.count(":") < 2 or not re.search(r"\d", s):
            continue
        try:
            addr = ipaddress.IPv6Address(s)
        except ValueError:
            continue
        if not ip_ok(addr):
            yield "ip-address", m.span()
    for m in EMAIL.finditer(text):
        if not EMAIL_OK.search(m.group(1)):
            yield "e-mail", m.span()

allow = []  # [path, regex, reason, used, line number]
for no, raw in enumerate(open(sys.argv[2], encoding="utf-8"), 1):
    line = raw.rstrip("\n")
    if not line.strip() or line.lstrip().startswith("#"):
        continue
    entry, sep, reason = line.rpartition(" # ")
    path, colon, pattern = entry.partition(":")
    if not sep or not colon or not reason.strip() or not pattern:
        print(f"ERROR {sys.argv[2]}:{no} malformed entry (want <path>:<regex> # <reason>)")
        sys.exit(1)
    allow.append([path, re.compile(pattern), reason, False, no])

def allowed(path, text, span):
    for entry in allow:
        if entry[0] != path:
            continue
        for m in entry[1].finditer(text):
            if m.start() <= span[0] and span[1] <= m.end():
                entry[3] = True
                return True
    return False

count = 0
seen_files = set()
def report(path, no, rule):
    global count
    count += 1
    seen_files.add(path)
    print(f"ERROR {path}:{no} {rule}")

for path in files:
    for rule, span in hits_in(path):
        if not allowed(path, path, span):
            report(path, 0, rule + " (in the file name)")
    data = open(path, "rb").read()
    if b"\0" in data:
        continue  # binary
    for no, text in enumerate(data.decode("utf-8", "replace").splitlines(), 1):
        for rule, span in hits_in(text, path.endswith(".svg")):
            if not allowed(path, text, span):
                report(path, no, rule)
# Without the private words (CI), an entry for a private word has no hit to allow. It still has to
# match its file's text, so a stale entry fails there too.
if sys.argv[3] == "/dev/null":
    for e in allow:
        if not e[3] and e[0] in files:
            text = open(e[0], "rb").read().decode("utf-8", "replace")
            e[3] = any(e[1].search(line) for line in text.splitlines())
unused = [e for e in allow if not e[3]]
for e in unused:
    print(f"ERROR {sys.argv[2]}:{e[4]} allowlist entry matched nothing ({e[0]})")
print(f"check-public: {len(files)} files, {count} hits in {len(seen_files)} files, "
      f"{len(unused)} unused allowlist entries")
sys.exit(1 if count or unused else 0)
PY
# gitleaks over a copy of exactly those files, so ignored files (.kiro/, logs, build output) and git
# history don't count: the published history is a fresh one (publish-steps.md).
tr '\0' '\n' <"$files" | while IFS= read -r f; do
  mkdir -p "$copy/$(dirname "$f")" && cp -p "$f" "$copy/$f"
done
if gitleaks dir "$copy" --config "$GSB_REPO/.gitleaks.toml" --redact --no-banner --exit-code 1 >>"$GSB_LOG" 2>&1; then
  say "check-public: gitleaks: no leaks"
else
  say "check-public: gitleaks found something (redacted, in $GSB_LOG)"
  hits=1
fi
[ "$hits" -eq 0 ] || die "check-public: not ready to publish (above; log $GSB_LOG)"
say "check-public: ready to publish"
