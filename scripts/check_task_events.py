"""Verify the seeded Tracker outbox, Chat receipts and task rooms without writes."""
import time
from uuid import UUID

from demo_db import query


SEEDS = {"demo-filter", "demo-comments", "demo-search", "demo-session", "demo-login"}


def pending():
    tasks = ",".join(f"'{task}'" for task in sorted(SEEDS))
    published = query("tracker", f"""
        SELECT json_build_array(aggregate_id, event_id)
        FROM task_outbox WHERE event_type='task.created'
        AND published_at IS NOT NULL AND aggregate_id IN ({tasks})
    """)
    if {row[0] for row in published} != SEEDS:
        return "Tracker task publication (run ./demo.sh seed first)"
    ids = ",".join(f"'{UUID(event)}'" for _, event in published)
    receipts, rooms = query("chat", f"""
        SELECT json_build_array(
            (SELECT count(*) FROM chat_event_receipts WHERE event_id IN ({ids})),
            (SELECT array_agg(first_id ORDER BY first_id) FROM chat_channels
             WHERE kind='TASK' AND first_id IN ({tasks})))
    """)[0]
    if receipts != len(published):
        return "Chat task receipts"
    if rooms != sorted(SEEDS):
        return "one Chat room per seeded task"


if __name__ == "__main__":
    deadline = time.monotonic() + 30
    while problem := pending():
        if time.monotonic() >= deadline:
            raise SystemExit("Still waiting for " + problem)
        time.sleep(1)
    print("All five task events published and received, one Chat room per task")
