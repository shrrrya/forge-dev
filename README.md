# Forge local event broker

Start Docker Desktop. Run these commands from forge-dev with Python 3.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python scripts/start_broker.py
```

The script starts RabbitMQ, creates the durable topic exchange forge.events,
and declares separate durable member queues for Tracker, Chat and Agents.
Each queue has a corresponding .dead queue for rejected messages. The smoke
test uses the same binding code on an isolated exchange and temporary queues.
It tests broker routing only. It does not update any service databases.

| Event | Tracker | Chat | Agents |
| --- | --- | --- | --- |
| member.created | yes | yes | no |
| member.updated | yes | yes | no |
| member.deactivated | yes | yes | yes |

AMQP listens at 127.0.0.1:5672. The [management UI](http://127.0.0.1:15672)
uses the local user forge and the password generated in .env.rabbitmq.
Keep this ignored file private and retain it across restarts. The RabbitMQ
volume remembers the original password. Use separate credentials for deployment.

Stop the broker without removing its data with
`docker compose --env-file .env.rabbitmq stop rabbitmq`.
Run the startup script again to restart and verify it.
