# Mail Platform

A self-hosted mail platform with one mailbox per user, installable as an app
(Next.js, Postgres, Better Auth with TOTP, Resend for sending, Resend or a
Cloudflare Worker for receiving).

## Prerequisites

- Node.js 22+, npm
- Docker + Docker Compose (for production deployment, and optionally for a
  local Postgres instance during development)
- A [Resend](https://resend.com) account with a verified sending domain and
  an inbound webhook configured, for real mail send/receive
- A reverse proxy in front of the app for real deployments (this project
  assumes NGINX Proxy Manager) — the app itself only terminates TLS with a
  self-signed cert for direct/internal use

## First-run environment setup

Copy `.env.example` to `.env` and fill in real values:

```
cp .env.example .env
```

Read the comments in `.env.example` carefully — `DATABASE_URL`,
`BETTER_AUTH_URL`, and `NEXT_PUBLIC_APP_URL` need different values depending
on whether you're running locally (`npm run dev`) or via `docker compose`.
Also set `MAIL_DOMAIN` / `MAIL_LOCAL_PART` / `MAIL_DISPLAY_NAME` — these
provision your one send-as address automatically on first boot; without
them, sending mail has nothing to send from.

## Running locally (`npm run dev`)

1. Start a local Postgres, published on the host, e.g.:
   ```
   docker run -d --name mail-platform-dev-pg -p 5433:5432 \
     -e POSTGRES_USER=<user> -e POSTGRES_PASSWORD=<password> \
     -e POSTGRES_DB=mail_platform postgres:17-alpine
   ```
2. Set `.env`'s `DATABASE_URL` to `postgres://<user>:<password>@localhost:5433/mail_platform`.
3. Install dependencies and run migrations + seeding:
   ```
   npm install
   npx dotenv -e .env -- npm run db:migrate
   npx dotenv -e .env -- npm run db:seed
   ```
4. Start the dev server:
   ```
   npm run dev
   ```
5. Visit `/setup` to create the one admin account, then `/setup-totp` to
   enroll TOTP (required — the app enforces a fully-verified session
   everywhere mail data is touched).

Run tests with `npx dotenv -e .env -- npm test`, and `npx tsc --noEmit` for
typechecking.

## Deploying via Docker Compose

```
docker compose build
docker compose up -d
```

What this does automatically, on every start (via `docker/entrypoint.sh`):
generates a self-signed TLS cert if one doesn't already exist, runs database
migrations, and seeds system labels + your default domain/address from
`MAIL_DOMAIN`/`MAIL_LOCAL_PART`/`MAIL_DISPLAY_NAME` (idempotent — safe to
restart the container repeatedly).

Postgres is **not** published to the host — the `app` container reaches it
over the internal-only Docker network by service name (`postgres:5432`).

The `app` service's port is published as `127.0.0.1:3443:3443` — **loopback
only**. This means the app is never directly internet-reachable regardless
of firewall state, but it also means your reverse proxy must be able to
reach `127.0.0.1:3443` on the same host:

- If NGINX Proxy Manager runs on the **same host** (bare-metal, or its own
  container using host networking), this just works — point NPM's proxy
  host at `127.0.0.1:3443`.
- If NPM runs as a **separate Docker Compose project** on its own custom
  network, remove the port publish in `docker-compose.yml` entirely and
  attach the `app` service to NPM's network (`external: true`) instead, so
  NPM can reach it by container name. This requires knowing NPM's actual
  network name, which isn't something this repo can determine for you.

After the stack is up, visit your public origin's `/setup` to create the
admin account, then `/setup-totp` to enroll TOTP.

To tear down (including volumes — this deletes all mail data):
```
docker compose down -v
```

## More than one person

Mailboxes are per user. The first account is the admin, who adds people and
addresses in Settings. A sign-in link works once, for 7 days, and also serves as
recovery for a lost password or authenticator.

## Receiving through Cloudflare instead of Resend

`worker/` is a Cloudflare Email Worker. It forwards copies to normal inboxes and
posts the raw message to `/api/inbound`. Set `INBOUND_SECRET` in `.env` and as a
Worker secret, set the Worker secret `FORWARDS` (JSON, see `worker/src/index.js`),
deploy it, and point the domain's Email Routing catch-all rule at `mail-inbound`.

Made by [Albert Gabor](https://alberyt.xyz/).
