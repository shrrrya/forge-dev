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

## Isolated demo infrastructure

Keep forge-identity, forge-tracker and forge-chat next to forge-dev.
With Docker Desktop running, run `./demo.sh` in forge-dev to start the
three PostgreSQL databases and RabbitMQ under the forge-demo project.
No host ports are published. This step does not launch the application
servers, provision broker queues or load the full demo dataset.

The first run generates separate local passwords in the ignored .env.demo.
Keep it with the volumes. Avoid sharing expanded Compose configuration.
Schema scripts run on first initialization of each database volume.

- Check health with `./demo.sh ps`.
- Check Tracker tables with `./demo.sh exec tracker-db psql -U forge_tracker -c '\dt'`.
- Stop with `./demo.sh down` to keep the data.
