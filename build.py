#!/usr/bin/env python3
"""Build the public quiz data from the private answers file.

    python3 build.py

Reads  content/days-2026.json   (private: plain-text answers, never committed)
       lydfiler/...              (private: the raw recordings, never committed)
Writes data/days-2026.json      (public: question, hints, audio path, locked answer)
       data/lyd/*.m4a            (public: the recordings, under random-looking names)

The answer is never published as text:

1. The answer itself is the key. The correct answer (and any acceptedAnswers)
   is run through PBKDF2-SHA256 with a random salt. The first half of the
   result is a fingerprint so the page can recognise a correct guess; the
   second half is a key that decrypts the nicely spelled answer and the video.
2. "fasit" key per day. The same answer/video is also locked with it.
   release.py publishes it when the day is over, so the page can offer a
   «Vis fasit» button for earlier days.

Doors open at midnight by the browser's own clock; nothing waits for GitHub.
secret.key is also stored as the RELEASE_KEY secret on GitHub.
Must stay in sync with normalize() and xorStream() in script.js.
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
AUDIO_DIR = ROOT / "data" / "lyd"
KEY_FILE = ROOT / "content" / "secret.key"


def normalize(text):
    text = unicodedata.normalize("NFD", str(text).lower())
    text = "".join(ch for ch in text if not unicodedata.category(ch).startswith("M"))  # strip accents
    return re.sub(r"[\W_]+", " ", text).strip()


def b64(data):
    return base64.b64encode(data).decode("ascii")


def derive(answer, salt):
    bits = hashlib.pbkdf2_hmac("sha256", normalize(answer).encode("utf-8"), salt, ITERATIONS, 64)
    return bits[:32], bits[32:]


def encrypt(key, nonce, data):
    """XOR with an HMAC-SHA256 counter-mode keystream (same function decrypts)."""
    out = bytearray(len(data))
    for i in range(0, len(data), 32):
        chunk = data[i:i + 32]
        block = hmac.new(key, nonce + (i // 32).to_bytes(4, "big"), hashlib.sha256).digest()
        mixed = int.from_bytes(chunk, "big") ^ int.from_bytes(block[:len(chunk)], "big")
        out[i:i + len(chunk)] = mixed.to_bytes(len(chunk), "big")
    return bytes(out)


def day_key(master, purpose, day):
    return hmac.new(master, f"musikkjulekalender-{YEAR}-{purpose}-{day}".encode(), hashlib.sha256).digest()


def fasit_key(master, day):
    return day_key(master, "fasit", day)


def load_or_create_master_key():
    if not KEY_FILE.exists():
        KEY_FILE.write_text(secrets.token_hex(32) + "\n")
        print(f"Laget ny hemmelig nøkkel i {KEY_FILE.relative_to(ROOT)} – legg den inn som RELEASE_KEY på GitHub.")
    return bytes.fromhex(KEY_FILE.read_text().strip())


def is_todo(value):
    return not value or "TODO" in str(value)


def build_audio(master, number, source_path):
    """Copy one recording into data/lyd/ under a name that doesn't reveal the day or song."""
    name = hmac.new(master, f"musikkjulekalender-{YEAR}-lydfil-{number}".encode(), hashlib.sha256).hexdigest()[:24]
    target = AUDIO_DIR / f"{name}{source_path.suffix.lower()}"
    raw = source_path.read_bytes()
    if not target.exists() or target.read_bytes() != raw:
        target.write_bytes(raw)
    return target


def main():
    source = json.loads(SOURCE.read_text(encoding="utf-8"))
    master = load_or_create_master_key()
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    days, skipped, missing_audio, audio_files = {}, [], [], set()

    for name, day in sorted(source.items(), key=lambda kv: int(kv[0].replace("Day", ""))):
        number = int(name.replace("Day", ""))
        answer = day.get("correctAnswer")
        if is_todo(answer):
            skipped.append(str(number))
            continue

        # The answer and video, unlocked by a correct guess or the fasit key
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

        # The recording. A day without its recording is not published yet.
        source_audio = ROOT / day.get("audioFileRef", "")
        if not day.get("audioFileRef") or not source_audio.is_file():
            missing_audio.append(f"{number} ({day.get('audioFileRef') or 'audioFileRef mangler'})")
            continue
        target = build_audio(master, number, source_audio)
        audio_files.add(target.name)
        audio_ref = target.relative_to(ROOT).as_posix()

        hints = day.get("hints", {})
        days[str(number)] = {
            "quizText": day.get("quizText", ""),
            "hints": [h for h in (hints.get("hint1"), hints.get("hint2")) if not is_todo(h)],
            "audio": audio_ref,
            "salt": b64(salt),
            "answers": entries,
            "fasit": b64(encrypt(fasit_key(master, number), salt, payload)),
        }

    # Remove recordings that no longer belong to any day
    for old in AUDIO_DIR.iterdir():
        if old.name not in audio_files:
            old.unlink()

    OUTPUT.write_text(
        json.dumps({"iterations": ITERATIONS, "days": days}, ensure_ascii=False, indent=1) + "\n",
        encoding="utf-8",
    )
    print(f"Skrev {OUTPUT.relative_to(ROOT)} med {len(days)} luker: {', '.join(days) or '-'}")
    if skipped:
        print(f"Hoppet over (svar mangler / TODO): {', '.join(skipped)}")
    if missing_audio:
        print("Venter på lydfil (ikke publisert ennå):")
        for line in missing_audio:
            print(f"  - Luke {line}")


if __name__ == "__main__":
    sys.exit(main())
