"""Run from demo.sh with umask 077. Keep the secret out of Compose and argv."""
from getpass import getpass
from pathlib import Path
import sys

if not sys.stdin.isatty():
    raise SystemExit("Run in an interactive terminal.")
client = input("Channel i client ID: ").strip()
secret = getpass("Channel i client secret (hidden): ").strip()
if not all(value and value.isascii() and value.isprintable() and " " not in value
           for value in (client, secret)):
    raise SystemExit("Enter both credentials without spaces.")
for name, value in (("secret", secret), ("id", client)):
    file = Path(".env.demo.keys") / ("channeli." + name)
    temp = file.with_suffix(file.suffix + ".tmp")
    temp.write_text(value)
    temp.chmod(0o600)
    temp.replace(file)
