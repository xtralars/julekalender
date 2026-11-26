#!/usr/bin/env python3
"""Build the public quiz data from the private answers file.

    python3 build.py

Reads  content/days-2026.json  (private: plain-text answers, never committed)
Writes data/days-2026.json     (public: answers only as salted fingerprints)

For each day the correct answer (and any acceptedAnswers) is run through
PBKDF2-SHA256 with a random salt. The first half of the result is stored as a
fingerprint so the page can recognise a correct guess; the second half is a key
that encrypts the nicely spelled answer and the reveal video. Without guessing
the answer, neither can be read from the browser.

Must stay in sync with normalize() and decryptPayload() in script.js.
"""
import base64
import hashlib
import hmac
import json
import re
import secrets
import sys
import unicodedata
from pathlib import Path

YEAR = 2026
ITERATIONS = 250_000
ROOT = Path(__file__).parent
SOURCE = ROOT / "content" / f"days-{YEAR}.json"
OUTPUT = ROOT / "data" / f"days-{YEAR}.json"


def normalize(text):
    text = unicodedata.normalize("NFD", str(text).lower())
    text = "".join(ch for ch in text if not "̀" <= ch <= "ͯ")
    return re.sub(r"[\W_]+", " ", text).strip()


def b64(data):
    return base64.b64encode(data).decode("ascii")


def derive(answer, salt):
    bits = hashlib.pbkdf2_hmac("sha256", normalize(answer).encode("utf-8"), salt, ITERATIONS, 64)
    return bits[:32], bits[32:]


def encrypt(key, nonce, plaintext):
    out = bytearray()
    for i in range(0, len(plaintext), 32):
        block = hmac.new(key, nonce + (i // 32).to_bytes(4, "big"), hashlib.sha256).digest()
        out += bytes(a ^ b for a, b in zip(plaintext[i:i + 32], block))
    return bytes(out)


def is_todo(value):
    return not value or "TODO" in str(value)


def main():
    source = json.loads(SOURCE.read_text(encoding="utf-8"))
    days, skipped = {}, []

    for name, day in sorted(source.items(), key=lambda kv: int(kv[0].replace("Day", ""))):
        number = name.replace("Day", "")
        answer = day.get("correctAnswer")
        if is_todo(answer):
            skipped.append(number)
            continue

        accepted = [answer] + [a for a in day.get("acceptedAnswers", []) if not is_todo(a)]
        unique = list(dict.fromkeys(normalize(a) for a in accepted))
        reveal = day.get("revealAnswer", "")
        payload = json.dumps(
            {"answer": answer, "reveal": "" if is_todo(reveal) else reveal},
            ensure_ascii=False,
        ).encode("utf-8")

        salt = secrets.token_bytes(16)
        entries = []
        for guess in unique:
            check, key = derive(guess, salt)
            entries.append({"check": b64(check), "data": b64(encrypt(key, salt, payload))})

        hints = day.get("hints", {})
        days[number] = {
            "quizText": day.get("quizText", ""),
            "hints": [h for h in (hints.get("hint1"), hints.get("hint2")) if not is_todo(h)],
            "audio": day.get("audioFileRef", ""),
            "salt": b64(salt),
            "answers": entries,
        }

        audio = ROOT / day.get("audioFileRef", "")
        if not audio.is_file():
            print(f"  ! Luke {number}: fant ikke lydfilen {day.get('audioFileRef')}")

    OUTPUT.parent.mkdir(exist_ok=True)
    OUTPUT.write_text(
        json.dumps({"iterations": ITERATIONS, "days": days}, ensure_ascii=False, indent=1) + "\n",
        encoding="utf-8",
    )
    print(f"Skrev {OUTPUT.relative_to(ROOT)} med {len(days)} luker: {', '.join(days) or '-'}")
    if skipped:
        print(f"Hoppet over (svar mangler / TODO): {', '.join(skipped)}")


if __name__ == "__main__":
    sys.exit(main())
