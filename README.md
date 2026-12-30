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

Keep forge-identity, forge-tracker, forge-chat, forge-contracts, forge-gateway
forge-agents and forge-web next to forge-dev. With Docker Desktop and OpenSSL 3+ available, run
`./demo.sh up -d --build --wait` in forge-dev. The fifteen long-running services include
three PostgreSQL databases, RabbitMQ, Identity, Tracker, Gateway, Chat, Web, Identity PAT, MCP,
the Identity outbox publisher, the Tracker member consumer and separate Tracker publishers for tasks and projects.
The one-time broker-init service declares queues before publication and exits with code 0.
Web listens at http://127.0.0.1:5180 and MCP at http://127.0.0.1:8083/mcp. Nginx forwards
`/api/` to Gateway. WebSockets use `/chat` on the same origin. Agent workers run separately.

The first run generates separate local passwords in the ignored .env.demo.
Keep it with the volumes. Avoid sharing expanded Compose configuration.
Schema scripts run on first initialization of each database volume.

- Check health with `./demo.sh ps`.
- Check Tracker tables with `./demo.sh exec tracker-db psql -U forge_tracker -c '\dt'`.
- Stop with `./demo.sh down` to keep the data.

### Seed the demo

After startup completes, run `./demo.sh seed`. The helper
uses the sibling forge-contracts virtual environment with Identity's
requirements installed. Set FORGE_SEED_PYTHON to use a different interpreter.
The seed runs one transaction per service. Rerun after a partial failure.
It leaves existing accounts, tasks and messages unchanged.

Expected on a fresh stack: three verified members, two projects, five
tasks, three channels and five messages. Local passwords are generated
once and kept in ignored files in forge-dev. Keep them with the volumes.

| Demo account | Password file |
| --- | --- |
| admin@example.com | .env.demo.admin |
| mentor@example.com | .env.demo.mentor |
| developer@example.com | .env.demo.developer |

Verify the sample tasks with
`./demo.sh exec tracker-db psql -U forge_tracker -c "SELECT project_id, task_number, task_title FROM tasks ORDER BY project_id, task_number"`.

### Identity demo

Run `./demo.sh up -d --build --wait` with the matching forge-identity
Dockerfile checked out. The helper generates separate demo keys under
.env.demo.keys. Keep them private. The Identity gRPC server is accessible
only within the stack. After seeding, run `./demo.sh check-identity` to
verify each account and token. New email registrations require SMTP
configuration and are outside this demo step.

### Tracker demo

Run `./demo.sh up -d --build --wait` with the Identity and Tracker
Dockerfiles checked out. On a fresh stack run `./demo.sh seed` next.
Run `./demo.sh check-tracker` to sign in as the developer and verify
both the Identity member lookup and a Tracker task read. The temporary
token goes directly from Identity to Tracker through a pipe.

## Browser demo

After seeding, run `./demo.sh check-web` to check the frontend bundle,
sign in through Nginx, read the developer profile and find the seeded
Forge task. Open http://127.0.0.1:5180 and sign in as developer@example.com.
On macOS, copy the password with `tr -d '\n' < .env.demo.developer | pbcopy`.

### Verify Chat

After seeding, run `./demo.sh check-members` with Python 3.8+ on the host.
It checks published Identity snapshots against Tracker profiles, Chat versions
and both event receipts for the three seed accounts. Refresh the project to
see renamed members. Mentors can expand reassignment notices above the board
and open a task to hand it off.

Run `./demo.sh check-task-events` after seeding. It verifies publication
of all five seed task events, matching Chat receipts and exactly one room
per task. This check reads each database separately and changes no data.
The tracker-tasks worker publishes task.created through RabbitMQ after
broker-init declares the queues. Chat creates rooms without granting access.
The independent Agents queue retains events until a triage worker runs.
No model is invoked by this Compose setup.

The tracker-projects worker publishes project events. On a membership change,
Chat rechecks access through Gateway. Removing the last project role closes
the affected project and task sockets with code 1008. Losing the developer
role also flags open assigned tasks for the notified mentors on refresh.
Restoring that role clears the notice if the developer is active. Project
events for Identity and Agents remain queued until those consumers run.

After seeding, run `./demo.sh check-chat` with Node 24 on the host.
It uses the local developer and mentor credentials, checks project history,
typing, task and direct rooms, a missing project and a disallowed Origin.
Use `./demo.sh check-chat --exchange` to also persist two labelled messages
and verify the reply after reconnecting. Run this in a quiet demo room.
Use http://127.0.0.1:5180 exactly. Only this origin is allowed by Chat.
Check both consumers with
`./demo.sh exec -T rabbitmq rabbitmqctl list_queues name consumers`.

### Test a short Identity outage

Use a quiet, seeded demo with the latest Chat image and Docker running.
`./demo.sh check-chat --outage` temporarily stops Identity for everyone on
this demo. It exercises existing developer and mentor sockets, checks that
Tracker and project/task history remain readable, and verifies a read-marker
write is refused. It starts Identity again in a finally block and checks
typing on the original connections. If the process is interrupted, run
`./demo.sh up -d --no-deps --wait identity` and `./demo.sh check-web`.

### Verify the mentor MCP service

After seeding, run `./demo.sh check-mcp`. The SDK check uses the local
developer and mentor logins. It expects developer issuance to fail, creates
a two-minute read-only mentor token, verifies nine tools, reads demo-filter
and retrieves the review_task prompt. It revokes the token in cleanup and
checks for HTTP 401. Each successful check leaves revoked token metadata
in Identity. It does not call a model or create a task.

Keep the plaintext HTTP endpoint on loopback. The internal identity-pat
listener uses TLS with a dedicated certificate generated under .env.demo.keys.
After certificate rotation recreate the services with
`./demo.sh up -d --wait --force-recreate --no-deps identity-pat mcp gateway`.

The check now signs in through Web, uses Gateway for creation, paginated
metadata and revocation, and verifies that a repeated creation request
returns a conflict. Gateway needs the public PAT certificate. After
rotating it, recreate gateway alongside identity-pat and mcp.

For an optional write rehearsal, run `./demo.sh check-mcp --write` on
disposable demo data. This grants a short-lived test token both scopes and
runs all nine tools. It creates and retains a task in FRG, assigns it to
demo-dev and posts a test comment. The normal check remains read-only
for Tracker.

### Channel i login (optional)

Register a confidential client for the local demo with the exact callback
`http://127.0.0.1:5180/api/auth/channeli/callback`. Request full name and
institute webmail. Use the registered IP address in the browser too.

After starting the demo, run `./demo.sh configure-channeli` in a private
terminal. Enter the client ID and secret at the prompts. The helper stores
both under the ignored .env.demo.keys directory, applies the additive
Identity migration and rebuilds Identity, Gateway and Web. Only Identity
receives the secret file. Never commit or share this directory.

After approval, open http://127.0.0.1:5180 and choose Continue with Channel i.
New members have no project permissions until added to a project. Repeating
sign-in uses the Channel i user ID. If the email belongs to an existing
password account, use email sign-in. Automatic email linking is disabled.
A Gateway restart cancels unfinished logins. Email login works without OAuth.

### Registration email via Gmail

Use a Google account with 2-Step Verification and an app password dedicated
to Forge. See [Google's app password instructions](https://support.google.com/accounts/answer/185833).
Managed accounts may restrict app passwords. Never use your Google account password.

From a private terminal, run `./demo.sh configure-smtp`. This builds and
starts Identity and its database. Enter the sender address and paste the app
password at the hidden prompt. The helper tests STARTTLS and SMTP login
on smtp.gmail.com port 587 before replacing the local credentials. It sends
no mail during setup. Run `./demo.sh check-smtp` to repeat the check.

The password is stored locally in plaintext in the ignored, owner-only
.env.demo.keys/smtp.json file mounted read-only into Identity. Keep it
private. Reconfigure to rotate credentials and revoke the old app password
in Google. Identity reads the file for each delivery.

To test delivery, start the full demo and choose Create account at
http://127.0.0.1:5180. Use an inbox you control that has no Forge account.
Existing accounts receive no registration message. Enter the six-digit code
within ten minutes, then sign in with your new password. Email registration
requires SMTP. Channel i and login for verified accounts work independently.
