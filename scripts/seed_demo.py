"""Load demo data only through the isolated Forge Compose project."""
from pathlib import Path
import secrets
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent / 'forge-identity'))
from credentials import hash_password


def hashes():
    for role in ('admin', 'mentor', 'developer'):
        path = ROOT / ('.env.demo.' + role)
        if not path.exists():
            with path.open('x') as f:
                f.write(secrets.token_urlsafe(24) + '\n')
        yield role, hash_password(path.read_text().strip())


def main():
    for service in ('identity', 'tracker', 'chat'):
        sql = (ROOT / 'seed' / (service + '.sql')).read_text()
        if service == 'identity':
            # Only encoded Argon2 values go through stdin.
            for role, encoded in hashes():
                sql = sql.replace(":'" + role + "_hash'", "'" + encoded + "'")
        db = 'forge_' + service
        subprocess.run([str(ROOT / 'demo.sh'), 'exec', '-T', service + '-db',
                        'psql', '-X', '-1', '-v', 'ON_ERROR_STOP=1', '-U', db, '-d', db],
                       input=sql, text=True, check=True)
        print(service, 'seed complete', flush=True)


if __name__ == '__main__':
    import os
    os.umask(0o077)
    main()
