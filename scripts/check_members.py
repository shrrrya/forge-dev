"""Read-only convergence check for the seeded Compose demo."""
import json
import subprocess
import time


def query(service, sql):
    output = subprocess.check_output([
        "./demo.sh", "exec", "-T", service + "-db", "psql", "-XAtq",
        "-U", "forge_" + service, "-v", "ON_ERROR_STOP=1", "-c", sql,
    ], text=True, timeout=15)
    return [json.loads(line) for line in output.splitlines()]


def pending():
    members = query("identity", """
        SELECT json_build_array(member_id, member_version, display_name,
                                avatar_url, active, event_id)
        FROM members JOIN member_outbox USING (member_id, member_version)
        WHERE published_at IS NOT NULL AND member_id IN ('123','demo-dev','demo-mentor')
    """)
    if len(members) != 3:
        return "Identity publication (run ./demo.sh seed first)"
    # Only use UUIDs returned by the Identity outbox.
    from uuid import UUID
    ids = ",".join(f"'{UUID(row[-1])}'" for row in members)
    tracker = query("tracker", f"""
        SELECT json_build_array(member_id, member_version, display_name, avatar_url, active)
        FROM member_cache WHERE member_id IN ('123','demo-dev','demo-mentor')
        AND (SELECT count(*) FROM processed_member_events WHERE event_id IN ({ids})) = 3
    """)
    if any(row[:-1] not in tracker for row in members):
        return "Tracker profiles or receipts"
    chat = query("chat", f"""
        SELECT json_build_array(member_id, version) FROM chat_member_versions
        WHERE member_id IN ('123','demo-dev','demo-mentor')
        AND (SELECT count(*) FROM chat_event_receipts WHERE event_id IN ({ids})) = 3
    """)
    if any(row[:2] not in chat for row in members):
        return "Chat versions or receipts"


if __name__ == "__main__":
    deadline = time.monotonic() + 30
    while problem := pending():
        if time.monotonic() >= deadline:
            raise SystemExit("Still waiting for " + problem)
        time.sleep(1)
    print("All three demo members synced to Tracker and Chat")
