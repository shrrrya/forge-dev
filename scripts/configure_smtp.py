"""Validate a Gmail app password inside Identity before replacing the demo settings."""
from getpass import getpass, GetPassWarning
import json
from pathlib import Path
import re
import subprocess
import sys
from tempfile import NamedTemporaryFile
import warnings


def configure():
    if not sys.stdin.isatty():
        raise SystemExit("Run ./demo.sh configure-smtp in a private terminal.")
    user = input("Gmail sender address: ").strip()
    if not re.fullmatch(r"[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}", user):
        raise SystemExit("Enter your full Google account email address.")
    warnings.simplefilter("error", GetPassWarning)
    try:
        password = getpass("Google app password (hidden): ").replace(" ", "")
    except GetPassWarning:
        raise SystemExit("Cannot hide terminal input. Use a private terminal.") from None
    if not re.fullmatch(r"[a-zA-Z0-9]{16}", password):
        raise SystemExit("Use a 16-character Google app password.")
    target = Path(".env.demo.keys/smtp.json")
    with NamedTemporaryFile(mode="w", dir=target.parent, delete=False) as output:
        candidate = Path(output.name)
    try:
        candidate.write_text(json.dumps({"user": user, "password": password}))
        result = subprocess.run([
            "./demo.sh", "exec", "-T", "-e", "SMTP_CREDENTIALS_FILE=/run/identity/" + candidate.name,
            "identity", "python", "-c", "from registration import check_smtp; check_smtp()",
        ])
        if result.returncode:
            raise SystemExit("SMTP settings unchanged.")
        candidate.replace(target)
    finally:
        candidate.unlink(missing_ok=True)
    print("Gmail configured. Use Create account with a new email address to verify delivery.")


if __name__ == "__main__":
    configure()
