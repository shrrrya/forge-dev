"""Run read-only checks against individual Compose demo databases."""
import json
import subprocess


def query(service, sql):
    output = subprocess.check_output([
        "./demo.sh", "exec", "-T", service + "-db", "psql", "-XAtq",
        "-U", "forge_" + service, "-v", "ON_ERROR_STOP=1", "-c", sql,
    ], text=True, timeout=15)
    return [json.loads(line) for line in output.splitlines()]
