"""Start the local Forge broker and check routing without touching application messages."""
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import uuid

import pika

ROOT = Path(__file__).resolve().parents[1]
ROUTES = {
    "tracker": ("member.created", "member.updated", "member.deactivated"),
    "chat": ("member.created", "member.updated", "member.deactivated"),
    "agents": ("member.deactivated",),
    "chat.projects": ("project.created", "project.updated", "project.membership_changed"),
    "agents.projects": ("project.updated", "project.membership_changed"),
    "identity.projects": ("project.membership_changed",),
    "chat.tasks": ("task.created",),
    "agents.tasks": ("task.created",),
}


def settings():
    path = ROOT / ".env.rabbitmq"
    if not path.exists():
        with open(path, "x", opener=lambda p, flags: os.open(p, flags, 0o600)) as f:
            f.write("RABBITMQ_PASSWORD=" + secrets.token_hex(24) + "\n")
    key, sep, password = path.read_text().strip().partition("=")
    if key != "RABBITMQ_PASSWORD" or not sep or not password or "\n" in password:
        raise SystemExit("Check .env.rabbitmq. Expected one RABBITMQ_PASSWORD entry.")
    return {**os.environ, key: password}


def declare(channel, exchange, temporary=False):
    channel.exchange_declare(exchange=exchange, exchange_type="topic",
                             durable=not temporary, auto_delete=temporary)
    queues = {}
    for service, keys in ROUTES.items():
        suffix = service if "." in service else f"{service}.members"
        name = "" if temporary else f"forge.{suffix}"
        options = {}
        if not temporary:
            dead = name + ".dead"
            channel.queue_declare(queue=dead, durable=True)
            options = {"x-dead-letter-exchange": "", "x-dead-letter-routing-key": dead}
        queue = channel.queue_declare(queue=name, exclusive=temporary,
                                      durable=not temporary, arguments=options).method.queue
        queues[service] = queue
        for event in keys:
            channel.queue_bind(queue=queue, exchange=exchange, routing_key=event)
    return queues


def smoke(channel):
    exchange = "forge.smoke." + uuid.uuid4().hex
    queues = declare(channel, exchange, temporary=True)
    channel.confirm_delivery()
    for key, recipients in [
        ("project.created", {"chat.projects"}),
        ("project.updated", {"chat.projects", "agents.projects"}),
        ("project.membership_changed", {"chat.projects", "agents.projects", "identity.projects"}),
        ("task.created", {"chat.tasks", "agents.tasks"}),
        ("member.created", {"tracker", "chat"}),
        ("member.updated", {"tracker", "chat"}),
        ("member.deactivated", {"tracker", "chat", "agents"}),
    ]:
        body = json.dumps({"event_id": uuid.uuid4().hex, "event_type": key}).encode()
        channel.basic_publish(exchange=exchange, routing_key=key, body=body, mandatory=True)
        for service, queue in queues.items():
            method, _, received = channel.basic_get(queue=queue, auto_ack=False)
            if (method is not None) != (service in recipients) or (method and received != body):
                raise RuntimeError(f"Unexpected routing for {key} to {service}")
            if method:
                channel.basic_ack(method.delivery_tag)
        print(f"PASS {key} -> {', '.join(sorted(recipients))}")


def main():
    if sys.argv[1:] == ["--declare"]:
        params = pika.ConnectionParameters(os.environ["RABBITMQ_HOST"],
            credentials=pika.PlainCredentials("forge", os.environ["RABBITMQ_PASSWORD"]),
            connection_attempts=5, retry_delay=2, blocked_connection_timeout=10)
        with pika.BlockingConnection(params) as connection:
            declare(connection.channel(), "forge.events")
        print("Forge broker bindings ready")
        return
    env = settings()
    subprocess.run(["docker", "compose", "up", "-d", "--wait", "rabbitmq"],
                   cwd=ROOT, env=env, check=True)
    params = pika.ConnectionParameters("127.0.0.1", 5672,
        credentials=pika.PlainCredentials("forge", env["RABBITMQ_PASSWORD"]),
        connection_attempts=5, retry_delay=2, blocked_connection_timeout=10)
    connection = pika.BlockingConnection(params)
    try:
        channel = connection.channel()
        declare(channel, "forge.events")
        smoke(channel)
    finally:
        connection.close()


if __name__ == "__main__":
    main()
