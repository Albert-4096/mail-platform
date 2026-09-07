# Mail Platform — Design Spec

**Date:** 2026-09-06
**Status:** Approved by user, pending implementation plan

## 0. Purpose and scope

A self-hosted webmail platform that wraps the Resend API for sending and
receiving mail on the user's own domains. Personal tool, single user,
Proton-Mail-like visual style (layout/polish only — **no PGP/E2E
encryption**; mail security comes from SPF/DKIM/DMARC, already configured
correctly on the domains involved).

**Threat tier:** Treated as **T2** per the vibe-coding security baseline
(`~/Downloads/vibe-coding-security-baseline.md`) — it is public-facing and
has a login, so the full baseline applies, even though there is only ever
one account. "Single user" changes the auth *model* (no roles, no
multi-tenant BOLA surface) — it does not lower the bar on transport
security, secrets handling, input validation, or headers.

**Domain scope:** Multi-domain from day one. `m.a1024.dev` is the initial
test domain; `alberyt.xyz` is the eventual real target once the apex's
existing Cloudflare Email Routing MX is retired in favor of Resend Inbound
(that MX-cutover is a separate, later piece of work — out of scope for
this spec). Both domains already live under one Resend account (confirmed
via the API during earlier DNS/mail-security work in this engagement), so
one Resend API key covers all configured domains.

## 1. Architecture and deployment topology

Single repository, single Next.js (App Router, TypeScript strict) monolith
running as one long-lived Node process — not serverless. Server
Components / Server Actions / Route Handlers serve as the backend; no
separate API service.

```
Internet ──▶ NGINX Proxy Manager (existing, user-operated)
                 │  terminates public TLS, proxies to app over HTTPS
                 │  with "ignore invalid SSL" (self-signed backend cert)
                 ▼
             app container (Next.js, custom Node server for HTTPS)
                 - UI + Server Actions/Route Handlers
                 - POST /api/webhooks/resend   (Resend → us, unauthenticated
                   endpoint; signature verification IS its auth)
                 - GET  /api/events            (SSE stream → browser)
                 │
                 ├──▶ postgres container (internal Docker network only,
                 │       no published port)
                 └──▶ attachments volume (local disk, not web-served
                         directly — streamed through an authenticated route)

app ──▶ Resend API (outbound send, fetch inbound bodies via receiving API)
```

Why no Caddy/Traefik: the user already runs NGINX Proxy Manager for all
their projects and wants this one to follow the same pattern rather than
introduce a second reverse-proxy tool. The app terminates its own TLS with
a self-signed cert so NPM can proxy to it over HTTPS end-to-end on the
Docker network (NPM's standard "ignore invalid SSL" option handles the
self-signed cert). `next start` only serves plain HTTP, so a small custom
server (`server.ts`, wrapping the Next.js request handler in
`https.createServer()`) is required.

**Self-signed cert generation:** an idempotent entrypoint step (shell
script run before the Node process starts) checks for
`certs/cert.pem`/`certs/key.pem` on a named volume and generates them with
`openssl req -x509 -newkey rsa:4096 -nodes -days 3650` if missing, so the
cert persists across container restarts/redeploys instead of regenerating
(and needing NPM to re-accept it) every time.

## 2. Data model (Postgres via Drizzle)

**Simplification (agreed):** the user's requested "custom folders/labels"
feature is implemented as a single **labels** system (many-to-many via a
join table), not two parallel folder+label systems. System locations
(Inbox/Sent/Archive/Trash) are labels with `is_system = true` that cannot
be renamed or deleted; user-created labels work identically and both
render as sidebar entries.

- `domains` — `id`, `hostname` (unique), `display_name`, `is_active`.
  Resend remains the source of truth for verification status; this table
  only tracks which domains are turned on in this app's UI.
- `addresses` — send-as identities. `id`, `domain_id` (FK), `local_part`,
  `display_name`, `default_signature_id` (FK, nullable), `is_default`.
  Unique on `(domain_id, local_part)`.
- `signatures` — `id`, `name`, `body_html`, `body_text`.
- `labels` — `id`, `name`, `is_system`, `color`.
- `threads` — `id`, `subject`, `last_message_at`.
- `messages` — `id`, `thread_id` (FK), `direction` (`inbound`/`outbound`),
  `from_address`, `to_addresses` (jsonb array), `cc_addresses` (jsonb),
  `bcc_addresses` (jsonb), `reply_to` (nullable, mirrors Resend's
  first-class `reply_to` field), `subject`, `body_html`, `body_text`,
  `snippet`, `is_read`, `status` (`draft`/`queued`/`sent`/`delivered`/
  `bounced`/`complained`/`received`/`failed`), `message_id_header` (the
  RFC 5322 `Message-Id`, ours if outbound or theirs if inbound —
  see §3), `in_reply_to_header` (nullable), `references_header`
  (nullable, space-separated chain), `resend_id` (Resend's internal
  tracking UUID from the send/receiving API — **not** the wire
  `Message-Id`; used only for status polling), timestamps.
  Thread-level unread state is derived (any unread message in the thread
  ⇒ thread shows unread), not stored redundantly.
- `message_labels` — join table, `message_id` × `label_id`.
- `attachments` — `id`, `message_id` (FK), `filename`, `content_type`,
  `size_bytes`, `storage_path` (relative path on the attachments volume).
- `webhook_events` — `id`, `resend_event_id` (unique — dedup key), `type`,
  `payload` (jsonb), `received_at`.

Auth tables (`user`, `session`, `account`, `twoFactor`, etc.) are Better
Auth's own schema, managed by its migrations — not hand-designed here.

## 3. Mail semantics: threading, replies, forwards

This is the part that needs care because there's no raw SMTP layer to
inspect directly — everything is mediated by Resend's send/receive API
and webhooks.

**Message-Id strategy:**
- For a message **we send** (fresh compose or our own reply), we
  generate our own RFC 5322 `Message-Id` (e.g. `<uuid@<sending-domain>>`)
  and set it explicitly via Resend's `headers` object on the send call
  (confirmed: `headers` accepts arbitrary custom headers, and Resend's
  own documented reply flow uses exactly this mechanism for
  `In-Reply-To`/`References`). Resend's send response `id` field is
  **not** the real Message-Id — it's an internal tracking UUID — so it
  is stored separately as `resend_id` and never used for threading.
- **Open risk, deliberately deferred to implementation:** it is not
  documented whether Resend/SES honors a caller-supplied `Message-Id`
  header verbatim on the wire, as opposed to always assigning its own
  regardless of what's passed. Plan: verify with one real test send
  during implementation (send a message with a custom `Message-Id`
  header set, then inspect the full raw headers of what a recipient
  actually receives — same technique already used earlier in this
  engagement to verify m.a1024.dev's inbound auth results). **Fallback**
  if the custom header is not honored: capture the real Message-Id off
  the `email.sent` webhook event payload instead, and backfill
  `message_id_header` on that row asynchronously when that event
  arrives.
- For a message **we receive**, `message_id_header` is populated
  directly from the inbound webhook's `message_id` field — this is
  documented by Resend as the real RFC 5322 Message-Id of the received
  mail.

**Reply:**
- Sets `in_reply_to_header` = parent message's `message_id_header`.
- Sets `references_header` = parent's `references_header` (if any) with
  parent's own `message_id_header` appended — the accumulated chain,
  per Resend's documented pattern.
- Subject becomes `Re: <subject>` after stripping any existing
  `Re:`/`Fwd:`/`Fw:` prefix (case-insensitive), so replies never
  accumulate `Re: Re: Re:`.
- Recipient resolution: "Reply" targets the parent's `reply_to` header
  if present, else its `from_address`. "Reply All" additionally
  includes the parent's `to_addresses`/`cc_addresses` minus the current
  user's own configured addresses.
- The original message is quoted (HTML blockquote / `>`-prefixed plain
  text) beneath the new content in the compose UI — a UI/compose
  concern, not a transport one.

**Forward:**
- Subject becomes `Fwd: <subject>` (same prefix-stripping rule).
- No `In-Reply-To`/`References` are set — a forward starts a new
  thread, per convention.
- The original message's attachments are read back from the attachments
  volume, base64-encoded, and re-attached to the new outbound send.
  Combined attachment payload is capped at **40MB total after base64
  encoding** (Resend's documented limit on the send endpoint) — the
  compose UI must enforce this client-side before send is attempted, and
  the server must re-validate it (never trust the client-side check
  alone, per the baseline's core rule).

**Inbound thread matching:** on webhook receipt, parse `In-Reply-To`/
`References` from the inbound payload and look up a matching
`message_id_header` to find the existing thread. If no match is found
(predates this platform, or the sending client mangled headers), fall
back to matching by normalized subject (prefix-stripped) plus overlapping
participant addresses within a lookback window; if that also fails,
start a new thread. This fallback mirrors how Gmail/Proton handle the
same real-world imperfect case.

**Content safety:** inbound HTML bodies are sanitized server-side
(DOMPurify or equivalent) before storage and before render — this is
both the baseline's XSS requirement (§10.1) and standard mail-client
hygiene. Remote images in HTML bodies are blocked by default and only
loaded on explicit per-message user action ("load images"), matching
Proton/Gmail behavior and incidentally defeating most tracking pixels.

**Why local persistence is mandatory, not optional:** Resend retains
inbound/outbound mail and log data for only **30 days** (confirmed via
their GDPR documentation) on the plan tiers relevant here. Resend is
transport, not storage — every inbound message's full body and
attachments must be persisted to our own Postgres/volume at webhook-
receipt time. A missed or failed webhook older than the retention window
means that message is unrecoverable from Resend's side too, so the
webhook handler should acknowledge quickly (200 OK) and do heavier
processing (sanitization, attachment fetch/storage) asynchronously
rather than risk a slow handler causing Resend's delivery attempt to
time out and retry-storm.

**Rate limit awareness:** Resend's default cap is 10 req/s per team
across all API keys. Not a practical concern at personal-use volume, but
the outbound send path should respect `429` responses with backoff
rather than assume every send call succeeds synchronously.

## 4. Auth and security hardening

- **Better Auth**: email + password (argon2id) plus the TOTP plugin for
  MFA, session stored server-side via Better Auth's Postgres adapter.
  Session cookie is `HttpOnly`, `Secure`, `SameSite=Lax`.
- **Single admin account**, created via a one-time setup flow on first
  boot. No open registration endpoint exists once that account is
  created — there is no signup page in steady state.
- **Webhook endpoint** (`/api/webhooks/resend`): Resend signs inbound
  webhook payloads (Svix-based). The signature is verified **before**
  the body is parsed, using a timing-safe comparison; requests with a
  timestamp older than ~5 minutes are rejected as likely replays.
  `resend_event_id` is stored in `webhook_events` and checked for
  duplicates before processing (Resend may retry deliveries). This
  endpoint is intentionally unauthenticated by user login — signature
  verification *is* its authentication, per the baseline's inbound
  webhook pattern (§4.6).
- **Rate limiting**: the login endpoint is rate-limited per-IP and
  per-account (the one account that matters most against credential
  stuffing). The webhook and SSE endpoints get a generous app-level cap
  as a backstop; NGINX Proxy Manager should also apply edge-level rate
  limiting per the baseline's both-layers guidance.
- **Headers/CSP**: since NPM terminates public TLS, security headers
  (CSP without `unsafe-inline`/`unsafe-eval`, HSTS, `X-Content-Type-
  Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`,
  `X-Frame-Options: DENY`) are set by the Next.js app itself (response
  headers / middleware), so they apply regardless of proxy
  configuration.
- **Secrets**: Resend API key, Postgres credentials, Better Auth secret
  — all environment variables sourced from a gitignored `.env`; a
  `.env.example` with empty placeholders is committed. A `gitleaks`
  pre-commit hook is wired in per the baseline's "highest-value 5-minute
  setup" recommendation.
- **Attachment downloads**: served through an authenticated Route
  Handler that streams bytes from the volume with
  `Content-Disposition: attachment` and `X-Content-Type-Options:
  nosniff` — never served as static files from a public directory, so a
  malicious HTML "attachment" cannot execute in the app's origin.
- **Input validation**: every Server Action / Route Handler validates
  its input against a Zod schema at the boundary (`.strict()`, unknown
  fields rejected) before any logic runs, per the baseline's
  non-negotiables.

## 5. UI/UX

Three-pane layout (sidebar with labels → thread list → reading pane),
visually inspired by Proton Mail's clean, uncluttered aesthetic —
polish and layout only, no feature parity beyond that (no PGP, no
calendar/drive-suite features).

- **Styling**: Tailwind + shadcn/ui (copied into the repo, auditable —
  matches the baseline's frontend defaults).
- **Rich text compose**: Tiptap, with server-side sanitization on
  anything that ends up as HTML (never trust client-side sanitization
  alone).
- **Rendering received HTML**: sandboxed via an `<iframe srcdoc>` with a
  restrictive `sandbox` attribute (no `allow-scripts`), so a malicious
  inbound HTML body is inert even after sanitization — defense in
  depth on top of DOMPurify.
- **Theme**: light/dark mode driven by `prefers-color-scheme` by
  default (system-influenced), with a manual override stored
  client-side.
- **Live updates**: new mail arriving via webhook is pushed to the open
  UI over the `/api/events` SSE stream rather than requiring a manual
  refresh or poll.

## 6. Testing and error handling

- **Fail closed**: any error in an auth check, webhook signature
  verification, or Zod parse results in a rejection, never a fallback
  to "allow" (per the baseline's non-negotiable #7).
- **Unit tests**: the threading/matching logic (§3 — Message-Id
  generation, In-Reply-To/References construction, subject
  prefix-stripping, the subject+participant fallback matcher) and
  address parsing/validation (`"Name" <local@domain>` forms, comma-
  separated recipient lists) are the highest-value places for unit
  tests, since they're pure logic with many edge cases and are load-
  bearing for correct thread reconstruction.
- **Webhook integration test**: a test that posts a realistic Resend
  webhook payload (valid signature, and separately an invalid one) at
  the endpoint and asserts correct accept/reject behavior and
  idempotent handling on a replayed `resend_event_id`.
- **Manual security sweep before v1** (from the baseline §15.2,
  trimmed to this app's single-user shape): unauthenticated sweep of
  every route (expect 401 with no session), webhook signature bypass
  attempt (expect 401), mass-assignment attempt against any
  profile/settings update endpoint, and a header check
  (`securityheaders.com` or equivalent) against the real domain once
  deployed behind NPM.
- Errors returned to the client are generic; stack traces, SQL text, and
  internal paths never leave the server (baseline §4 non-negotiable #6).

## 7. Docker and operations

- **Services**: `app` (Next.js, custom HTTPS server) and `postgres`
  (internal network only, no published port).
- **Volumes**: named volume for Postgres data, named volume for
  attachments storage, named volume for the self-signed cert
  (persists across redeploys).
- **Dockerfile**: multi-stage, non-root `USER` in the final stage, so
  build tooling and source don't ship in the runtime image.
- **Migrations**: Drizzle migrations run on container startup, before
  the Node server begins accepting requests.
- **Network**: `postgres` has no published port; only reachable from
  `app` on the internal Docker network. NGINX Proxy Manager reaches
  `app` over the Docker network (or host network, depending on how NPM
  itself is deployed) via HTTPS with "ignore invalid SSL" enabled.
- **Pre-commit**: `gitleaks protect --staged` wired in from the first
  commit.

## 8. Open risks / explicit assumptions (carried forward from self-review)

1. Whether a caller-supplied `Message-Id` header is honored verbatim by
   Resend/SES on outbound sends is unverified — see §3. Has a concrete
   fallback; does not block implementation.
2. This spec assumes NGINX Proxy Manager is reachable on the same
   Docker network as the `app` container, or otherwise able to reach it
   over the host network — the exact NPM topology (same host vs.
   separate host) was not specified by the user and should be confirmed
   during implementation/deployment, not guessed at build time.
3. Scope is implementable as a single plan — data model, mail
   semantics, auth, UI, and docker/ops are one cohesive product, not
   independent subsystems requiring separate specs.

**Risk 1 status:** live verification against a real Resend account (Task 15
Step 5) could not be performed in this worktree — `RESEND_API_KEY` is empty,
and no real Resend account or verified sending domain has ever been
connected here. This remains open until the user deploys with real
credentials and confirms whether Resend honors a caller-supplied
`Message-Id` header verbatim; the documented fallback (normalized-subject +
participant-overlap matching, see §3) applies if it does not.

**Manual security sweep (Task 33, run 2026-09-07):** Steps 1–3 were run
against a local Docker Compose deployment (the same image/topology as Tasks
31–32) and all three passed:
1. Unauthenticated sweep — `/mail` → `307` to `/login`; `/api/events` →
   `401`; `/api/attachments/<uuid>` → `401`. Pass.
2. Forged webhook signature (`svix-signature: v1,forged`) against
   `/api/webhooks/resend` → `401`. Pass.
3. Mass-assignment attempt against `/setup` with extra `isAdmin`/`role`
   fields — initially failed: a naive raw-JSON POST is blocked by Next.js
   routing before reaching any application code (a page route with no `POST`
   handler returns `405`), but a correctly-formed Server Action invocation
   (the actual reachable attack surface) reached `SetupInput.strict()`,
   which correctly rejected the extra fields, but the resulting thrown error
   was converted by Next.js's Server Action protocol into a bare `500` with
   an opaque digest — not the required generic, non-500 error response.
   Fixed in `src/app/setup/actions.ts` (`createAdminAccount` now returns a
   `{ success, error }` result instead of throwing on expected validation
   failures, so the framework never turns the rejection into a 500) and its
   caller in `src/app/setup/page.tsx`; a regression test was added in
   `src/app/setup/actions.test.ts`. Re-verified against a rebuilt image:
   the same request now returns `200` with `{"success":false,"error":"invalid_input"}`,
   no stack trace. Pass (after fix).

Step 4 (external header check via `curl -sI https://<real-domain>` and
https://securityheaders.com) requires the user's real VPS behind their real
NGINX Proxy Manager deployment with a real public domain, which does not
exist in this sandboxed worktree, and was not simulated. Once deployed live,
run `curl -sI https://<real-domain>` and check the same URL at
https://securityheaders.com, and confirm the CSP, HSTS,
X-Content-Type-Options, Referrer-Policy, Permissions-Policy, and
X-Frame-Options headers (added in Task 28) are all present.
