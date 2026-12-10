#!/usr/bin/env python3
"""Service worker version stamp for Music Space.

Why: phones keep a saved copy of the app (sw.js). They only fetch the new copy when the
VERSION line in sw.js changes. Forgetting to change it means phones keep the old app.

What it does: reads the file list in sw.js (the APP list), fingerprints those files, and
writes that fingerprint onto the end of VERSION, like  ms-v2.6.0-1a2b3c4d.
Same files = same stamp, so running it twice changes nothing. Change any app file and
the stamp changes, so phones pick up the update.

Use (from the music-space folder, before committing):
    python3 tools/stamp_sw.py           update the stamp if any app file changed
    python3 tools/stamp_sw.py --check   only check; exits with an error if the stamp is stale

The "v2.6.0" part is still yours to bump by hand for big releases; the script keeps it.
No installs needed: plain Python 3.
"""
import hashlib, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SW = os.path.join(ROOT, "sw.js")


def app_files(sw_text):
    m = re.search(r"const APP = \[(.*?)\];", sw_text, re.S)
    if not m:
        sys.exit("Couldn't find the APP list in sw.js")
    names = re.findall(r'"([^"]+)"', m.group(1))
    return [n for n in names if n not in ("./",) and not n.startswith("http")]


def fingerprint(files):
    h = hashlib.sha256()
    missing = []
    for name in sorted(files):
        path = os.path.join(ROOT, name)
        if not os.path.isfile(path):
            missing.append(name)
            continue
        h.update(name.encode() + b"\0")
        with open(path, "rb") as f:
            h.update(f.read())
        h.update(b"\0")
    return h.hexdigest()[:8], missing


def main():
    check = "--check" in sys.argv[1:]
    text = open(SW, encoding="utf-8").read()
    m = re.search(r'const VERSION = "([^"]+)";', text)
    if not m:
        sys.exit("Couldn't find the VERSION line in sw.js")
    old = m.group(1)
    base = re.sub(r"-[0-9a-f]{8}$", "", old)
    stamp, missing = fingerprint(app_files(text))
    if missing:
        print("Heads up: sw.js lists files that don't exist: " + ", ".join(missing))
    new = f"{base}-{stamp}"
    if new == old:
        print(f"Stamp is up to date: {old}")
        return 0
    if check:
        print(f"Stamp is stale: sw.js says {old}, the files say {new}. Run: python3 tools/stamp_sw.py")
        return 1
    text = text.replace(m.group(0), f'const VERSION = "{new}";', 1)
    open(SW, "w", encoding="utf-8", newline="").write(text)
    print(f"Updated sw.js: {old} -> {new}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
