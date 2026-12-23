# Per-user mailboxes, Cloudflare inbound, PWA

**Status:** approved 2026-12-23.

**Why:** two people need easy mail on one new domain: in their normal inbox and in the app.

## Approaches

- **Cloudflare Email Routing receives, Resend sends (chosen).** `message.forward()` keeps the original sender, and copies still reach Gmail/Proton when the home server is down.
- Resend receives and the app re-sends copies: every copy would come from our own address and depend on the home server.
- Cloudflare for both: needs Workers Paid.

## Design

- **Worker** (`worker/`): one Email Worker. Forwards by recipient, then POSTs the raw message to `/api/inbound` with a bearer secret and the envelope recipient. If no copy was delivered it throws, so the sender retries.
- **Owners:** `threads.user_id` (required), `addresses.user_id` and `labels.user_id` (null address = admin's, null label = shared system label). The admin is the oldest account. Mail to an unregistered address goes to the admin.
- Every query and action is scoped to the session user. Threading only matches inside one user's threads.
- **Invites:** the admin creates the account and gets a one-time link (7 days, stored hashed). The link sets the password and restarts TOTP enrollment, so a new link is also the recovery path.
- **PWA:** manifest, icons, a service worker for Web Push only (no mail is cached). Web Push per user; ntfy stays as the admin's fallback when the admin has no push subscription.
- **Retired domains:** `domains.is_active = false` keeps received mail readable but removes the domain from the From picker (a1024.dev).

## Non-goals

Roles beyond admin/user, shared mailboxes, offline reading, syncing Gmail read state or Gmail-sent mail into the app.
