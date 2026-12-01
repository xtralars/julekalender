#!/usr/bin/env python3
"""Publish the day keys for the doors that are open and the days that are over.

Runs automatically on GitHub (see .github/workflows/pages.yml) on every push
and just after midnight, and writes data/releases-2026.json with:

  open:  the key that unlocks question, hints and audio, for every day up to
         and including today (Norwegian time)
  fasit: the key that unlocks the answer and video, for every day before today

Keys for future days are never published.

The master key comes from the RELEASE_KEY environment variable (a GitHub
secret) or, when run locally, from content/secret.key.

Local testing:  python3 release.py --dato 2026-12-04
(data/releases-*.json is in .gitignore, so a local test file is never committed.)
"""
import argparse
import datetime as dt
import json
import os
from zoneinfo import ZoneInfo

from build import KEY_FILE, ROOT, YEAR, b64, fasit_key, open_key

TOTAL_DAYS = 24
OUTPUT = ROOT / "data" / f"releases-{YEAR}.json"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dato", help="late som om det er denne datoen (ÅÅÅÅ-MM-DD), for testing")
    args = parser.parse_args()

    today = dt.date.fromisoformat(args.dato) if args.dato else dt.datetime.now(ZoneInfo("Europe/Oslo")).date()

    key_hex = os.environ.get("RELEASE_KEY", "").strip()
    if not key_hex and KEY_FILE.exists():
        key_hex = KEY_FILE.read_text().strip()
    if not key_hex:
        raise SystemExit("Mangler nøkkel: sett RELEASE_KEY eller lag content/secret.key med build.py")
    master = bytes.fromhex(key_hex)

    first = dt.date(YEAR, 12, 1)
    date_of = lambda d: first + dt.timedelta(days=d - 1)
    opened = [d for d in range(1, TOTAL_DAYS + 1) if date_of(d) <= today]
    finished = [d for d in opened if date_of(d) < today]

    OUTPUT.parent.mkdir(exist_ok=True)
    OUTPUT.write_text(
        json.dumps({
            "open": {str(d): b64(open_key(master, d)) for d in opened},
            "fasit": {str(d): b64(fasit_key(master, d)) for d in finished},
        }, indent=1) + "\n",
        encoding="utf-8",
    )
    print(f"{today}: åpne luker: {len(opened)}, fasit publisert for {len(finished)}")


if __name__ == "__main__":
    main()
