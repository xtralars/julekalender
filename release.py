#!/usr/bin/env python3
"""Publish the answer keys («Vis fasit») for the days that are over.

Runs automatically on GitHub (see .github/workflows/pages.yml) on every push
and on a schedule, and writes data/releases-2026.json with the key that unlocks
the answer and video for every day before today (Norwegian time). Today's and
future days' keys are never published.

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

from build import KEY_FILE, ROOT, YEAR, b64, fasit_key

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
    finished = [d for d in range(1, TOTAL_DAYS + 1) if date_of(d) < today]

    OUTPUT.parent.mkdir(exist_ok=True)
    OUTPUT.write_text(
        json.dumps({
            "fasit": {str(d): b64(fasit_key(master, d)) for d in finished},
        }, indent=1) + "\n",
        encoding="utf-8",
    )
    print(f"{today}: fasit publisert for {len(finished)} luker")


if __name__ == "__main__":
    main()
