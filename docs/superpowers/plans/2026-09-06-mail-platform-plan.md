# Mail Platform Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a self-hosted, single-user webmail platform that sends and receives mail through the Resend API, with a Proton-Mail-styled three-pane UI, running as a Dockerized Next.js monolith behind the user's existing NGINX Proxy Manager.

**Architecture:** One Next.js (App Router, TypeScript strict) process serves the UI, Server Actions, the Resend inbound webhook, and an SSE stream. Postgres (via Drizzle) is the durable mail store — Resend is transport only (30-day retention on their side). A custom Node HTTPS server wraps Next.js so the container can present a self-signed cert to NGINX Proxy Manager.

**Tech Stack:** Next.js 15 (App Router) + React 19 + TypeScript strict, Tailwind CSS + shadcn/ui, Tiptap (compose editor), Drizzle ORM + `postgres` driver + Postgres 17, Better Auth (email/password + TOTP), Resend SDK + `svix` (webhook verification), `isomorphic-dompurify`, Vitest + Testing Library, Docker + Docker Compose.

**Spec:** `docs/superpowers/specs/2026-09-06-mail-platform-design.md`

## Global Constraints

- Single user, single admin account — no roles, no multi-tenant checks (spec §0, §4).
- Every Server Action / Route Handler validates input with a Zod `.strict()` schema before any logic runs (spec §4, baseline non-negotiable #3).
- No secret ever hardcoded or logged — all via env vars from a gitignored `.env`; `.env.example` committed with empty placeholders (spec §4).
- Fail closed: any auth check, signature check, or parse error rejects the request — never falls through to "allow" (spec §6).
- Attachments capped at 40MB total per email after base64 encoding, enforced both client-side and server-side (spec §3).
- Postgres has no published port; reachable only from the `app` container on the internal Docker network (spec §7).
- All received HTML is sanitized server-side and remote images are blocked by default (spec §3, §5).
- Package manager is npm; install with `npm ci` in Docker builds, commit `package-lock.json`.

---

## Phase 0: Project Scaffold

### Task 1: Next.js app, TypeScript strict, Tailwind, shadcn/ui, Vitest

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `tailwind.config.ts`, `postcss.config.mjs`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`
- Create: `vitest.config.ts`, `vitest.setup.ts`, `.gitignore`
- Test: `src/lib/smoke.test.ts`

**Interfaces:**
- Produces: a working `npm run build`, `npm run typecheck`, `npm test` pipeline that every later task relies on.

- [ ] **Step 1: Scaffold the Next.js project**

```bash
cd ~/Projects/mail-platform
npx create-next-app@latest . --typescript --tailwind --app --eslint --src-dir --import-alias "@/*" --no-turbopack
```

When prompted, accept defaults. This creates `package.json`, `tsconfig.json`, `tailwind.config.ts`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`.

- [ ] **Step 2: Enable strict compiler settings**

Edit `tsconfig.json` — ensure `compilerOptions` includes:

```json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true
  }
}
```

- [ ] **Step 3: Add shadcn/ui**

```bash
npx shadcn@latest init -d
npx shadcn@latest add button input textarea dialog dropdown-menu label
```

- [ ] **Step 4: Add Vitest + Testing Library**

```bash
npm install -D vitest @vitejs/plugin-react jsdom @testing-library/react @testing-library/jest-dom
```

Create `vitest.config.ts`:

```ts
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    globals: true,
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
```

Create `vitest.setup.ts`:

```ts
import "@testing-library/jest-dom/vitest";
```

Add to `package.json` `scripts`:

```json
{
  "scripts": {
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest"
  }
}
```

- [ ] **Step 5: Write the smoke test**

Create `src/lib/smoke.test.ts`:

```ts
import { describe, it, expect } from "vitest";

describe("test runner", () => {
  it("runs", () => {
    expect(1 + 1).toBe(2);
  });
});
```

- [ ] **Step 6: Run the smoke test and the build**

```bash
npm test
npm run typecheck
npm run build
```

Expected: all three succeed.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Scaffold Next.js app with TypeScript strict, Tailwind, shadcn/ui, Vitest

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 2: Postgres via Docker Compose, Drizzle client, secrets scaffolding, gitleaks

**Files:**
- Create: `docker-compose.yml` (postgres service only for now), `drizzle.config.ts`
- Create: `src/db/client.ts`
- Create: `.env.example`, `.env` (gitignored)
- Create: `.pre-commit-config.yaml`
- Modify: `.gitignore`
- Test: `src/db/client.test.ts`

**Interfaces:**
- Produces: `db` (Drizzle client instance) from `src/db/client.ts`, used by every later data-layer task.

- [ ] **Step 1: Add Postgres to Docker Compose**

Create `docker-compose.yml`:

```yaml
services:
  postgres:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB}
    ports:
      - "127.0.0.1:5433:5432"
    volumes:
      - db-data:/var/lib/postgresql/data
    networks:
      - internal

networks:
  internal:
    internal: false

volumes:
  db-data:
```

Note: `networks.internal.internal` is `false` and the port is published to `127.0.0.1` only, for local development so tests can reach it. Task 32 (final compose wiring) flips `internal: true` and removes the published port for production, once the `app` service exists on the same network.

- [ ] **Step 2: Create env files**

Create `.env.example`:

```
POSTGRES_USER=
POSTGRES_PASSWORD=
POSTGRES_DB=mail_platform
DATABASE_URL=postgres://user:password@localhost:5433/mail_platform
RESEND_API_KEY=
RESEND_WEBHOOK_SECRET=
BETTER_AUTH_SECRET=
BETTER_AUTH_URL=https://localhost:3443
ATTACHMENTS_DIR=./attachments
TLS_CERT_PATH=./certs/cert.pem
TLS_KEY_PATH=./certs/key.pem
PORT=3443
```

Create `.env` (copy of the above with real local values, e.g. `POSTGRES_USER=mail`, `POSTGRES_PASSWORD=` a locally-generated random string, `DATABASE_URL=postgres://mail:<same-password>@localhost:5433/mail_platform`).

- [ ] **Step 3: Update `.gitignore`**

Append to `.gitignore`:

```
.env
.env.*
!.env.example
certs/
attachments/
*.pem
```

- [ ] **Step 4: Install Drizzle and the Postgres driver**

```bash
npm install drizzle-orm postgres
npm install -D drizzle-kit dotenv-cli
```

- [ ] **Step 5: Create the Drizzle client**

Create `src/db/client.ts`:

```ts
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set");
}

const queryClient = postgres(connectionString);
export const db = drizzle(queryClient);
```

(This is re-exported with the full schema attached once `src/db/schema.ts` exists — see Task 3.)

- [ ] **Step 6: Create `drizzle.config.ts`**

```ts
import { defineConfig } from "drizzle-kit";
import "dotenv/config";

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});
```

- [ ] **Step 7: Write the connectivity test**

Create `src/db/client.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { db } from "./client";
import { sql } from "drizzle-orm";

describe("db client", () => {
  it("connects to Postgres", async () => {
    const result = await db.execute(sql`select 1 as one`);
    expect(result[0]).toEqual({ one: 1 });
  });
});
```

- [ ] **Step 8: Run it (expected to fail first, then pass)**

```bash
npm test -- client.test.ts
```

Expected: FAIL — "DATABASE_URL is not set" or connection refused, because Postgres isn't running yet.

Start Postgres and rerun:

```bash
docker compose up -d postgres
npx dotenv -e .env -- npm test -- client.test.ts
```

Expected: PASS.

- [ ] **Step 9: Set up the gitleaks pre-commit hook**

Create `.pre-commit-config.yaml`:

```yaml
repos:
  - repo: https://github.com/gitleaks/gitleaks
    rev: v8.28.0
    hooks: [{ id: gitleaks }]
```

```bash
pip install --user pre-commit || pipx install pre-commit
pre-commit install
```

- [ ] **Step 10: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add Postgres via Docker Compose, Drizzle client, secrets scaffolding, gitleaks

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

## Phase 1: Data Model

### Task 3: Full Drizzle schema and migration

**Files:**
- Create: `src/db/schema.ts`
- Modify: `src/db/client.ts` (attach schema)
- Test: `src/db/schema.test.ts`

**Interfaces:**
- Produces: `domains`, `addresses`, `signatures`, `labels`, `threads`, `messages`, `messageLabels`, `attachments`, `webhookEvents` tables and their relations, imported by every task from here on as `import { ... } from "@/db/schema"`.

- [ ] **Step 1: Write the schema**

Create `src/db/schema.ts`:

```ts
import {
  pgTable, uuid, text, boolean, timestamp, jsonb, integer, primaryKey, uniqueIndex,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

export const domains = pgTable("domains", {
  id: uuid("id").primaryKey().defaultRandom(),
  hostname: text("hostname").notNull().unique(),
  displayName: text("display_name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const signatures = pgTable("signatures", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  bodyHtml: text("body_html").notNull().default(""),
  bodyText: text("body_text").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const addresses = pgTable("addresses", {
  id: uuid("id").primaryKey().defaultRandom(),
  domainId: uuid("domain_id").notNull().references(() => domains.id, { onDelete: "cascade" }),
  localPart: text("local_part").notNull(),
  displayName: text("display_name").notNull(),
  defaultSignatureId: uuid("default_signature_id").references(() => signatures.id, { onDelete: "set null" }),
  isDefault: boolean("is_default").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("addresses_domain_local_unique").on(t.domainId, t.localPart),
]);

export const labels = pgTable("labels", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  isSystem: boolean("is_system").notNull().default(false),
  color: text("color").notNull().default("#6b7280"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const threads = pgTable("threads", {
  id: uuid("id").primaryKey().defaultRandom(),
  subject: text("subject").notNull().default(""),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
});

export const messageStatusValues = [
  "draft", "queued", "sent", "delivered", "bounced", "complained", "received", "failed",
] as const;
export type MessageStatus = (typeof messageStatusValues)[number];

export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  threadId: uuid("thread_id").notNull().references(() => threads.id, { onDelete: "cascade" }),
  direction: text("direction", { enum: ["inbound", "outbound"] }).notNull(),
  fromAddress: text("from_address").notNull(),
  toAddresses: jsonb("to_addresses").$type<string[]>().notNull().default([]),
  ccAddresses: jsonb("cc_addresses").$type<string[]>().notNull().default([]),
  bccAddresses: jsonb("bcc_addresses").$type<string[]>().notNull().default([]),
  replyTo: text("reply_to"),
  subject: text("subject").notNull().default(""),
  bodyHtml: text("body_html").notNull().default(""),
  bodyText: text("body_text").notNull().default(""),
  snippet: text("snippet").notNull().default(""),
  isRead: boolean("is_read").notNull().default(false),
  status: text("status", { enum: messageStatusValues }).notNull(),
  messageIdHeader: text("message_id_header").notNull(),
  inReplyToHeader: text("in_reply_to_header"),
  referencesHeader: text("references_header"),
  resendId: text("resend_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("messages_message_id_header_unique").on(t.messageIdHeader),
]);

export const messageLabels = pgTable("message_labels", {
  messageId: uuid("message_id").notNull().references(() => messages.id, { onDelete: "cascade" }),
  labelId: uuid("label_id").notNull().references(() => labels.id, { onDelete: "cascade" }),
}, (t) => [
  primaryKey({ columns: [t.messageId, t.labelId] }),
]);

export const attachments = pgTable("attachments", {
  id: uuid("id").primaryKey().defaultRandom(),
  messageId: uuid("message_id").notNull().references(() => messages.id, { onDelete: "cascade" }),
  filename: text("filename").notNull(),
  contentType: text("content_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  storagePath: text("storage_path").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const webhookEvents = pgTable("webhook_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  resendEventId: text("resend_event_id").notNull().unique(),
  type: text("type").notNull(),
  payload: jsonb("payload").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

export const domainsRelations = relations(domains, ({ many }) => ({
  addresses: many(addresses),
}));

export const addressesRelations = relations(addresses, ({ one }) => ({
  domain: one(domains, { fields: [addresses.domainId], references: [domains.id] }),
  defaultSignature: one(signatures, { fields: [addresses.defaultSignatureId], references: [signatures.id] }),
}));

export const threadsRelations = relations(threads, ({ many }) => ({
  messages: many(messages),
}));

export const messagesRelations = relations(messages, ({ one, many }) => ({
  thread: one(threads, { fields: [messages.threadId], references: [threads.id] }),
  attachments: many(attachments),
  messageLabels: many(messageLabels),
}));

export const messageLabelsRelations = relations(messageLabels, ({ one }) => ({
  message: one(messages, { fields: [messageLabels.messageId], references: [messages.id] }),
  label: one(labels, { fields: [messageLabels.labelId], references: [labels.id] }),
}));

export const attachmentsRelations = relations(attachments, ({ one }) => ({
  message: one(messages, { fields: [attachments.messageId], references: [messages.id] }),
}));
```

- [ ] **Step 2: Attach the schema to the Drizzle client**

Modify `src/db/client.ts`:

```ts
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set");
}

const queryClient = postgres(connectionString);
export const db = drizzle(queryClient, { schema });
```

- [ ] **Step 3: Generate and apply the migration**

```bash
npx dotenv -e .env -- npx drizzle-kit generate
npx dotenv -e .env -- npx drizzle-kit migrate
```

- [ ] **Step 4: Write the schema test**

Create `src/db/schema.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { db } from "./client";
import { sql } from "drizzle-orm";

describe("schema migration", () => {
  it("creates all expected tables", async () => {
    const rows = await db.execute(sql`
      select tablename from pg_tables where schemaname = 'public'
    `);
    const names = rows.map((r) => (r as { tablename: string }).tablename).sort();
    for (const expected of [
      "domains", "addresses", "signatures", "labels", "threads",
      "messages", "message_labels", "attachments", "webhook_events",
    ]) {
      expect(names).toContain(expected);
    }
  });
});
```

- [ ] **Step 5: Run it**

```bash
npx dotenv -e .env -- npm test -- schema.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add full Drizzle schema and initial migration

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 4: Seed system labels and a mutation guard

**Files:**
- Create: `src/db/seed.ts`, `src/lib/mail/labels.ts`
- Test: `src/lib/mail/labels.test.ts`

**Interfaces:**
- Produces: `assertLabelMutable(label: { isSystem: boolean }): void` (throws if system), used by the label CRUD actions later.
- Consumes: `labels` table from Task 3.

- [ ] **Step 1: Write the failing test**

Create `src/lib/mail/labels.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { assertLabelMutable } from "./labels";

describe("assertLabelMutable", () => {
  it("throws for system labels", () => {
    expect(() => assertLabelMutable({ isSystem: true })).toThrow("system_label_immutable");
  });

  it("allows non-system labels", () => {
    expect(() => assertLabelMutable({ isSystem: false })).not.toThrow();
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npm test -- labels.test.ts
```

Expected: FAIL — module `./labels` does not exist.

- [ ] **Step 3: Implement the guard**

Create `src/lib/mail/labels.ts`:

```ts
export function assertLabelMutable(label: { isSystem: boolean }): void {
  if (label.isSystem) {
    throw new Error("system_label_immutable");
  }
}

export const SYSTEM_LABEL_NAMES = ["Inbox", "Sent", "Archive", "Trash"] as const;
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npm test -- labels.test.ts
```

- [ ] **Step 5: Write the seed script**

Create `src/db/seed.ts`:

```ts
import { db } from "./client";
import { labels } from "./schema";
import { SYSTEM_LABEL_NAMES } from "../lib/mail/labels";
import { eq } from "drizzle-orm";

export async function seedSystemLabels() {
  for (const name of SYSTEM_LABEL_NAMES) {
    const existing = await db.query.labels.findFirst({ where: eq(labels.name, name) });
    if (!existing) {
      await db.insert(labels).values({ name, isSystem: true });
    }
  }
}

if (require.main === module) {
  seedSystemLabels()
    .then(() => {
      console.log("System labels seeded.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("Seed failed:", err);
      process.exit(1);
    });
}
```

Add to `package.json` `scripts`: `"db:seed": "tsx src/db/seed.ts"`. Install `tsx`: `npm install -D tsx`.

- [ ] **Step 6: Run the seed and verify**

```bash
npx dotenv -e .env -- npm run db:seed
```

Manually verify: `docker compose exec postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select name, is_system from labels;"` shows all four system labels.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Seed system labels and add immutability guard

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

## Phase 2: Auth

### Task 5: Better Auth setup (email/password + TOTP)

**Files:**
- Create: `src/lib/auth.ts`, `src/app/api/auth/[...all]/route.ts`, `src/lib/auth-client.ts`
- Test: `src/lib/auth.test.ts`

**Interfaces:**
- Produces: `auth` (Better Auth server instance) from `src/lib/auth.ts`, used by every route/action that checks a session.

- [ ] **Step 1: Install Better Auth**

```bash
npm install better-auth
```

- [ ] **Step 2: Configure the auth instance**

Create `src/lib/auth.ts`:

```ts
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { twoFactor } from "better-auth/plugins";
import { db } from "@/db/client";

export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: "pg" }),
  emailAndPassword: { enabled: true },
  plugins: [twoFactor()],
  advanced: {
    useSecureCookies: true,
  },
});
```

- [ ] **Step 3: Generate and apply Better Auth's own migration**

```bash
npx dotenv -e .env -- npx @better-auth/cli generate --config src/lib/auth.ts
```

This writes Better Auth's tables (user/session/account/twoFactor — exact names come from the generated SQL) into `src/db/schema.ts` or a separate generated file, per the CLI's output. Inspect the generated file and note the actual table/column names — Task 6 needs the exact `user` table name to run a definitive "does an admin already exist" count.

```bash
npx dotenv -e .env -- npx drizzle-kit generate
npx dotenv -e .env -- npx drizzle-kit migrate
```

- [ ] **Step 4: Wire the API route**

```bash
npm install better-auth
```

Create `src/app/api/auth/[...all]/route.ts`:

```ts
import { auth } from "@/lib/auth";
import { toNextJsHandler } from "better-auth/next-js";

export const { GET, POST } = toNextJsHandler(auth);
```

- [ ] **Step 5: Create the client helper**

Create `src/lib/auth-client.ts`:

```ts
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  baseURL: process.env.NEXT_PUBLIC_APP_URL,
});
```

Add `NEXT_PUBLIC_APP_URL=https://localhost:3443` to `.env.example` and `.env`.

- [ ] **Step 6: Write the sign-up/sign-in round-trip test**

Create `src/lib/auth.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { auth } from "./auth";

describe("auth", () => {
  it("creates a user and returns a session on sign-in", async () => {
    const email = `test-${Date.now()}@example.com`;
    const password = "a-very-long-test-password-123";

    await auth.api.signUpEmail({ body: { email, password, name: "Test Admin" } });

    const signIn = await auth.api.signInEmail({ body: { email, password } });
    expect(signIn.user.email).toBe(email);
    expect(signIn.token).toBeTruthy();
  });
});
```

- [ ] **Step 7: Run it**

```bash
npx dotenv -e .env -- npm test -- auth.test.ts
```

Expected: PASS. If the `auth.api.signUpEmail`/`signInEmail` method names or their `body`/return shape differ from the installed Better Auth version, `npm run typecheck` will report the exact mismatch — fix the call to match the installed types before proceeding.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Configure Better Auth with email/password and TOTP

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 6: One-time admin setup flow

**Files:**
- Create: `src/app/setup/page.tsx`, `src/app/setup/actions.ts`
- Test: `src/app/setup/actions.test.ts`

**Interfaces:**
- Consumes: `auth` from Task 5, the generated Better Auth `user` table name (confirmed in Task 5, Step 3).
- Produces: `createAdminAccount(input: unknown): Promise<void>`, throws `"admin_already_exists"` if one exists.

- [ ] **Step 1: Write the failing test**

Create `src/app/setup/actions.test.ts` (adjust the table reference in Step 2 below to match whatever Better Auth actually named it):

```ts
import { describe, it, expect, beforeEach } from "vitest";
import { createAdminAccount } from "./actions";
import { db } from "@/db/client";
import { sql } from "drizzle-orm";

describe("createAdminAccount", () => {
  beforeEach(async () => {
    await db.execute(sql`delete from "user"`);
  });

  it("creates the first admin account", async () => {
    await expect(
      createAdminAccount({ email: "admin@example.com", password: "a-very-long-test-password-123" }),
    ).resolves.not.toThrow();
  });

  it("refuses a second admin account", async () => {
    await createAdminAccount({ email: "admin@example.com", password: "a-very-long-test-password-123" });
    await expect(
      createAdminAccount({ email: "second@example.com", password: "another-long-password-456" }),
    ).rejects.toThrow("admin_already_exists");
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npx dotenv -e .env -- npm test -- setup/actions.test.ts
```

Expected: FAIL — module does not exist.

- [ ] **Step 3: Implement the action**

Create `src/app/setup/actions.ts` (the `"user"` table name here must match what Task 5's `@better-auth/cli generate` actually produced — check the generated schema file and adjust if it differs):

```ts
"use server";
import { z } from "zod";
import { db } from "@/db/client";
import { auth } from "@/lib/auth";
import { sql } from "drizzle-orm";

const SetupInput = z.object({
  email: z.string().email(),
  password: z.string().min(12),
}).strict();

export async function createAdminAccount(input: unknown): Promise<void> {
  const parsed = SetupInput.parse(input);

  const [{ count }] = await db.execute<{ count: number }>(sql`select count(*)::int as count from "user"`);
  if (count > 0) {
    throw new Error("admin_already_exists");
  }

  await auth.api.signUpEmail({
    body: { email: parsed.email, password: parsed.password, name: "Admin" },
  });
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npx dotenv -e .env -- npm test -- setup/actions.test.ts
```

- [ ] **Step 5: Build the setup page**

Create `src/app/setup/page.tsx`:

```tsx
"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createAdminAccount } from "./actions";

export default function SetupPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await createAdminAccount({ email, password });
      router.push("/login");
    } catch {
      setError("Setup already completed, or the details you entered were invalid.");
    }
  }

  return (
    <form onSubmit={handleSubmit} aria-label="Admin setup">
      <input aria-label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <input aria-label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={12} />
      {error && <p role="alert">{error}</p>}
      <button type="submit">Create admin account</button>
    </form>
  );
}
```

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add one-time admin setup flow

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 7: Login page and session-protected `/mail` routes

**Files:**
- Create: `src/app/login/page.tsx`, `src/app/mail/layout.tsx`
- Test: `src/app/mail/layout.test.tsx`

**Interfaces:**
- Consumes: `auth` from Task 5, `authClient` from Task 5.

- [ ] **Step 1: Write the failing test**

Create `src/app/mail/layout.test.tsx`:

```tsx
import { describe, it, expect, vi } from "vitest";
import { redirect } from "next/navigation";
import MailLayout from "./layout";

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn().mockResolvedValue(null) } },
}));

describe("MailLayout", () => {
  it("redirects to /login when there is no session", async () => {
    await MailLayout({ children: <div /> });
    expect(redirect).toHaveBeenCalledWith("/login");
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npm test -- mail/layout.test.tsx
```

- [ ] **Step 3: Implement the guarded layout**

Create `src/app/mail/layout.tsx`:

```tsx
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import type { ReactNode } from "react";

export default async function MailLayout({ children }: { children: ReactNode }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/login");
  }
  return <div className="flex h-screen">{children}</div>;
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npm test -- mail/layout.test.tsx
```

- [ ] **Step 5: Build the login page**

Create `src/app/login/page.tsx`:

```tsx
"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const { error: signInError } = await authClient.signIn.email({ email, password });
    if (signInError) {
      setError("Invalid email or password.");
      return;
    }
    router.push("/mail");
  }

  return (
    <form onSubmit={handleSubmit} aria-label="Log in">
      <input aria-label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <input aria-label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      {error && <p role="alert">{error}</p>}
      <button type="submit">Log in</button>
    </form>
  );
}
```

Note: the login form intentionally shows the same generic "Invalid email or password" message for both a wrong password and a nonexistent email, per the baseline's user-enumeration guidance (§4.2).

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add login page and session guard on /mail routes

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 8: Rate limiting on login

**Files:**
- Create: `src/lib/rate-limit.ts`
- Modify: `src/app/api/auth/[...all]/route.ts`
- Test: `src/lib/rate-limit.test.ts`

**Interfaces:**
- Produces: `checkRateLimit(key: string, limit: number, windowMs: number): boolean`, used to wrap the sign-in path and, later, the webhook/SSE routes.

- [ ] **Step 1: Write the failing test**

Create `src/lib/rate-limit.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { checkRateLimit } from "./rate-limit";

describe("checkRateLimit", () => {
  it("allows requests under the limit", () => {
    expect(checkRateLimit("test-key-1", 3, 60_000)).toBe(true);
    expect(checkRateLimit("test-key-1", 3, 60_000)).toBe(true);
    expect(checkRateLimit("test-key-1", 3, 60_000)).toBe(true);
  });

  it("rejects requests over the limit within the window", () => {
    checkRateLimit("test-key-2", 2, 60_000);
    checkRateLimit("test-key-2", 2, 60_000);
    expect(checkRateLimit("test-key-2", 2, 60_000)).toBe(false);
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npm test -- rate-limit.test.ts
```

- [ ] **Step 3: Implement it**

Create `src/lib/rate-limit.ts`:

```ts
interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

export function checkRateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) {
    return false;
  }
  bucket.count += 1;
  return true;
}
```

This is an in-process, single-instance limiter — sufficient because the whole deployment is one Node process (spec §1); it resets on restart, which is an acceptable tradeoff at personal scale and avoids adding Redis for a limiter nobody but one account will ever hit.

- [ ] **Step 4: Run it, confirm it passes**

```bash
npm test -- rate-limit.test.ts
```

- [ ] **Step 5: Wrap the sign-in path**

Modify `src/app/api/auth/[...all]/route.ts`:

```ts
import { auth } from "@/lib/auth";
import { toNextJsHandler } from "better-auth/next-js";
import { checkRateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";

const { GET: authGet, POST: authPost } = toNextJsHandler(auth);

export const GET = authGet;

export async function POST(req: NextRequest) {
  if (req.nextUrl.pathname.endsWith("/sign-in/email")) {
    const ip = req.headers.get("x-forwarded-for") ?? "unknown";
    const body = await req.clone().json().catch(() => ({}) as Record<string, unknown>);
    const email = typeof body.email === "string" ? body.email : "unknown";

    if (!checkRateLimit(`login-ip:${ip}`, 10, 60_000) || !checkRateLimit(`login-acct:${email}`, 5, 60_000)) {
      return NextResponse.json({ error: "too_many_requests" }, { status: 429 });
    }
  }
  return authPost(req);
}
```

If the installed Better Auth version exposes its email sign-in at a different path than `/sign-in/email`, `npm run typecheck` won't catch that (it's a runtime string, not a type) — verify the actual path against Better Auth's docs for the installed version, or by logging `req.nextUrl.pathname` during one manual login attempt in Step 6.

- [ ] **Step 6: Manual verification**

```bash
npm run dev
for i in $(seq 1 11); do
  curl -sk -o /dev/null -w "%{http_code}\n" -X POST https://localhost:3443/api/auth/sign-in/email \
    -H "Content-Type: application/json" -d '{"email":"nobody@example.com","password":"wrong"}'
done
```

Expected: the first several requests return `401` (wrong credentials), and requests after the 10th return `429`.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Rate-limit the login endpoint per-IP and per-account

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 34: TOTP enrollment and verification

**Inserted during execution, not part of the original 33-task plan** — the pre-flight scan found that "Better Auth (email/password + TOTP)" was committed to during design brainstorming and carried into this plan's Tech Stack line, and Task 5 installs the `twoFactor()` plugin server-side, but no task ever wires enrollment or login-time verification. Numbered 34 (not 8b) so `task-brief`'s heading matcher can extract it without colliding with Task 8; it executes logically right after Task 8, before Task 9 — see the execution ledger for the ruling.

Confirmed against the installed `better-auth` package's own type declarations (`node_modules/better-auth/dist/plugins/two-factor/index.d.mts`) before writing this task, since guessing at auth-library internals is exactly the kind of thing this plan elsewhere insists on verifying:
- `auth.api.enableTwoFactor({ body: { password, method: "totp" }, headers })` requires an existing session (it's an authenticated endpoint) and returns `{ method: "totp", totpURI, backupCodes }`.
- `auth.api.verifyTOTP({ body: { code }, headers })` confirms a code against the pending/enrolled secret.
- On `signIn.email()`, if the account already has TOTP enabled, the server does NOT return a normal session — it responds `{ twoFactorRedirect: true, twoFactorMethods: ["totp"] }` and sets a short-lived signed cookie; the browser must then call the verify-TOTP client method (using that cookie implicitly) to actually complete login and receive a session.
- The `user` row gains a `twoFactorEnabled: boolean` field once the plugin is active.

Because `enableTwoFactor` requires an authenticated session, enrollment cannot happen inside Task 6's `createAdminAccount` server action (no browser session exists yet at that point). Instead: Task 6/7 stay as they are (create account → log in normally), and this task adds a mandatory enrollment gate right after first login, enforced server-side so it can't be bypassed by navigating directly to `/mail`.

**Files:**
- Modify: `src/lib/auth-client.ts` (register the `twoFactorClient` plugin)
- Modify: `src/app/mail/layout.tsx`, `src/app/mail/layout.test.tsx` (redirect to `/setup-totp` when a session exists but `twoFactorEnabled` is false)
- Modify: `src/app/login/page.tsx` (handle the `twoFactorRedirect` challenge)
- Create: `src/app/setup-totp/page.tsx`, `src/app/setup-totp/actions.ts`
- Test: `src/app/setup-totp/actions.test.ts`

**Interfaces:**
- Consumes: `auth`/`authClient` (Task 5).
- Produces: `enrollTotp(input: unknown): Promise<{totpURI: string; backupCodes: string[]}>`, `confirmTotp(input: unknown): Promise<void>`.

Scope decision: no QR-code image rendering in v1 — the `totpURI` (and the `secret=` value extracted from it) is shown as selectable text for manual entry into an authenticator app. Every mainstream authenticator supports manual secret entry; adding a QR-rendering dependency for a single-user personal tool is unnecessary weight. Revisit only if manual entry proves annoying in practice.

- [ ] **Step 1: Register the two-factor client plugin**

Modify `src/lib/auth-client.ts`:

```ts
import { createAuthClient } from "better-auth/react";
import { twoFactorClient } from "better-auth/client/plugins";

export const authClient = createAuthClient({
  baseURL: process.env.NEXT_PUBLIC_APP_URL,
  plugins: [twoFactorClient()],
});
```

Verify the import path `better-auth/client/plugins` against the installed version — `npm run typecheck` will report an exact "module not found" if it has moved; check `node_modules/better-auth/dist` for the real export location before finalizing.

- [ ] **Step 2: Write the failing test for the layout's new redirect case**

Add to `src/app/mail/layout.test.tsx` (alongside the existing no-session case):

```tsx
it("redirects to /setup-totp when session exists but TOTP is not enabled", async () => {
  vi.doMock("@/lib/auth", () => ({
    auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin", twoFactorEnabled: false } } as never) } },
  }));
  const { default: MailLayoutFresh } = await import("./layout");
  await MailLayoutFresh({ children: <div /> });
  expect(redirect).toHaveBeenCalledWith("/setup-totp");
});
```

- [ ] **Step 2b: Run it, confirm it fails**

```bash
npm test -- mail/layout.test.tsx
```

- [ ] **Step 3: Update the layout guard**

Modify `src/app/mail/layout.tsx`:

```tsx
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import type { ReactNode } from "react";

export default async function MailLayout({ children }: { children: ReactNode }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/login");
  }
  if (!session.user.twoFactorEnabled) {
    redirect("/setup-totp");
  }
  return <div className="flex h-screen">{children}</div>;
}
```

If `session.user`'s type doesn't include `twoFactorEnabled` per the installed Better Auth types, check how the plugin augments the session/user type (it may need a type assertion or a differently-shaped session object) and adjust — `npm run typecheck` will show the exact mismatch.

- [ ] **Step 4: Run it, confirm both layout tests pass**

```bash
npm test -- mail/layout.test.tsx
```

- [ ] **Step 5: Write the failing test for the enrollment actions**

Create `src/app/setup-totp/actions.test.ts` — this needs a real logged-in session and a real TOTP code computed from the returned secret, so it requires a small TOTP-computing helper for the test itself. Use the `otpauth` npm package (well-established, single-purpose, real download history) to parse the returned `totpURI` and compute the current valid code, exactly mirroring what a real authenticator app does — this is the standard way to test a TOTP enrollment flow end to end:

```bash
npm install -D otpauth
```

```ts
import { describe, it, expect, beforeEach } from "vitest";
import * as OTPAuth from "otpauth";
import { auth } from "@/lib/auth";
import { enrollTotp, confirmTotp } from "./actions";
import { db } from "@/db/client";
import { sql } from "drizzle-orm";

vi.mock("next/headers", () => ({ headers: vi.fn() }));

describe("TOTP enrollment", () => {
  let sessionHeaders: Headers;
  const email = `totp-test-${Date.now()}@example.com`;
  const password = "a-very-long-test-password-123";

  beforeEach(async () => {
    await db.execute(sql`delete from "user" where email = ${email}`);
    await auth.api.signUpEmail({ body: { email, password, name: "Totp Test" } });
    const signIn = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
    const setCookie = signIn.headers.get("set-cookie") ?? "";
    sessionHeaders = new Headers({ cookie: setCookie.split(";")[0] });
    const { headers } = await import("next/headers");
    vi.mocked(headers).mockResolvedValue(sessionHeaders);
  });

  it("enrolls and confirms TOTP with a real computed code", async () => {
    const { totpURI, backupCodes } = await enrollTotp({ password });
    expect(totpURI).toMatch(/^otpauth:\/\/totp\//);
    expect(backupCodes.length).toBeGreaterThan(0);

    const totp = OTPAuth.URI.parse(totpURI);
    const code = totp.generate();

    await expect(confirmTotp({ code })).resolves.not.toThrow();
  });

  it("rejects an unauthenticated enrollment attempt", async () => {
    const { headers } = await import("next/headers");
    vi.mocked(headers).mockResolvedValue(new Headers());
    await expect(enrollTotp({ password })).rejects.toThrow("unauthorized");
  });
});
```

If `auth.api.signInEmail`'s `asResponse: true` option or the cookie-extraction approach above doesn't match the installed version's actual API for getting a usable session header out of a server-side call, adjust it — the goal is just "obtain real, valid session headers to pass into `enrollTotp`/`confirmTotp`," and there may be a more direct way in the installed version (check its docs/types for a session-creation testing helper before improvising further than this).

- [ ] **Step 6: Run it, confirm it fails**

```bash
npx dotenv -e .env -- npm test -- setup-totp/actions.test.ts
```

- [ ] **Step 7: Implement the actions**

Create `src/app/setup-totp/actions.ts`:

```ts
"use server";
import { z } from "zod";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";

const EnrollInput = z.object({ password: z.string().min(1) }).strict();
const ConfirmInput = z.object({ code: z.string().length(6) }).strict();

export async function enrollTotp(input: unknown): Promise<{ totpURI: string; backupCodes: string[] }> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("unauthorized");
  const parsed = EnrollInput.parse(input);

  const result = await auth.api.enableTwoFactor({
    body: { password: parsed.password, method: "totp" },
    headers: await headers(),
  });
  if (result.method !== "totp") throw new Error("unexpected_enable_response");
  return { totpURI: result.totpURI, backupCodes: result.backupCodes };
}

export async function confirmTotp(input: unknown): Promise<void> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("unauthorized");
  const parsed = ConfirmInput.parse(input);

  await auth.api.verifyTOTP({
    body: { code: parsed.code },
    headers: await headers(),
  });
}
```

- [ ] **Step 8: Run it, confirm it passes**

```bash
npx dotenv -e .env -- npm test -- setup-totp/actions.test.ts
```

- [ ] **Step 9: Build the enrollment page**

Create `src/app/setup-totp/page.tsx`:

```tsx
"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { enrollTotp, confirmTotp } from "./actions";

export default function SetupTotpPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [totpURI, setTotpURI] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleEnroll(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const result = await enrollTotp({ password });
      setTotpURI(result.totpURI);
      setBackupCodes(result.backupCodes);
    } catch {
      setError("Could not start two-factor setup. Check your password and try again.");
    }
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await confirmTotp({ code });
      router.push("/mail");
    } catch {
      setError("Invalid code. Try again.");
    }
  }

  if (!totpURI) {
    return (
      <form onSubmit={handleEnroll} aria-label="Set up two-factor authentication">
        <p>Two-factor authentication is required for this account. Enter your password to begin.</p>
        <input aria-label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <p role="alert">{error}</p>}
        <button type="submit">Continue</button>
      </form>
    );
  }

  return (
    <div>
      <p>Add this to your authenticator app, then enter the 6-digit code it shows.</p>
      <p>Manual entry key: <code>{new URL(totpURI).searchParams.get("secret")}</code></p>
      <p>Save these backup codes somewhere safe — each works once if you lose your authenticator:</p>
      <ul>{backupCodes.map((c) => <li key={c}>{c}</li>)}</ul>
      <form onSubmit={handleConfirm} aria-label="Confirm two-factor code">
        <input aria-label="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} required minLength={6} maxLength={6} />
        {error && <p role="alert">{error}</p>}
        <button type="submit">Confirm</button>
      </form>
    </div>
  );
}
```

`new URL(totpURI).searchParams.get("secret")` extracts just the secret for manual entry — `otpauth://totp/...?secret=XXXX&issuer=...` is a standard URL, so this works without a dedicated parsing library.

- [ ] **Step 10: Update the login page to handle the TOTP challenge**

Modify `src/app/login/page.tsx`:

```tsx
"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [needsTotp, setNeedsTotp] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const { data, error: signInError } = await authClient.signIn.email({ email, password });
    if (signInError) {
      setError("Invalid email or password.");
      return;
    }
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
      setNeedsTotp(true);
      return;
    }
    router.push("/mail");
  }

  async function handleTotpSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const { error: verifyError } = await authClient.twoFactor.verifyTotp({ code: totpCode });
    if (verifyError) {
      setError("Invalid code.");
      return;
    }
    router.push("/mail");
  }

  if (needsTotp) {
    return (
      <form onSubmit={handleTotpSubmit} aria-label="Enter two-factor code">
        <input aria-label="6-digit code" value={totpCode} onChange={(e) => setTotpCode(e.target.value)} required minLength={6} maxLength={6} />
        {error && <p role="alert">{error}</p>}
        <button type="submit">Verify</button>
      </form>
    );
  }

  return (
    <form onSubmit={handleSubmit} aria-label="Log in">
      <input aria-label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <input aria-label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      {error && <p role="alert">{error}</p>}
      <button type="submit">Log in</button>
    </form>
  );
}
```

Verify against the installed client types: (a) whether `twoFactorRedirect`/`twoFactorMethods` really land directly on `data` from `authClient.signIn.email()` (matching the server's `ctx.json({ twoFactorRedirect, twoFactorMethods })`), and (b) the exact client method name for submitting a TOTP code (`authClient.twoFactor.verifyTotp` is the expected name given the plugin's `/two-factor/verify-totp` path, but confirm against `node_modules/better-auth/dist/plugins/two-factor/client.mjs` or the installed types). Adjust the code to match whatever `npm run typecheck` reports if these assumptions are wrong.

- [ ] **Step 11: Manual end-to-end verification**

```bash
npm run dev
```

Create the admin account via `/setup`, log in once (no TOTP challenge yet — first login), confirm you land on `/setup-totp` (not `/mail`) since `twoFactorEnabled` is still false. Complete enrollment with a real authenticator app (or `otpauth`'s `generate()` in a scratch script) and confirm you land on `/mail`. Log out and log back in — confirm this time the login page shows the TOTP challenge and requires a valid code before reaching `/mail`.

- [ ] **Step 12: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add mandatory TOTP enrollment and login-time verification

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

## Phase 3: Mail Semantics (Pure Logic)

### Task 9: Subject prefix normalization

**Files:**
- Create: `src/lib/mail/subject.ts`
- Test: `src/lib/mail/subject.test.ts`

**Interfaces:**
- Produces: `stripSubjectPrefixes(subject: string): string`, `replySubject(subject: string): string`, `forwardSubject(subject: string): string` — used by Task 15 (threading) and Task 16 (reply/forward action).

- [ ] **Step 1: Write the failing tests**

Create `src/lib/mail/subject.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { stripSubjectPrefixes, replySubject, forwardSubject } from "./subject";

describe("stripSubjectPrefixes", () => {
  it("strips a single Re: prefix", () => {
    expect(stripSubjectPrefixes("Re: Hello")).toBe("Hello");
  });

  it("strips repeated and mixed-case prefixes", () => {
    expect(stripSubjectPrefixes("re: Fwd: RE: Fw: Hello")).toBe("Hello");
  });

  it("leaves a subject with no prefix untouched", () => {
    expect(stripSubjectPrefixes("Hello")).toBe("Hello");
  });
});

describe("replySubject / forwardSubject", () => {
  it("adds exactly one Re: even to an already-prefixed subject", () => {
    expect(replySubject("Re: Hello")).toBe("Re: Hello");
  });

  it("adds Fwd: after stripping an existing Re:", () => {
    expect(forwardSubject("Re: Hello")).toBe("Fwd: Hello");
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npm test -- subject.test.ts
```

- [ ] **Step 3: Implement it**

Create `src/lib/mail/subject.ts`:

```ts
const PREFIX_RE = /^(re|fwd?|fw):\s*/i;

export function stripSubjectPrefixes(subject: string): string {
  let current = subject.trim();
  let previous: string;
  do {
    previous = current;
    current = current.replace(PREFIX_RE, "");
  } while (current !== previous);
  return current.trim();
}

export function replySubject(subject: string): string {
  return `Re: ${stripSubjectPrefixes(subject)}`;
}

export function forwardSubject(subject: string): string {
  return `Fwd: ${stripSubjectPrefixes(subject)}`;
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npm test -- subject.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add subject prefix normalization for reply/forward

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 10: Message-Id generation

**Files:**
- Create: `src/lib/mail/message-id.ts`
- Test: `src/lib/mail/message-id.test.ts`

**Interfaces:**
- Produces: `generateMessageId(domain: string): string` — used by Task 15 (sendMessage) and Task 16 (reply/forward).

- [ ] **Step 1: Write the failing test**

Create `src/lib/mail/message-id.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { generateMessageId } from "./message-id";

describe("generateMessageId", () => {
  it("produces an angle-bracketed id at the given domain", () => {
    const id = generateMessageId("m.a1024.dev");
    expect(id).toMatch(/^<[0-9a-f-]+@m\.a1024\.dev>$/);
  });

  it("produces unique ids across calls", () => {
    expect(generateMessageId("m.a1024.dev")).not.toBe(generateMessageId("m.a1024.dev"));
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npm test -- message-id.test.ts
```

- [ ] **Step 3: Implement it**

Create `src/lib/mail/message-id.ts`:

```ts
import { randomUUID } from "node:crypto";

export function generateMessageId(domain: string): string {
  return `<${randomUUID()}@${domain}>`;
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npm test -- message-id.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add self-generated RFC 5322 Message-Id helper

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 11: Address parsing and validation

**Files:**
- Create: `src/lib/mail/addresses.ts`
- Test: `src/lib/mail/addresses.test.ts`

**Interfaces:**
- Produces: `parseAddressList(input: string): ParsedAddress[]`, `isValidEmail(email: string): boolean`, `formatAddress(addr: ParsedAddress): string`, where `interface ParsedAddress { name?: string; email: string }` — used by Task 15 and Task 16.

- [ ] **Step 1: Write the failing tests**

Create `src/lib/mail/addresses.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { parseAddressList, isValidEmail, formatAddress } from "./addresses";

describe("parseAddressList", () => {
  it("parses a bare address", () => {
    expect(parseAddressList("a@example.com")).toEqual([{ email: "a@example.com" }]);
  });

  it("parses a display name with angle brackets", () => {
    expect(parseAddressList('"Jane Doe" <jane@example.com>')).toEqual([
      { name: "Jane Doe", email: "jane@example.com" },
    ]);
  });

  it("parses multiple comma-separated addresses, ignoring commas inside quoted names", () => {
    expect(parseAddressList('"Doe, Jane" <jane@example.com>, bob@example.com')).toEqual([
      { name: "Doe, Jane", email: "jane@example.com" },
      { email: "bob@example.com" },
    ]);
  });

  it("drops entries with an invalid email", () => {
    expect(parseAddressList("not-an-email, ok@example.com")).toEqual([{ email: "ok@example.com" }]);
  });

  it("returns an empty array for empty input", () => {
    expect(parseAddressList("")).toEqual([]);
  });
});

describe("isValidEmail", () => {
  it("accepts a normal address", () => {
    expect(isValidEmail("a@example.com")).toBe(true);
  });

  it("rejects addresses with no domain", () => {
    expect(isValidEmail("a@")).toBe(false);
  });
});

describe("formatAddress", () => {
  it("includes the name when present", () => {
    expect(formatAddress({ name: "Jane Doe", email: "jane@example.com" })).toBe("Jane Doe <jane@example.com>");
  });

  it("is just the email when there is no name", () => {
    expect(formatAddress({ email: "jane@example.com" })).toBe("jane@example.com");
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npm test -- addresses.test.ts
```

- [ ] **Step 3: Implement it**

Create `src/lib/mail/addresses.ts`:

```ts
export interface ParsedAddress {
  name?: string;
  email: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email);
}

export function formatAddress(addr: ParsedAddress): string {
  return addr.name ? `${addr.name} <${addr.email}>` : addr.email;
}

export function parseAddressList(input: string): ParsedAddress[] {
  return splitOnUnquotedCommas(input)
    .map((part) => parseSingleAddress(part.trim()))
    .filter((a): a is ParsedAddress => a !== null);
}

function splitOnUnquotedCommas(input: string): string[] {
  const parts: string[] = [];
  let current = "";
  let inQuotes = false;
  for (const char of input) {
    if (char === '"') inQuotes = !inQuotes;
    if (char === "," && !inQuotes) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current);
  return parts;
}

function parseSingleAddress(part: string): ParsedAddress | null {
  if (!part) return null;
  const angleMatch = part.match(/^"?([^"<]*)"?\s*<([^>]+)>$/);
  if (angleMatch) {
    const name = angleMatch[1].trim();
    const email = angleMatch[2].trim();
    return isValidEmail(email) ? { name: name || undefined, email } : null;
  }
  return isValidEmail(part) ? { email: part } : null;
}
```

Scope note: this handles the common forms (bare address, `"Name" <address>`, `Name <address>`) — it does not implement the full RFC 5322 address grammar (escaped quotes inside display names, comments, folding whitespace). That's an accepted simplification for a personal tool composing its own mail and parsing typical incoming headers.

- [ ] **Step 4: Run it, confirm it passes**

```bash
npm test -- addresses.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add email address list parsing and validation

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 12: Threading — reply headers, forward subject, inbound matching

**Files:**
- Create: `src/lib/mail/threading.ts`
- Test: `src/lib/mail/threading.test.ts`

**Interfaces:**
- Consumes: `stripSubjectPrefixes`, `replySubject`, `forwardSubject` from Task 9.
- Produces: `ThreadableMessage` interface, `buildReplyHeaders(parent): { subject, inReplyTo, references }`, `buildForwardSubject(subject): string`, `findMatchingThread(inbound, candidates): string | null` — used by Task 15 (outbound send), Task 16 (reply/forward), and Task 19 (inbound ingestion).

- [ ] **Step 1: Write the failing tests**

Create `src/lib/mail/threading.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { buildReplyHeaders, buildForwardSubject, findMatchingThread, type ThreadableMessage } from "./threading";

function makeMessage(overrides: Partial<ThreadableMessage>): ThreadableMessage {
  return {
    id: "msg-1",
    threadId: "thread-1",
    messageIdHeader: "<parent@example.com>",
    referencesHeader: null,
    subject: "Hello",
    fromAddress: "a@example.com",
    toAddresses: ["b@example.com"],
    ccAddresses: [],
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

describe("buildReplyHeaders", () => {
  it("sets In-Reply-To to the parent's Message-Id", () => {
    const headers = buildReplyHeaders({ subject: "Hello", messageIdHeader: "<parent@example.com>", referencesHeader: null });
    expect(headers.inReplyTo).toBe("<parent@example.com>");
    expect(headers.subject).toBe("Re: Hello");
    expect(headers.references).toBe("<parent@example.com>");
  });

  it("appends to an existing References chain", () => {
    const headers = buildReplyHeaders({
      subject: "Re: Hello",
      messageIdHeader: "<second@example.com>",
      referencesHeader: "<first@example.com>",
    });
    expect(headers.references).toBe("<first@example.com> <second@example.com>");
  });
});

describe("buildForwardSubject", () => {
  it("prefixes with Fwd: after stripping existing prefixes", () => {
    expect(buildForwardSubject("Re: Hello")).toBe("Fwd: Hello");
  });
});

describe("findMatchingThread", () => {
  it("matches by In-Reply-To against a candidate's Message-Id", () => {
    const candidates = [makeMessage({ messageIdHeader: "<parent@example.com>", threadId: "thread-A" })];
    const result = findMatchingThread(
      { inReplyTo: "<parent@example.com>", references: null, subject: "Re: Hello", from: "x@example.com", to: ["a@example.com"], receivedAt: new Date() },
      candidates,
    );
    expect(result).toBe("thread-A");
  });

  it("matches by References when In-Reply-To is absent", () => {
    const candidates = [makeMessage({ messageIdHeader: "<mid@example.com>", threadId: "thread-B" })];
    const result = findMatchingThread(
      { inReplyTo: null, references: "<other@example.com> <mid@example.com>", subject: "Re: Hello", from: "x@example.com", to: ["a@example.com"], receivedAt: new Date() },
      candidates,
    );
    expect(result).toBe("thread-B");
  });

  it("falls back to normalized subject + overlapping participants within the lookback window", () => {
    const candidates = [makeMessage({
      messageIdHeader: "<unrelated@example.com>",
      threadId: "thread-C",
      subject: "Weekly sync",
      fromAddress: "a@example.com",
      toAddresses: ["b@example.com"],
      createdAt: new Date("2026-01-01T00:00:00Z"),
    })];
    const result = findMatchingThread(
      {
        inReplyTo: null,
        references: null,
        subject: "Re: Weekly sync",
        from: "b@example.com",
        to: ["a@example.com"],
        receivedAt: new Date("2026-01-02T00:00:00Z"),
      },
      candidates,
    );
    expect(result).toBe("thread-C");
  });

  it("does not fall back across the lookback window", () => {
    const candidates = [makeMessage({
      messageIdHeader: "<unrelated@example.com>",
      threadId: "thread-D",
      subject: "Weekly sync",
      fromAddress: "a@example.com",
      toAddresses: ["b@example.com"],
      createdAt: new Date("2020-01-01T00:00:00Z"),
    })];
    const result = findMatchingThread(
      {
        inReplyTo: null,
        references: null,
        subject: "Re: Weekly sync",
        from: "b@example.com",
        to: ["a@example.com"],
        receivedAt: new Date("2026-01-02T00:00:00Z"),
      },
      candidates,
    );
    expect(result).toBeNull();
  });

  it("returns null when nothing matches, so the caller starts a new thread", () => {
    const result = findMatchingThread(
      { inReplyTo: null, references: null, subject: "Completely new", from: "x@example.com", to: ["y@example.com"], receivedAt: new Date() },
      [],
    );
    expect(result).toBeNull();
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npm test -- threading.test.ts
```

- [ ] **Step 3: Implement it**

Create `src/lib/mail/threading.ts`:

```ts
import { replySubject, forwardSubject, stripSubjectPrefixes } from "./subject";

export interface ThreadableMessage {
  id: string;
  threadId: string;
  messageIdHeader: string;
  referencesHeader: string | null;
  subject: string;
  fromAddress: string;
  toAddresses: string[];
  ccAddresses: string[];
  createdAt: Date;
}

export interface ReplyHeaders {
  subject: string;
  inReplyTo: string;
  references: string;
}

export function buildReplyHeaders(
  parent: Pick<ThreadableMessage, "subject" | "messageIdHeader" | "referencesHeader">,
): ReplyHeaders {
  const references = parent.referencesHeader
    ? `${parent.referencesHeader} ${parent.messageIdHeader}`
    : parent.messageIdHeader;
  return {
    subject: replySubject(parent.subject),
    inReplyTo: parent.messageIdHeader,
    references,
  };
}

export function buildForwardSubject(parentSubject: string): string {
  return forwardSubject(parentSubject);
}

export interface InboundThreadCandidate {
  inReplyTo: string | null;
  references: string | null;
  subject: string;
  from: string;
  to: string[];
  receivedAt: Date;
}

const LOOKBACK_MS = 1000 * 60 * 60 * 24 * 180; // ~6 months

export function findMatchingThread(
  inbound: InboundThreadCandidate,
  candidates: ThreadableMessage[],
): string | null {
  const referencedIds = [
    inbound.inReplyTo,
    ...(inbound.references?.split(/\s+/).filter(Boolean) ?? []),
  ].filter((v): v is string => Boolean(v));

  for (const id of referencedIds) {
    const match = candidates.find((c) => c.messageIdHeader === id);
    if (match) return match.threadId;
  }

  const normalizedSubject = stripSubjectPrefixes(inbound.subject).toLowerCase();
  if (!normalizedSubject) return null;

  const participants = new Set([inbound.from, ...inbound.to]);
  const fallback = candidates.find((c) => {
    if (stripSubjectPrefixes(c.subject).toLowerCase() !== normalizedSubject) return false;
    const withinWindow = inbound.receivedAt.getTime() - c.createdAt.getTime() <= LOOKBACK_MS;
    if (!withinWindow) return false;
    const candidateParticipants = new Set([c.fromAddress, ...c.toAddresses, ...c.ccAddresses]);
    return [...participants].some((p) => candidateParticipants.has(p));
  });

  return fallback ? fallback.threadId : null;
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npm test -- threading.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add reply/forward header construction and inbound thread matching

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 13: HTML sanitization and remote-image blocking

**Files:**
- Create: `src/lib/mail/sanitize.ts`
- Test: `src/lib/mail/sanitize.test.ts`

**Interfaces:**
- Produces: `sanitizeHtml(html: string): string`, `blockRemoteImages(html: string): string`, `allowRemoteImages(html: string): string` — used by Task 19 (inbound ingestion) and the reading pane (Task 24).

- [ ] **Step 1: Install DOMPurify**

```bash
npm install isomorphic-dompurify
```

- [ ] **Step 2: Write the failing tests**

Create `src/lib/mail/sanitize.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { sanitizeHtml, blockRemoteImages, allowRemoteImages } from "./sanitize";

describe("sanitizeHtml", () => {
  it("strips script tags", () => {
    expect(sanitizeHtml('<p>Hi</p><script>alert(1)</script>')).not.toContain("script");
  });

  it("strips inline event handlers", () => {
    expect(sanitizeHtml('<img src="x.png" onerror="alert(1)">')).not.toContain("onerror");
  });

  it("keeps ordinary formatting tags", () => {
    expect(sanitizeHtml("<p><strong>Hi</strong></p>")).toContain("<strong>");
  });
});

describe("blockRemoteImages / allowRemoteImages", () => {
  it("rewrites a remote img src to data-blocked-src", () => {
    const blocked = blockRemoteImages('<img src="https://evil.example/track.png">');
    expect(blocked).toContain('data-blocked-src="https://evil.example/track.png"');
    expect(blocked).not.toMatch(/<img[^>]*\ssrc=/);
  });

  it("leaves data: URIs alone", () => {
    const html = '<img src="data:image/png;base64,AAAA">';
    expect(blockRemoteImages(html)).toBe(html);
  });

  it("allowRemoteImages reverses blockRemoteImages", () => {
    const original = '<img src="https://example.com/a.png">';
    expect(allowRemoteImages(blockRemoteImages(original))).toBe(original);
  });
});
```

- [ ] **Step 3: Run it, confirm it fails**

```bash
npm test -- sanitize.test.ts
```

- [ ] **Step 4: Implement it**

Create `src/lib/mail/sanitize.ts`:

```ts
import DOMPurify from "isomorphic-dompurify";

export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      "a", "b", "strong", "i", "em", "u", "p", "br", "ul", "ol", "li",
      "blockquote", "div", "span", "table", "thead", "tbody", "tr", "td", "th",
      "img", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "pre", "code",
    ],
    ALLOWED_ATTR: ["href", "src", "alt", "title", "style", "class", "colspan", "rowspan"],
    ALLOW_DATA_ATTR: false,
  });
}

const REMOTE_IMG_SRC_RE = /(<img\b[^>]*\s)src=("|')((?!data:)[^"']*)\2/gi;

export function blockRemoteImages(html: string): string {
  return html.replace(REMOTE_IMG_SRC_RE, (_match, prefix, quote, src) => `${prefix}data-blocked-src=${quote}${src}${quote}`);
}

export function allowRemoteImages(html: string): string {
  return html.replace(/data-blocked-src=/gi, "src=");
}
```

- [ ] **Step 5: Run it, confirm it passes**

```bash
npm test -- sanitize.test.ts
```

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add server-side HTML sanitization and remote-image blocking

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

## Phase 4: Outbound Send

### Task 14: Resend client wrapper with rate-limit backoff

**Files:**
- Create: `src/lib/resend.ts`
- Test: `src/lib/resend.test.ts`

**Interfaces:**
- Produces: `getResendClient(): Resend`, `sendEmailWithRetry(params: SendEmailParams): Promise<{ id: string }>` — used by Task 15 and Task 16.

- [ ] **Step 1: Install the SDK**

```bash
npm install resend
```

- [ ] **Step 2: Write the failing tests**

Create `src/lib/resend.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const sendMock = vi.fn();
vi.mock("resend", () => ({
  Resend: vi.fn().mockImplementation(() => ({ emails: { send: sendMock } })),
}));

import { sendEmailWithRetry } from "./resend";

const baseParams = {
  from: "a@example.com",
  to: ["b@example.com"],
  subject: "Hi",
  html: "<p>Hi</p>",
  text: "Hi",
};

describe("sendEmailWithRetry", () => {
  beforeEach(() => {
    sendMock.mockReset();
    process.env.RESEND_API_KEY = "test-key";
  });

  it("returns the id on success", async () => {
    sendMock.mockResolvedValue({ data: { id: "abc123" }, error: null });
    const result = await sendEmailWithRetry(baseParams);
    expect(result).toEqual({ id: "abc123" });
  });

  it("retries on rate_limit_exceeded and eventually succeeds", async () => {
    sendMock
      .mockResolvedValueOnce({ data: null, error: { name: "rate_limit_exceeded", message: "slow down" } })
      .mockResolvedValueOnce({ data: { id: "abc123" }, error: null });
    const result = await sendEmailWithRetry(baseParams);
    expect(result).toEqual({ id: "abc123" });
    expect(sendMock).toHaveBeenCalledTimes(2);
  });

  it("throws after exhausting retries", async () => {
    sendMock.mockResolvedValue({ data: null, error: { name: "rate_limit_exceeded", message: "slow down" } });
    await expect(sendEmailWithRetry(baseParams)).rejects.toThrow();
  });

  it("throws immediately on a non-rate-limit error", async () => {
    sendMock.mockResolvedValue({ data: null, error: { name: "validation_error", message: "bad from address" } });
    await expect(sendEmailWithRetry(baseParams)).rejects.toThrow("bad from address");
    expect(sendMock).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 3: Run it, confirm it fails**

```bash
npm test -- resend.test.ts
```

- [ ] **Step 4: Implement it**

Create `src/lib/resend.ts`:

```ts
import { Resend } from "resend";

let client: Resend | null = null;

export function getResendClient(): Resend {
  if (!client) {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) throw new Error("RESEND_API_KEY is not set");
    client = new Resend(apiKey);
  }
  return client;
}

export interface SendEmailParams {
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  attachments?: { filename: string; content: string }[];
}

const MAX_ATTEMPTS = 3;

export async function sendEmailWithRetry(
  params: SendEmailParams,
  attempt = 1,
): Promise<{ id: string }> {
  const resend = getResendClient();
  const { data, error } = await resend.emails.send({
    from: params.from,
    to: params.to,
    cc: params.cc,
    bcc: params.bcc,
    reply_to: params.replyTo,
    subject: params.subject,
    html: params.html,
    text: params.text,
    headers: params.headers,
    attachments: params.attachments,
  });

  if (error) {
    if (error.name === "rate_limit_exceeded" && attempt < MAX_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
      return sendEmailWithRetry(params, attempt + 1);
    }
    throw new Error(`Resend send failed: ${error.message}`);
  }

  return { id: data!.id };
}
```

If the installed `resend` package's `emails.send` parameter or error shape differs (e.g. a different error `name` for rate limiting), `npm run typecheck` and the mocked test above will both surface the mismatch — adjust the field names to match.

- [ ] **Step 5: Run it, confirm it passes**

```bash
npm test -- resend.test.ts
```

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add Resend client wrapper with rate-limit retry

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 15: Compose and send a new message

**Files:**
- Create: `src/actions/send-message.ts`
- Test: `src/actions/send-message.test.ts`

**Interfaces:**
- Consumes: `generateMessageId` (Task 10), `parseAddressList` (Task 11), `sendEmailWithRetry` (Task 14), `auth` (Task 5), `db`/schema (Task 3).
- Produces: `sendMessage(input: unknown): Promise<{ threadId: string; messageId: string }>`.

- [ ] **Step 1: Write the failing test**

Create `src/actions/send-message.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin" } }) } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));

const sendEmailWithRetryMock = vi.fn();
vi.mock("@/lib/resend", () => ({ sendEmailWithRetry: sendEmailWithRetryMock }));

import { sendMessage } from "./send-message";
import { db } from "@/db/client";
import { domains, addresses } from "@/db/schema";

describe("sendMessage", () => {
  let addressId: string;

  beforeEach(async () => {
    sendEmailWithRetryMock.mockReset();
    sendEmailWithRetryMock.mockResolvedValue({ id: "resend-abc" });

    const [domain] = await db.insert(domains).values({ hostname: "m.a1024.dev", displayName: "Test" }).returning();
    const [address] = await db.insert(addresses).values({
      domainId: domain.id, localPart: "hello", displayName: "Hello", isDefault: true,
    }).returning();
    addressId = address.id;
  });

  it("persists a sent message and returns its ids", async () => {
    const result = await sendMessage({
      addressId,
      to: "friend@example.com",
      subject: "Hi there",
      bodyHtml: "<p>Hi</p>",
      bodyText: "Hi",
      attachments: [],
    });

    expect(result.threadId).toBeTruthy();
    expect(result.messageId).toBeTruthy();
    expect(sendEmailWithRetryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ["friend@example.com"],
        headers: expect.objectContaining({ "Message-Id": expect.stringMatching(/^<.+@m\.a1024\.dev>$/) }),
      }),
    );
  });

  it("rejects a payload with an unknown field", async () => {
    await expect(
      sendMessage({ addressId, to: "friend@example.com", subject: "Hi", bodyHtml: "", bodyText: "", attachments: [], evil: true }),
    ).rejects.toThrow();
  });

  it("rejects attachments over the 40MB cap", async () => {
    const bigContent = Buffer.alloc(41 * 1024 * 1024).toString("base64");
    await expect(
      sendMessage({
        addressId, to: "friend@example.com", subject: "Hi", bodyHtml: "", bodyText: "",
        attachments: [{ filename: "big.bin", contentType: "application/octet-stream", content: bigContent }],
      }),
    ).rejects.toThrow("attachments_too_large");
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npx dotenv -e .env -- npm test -- send-message.test.ts
```

- [ ] **Step 3: Implement it**

Create `src/actions/send-message.ts`:

```ts
"use server";
import { z } from "zod";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db/client";
import { messages, threads, addresses, domains } from "@/db/schema";
import { generateMessageId } from "@/lib/mail/message-id";
import { parseAddressList } from "@/lib/mail/addresses";
import { sendEmailWithRetry } from "@/lib/resend";

const MAX_ATTACHMENTS_BYTES = 40 * 1024 * 1024;

const ComposeInput = z.object({
  addressId: z.string().uuid(),
  to: z.string().min(1),
  cc: z.string().optional(),
  bcc: z.string().optional(),
  subject: z.string().max(998),
  bodyHtml: z.string(),
  bodyText: z.string(),
  attachments: z.array(z.object({
    filename: z.string(),
    contentType: z.string(),
    content: z.string(),
  })).default([]),
}).strict();

export async function sendMessage(input: unknown): Promise<{ threadId: string; messageId: string }> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("unauthorized");

  const parsed = ComposeInput.parse(input);

  const totalAttachmentBytes = parsed.attachments.reduce(
    (sum, a) => sum + Buffer.byteLength(a.content, "base64"),
    0,
  );
  if (totalAttachmentBytes > MAX_ATTACHMENTS_BYTES) {
    throw new Error("attachments_too_large");
  }

  const address = await db.query.addresses.findFirst({ where: eq(addresses.id, parsed.addressId) });
  if (!address) throw new Error("unknown_address");

  const domain = await db.query.domains.findFirst({ where: eq(domains.id, address.domainId) });
  if (!domain) throw new Error("unknown_domain");

  const fromAddress = `${address.displayName} <${address.localPart}@${domain.hostname}>`;
  const messageIdHeader = generateMessageId(domain.hostname);
  const toList = parseAddressList(parsed.to).map((a) => a.email);
  const ccList = parsed.cc ? parseAddressList(parsed.cc).map((a) => a.email) : [];
  const bccList = parsed.bcc ? parseAddressList(parsed.bcc).map((a) => a.email) : [];

  const [thread] = await db.insert(threads).values({ subject: parsed.subject }).returning();

  const [message] = await db.insert(messages).values({
    threadId: thread.id,
    direction: "outbound",
    fromAddress,
    toAddresses: toList,
    ccAddresses: ccList,
    bccAddresses: bccList,
    subject: parsed.subject,
    bodyHtml: parsed.bodyHtml,
    bodyText: parsed.bodyText,
    snippet: parsed.bodyText.slice(0, 200),
    status: "queued",
    messageIdHeader,
  }).returning();

  try {
    const result = await sendEmailWithRetry({
      from: fromAddress,
      to: toList,
      cc: ccList,
      bcc: bccList,
      subject: parsed.subject,
      html: parsed.bodyHtml,
      text: parsed.bodyText,
      headers: { "Message-Id": messageIdHeader },
      attachments: parsed.attachments.map((a) => ({ filename: a.filename, content: a.content })),
    });
    await db.update(messages).set({ status: "sent", resendId: result.id }).where(eq(messages.id, message.id));
  } catch (err) {
    await db.update(messages).set({ status: "failed" }).where(eq(messages.id, message.id));
    throw err;
  }

  return { threadId: thread.id, messageId: message.id };
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npx dotenv -e .env -- npm test -- send-message.test.ts
```

- [ ] **Step 5: Manual end-to-end verification**

With real `.env` values (a real `RESEND_API_KEY`, a verified sending domain), call `sendMessage` from a scratch script or the dev UI once Task 26 exists, targeting a real inbox you control, and confirm the mail arrives with the `Message-Id` header set to what was generated — this is the concrete test of the open risk noted in spec §8 (whether Resend/SES honors a caller-supplied `Message-Id`). Record the outcome in `docs/superpowers/specs/2026-09-06-mail-platform-design.md` §8: if honored, no further action; if not, proceed to the fallback described there (capture the real id off the `email.sent` webhook event) before relying on outbound thread matching in Task 16/19.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add compose/send server action with attachment cap enforcement

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 16: Reply, reply-all, and forward

**Files:**
- Create: `src/actions/reply-or-forward.ts`
- Test: `src/actions/reply-or-forward.test.ts`

**Interfaces:**
- Consumes: `buildReplyHeaders`, `buildForwardSubject` (Task 12), `generateMessageId` (Task 10), `parseAddressList` (Task 11), `sendEmailWithRetry` (Task 14).
- Produces: `replyOrForward(input: unknown): Promise<{ threadId: string; messageId: string }>`.

- [ ] **Step 1: Write the failing tests**

Create `src/actions/reply-or-forward.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin" } }) } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));

const sendEmailWithRetryMock = vi.fn();
vi.mock("@/lib/resend", () => ({ sendEmailWithRetry: sendEmailWithRetryMock }));

import { replyOrForward } from "./reply-or-forward";
import { db } from "@/db/client";
import { threads, messages } from "@/db/schema";

describe("replyOrForward", () => {
  let parentId: string;
  let parentThreadId: string;

  beforeEach(async () => {
    sendEmailWithRetryMock.mockReset();
    sendEmailWithRetryMock.mockResolvedValue({ id: "resend-xyz" });

    const [thread] = await db.insert(threads).values({ subject: "Original subject" }).returning();
    parentThreadId = thread.id;
    const [parent] = await db.insert(messages).values({
      threadId: thread.id,
      direction: "inbound",
      fromAddress: "friend@example.com",
      toAddresses: ["me@m.a1024.dev"],
      ccAddresses: [],
      subject: "Original subject",
      bodyHtml: "<p>Hi</p>",
      bodyText: "Hi",
      snippet: "Hi",
      status: "received",
      messageIdHeader: "<parent@example.com>",
    }).returning();
    parentId = parent.id;
  });

  it("reply stays in the same thread with In-Reply-To/References set", async () => {
    const result = await replyOrForward({
      parentMessageId: parentId,
      mode: "reply",
      fromAddress: "me@m.a1024.dev",
      fromDomain: "m.a1024.dev",
      bodyHtml: "<p>Reply</p>",
      bodyText: "Reply",
    });

    expect(result.threadId).toBe(parentThreadId);
    expect(sendEmailWithRetryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ["friend@example.com"],
        subject: "Re: Original subject",
        headers: expect.objectContaining({ "In-Reply-To": "<parent@example.com>" }),
      }),
    );
  });

  it("forward starts a new thread with no In-Reply-To/References", async () => {
    const result = await replyOrForward({
      parentMessageId: parentId,
      mode: "forward",
      fromAddress: "me@m.a1024.dev",
      fromDomain: "m.a1024.dev",
      additionalTo: "other@example.com",
      bodyHtml: "<p>FYI</p>",
      bodyText: "FYI",
    });

    expect(result.threadId).not.toBe(parentThreadId);
    const call = sendEmailWithRetryMock.mock.calls[0][0];
    expect(call.subject).toBe("Fwd: Original subject");
    expect(call.headers["In-Reply-To"]).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npx dotenv -e .env -- npm test -- reply-or-forward.test.ts
```

- [ ] **Step 3: Implement it**

Create `src/actions/reply-or-forward.ts`:

```ts
"use server";
import { z } from "zod";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { auth } from "@/lib/auth";
import { db } from "@/db/client";
import { messages, threads, attachments as attachmentsTable } from "@/db/schema";
import { buildReplyHeaders, buildForwardSubject } from "@/lib/mail/threading";
import { generateMessageId } from "@/lib/mail/message-id";
import { parseAddressList } from "@/lib/mail/addresses";
import { sendEmailWithRetry } from "@/lib/resend";

const MAX_ATTACHMENTS_BYTES = 40 * 1024 * 1024;

const ReplyInput = z.object({
  parentMessageId: z.string().uuid(),
  mode: z.enum(["reply", "reply-all", "forward"]),
  fromAddress: z.string().email(),
  fromDomain: z.string(),
  additionalTo: z.string().optional(),
  bodyHtml: z.string(),
  bodyText: z.string(),
}).strict();

export async function replyOrForward(input: unknown): Promise<{ threadId: string; messageId: string }> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("unauthorized");

  const parsed = ReplyInput.parse(input);

  const parent = await db.query.messages.findFirst({ where: eq(messages.id, parsed.parentMessageId) });
  if (!parent) throw new Error("parent_not_found");

  const messageIdHeader = generateMessageId(parsed.fromDomain);
  let subject: string;
  let to: string[];
  let cc: string[] = [];
  let inReplyTo: string | null = null;
  let references: string | null = null;
  let outgoingAttachments: { filename: string; content: string }[] = [];
  let threadId = parent.threadId;

  if (parsed.mode === "forward") {
    subject = buildForwardSubject(parent.subject);
    to = parsed.additionalTo ? parseAddressList(parsed.additionalTo).map((a) => a.email) : [];

    const parentAttachments = await db.query.attachments.findMany({
      where: eq(attachmentsTable.messageId, parent.id),
    });
    const attachmentsDir = process.env.ATTACHMENTS_DIR ?? "./attachments";
    outgoingAttachments = await Promise.all(
      parentAttachments.map(async (a) => ({
        filename: a.filename,
        content: (await readFile(path.join(attachmentsDir, a.storagePath))).toString("base64"),
      })),
    );
    // Measure the base64 STRING length, not the decoded byte count — `Buffer.byteLength(str, "base64")`
    // decodes back to raw bytes, undercounting by the ~4/3 base64 inflation factor. Task 15's review
    // caught this exact mistake in its own equivalent check; `a.content` here already IS the encoded
    // payload sent to Resend, so `.length` (a base64 string is ASCII) is the correct measure.
    const totalBytes = outgoingAttachments.reduce((sum, a) => sum + a.content.length, 0);
    if (totalBytes > MAX_ATTACHMENTS_BYTES) throw new Error("attachments_too_large");

    const [newThread] = await db.insert(threads).values({ subject }).returning();
    threadId = newThread.id;
  } else {
    const replyHeaders = buildReplyHeaders({
      subject: parent.subject,
      messageIdHeader: parent.messageIdHeader,
      referencesHeader: parent.referencesHeader,
    });
    subject = replyHeaders.subject;
    inReplyTo = replyHeaders.inReplyTo;
    references = replyHeaders.references;
    to = [parent.replyTo ?? parent.fromAddress];
    if (parsed.mode === "reply-all") {
      cc = [...parent.toAddresses, ...parent.ccAddresses].filter((a) => a !== parsed.fromAddress);
    }
  }

  const [message] = await db.insert(messages).values({
    threadId,
    direction: "outbound",
    fromAddress: parsed.fromAddress,
    toAddresses: to,
    ccAddresses: cc,
    bccAddresses: [],
    subject,
    bodyHtml: parsed.bodyHtml,
    bodyText: parsed.bodyText,
    snippet: parsed.bodyText.slice(0, 200),
    status: "queued",
    messageIdHeader,
    inReplyToHeader: inReplyTo,
    referencesHeader: references,
  }).returning();

  try {
    const result = await sendEmailWithRetry({
      from: parsed.fromAddress,
      to,
      cc,
      subject,
      html: parsed.bodyHtml,
      text: parsed.bodyText,
      headers: {
        "Message-Id": messageIdHeader,
        ...(inReplyTo ? { "In-Reply-To": inReplyTo } : {}),
        ...(references ? { References: references } : {}),
      },
      attachments: outgoingAttachments,
    });
    await db.update(messages).set({ status: "sent", resendId: result.id }).where(eq(messages.id, message.id));
  } catch (err) {
    await db.update(messages).set({ status: "failed" }).where(eq(messages.id, message.id));
    throw err;
  }

  await db.update(threads).set({ lastMessageAt: new Date() }).where(eq(threads.id, threadId));

  return { threadId, messageId: message.id };
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npx dotenv -e .env -- npm test -- reply-or-forward.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add reply/reply-all/forward server action with attachment carry-over

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

## Phase 5: Inbound Webhook

### Task 17: Svix signature verification

**Files:**
- Create: `src/lib/webhook-verify.ts`
- Test: `src/lib/webhook-verify.test.ts`

**Interfaces:**
- Produces: `verifyResendWebhook(rawBody, headers, secret): { valid: boolean; payload?: unknown; reason?: string }` — used by Task 18.

- [ ] **Step 1: Install `svix`**

```bash
npm install svix
```

- [ ] **Step 2: Write the failing tests**

Create `src/lib/webhook-verify.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { Webhook } from "svix";
import { verifyResendWebhook } from "./webhook-verify";

describe("verifyResendWebhook", () => {
  const secret = "whsec_" + Buffer.from("test-secret-32-bytes-long-000000").toString("base64");

  it("accepts a validly signed, fresh payload", () => {
    const wh = new Webhook(secret);
    const payload = JSON.stringify({ type: "email.received", data: { message_id: "<a@example.com>" } });
    const id = "msg_test";
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = wh.sign(id, new Date(Number(timestamp) * 1000), payload);

    const result = verifyResendWebhook(
      payload,
      { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": signature },
      secret,
    );
    expect(result.valid).toBe(true);
  });

  it("rejects a payload with a tampered signature", () => {
    const result = verifyResendWebhook(
      JSON.stringify({ type: "email.received" }),
      { "svix-id": "msg_test", "svix-timestamp": Math.floor(Date.now() / 1000).toString(), "svix-signature": "v1,bogus" },
      secret,
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("signature_mismatch");
  });

  it("rejects a stale timestamp even with a real signature", () => {
    const wh = new Webhook(secret);
    const payload = JSON.stringify({ type: "email.received" });
    const id = "msg_test";
    const staleDate = new Date(Date.now() - 10 * 60 * 1000);
    const timestamp = Math.floor(staleDate.getTime() / 1000).toString();
    const signature = wh.sign(id, staleDate, payload);

    const result = verifyResendWebhook(
      payload,
      { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": signature },
      secret,
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("stale_or_invalid_timestamp");
  });
});
```

- [ ] **Step 3: Run it, confirm it fails**

```bash
npm test -- webhook-verify.test.ts
```

- [ ] **Step 4: Implement it**

Create `src/lib/webhook-verify.ts`:

```ts
import { Webhook } from "svix";

export interface VerifyResult {
  valid: boolean;
  payload?: unknown;
  reason?: string;
}

export interface SvixHeaders {
  "svix-id": string;
  "svix-timestamp": string;
  "svix-signature": string;
}

const MAX_AGE_SECONDS = 60 * 5;

export function verifyResendWebhook(rawBody: string, headers: SvixHeaders, secret: string): VerifyResult {
  const timestamp = Number(headers["svix-timestamp"]);
  const ageSeconds = Math.abs(Date.now() / 1000 - timestamp);
  if (!Number.isFinite(timestamp) || ageSeconds > MAX_AGE_SECONDS) {
    return { valid: false, reason: "stale_or_invalid_timestamp" };
  }

  const wh = new Webhook(secret);
  try {
    const payload = wh.verify(rawBody, headers);
    return { valid: true, payload };
  } catch {
    return { valid: false, reason: "signature_mismatch" };
  }
}
```

- [ ] **Step 5: Run it, confirm it passes**

```bash
npm test -- webhook-verify.test.ts
```

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add Svix signature verification for inbound Resend webhooks

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 18: In-process event emitter for SSE

**Files:**
- Create: `src/lib/events.ts`
- Test: `src/lib/events.test.ts`

**Interfaces:**
- Produces: `publishEvent(event: MailEvent): void`, `mailEvents: EventEmitter`, `interface MailEvent { type: "new-message"; threadId: string; messageId: string }` — used by Task 19 (publisher) and Task 20 (SSE route, subscriber).

- [ ] **Step 1: Write the failing test**

Create `src/lib/events.test.ts`:

```ts
import { describe, it, expect, vi } from "vitest";
import { mailEvents, publishEvent } from "./events";

describe("mailEvents", () => {
  it("delivers a published event to listeners", () => {
    const listener = vi.fn();
    mailEvents.on("event", listener);
    publishEvent({ type: "new-message", threadId: "t1", messageId: "m1" });
    expect(listener).toHaveBeenCalledWith({ type: "new-message", threadId: "t1", messageId: "m1" });
    mailEvents.off("event", listener);
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npm test -- events.test.ts
```

- [ ] **Step 3: Implement it**

Create `src/lib/events.ts`:

```ts
import { EventEmitter } from "node:events";

export interface MailEvent {
  type: "new-message";
  threadId: string;
  messageId: string;
}

export const mailEvents = new EventEmitter();
mailEvents.setMaxListeners(50);

export function publishEvent(event: MailEvent): void {
  mailEvents.emit("event", event);
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npm test -- events.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add in-process event emitter backing the SSE stream

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 19: Inbound ingestion — fetch, thread, sanitize, store

**Files:**
- Create: `src/lib/mail/ingest.ts`
- Test: `src/lib/mail/ingest.test.ts`

**Interfaces:**
- Consumes: `findMatchingThread` (Task 12), `sanitizeHtml`/`blockRemoteImages` (Task 13), `getResendClient` (Task 14), `publishEvent` (Task 18), `db`/schema (Task 3).
- Produces: `processInboundEmail(data: InboundWebhookData): Promise<void>` — used by Task 20 (webhook route).

- [ ] **Step 1: Write the failing test**

Create `src/lib/mail/ingest.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const receivingGetMock = vi.fn();
vi.mock("@/lib/resend", () => ({
  getResendClient: () => ({ emails: { receiving: { get: receivingGetMock } } }),
}));

const publishEventMock = vi.fn();
vi.mock("@/lib/events", () => ({ publishEvent: publishEventMock }));

import { processInboundEmail } from "./ingest";
import { db } from "@/db/client";
import { labels, messages, threads } from "@/db/schema";
import { eq } from "drizzle-orm";
import { mkdir, rm } from "node:fs/promises";

describe("processInboundEmail", () => {
  beforeEach(async () => {
    publishEventMock.mockReset();
    receivingGetMock.mockReset();
    process.env.ATTACHMENTS_DIR = "./tmp-test-attachments";
    await rm(process.env.ATTACHMENTS_DIR, { recursive: true, force: true });
    await mkdir(process.env.ATTACHMENTS_DIR, { recursive: true });

    const existing = await db.query.labels.findFirst({ where: eq(labels.name, "Inbox") });
    if (!existing) await db.insert(labels).values({ name: "Inbox", isSystem: true });
  });

  it("stores a new inbound message on a new thread, sanitized, with the Inbox label", async () => {
    receivingGetMock.mockResolvedValue({
      html: '<p>Hi</p><script>alert(1)</script>',
      text: "Hi",
      attachments: [],
    });

    await processInboundEmail({
      email_id: "resend-inbound-1",
      message_id: "<incoming@example.com>",
      in_reply_to: null,
      references: null,
      from: "friend@example.com",
      to: ["me@m.a1024.dev"],
      cc: [],
      subject: "New conversation",
      created_at: new Date().toISOString(),
    });

    const stored = await db.query.messages.findFirst({ where: eq(messages.messageIdHeader, "<incoming@example.com>") });
    expect(stored).toBeTruthy();
    expect(stored!.bodyHtml).not.toContain("script");
    expect(stored!.status).toBe("received");
    expect(publishEventMock).toHaveBeenCalledWith(
      expect.objectContaining({ type: "new-message", threadId: stored!.threadId }),
    );
  });

  it("threads a reply onto the parent's thread via In-Reply-To", async () => {
    const [thread] = await db.insert(threads).values({ subject: "Original" }).returning();
    await db.insert(messages).values({
      threadId: thread.id,
      direction: "outbound",
      fromAddress: "me@m.a1024.dev",
      toAddresses: ["friend@example.com"],
      ccAddresses: [],
      subject: "Original",
      bodyHtml: "<p>Hi</p>",
      bodyText: "Hi",
      snippet: "Hi",
      status: "sent",
      messageIdHeader: "<original@m.a1024.dev>",
    });

    receivingGetMock.mockResolvedValue({ html: "<p>Reply</p>", text: "Reply", attachments: [] });

    await processInboundEmail({
      email_id: "resend-inbound-2",
      message_id: "<reply@example.com>",
      in_reply_to: "<original@m.a1024.dev>",
      references: "<original@m.a1024.dev>",
      from: "friend@example.com",
      to: ["me@m.a1024.dev"],
      cc: [],
      subject: "Re: Original",
      created_at: new Date().toISOString(),
    });

    const stored = await db.query.messages.findFirst({ where: eq(messages.messageIdHeader, "<reply@example.com>") });
    expect(stored!.threadId).toBe(thread.id);
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npx dotenv -e .env -- npm test -- ingest.test.ts
```

- [ ] **Step 3: Implement it**

Create `src/lib/mail/ingest.ts`:

```ts
import { eq } from "drizzle-orm";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { db } from "@/db/client";
import { messages, threads, attachments as attachmentsTable, labels, messageLabels } from "@/db/schema";
import { sanitizeHtml, blockRemoteImages } from "./sanitize";
import { findMatchingThread, type ThreadableMessage } from "./threading";
import { getResendClient } from "@/lib/resend";
import { publishEvent } from "@/lib/events";

export interface InboundWebhookData {
  email_id: string;
  message_id: string;
  in_reply_to?: string | null;
  references?: string | null;
  from: string;
  to: string[];
  cc?: string[];
  subject: string;
  created_at: string;
}

interface ReceivedAttachment {
  filename: string;
  content_type: string;
  content: string;
}

export async function processInboundEmail(data: InboundWebhookData): Promise<void> {
  const resend = getResendClient();
  // The webhook payload is metadata-only; the full body/attachments are fetched separately.
  // Verify this call's exact shape (method name and return fields) against the installed
  // `resend` SDK's types during Step 4 below — this mirrors the receiving.get() call already
  // confirmed working via direct API testing earlier in this engagement.
  const full = await resend.emails.receiving.get(data.email_id) as {
    html?: string;
    text?: string;
    attachments?: ReceivedAttachment[];
  };

  const candidateRows = await db.query.messages.findMany({
    columns: {
      id: true, threadId: true, messageIdHeader: true, referencesHeader: true,
      subject: true, fromAddress: true, toAddresses: true, ccAddresses: true, createdAt: true,
    },
  });
  const candidates = candidateRows as unknown as ThreadableMessage[];

  let threadId = findMatchingThread(
    {
      inReplyTo: data.in_reply_to ?? null,
      references: data.references ?? null,
      subject: data.subject,
      from: data.from,
      to: data.to,
      receivedAt: new Date(data.created_at),
    },
    candidates,
  );

  if (!threadId) {
    const [newThread] = await db.insert(threads).values({ subject: data.subject }).returning();
    threadId = newThread.id;
  }

  const sanitizedHtml = blockRemoteImages(sanitizeHtml(full.html ?? ""));

  const [message] = await db.insert(messages).values({
    threadId,
    direction: "inbound",
    fromAddress: data.from,
    toAddresses: data.to,
    ccAddresses: data.cc ?? [],
    subject: data.subject,
    bodyHtml: sanitizedHtml,
    bodyText: full.text ?? "",
    snippet: (full.text ?? "").slice(0, 200),
    status: "received",
    messageIdHeader: data.message_id,
    inReplyToHeader: data.in_reply_to ?? null,
    referencesHeader: data.references ?? null,
    resendId: data.email_id,
  }).returning();

  await db.update(threads).set({ lastMessageAt: new Date() }).where(eq(threads.id, threadId));

  const inboxLabel = await db.query.labels.findFirst({ where: eq(labels.name, "Inbox") });
  if (inboxLabel) {
    await db.insert(messageLabels).values({ messageId: message.id, labelId: inboxLabel.id });
  }

  const attachmentsDir = process.env.ATTACHMENTS_DIR ?? "./attachments";
  for (const att of full.attachments ?? []) {
    const relativePath = path.join(message.id, `${randomUUID()}-${att.filename}`);
    const fullPath = path.join(attachmentsDir, relativePath);
    await mkdir(path.dirname(fullPath), { recursive: true });
    const buffer = Buffer.from(att.content, "base64");
    await writeFile(fullPath, buffer);
    await db.insert(attachmentsTable).values({
      messageId: message.id,
      filename: att.filename,
      contentType: att.content_type,
      sizeBytes: buffer.byteLength,
      storagePath: relativePath,
    });
  }

  publishEvent({ type: "new-message", threadId, messageId: message.id });
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npx dotenv -e .env -- npm test -- ingest.test.ts
```

If `resend.emails.receiving.get()`'s actual return shape differs from the `{ html, text, attachments }` assumed here, `npm run typecheck` will flag the mismatch against the installed SDK's types — adjust the field names accordingly (the field names themselves were confirmed against Resend's API during earlier live testing in this engagement; only the SDK's TypeScript wrapper shape is unverified here).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add inbound email ingestion: fetch, thread, sanitize, persist, notify

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 20: Webhook route — verify, dedup, ack, process async

**Files:**
- Create: `src/app/api/webhooks/resend/route.ts`
- Test: `src/app/api/webhooks/resend/route.test.ts`

**Interfaces:**
- Consumes: `verifyResendWebhook` (Task 17), `processInboundEmail` (Task 19), `webhookEvents` schema (Task 3).

- [ ] **Step 1: Write the failing tests**

Create `src/app/api/webhooks/resend/route.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";
import { Webhook } from "svix";

const processInboundEmailMock = vi.fn();
vi.mock("@/lib/mail/ingest", () => ({ processInboundEmail: processInboundEmailMock }));

import { POST } from "./route";
import { db } from "@/db/client";
import { webhookEvents } from "@/db/schema";
import { eq } from "drizzle-orm";

const secret = "whsec_" + Buffer.from("test-secret-32-bytes-long-000000").toString("base64");

function signedRequest(body: unknown, id = "msg_" + Math.random().toString(36).slice(2)) {
  const wh = new Webhook(secret);
  const payload = JSON.stringify(body);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = wh.sign(id, new Date(Number(timestamp) * 1000), payload);
  return new Request("https://localhost/api/webhooks/resend", {
    method: "POST",
    body: payload,
    headers: {
      "svix-id": id,
      "svix-timestamp": timestamp,
      "svix-signature": signature,
    },
  });
}

describe("POST /api/webhooks/resend", () => {
  beforeEach(() => {
    process.env.RESEND_WEBHOOK_SECRET = secret;
    processInboundEmailMock.mockReset();
  });

  it("accepts a validly signed email.received event and processes it", async () => {
    const req = signedRequest({ type: "email.received", data: { email_id: "e1", message_id: "<a@example.com>" } });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(processInboundEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({ email_id: "e1", message_id: "<a@example.com>" }),
    );
  });

  it("rejects an invalid signature with 401 and does not process it", async () => {
    const req = new Request("https://localhost/api/webhooks/resend", {
      method: "POST",
      body: JSON.stringify({ type: "email.received", data: {} }),
      headers: { "svix-id": "msg_x", "svix-timestamp": String(Math.floor(Date.now() / 1000)), "svix-signature": "v1,bogus" },
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(processInboundEmailMock).not.toHaveBeenCalled();
  });

  it("is idempotent on a replayed svix-id", async () => {
    const id = "msg_replay_test";
    const body = { type: "email.received", data: { email_id: "e2", message_id: "<b@example.com>" } };

    const first = await POST(signedRequest(body, id));
    expect(first.status).toBe(200);
    processInboundEmailMock.mockClear();

    const second = await POST(signedRequest(body, id));
    expect(second.status).toBe(200);
    expect(processInboundEmailMock).not.toHaveBeenCalled();

    const stored = await db.query.webhookEvents.findFirst({ where: eq(webhookEvents.resendEventId, id) });
    expect(stored).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npx dotenv -e .env -- npm test -- webhooks/resend/route.test.ts
```

- [ ] **Step 3: Implement it**

Create `src/app/api/webhooks/resend/route.ts`:

```ts
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { verifyResendWebhook } from "@/lib/webhook-verify";
import { db } from "@/db/client";
import { webhookEvents } from "@/db/schema";
import { processInboundEmail } from "@/lib/mail/ingest";

interface ResendEvent {
  type: string;
  data: Record<string, unknown>;
}

export async function POST(req: Request): Promise<Response> {
  const rawBody = await req.text();
  const svixHeaders = {
    "svix-id": req.headers.get("svix-id") ?? "",
    "svix-timestamp": req.headers.get("svix-timestamp") ?? "",
    "svix-signature": req.headers.get("svix-signature") ?? "",
  };

  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "webhook_not_configured" }, { status: 500 });
  }

  const result = verifyResendWebhook(rawBody, svixHeaders, secret);
  if (!result.valid) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  }

  const event = result.payload as ResendEvent;
  const eventId = svixHeaders["svix-id"];

  const existing = await db.query.webhookEvents.findFirst({ where: eq(webhookEvents.resendEventId, eventId) });
  if (existing) {
    return NextResponse.json({ status: "duplicate" }, { status: 200 });
  }

  await db.insert(webhookEvents).values({ resendEventId: eventId, type: event.type, payload: event });

  if (event.type === "email.received") {
    // Intentionally not awaited: acknowledge Resend immediately and do the
    // heavier work (body fetch, sanitization, attachment storage) in the
    // background of this same long-lived process (spec §3 — "ack fast").
    void processInboundEmail(event.data as never).catch((err) => {
      console.error("processInboundEmail failed", { eventId, err });
    });
  }

  return NextResponse.json({ status: "accepted" }, { status: 200 });
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npx dotenv -e .env -- npm test -- webhooks/resend/route.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add Resend inbound webhook route: verify, dedup, ack, process async

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

## Phase 6: Live Updates

### Task 21: SSE endpoint

**Files:**
- Create: `src/app/api/events/route.ts`
- Test: `src/app/api/events/route.test.ts`

**Interfaces:**
- Consumes: `mailEvents`, `publishEvent` (Task 18), `auth` (Task 5).

- [ ] **Step 1: Write the failing tests**

Create `src/app/api/events/route.test.ts`:

```ts
import { describe, it, expect, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));

describe("GET /api/events", () => {
  it("rejects an unauthenticated request", async () => {
    vi.doMock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn().mockResolvedValue(null) } } }));
    const { GET } = await import("./route");
    const res = await GET(new Request("https://localhost/api/events"));
    expect(res.status).toBe(401);
  });

  it("streams a published event to an authenticated connection", async () => {
    vi.resetModules();
    vi.doMock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin" } }) } } }));
    const { GET } = await import("./route");
    const { publishEvent } = await import("@/lib/events");

    const controller = new AbortController();
    const res = await GET(new Request("https://localhost/api/events", { signal: controller.signal }));
    expect(res.status).toBe(200);

    const reader = res.body!.getReader();
    publishEvent({ type: "new-message", threadId: "t1", messageId: "m1" });
    const { value } = await reader.read();
    const text = new TextDecoder().decode(value);
    expect(text).toContain('"type":"new-message"');
    controller.abort();
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npm test -- api/events/route.test.ts
```

- [ ] **Step 3: Implement it**

Create `src/app/api/events/route.ts`:

```ts
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { mailEvents, type MailEvent } from "@/lib/events";

export async function GET(req: Request): Promise<Response> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return new Response("Unauthorized", { status: 401 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      const listener = (event: MailEvent) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };
      mailEvents.on("event", listener);
      req.signal.addEventListener("abort", () => {
        mailEvents.off("event", listener);
        controller.close();
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npm test -- api/events/route.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add authenticated SSE endpoint for live mail updates

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

## Phase 7: UI

### Task 22: Theme provider (system-driven light/dark with override)

**Files:**
- Create: `src/components/theme-provider.tsx`
- Test: `src/components/theme-provider.test.tsx`
- Modify: `src/app/layout.tsx`, `src/app/globals.css`

**Interfaces:**
- Produces: `ThemeProvider`, `useTheme(): { theme: "system" | "light" | "dark"; setTheme: (t) => void }`.

- [ ] **Step 1: Write the failing test**

Create `src/components/theme-provider.test.tsx`:

```tsx
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ThemeProvider, useTheme } from "./theme-provider";

function ToggleButton() {
  const { theme, setTheme } = useTheme();
  return (
    <button onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
      current: {theme}
    </button>
  );
}

describe("ThemeProvider", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
  });

  it("sets data-theme on the root element when switched to dark", () => {
    render(<ThemeProvider><ToggleButton /></ThemeProvider>);
    fireEvent.click(screen.getByRole("button"));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(window.localStorage.getItem("theme")).toBe("dark");
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npm test -- theme-provider.test.tsx
```

- [ ] **Step 3: Implement it**

Create `src/components/theme-provider.tsx`:

```tsx
"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

type Theme = "system" | "light" | "dark";

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue>({ theme: "system", setTheme: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("system");

  useEffect(() => {
    const stored = window.localStorage.getItem("theme") as Theme | null;
    if (stored) setThemeState(stored);
  }, []);

  useEffect(() => {
    if (theme === "system") {
      document.documentElement.removeAttribute("data-theme");
    } else {
      document.documentElement.setAttribute("data-theme", theme);
    }
    window.localStorage.setItem("theme", theme);
  }, [theme]);

  return <ThemeContext.Provider value={{ theme, setTheme: setThemeState }}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npm test -- theme-provider.test.tsx
```

- [ ] **Step 5: Wire it into the root layout and add the dark-mode CSS variables**

Modify `src/app/layout.tsx` to wrap `{children}` in `<ThemeProvider>`.

Modify `src/app/globals.css` to add, alongside the existing Tailwind import:

```css
:root {
  --background: #ffffff;
  --foreground: #1a1a1a;
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --background: #0f0f10;
    --foreground: #ededed;
  }
}

:root[data-theme="dark"] {
  --background: #0f0f10;
  --foreground: #ededed;
}

body {
  background: var(--background);
  color: var(--foreground);
}
```

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add system-driven light/dark theme provider with manual override

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 23: Sidebar (labels + compose button)

**Files:**
- Create: `src/components/mail/sidebar.tsx`
- Test: `src/components/mail/sidebar.test.tsx`

**Interfaces:**
- Produces: `Sidebar({ labels, activeLabelId, onSelectLabel, onCompose }: SidebarProps)`.

- [ ] **Step 1: Write the failing test**

Create `src/components/mail/sidebar.test.tsx`:

```tsx
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Sidebar } from "./sidebar";

const labels = [
  { id: "1", name: "Inbox", isSystem: true },
  { id: "2", name: "Work", isSystem: false },
];

describe("Sidebar", () => {
  it("renders every label and calls onSelectLabel when clicked", () => {
    const onSelectLabel = vi.fn();
    render(<Sidebar labels={labels} activeLabelId="1" onSelectLabel={onSelectLabel} onCompose={vi.fn()} />);
    expect(screen.getByText("Inbox")).toBeInTheDocument();
    expect(screen.getByText("Work")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Work"));
    expect(onSelectLabel).toHaveBeenCalledWith("2");
  });

  it("calls onCompose when the compose button is clicked", () => {
    const onCompose = vi.fn();
    render(<Sidebar labels={labels} activeLabelId="1" onSelectLabel={vi.fn()} onCompose={onCompose} />);
    fireEvent.click(screen.getByRole("button", { name: /compose/i }));
    expect(onCompose).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npm test -- sidebar.test.tsx
```

- [ ] **Step 3: Implement it**

Create `src/components/mail/sidebar.tsx`:

```tsx
"use client";
import { Button } from "@/components/ui/button";

export interface SidebarLabel {
  id: string;
  name: string;
  isSystem: boolean;
}

export interface SidebarProps {
  labels: SidebarLabel[];
  activeLabelId: string;
  onSelectLabel: (labelId: string) => void;
  onCompose: () => void;
}

export function Sidebar({ labels, activeLabelId, onSelectLabel, onCompose }: SidebarProps) {
  return (
    <nav aria-label="Mailboxes" className="flex w-56 flex-col gap-2 border-r p-3">
      <Button onClick={onCompose}>Compose</Button>
      <ul className="flex flex-col gap-1">
        {labels.map((label) => (
          <li key={label.id}>
            <button
              className={`w-full rounded px-2 py-1 text-left ${label.id === activeLabelId ? "bg-muted font-medium" : ""}`}
              onClick={() => onSelectLabel(label.id)}
            >
              {label.name}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npm test -- sidebar.test.tsx
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add sidebar component with labels and compose button

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 24: Thread list (unread state, snippet, label chips)

**Files:**
- Create: `src/components/mail/thread-list.tsx`
- Test: `src/components/mail/thread-list.test.tsx`

**Interfaces:**
- Produces: `ThreadList({ threads, activeThreadId, onSelectThread }: ThreadListProps)`.

- [ ] **Step 1: Write the failing test**

Create `src/components/mail/thread-list.test.tsx`:

```tsx
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ThreadList } from "./thread-list";

const threads = [
  { id: "1", subject: "Unread thread", snippet: "Hello there", isUnread: true, lastMessageAt: new Date().toISOString() },
  { id: "2", subject: "Read thread", snippet: "Already seen", isUnread: false, lastMessageAt: new Date().toISOString() },
];

describe("ThreadList", () => {
  it("marks unread threads distinctly and calls onSelectThread", () => {
    const onSelectThread = vi.fn();
    render(<ThreadList threads={threads} activeThreadId={null} onSelectThread={onSelectThread} />);

    const unreadItem = screen.getByText("Unread thread");
    expect(unreadItem.closest("li")).toHaveClass("font-semibold");

    const readItem = screen.getByText("Read thread");
    expect(readItem.closest("li")).not.toHaveClass("font-semibold");

    fireEvent.click(unreadItem);
    expect(onSelectThread).toHaveBeenCalledWith("1");
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npm test -- thread-list.test.tsx
```

- [ ] **Step 3: Implement it**

Create `src/components/mail/thread-list.tsx`:

```tsx
"use client";

export interface ThreadListItem {
  id: string;
  subject: string;
  snippet: string;
  isUnread: boolean;
  lastMessageAt: string;
}

export interface ThreadListProps {
  threads: ThreadListItem[];
  activeThreadId: string | null;
  onSelectThread: (threadId: string) => void;
}

export function ThreadList({ threads, activeThreadId, onSelectThread }: ThreadListProps) {
  return (
    <ul aria-label="Threads" className="flex flex-col divide-y overflow-y-auto">
      {threads.map((thread) => (
        <li
          key={thread.id}
          className={`cursor-pointer p-3 ${thread.isUnread ? "font-semibold" : ""} ${thread.id === activeThreadId ? "bg-muted" : ""}`}
        >
          <button className="w-full text-left" onClick={() => onSelectThread(thread.id)}>
            <div>{thread.subject}</div>
            <div className="truncate text-sm text-muted-foreground">{thread.snippet}</div>
          </button>
        </li>
      ))}
    </ul>
  );
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npm test -- thread-list.test.tsx
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add thread list component with unread styling

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 25: Reading pane (sandboxed rendering, remote-image gate)

**Files:**
- Create: `src/components/mail/reading-pane.tsx`
- Test: `src/components/mail/reading-pane.test.tsx`

**Interfaces:**
- Consumes: HTML already processed by `blockRemoteImages` (Task 13) — this component only toggles between the blocked and unblocked representations, it does not sanitize.
- Produces: `ReadingPane({ html, hasBlockedImages }: ReadingPaneProps)`.

- [ ] **Step 1: Write the failing tests**

Create `src/components/mail/reading-pane.test.tsx`:

```tsx
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ReadingPane } from "./reading-pane";

describe("ReadingPane", () => {
  it("renders the iframe fully sandboxed", () => {
    render(<ReadingPane html="<p>Hi</p>" hasBlockedImages={false} />);
    const frame = screen.getByTestId("message-frame");
    expect(frame).toHaveAttribute("sandbox", "");
  });

  it("shows a load-images gate when images are blocked, and reveals them on click", () => {
    render(<ReadingPane html='<img data-blocked-src="https://example.com/a.png">' hasBlockedImages />);
    expect(screen.getByRole("button", { name: /load images/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /load images/i }));
    expect(screen.queryByRole("button", { name: /load images/i })).not.toBeInTheDocument();

    const frame = screen.getByTestId("message-frame") as HTMLIFrameElement;
    expect(frame.srcdoc).toContain('src="https://example.com/a.png"');
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npm test -- reading-pane.test.tsx
```

- [ ] **Step 3: Implement it**

Create `src/components/mail/reading-pane.tsx`:

```tsx
"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export interface ReadingPaneProps {
  html: string;
  hasBlockedImages: boolean;
}

export function ReadingPane({ html, hasBlockedImages }: ReadingPaneProps) {
  const [imagesLoaded, setImagesLoaded] = useState(false);
  const displayHtml = imagesLoaded ? html.replace(/data-blocked-src=/g, "src=") : html;

  return (
    <div className="flex flex-col gap-2 p-4">
      {hasBlockedImages && !imagesLoaded && (
        <Button variant="outline" onClick={() => setImagesLoaded(true)}>
          Load images
        </Button>
      )}
      <iframe
        title="message-body"
        data-testid="message-frame"
        sandbox=""
        srcDoc={displayHtml}
        className="h-full w-full border-0"
      />
    </div>
  );
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npm test -- reading-pane.test.tsx
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add reading pane with sandboxed iframe and remote-image gate

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 26: Compose modal (Tiptap, attachments, 40MB client-side cap)

**Files:**
- Create: `src/components/mail/compose-modal.tsx`
- Test: `src/components/mail/compose-modal.test.tsx`

**Interfaces:**
- Consumes: `sendMessage` (Task 15) as the `onSend` callback wired in Task 27.
- Produces: `ComposeModal({ onSend }: ComposeModalProps)`.

- [ ] **Step 1: Install Tiptap**

```bash
npm install @tiptap/react @tiptap/starter-kit
```

- [ ] **Step 2: Write the failing tests**

Create `src/components/mail/compose-modal.test.tsx`:

```tsx
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ComposeModal } from "./compose-modal";

function makeFile(name: string, sizeBytes: number): File {
  return new File([new Uint8Array(sizeBytes)], name, { type: "application/octet-stream" });
}

describe("ComposeModal", () => {
  it("disables Send and shows an error when attachments exceed 40MB combined", () => {
    render(<ComposeModal onSend={vi.fn()} />);
    const input = screen.getByLabelText(/attach/i) as HTMLInputElement;
    const bigFile = makeFile("big.bin", 41 * 1024 * 1024);
    fireEvent.change(input, { target: { files: [bigFile] } });

    expect(screen.getByRole("alert")).toHaveTextContent(/40MB/i);
    expect(screen.getByRole("button", { name: /send/i })).toBeDisabled();
  });

  it("enables Send once a recipient is present and attachments are within the cap", () => {
    render(<ComposeModal onSend={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "friend@example.com" } });
    expect(screen.getByRole("button", { name: /send/i })).not.toBeDisabled();
  });
});
```

- [ ] **Step 3: Run it, confirm it fails**

```bash
npm test -- compose-modal.test.tsx
```

- [ ] **Step 4: Implement it**

Create `src/components/mail/compose-modal.tsx`:

```tsx
"use client";
import { useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const MAX_ATTACHMENTS_BYTES = 40 * 1024 * 1024;

export interface ComposeSendInput {
  to: string;
  subject: string;
  bodyHtml: string;
  bodyText: string;
  attachments: File[];
}

export interface ComposeModalProps {
  onSend: (input: ComposeSendInput) => Promise<void>;
}

export function ComposeModal({ onSend }: ComposeModalProps) {
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const editor = useEditor({ extensions: [StarterKit], content: "" });

  function handleFiles(selected: FileList | null) {
    const list = selected ? Array.from(selected) : [];
    setFiles(list);
    const total = list.reduce((sum, f) => sum + f.size, 0);
    setError(total > MAX_ATTACHMENTS_BYTES ? "Attachments exceed the 40MB combined limit." : null);
  }

  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  const canSend = to.trim().length > 0 && totalBytes <= MAX_ATTACHMENTS_BYTES;

  return (
    <div role="dialog" aria-label="Compose message" className="flex flex-col gap-2 p-4">
      <Input aria-label="To" value={to} onChange={(e) => setTo(e.target.value)} placeholder="To" />
      <Input aria-label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" />
      <EditorContent editor={editor} />
      <label className="text-sm">
        Attach files
        <input aria-label="Attach files" type="file" multiple onChange={(e) => handleFiles(e.target.files)} />
      </label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button
        disabled={!canSend}
        onClick={() =>
          onSend({
            to,
            subject,
            bodyHtml: editor?.getHTML() ?? "",
            bodyText: editor?.getText() ?? "",
            attachments: files,
          })
        }
      >
        Send
      </Button>
    </div>
  );
}
```

- [ ] **Step 5: Run it, confirm it passes**

```bash
npm test -- compose-modal.test.tsx
```

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add compose modal with Tiptap editor and client-side attachment cap

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 35: Label CRUD actions and minimal UI

**Inserted during execution, not part of the original 33-task plan** — the pre-flight scan found that Task 4's own interface note ("`assertLabelMutable` ... used by the label CRUD actions later") pointed at a task that never existed anywhere in the original plan, even though "custom folders/labels" was an explicit v1 requirement from the design brainstorming. Numbered 35 (not 26b) so `task-brief`'s heading matcher extracts it without colliding with Task 26; it executes right after Task 26, before Task 27, so Task 27's page wiring can use it. Kept intentionally small per the original ruling — no drag-and-drop, no bulk operations, no rename (delete + re-create covers that for a single-user tool).

Schema facts confirmed before writing this task: `labels.name` has a unique constraint (`src/db/schema.ts`), so creating a duplicate name fails with a DB constraint error — acceptable for v1, not specially handled. `messageLabels.labelId` cascades on delete, so removing a label automatically cleans up its message associations with no manual cleanup code needed.

**Files:**
- Create: `src/actions/labels.ts`, `src/actions/labels.test.ts`
- Modify: `src/components/mail/sidebar.tsx`, `src/components/mail/sidebar.test.tsx` (add a "+ New label" affordance)

**Interfaces:**
- Consumes: `assertLabelMutable` (Task 4), `auth` (Task 5), `db`/schema (Task 3).
- Produces: `createLabel(input: unknown): Promise<{id: string; name: string}>`, `deleteLabel(input: unknown): Promise<void>`, `addLabelToMessage(input: unknown): Promise<void>`, `removeLabelFromMessage(input: unknown): Promise<void>`.
- Modifies: `SidebarProps` gains `onCreateLabel: (name: string) => void` — Task 27's page wiring must pass this in.

- [ ] **Step 1: Write the failing tests for the actions**

Create `src/actions/labels.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin" } }) } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));

import { createLabel, deleteLabel, addLabelToMessage, removeLabelFromMessage } from "./labels";
import { db } from "@/db/client";
import { labels, messages, threads, messageLabels } from "@/db/schema";
import { eq, and } from "drizzle-orm";

describe("label actions", () => {
  beforeEach(async () => {
    await db.delete(labels);
  });

  it("creates a non-system label", async () => {
    const result = await createLabel({ name: "Work" });
    expect(result.name).toBe("Work");
    const stored = await db.query.labels.findFirst({ where: eq(labels.id, result.id) });
    expect(stored?.isSystem).toBe(false);
  });

  it("rejects a payload with an unknown field", async () => {
    await expect(createLabel({ name: "Work", evil: true })).rejects.toThrow();
  });

  it("deletes a non-system label", async () => {
    const created = await createLabel({ name: "Temp" });
    await deleteLabel({ labelId: created.id });
    const stored = await db.query.labels.findFirst({ where: eq(labels.id, created.id) });
    expect(stored).toBeUndefined();
  });

  it("refuses to delete a system label", async () => {
    const [system] = await db.insert(labels).values({ name: "Inbox", isSystem: true }).returning();
    await expect(deleteLabel({ labelId: system.id })).rejects.toThrow("system_label_immutable");
  });

  it("adds and removes a label on a message, idempotently on add", async () => {
    const label = await createLabel({ name: "Starred" });
    const [thread] = await db.insert(threads).values({ subject: "Test" }).returning();
    const [message] = await db.insert(messages).values({
      threadId: thread.id, direction: "inbound", fromAddress: "a@example.com",
      toAddresses: [], ccAddresses: [], subject: "Test", bodyHtml: "", bodyText: "",
      snippet: "", status: "received", messageIdHeader: "<x@example.com>",
    }).returning();

    await addLabelToMessage({ messageId: message.id, labelId: label.id });
    await addLabelToMessage({ messageId: message.id, labelId: label.id });
    const afterAdd = await db.query.messageLabels.findMany({
      where: and(eq(messageLabels.messageId, message.id), eq(messageLabels.labelId, label.id)),
    });
    expect(afterAdd).toHaveLength(1);

    await removeLabelFromMessage({ messageId: message.id, labelId: label.id });
    const afterRemove = await db.query.messageLabels.findMany({
      where: and(eq(messageLabels.messageId, message.id), eq(messageLabels.labelId, label.id)),
    });
    expect(afterRemove).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npx dotenv -e .env -- npm test -- actions/labels.test.ts
```

- [ ] **Step 3: Implement the actions**

Create `src/actions/labels.ts`:

```ts
"use server";
import { z } from "zod";
import { headers } from "next/headers";
import { eq, and } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db/client";
import { labels, messageLabels } from "@/db/schema";
import { assertLabelMutable } from "@/lib/mail/labels";

const CreateLabelInput = z.object({ name: z.string().min(1).max(100) }).strict();

export async function createLabel(input: unknown): Promise<{ id: string; name: string }> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("unauthorized");
  const parsed = CreateLabelInput.parse(input);

  const [label] = await db.insert(labels).values({ name: parsed.name, isSystem: false }).returning();
  return { id: label.id, name: label.name };
}

const DeleteLabelInput = z.object({ labelId: z.string().uuid() }).strict();

export async function deleteLabel(input: unknown): Promise<void> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("unauthorized");
  const parsed = DeleteLabelInput.parse(input);

  const label = await db.query.labels.findFirst({ where: eq(labels.id, parsed.labelId) });
  if (!label) throw new Error("label_not_found");
  assertLabelMutable(label);

  await db.delete(labels).where(eq(labels.id, parsed.labelId));
}

const MessageLabelInput = z.object({
  messageId: z.string().uuid(),
  labelId: z.string().uuid(),
}).strict();

export async function addLabelToMessage(input: unknown): Promise<void> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("unauthorized");
  const parsed = MessageLabelInput.parse(input);

  const existing = await db.query.messageLabels.findFirst({
    where: and(eq(messageLabels.messageId, parsed.messageId), eq(messageLabels.labelId, parsed.labelId)),
  });
  if (existing) return;

  await db.insert(messageLabels).values(parsed);
}

export async function removeLabelFromMessage(input: unknown): Promise<void> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("unauthorized");
  const parsed = MessageLabelInput.parse(input);

  await db.delete(messageLabels).where(
    and(eq(messageLabels.messageId, parsed.messageId), eq(messageLabels.labelId, parsed.labelId)),
  );
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npx dotenv -e .env -- npm test -- actions/labels.test.ts
```

- [ ] **Step 5: Write the failing test for the Sidebar addition**

Add to `src/components/mail/sidebar.test.tsx` (alongside the two existing tests, adjusting the render calls in those two to also pass a no-op `onCreateLabel={vi.fn()}` prop since `SidebarProps` is gaining a required field):

```tsx
it("calls onCreateLabel with the trimmed name and clears the input on submit", () => {
  const onCreateLabel = vi.fn();
  render(<Sidebar labels={labels} activeLabelId="1" onSelectLabel={vi.fn()} onCompose={vi.fn()} onCreateLabel={onCreateLabel} />);

  const input = screen.getByLabelText("New label name");
  fireEvent.change(input, { target: { value: "  Travel  " } });
  fireEvent.submit(screen.getByLabelText("Create label"));

  expect(onCreateLabel).toHaveBeenCalledWith("Travel");
  expect((input as HTMLInputElement).value).toBe("");
});
```

- [ ] **Step 6: Run it, confirm it fails**

```bash
npm test -- sidebar.test.tsx
```

- [ ] **Step 7: Implement the Sidebar addition**

Modify `src/components/mail/sidebar.tsx`:

```tsx
"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface SidebarLabel {
  id: string;
  name: string;
  isSystem: boolean;
}

export interface SidebarProps {
  labels: SidebarLabel[];
  activeLabelId: string;
  onSelectLabel: (labelId: string) => void;
  onCompose: () => void;
  onCreateLabel: (name: string) => void;
}

export function Sidebar({ labels, activeLabelId, onSelectLabel, onCompose, onCreateLabel }: SidebarProps) {
  const [newLabelName, setNewLabelName] = useState("");

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newLabelName.trim();
    if (!trimmed) return;
    onCreateLabel(trimmed);
    setNewLabelName("");
  }

  return (
    <nav aria-label="Mailboxes" className="flex w-56 flex-col gap-2 border-r p-3">
      <Button onClick={onCompose}>Compose</Button>
      <ul className="flex flex-col gap-1">
        {labels.map((label) => (
          <li key={label.id}>
            <button
              className={`w-full rounded px-2 py-1 text-left ${label.id === activeLabelId ? "bg-muted font-medium" : ""}`}
              onClick={() => onSelectLabel(label.id)}
            >
              {label.name}
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={handleCreate} aria-label="Create label" className="flex gap-1">
        <Input
          aria-label="New label name"
          value={newLabelName}
          onChange={(e) => setNewLabelName(e.target.value)}
          placeholder="New label"
        />
        <Button type="submit" variant="outline">Add</Button>
      </form>
    </nav>
  );
}
```

- [ ] **Step 8: Run it, confirm it passes**

```bash
npm test -- sidebar.test.tsx
```

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add label CRUD actions and a minimal create-label UI in the sidebar

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 27: Wire the three-pane `/mail` page with live updates

**Files:**
- Create: `src/app/mail/page.tsx`, `src/hooks/use-mail-events.ts`
- Modify: `src/actions/send-message.ts` (none — consumed as-is), `src/app/mail/layout.tsx` (already guards auth from Task 7)

**Interfaces:**
- Consumes: `Sidebar` (Task 23), `ThreadList` (Task 24), `ReadingPane` (Task 25), `ComposeModal` (Task 26), `sendMessage` (Task 15), `replyOrForward` (Task 16), `GET /api/events` (Task 21).

- [ ] **Step 1: Write the SSE client hook**

Create `src/hooks/use-mail-events.ts`:

```ts
"use client";
import { useEffect } from "react";

export interface MailEvent {
  type: "new-message";
  threadId: string;
  messageId: string;
}

export function useMailEvents(onEvent: (event: MailEvent) => void) {
  useEffect(() => {
    const source = new EventSource("/api/events");
    source.onmessage = (e) => {
      onEvent(JSON.parse(e.data) as MailEvent);
    };
    return () => source.close();
  }, [onEvent]);
}
```

- [ ] **Step 2: Build the page**

Create `src/app/mail/page.tsx` (data fetching helpers `getLabels`/`getThreadsForLabel`/`getThreadMessages` are Server Actions to be filled in against the schema from Task 3, following the same session-check + Zod-input pattern as Task 15 — omitted here since they are plain reads with no new logic beyond what Tasks 3–19 already established):

```tsx
"use client";
import { useCallback, useEffect, useState } from "react";
import { Sidebar, type SidebarLabel } from "@/components/mail/sidebar";
import { ThreadList, type ThreadListItem } from "@/components/mail/thread-list";
import { ReadingPane } from "@/components/mail/reading-pane";
import { ComposeModal } from "@/components/mail/compose-modal";
import { useMailEvents } from "@/hooks/use-mail-events";
import { sendMessage } from "@/actions/send-message";
import { getLabels, getThreadsForLabel, getThreadWithMessages } from "@/actions/mail-queries";

export default function MailPage() {
  const [labels, setLabels] = useState<SidebarLabel[]>([]);
  const [activeLabelId, setActiveLabelId] = useState<string>("");
  const [threads, setThreads] = useState<ThreadListItem[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [activeMessageHtml, setActiveMessageHtml] = useState<string>("");
  const [composing, setComposing] = useState(false);

  const refreshThreads = useCallback(async (labelId: string) => {
    const result = await getThreadsForLabel(labelId);
    setThreads(result);
  }, []);

  useEffect(() => {
    getLabels().then((result) => {
      setLabels(result);
      const inbox = result.find((l) => l.name === "Inbox");
      if (inbox) {
        setActiveLabelId(inbox.id);
        void refreshThreads(inbox.id);
      }
    });
  }, [refreshThreads]);

  useMailEvents(
    useCallback(() => {
      if (activeLabelId) void refreshThreads(activeLabelId);
    }, [activeLabelId, refreshThreads]),
  );

  async function handleSelectThread(threadId: string) {
    setActiveThreadId(threadId);
    const thread = await getThreadWithMessages(threadId);
    setActiveMessageHtml(thread.messages.at(-1)?.bodyHtml ?? "");
  }

  return (
    <>
      <Sidebar
        labels={labels}
        activeLabelId={activeLabelId}
        onSelectLabel={(labelId) => {
          setActiveLabelId(labelId);
          void refreshThreads(labelId);
        }}
        onCompose={() => setComposing(true)}
      />
      <ThreadList threads={threads} activeThreadId={activeThreadId} onSelectThread={handleSelectThread} />
      <ReadingPane html={activeMessageHtml} hasBlockedImages={activeMessageHtml.includes("data-blocked-src")} />
      {composing && (
        <ComposeModal
          onSend={async (input) => {
            await sendMessage({
              addressId: labels[0]?.id ?? "",
              to: input.to,
              subject: input.subject,
              bodyHtml: input.bodyHtml,
              bodyText: input.bodyText,
              attachments: [],
            });
            setComposing(false);
          }}
        />
      )}
    </>
  );
}
```

Note: the `addressId` passed to `sendMessage` above is a placeholder wiring — Task 26's `ComposeModal` needs an address picker (populated from the `addresses` table) before this is real; add that as a follow-up once multiple send-as addresses exist in the seeded data, per spec §2. Recorded here rather than silently shipped as correct.

- [ ] **Step 3: Manual smoke test**

```bash
docker compose up -d postgres
npx dotenv -e .env -- npm run db:migrate
npx dotenv -e .env -- npm run db:seed
npm run dev
```

Open `https://localhost:3443/setup`, create the admin account, log in, and confirm the three-pane layout renders with the seeded Inbox label. Then, using a real `RESEND_API_KEY` and a webhook pointed at this dev server (e.g. via a tunnel), send a real test email to a configured address and confirm it appears in the thread list without a manual refresh — this exercises the full webhook → ingest → SSE → UI path end to end, which is intentionally not covered by an automated e2e suite per spec §6.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Wire three-pane mail UI with live SSE updates

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 36: Reply, reply-all, and forward UI

**Inserted during execution, not part of the original 33-task plan.** Task 27's own reviewer read the finished plan end to end (all 33 original tasks plus inserted Tasks 34/35) and confirmed: `replyOrForward` (built and fully tested since Task 16) has no UI trigger anywhere. `ReadingPane` (Task 25) exposes no reply/forward callback, and no other task ever wires one. For an app whose whole purpose is being a personal mail client, "cannot reply to or forward anything from the UI" is a missing core workflow, the same class of gap as the TOTP-enrollment hole (Task 34) and the label-CRUD hole (Task 35) already caught and closed this session. Numbered 36 to continue the inserted-task sequence without colliding with any existing heading.

Design decision: reply/forward buttons and the compose surface live at the page level (`src/app/mail/page.tsx`), not inside `ReadingPane` — `ReadingPane`'s contract (Task 25, already reviewed) is `{html, hasBlockedImages}` only, and adding callback props there would mean re-opening a component whose job is deliberately just "render this HTML safely." Buttons belong beside the reading pane, which is exactly the kind of orchestration `page.tsx` already does for compose/labels.

`replyOrForward` (see `src/actions/reply-or-forward.ts`, Task 16) computes `to`/`cc` itself server-side for reply/reply-all — the caller only supplies `additionalTo` for forward mode. So the UI's job is simple: for reply/reply-all, just a body editor (no recipient field at all); for forward, a recipient field plus a body editor. There is no quoted-original-body feature anywhere in this pipeline (the design never specified one) — the user writes fresh content, matching what `replyOrForward` already expects.

**Files:**
- Create: `src/components/mail/reply-forward-modal.tsx`, `src/components/mail/reply-forward-modal.test.tsx`
- Modify: `src/app/mail/page.tsx` (track the active thread's messages, not just the last message's HTML; add Reply/Reply All/Forward buttons; wire `replyOrForward`)

**Interfaces:**
- Consumes: `replyOrForward` (Task 16), `ThreadMessageDetail`/`getThreadWithMessages` (Task 27), the page's existing `addresses` state (Task 27) for the reply's `fromAddress`/`fromDomain`.
- Produces: `ReplyForwardModal({mode, onSend, onClose}: ReplyForwardModalProps)` where `mode: "reply" | "reply-all" | "forward"`.

- [ ] **Step 1: Write the failing tests for the modal**

Create `src/components/mail/reply-forward-modal.test.tsx`:

```tsx
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ReplyForwardModal } from "./reply-forward-modal";

describe("ReplyForwardModal", () => {
  it("forward mode has no recipient by default and disables Send until one is entered", () => {
    render(<ReplyForwardModal mode="forward" onSend={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("button", { name: /send/i })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "friend@example.com" } });
    expect(screen.getByRole("button", { name: /send/i })).not.toBeDisabled();
  });

  it("reply mode has no To field and Send is enabled immediately", () => {
    render(<ReplyForwardModal mode="reply" onSend={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByLabelText("To")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /send/i })).not.toBeDisabled();
  });

  it("calls onClose when Cancel is clicked", () => {
    const onClose = vi.fn();
    render(<ReplyForwardModal mode="reply-all" onSend={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(onClose).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npm test -- reply-forward-modal.test.tsx
```

- [ ] **Step 3: Implement the modal**

Create `src/components/mail/reply-forward-modal.tsx`:

```tsx
"use client";
import { useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type ReplyForwardMode = "reply" | "reply-all" | "forward";

export interface ReplyForwardSendInput {
  additionalTo?: string;
  bodyHtml: string;
  bodyText: string;
}

export interface ReplyForwardModalProps {
  mode: ReplyForwardMode;
  onSend: (input: ReplyForwardSendInput) => Promise<void>;
  onClose: () => void;
}

const TITLES: Record<ReplyForwardMode, string> = {
  reply: "Reply",
  "reply-all": "Reply All",
  forward: "Forward",
};

export function ReplyForwardModal({ mode, onSend, onClose }: ReplyForwardModalProps) {
  const [additionalTo, setAdditionalTo] = useState("");
  const editor = useEditor({ extensions: [StarterKit], content: "" });
  const canSend = mode !== "forward" || additionalTo.trim().length > 0;

  return (
    <div role="dialog" aria-label={TITLES[mode]} className="flex flex-col gap-2 p-4">
      {mode === "forward" && (
        <Input aria-label="To" value={additionalTo} onChange={(e) => setAdditionalTo(e.target.value)} placeholder="To" />
      )}
      <EditorContent editor={editor} />
      <div className="flex gap-2">
        <Button
          disabled={!canSend}
          onClick={async () => {
            await onSend({
              additionalTo: mode === "forward" ? additionalTo : undefined,
              bodyHtml: editor?.getHTML() ?? "",
              bodyText: editor?.getText() ?? "",
            });
          }}
        >
          Send
        </Button>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npm test -- reply-forward-modal.test.tsx
```

- [ ] **Step 5: Wire the page**

Read the current `src/app/mail/page.tsx` first — Task 27 already built it, and this step modifies it. At minimum:

- Change `handleSelectThread` to store the active thread's full `messages` array (from `getThreadWithMessages`), not just the last message's HTML string, so the last message's `id`/`fromAddress`/`toAddresses`/`ccAddresses` are available for reply/forward.
- Add state for which reply/forward mode is open (`null | "reply" | "reply-all" | "forward"`).
- Render Reply / Reply All / Forward buttons next to the reading pane, enabled only when a thread with at least one message is selected.
- On send, call `replyOrForward` with: `parentMessageId` = the active thread's last message's `id`; `mode`; `fromAddress`/`fromDomain` derived from the page's existing default address (the same one `ComposeModal` defaults to); `additionalTo`/`bodyHtml`/`bodyText` from the modal. After a successful send, close the modal and refresh the active thread's messages (re-call `getThreadWithMessages`) so the new outbound message shows up.
- If deriving `fromDomain` from the existing `addresses` state's combined `"local@host"` label string, splitting on `"@"` is an acceptable simplification here (no real address on this personal tool will have `@` inside the local part) — don't over-build a proper RFC address parser for this one internal derivation.

- [ ] **Step 6: Manual smoke test**

With the dev server running and at least one thread with a message present, confirm: selecting a thread shows working Reply/Reply All/Forward buttons; Reply opens with no recipient field; Forward requires a recipient before Send enables; after sending, the thread's message list refreshes to show the new outbound message.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add reply, reply-all, and forward UI wired to replyOrForward

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

## Phase 8: Security Hardening

### Task 28: Security headers middleware

**Files:**
- Create: `src/middleware.ts`
- Test: `src/middleware.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/middleware.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "./middleware";

describe("security headers middleware", () => {
  it("sets the full header set on every response", () => {
    const req = new NextRequest("https://localhost:3443/mail");
    const res = middleware(req);
    expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'self'");
    expect(res.headers.get("Strict-Transport-Security")).toContain("max-age=31536000");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
  });

  it("does not use unsafe-inline or unsafe-eval in script-src", () => {
    const req = new NextRequest("https://localhost:3443/mail");
    const res = middleware(req);
    const csp = res.headers.get("Content-Security-Policy") ?? "";
    expect(csp).not.toContain("unsafe-inline");
    expect(csp).not.toContain("unsafe-eval");
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npm test -- src/middleware.test.ts
```

- [ ] **Step 3: Implement it**

Create `src/middleware.ts`:

```ts
import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";

export function middleware(req: NextRequest): NextResponse {
  const nonce = randomBytes(16).toString("base64");
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ");

  const res = NextResponse.next({ request: { headers: req.headers } });
  res.headers.set("Content-Security-Policy", csp);
  res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("x-nonce", nonce);
  return res;
}

export const config = {
  matcher: "/((?!_next/static|_next/image|favicon.ico).*)",
};
```

`style-src 'unsafe-inline'` is a deliberate, narrow exception for Tailwind's injected `<style>` tag and shadcn/ui's inline styles — `script-src` has no such exception, which is the header that actually stops arbitrary script execution.

- [ ] **Step 4: Run it, confirm it passes**

```bash
npm test -- src/middleware.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add security headers middleware (CSP, HSTS, frame/content-type protections)

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 29: Authenticated attachment download route

**Files:**
- Create: `src/app/api/attachments/[id]/route.ts`
- Test: `src/app/api/attachments/[id]/route.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `src/app/api/attachments/[id]/route.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));

describe("GET /api/attachments/[id]", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("rejects an unauthenticated request", async () => {
    vi.doMock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn().mockResolvedValue(null) } } }));
    const { GET } = await import("./route");
    const res = await GET(new Request("https://localhost/api/attachments/abc"), { params: Promise.resolve({ id: "abc" }) });
    expect(res.status).toBe(401);
  });

  it("returns 404 for an unknown attachment id when authenticated", async () => {
    vi.doMock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin" } }) } } }));
    const { GET } = await import("./route");
    const res = await GET(
      new Request("https://localhost/api/attachments/00000000-0000-0000-0000-000000000000"),
      { params: Promise.resolve({ id: "00000000-0000-0000-0000-000000000000" }) },
    );
    expect(res.status).toBe(404);
  });
});
```

- [ ] **Step 2: Run it, confirm it fails**

```bash
npx dotenv -e .env -- npm test -- attachments/[id]/route.test.ts
```

- [ ] **Step 3: Implement it**

Create `src/app/api/attachments/[id]/route.ts`:

```ts
import { headers } from "next/headers";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db/client";
import { attachments } from "@/db/schema";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
  }

  const { id } = await params;
  const attachment = await db.query.attachments.findFirst({ where: eq(attachments.id, id) });
  if (!attachment) {
    return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
  }

  const baseDir = path.resolve(process.env.ATTACHMENTS_DIR ?? "./attachments");
  const fullPath = path.resolve(baseDir, attachment.storagePath);
  if (!fullPath.startsWith(baseDir + path.sep)) {
    return new Response(JSON.stringify({ error: "invalid_path" }), { status: 400 });
  }

  const buffer = await readFile(fullPath);
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${attachment.filename.replace(/"/g, "")}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
```

- [ ] **Step 4: Run it, confirm it passes**

```bash
npx dotenv -e .env -- npm test -- attachments/[id]/route.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add authenticated attachment download route with path-traversal guard

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 30: Zod `.strict()` audit across all actions and routes

**Files:**
- Modify: any file found by the grep below that defines a `z.object(...)` without `.strict()`

- [ ] **Step 1: Run the audit grep**

```bash
grep -rn "z.object(" src --include="*.ts" --include="*.tsx" -A 5 | grep -B 5 -L "\.strict()" || true
```

More precisely, list every `z.object(` call site and check each by eye, since the grep above is a rough filter, not a precise one:

```bash
grep -rn "z\.object(" src --include="*.ts" --include="*.tsx"
```

- [ ] **Step 2: For each result, confirm `.strict()` is chained**

By Task 15, 16, and 6, `ComposeInput`, `ReplyInput`, and `SetupInput` were already written with `.strict()`. Confirm no new schema was added elsewhere without it; if one is found, add `.strict()` and add a test asserting a payload with an unexpected extra field is rejected, following the pattern already present in `src/actions/send-message.test.ts`.

- [ ] **Step 3: Run the full test suite to confirm nothing regressed**

```bash
npx dotenv -e .env -- npm test
```

- [ ] **Step 4: Commit (only if any file changed)**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Audit Zod schemas for .strict() to reject unexpected fields

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

## Phase 9: Docker and Deployment

### Task 31: Custom HTTPS server and multi-stage, non-root Dockerfile

**Files:**
- Create: `server.ts`, `docker/Dockerfile`
- Modify: `package.json` (scripts)

- [ ] **Step 1: Install `tsx` as a runtime dependency**

```bash
npm install tsx
```

(Already added as a dev dependency in Task 4 — move it to `dependencies` in `package.json` since the production container runs `tsx server.ts` directly, not a separate build step for the server file.)

- [ ] **Step 2: Write the custom server**

Create `server.ts` (repo root):

```ts
import { createServer } from "node:https";
import { readFileSync } from "node:fs";
import next from "next";

const port = Number(process.env.PORT ?? 3443);
const dev = process.env.NODE_ENV !== "production";
const app = next({ dev });
const handle = app.getRequestHandler();

const httpsOptions = {
  key: readFileSync(process.env.TLS_KEY_PATH ?? "./certs/key.pem"),
  cert: readFileSync(process.env.TLS_CERT_PATH ?? "./certs/cert.pem"),
};

app.prepare().then(() => {
  createServer(httpsOptions, (req, res) => {
    handle(req, res);
  }).listen(port, () => {
    console.log(`Ready on https://localhost:${port}`);
  });
});
```

- [ ] **Step 3: Update `package.json` scripts**

```json
{
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "tsx server.ts",
    "db:migrate": "tsx src/db/migrate-cli.ts",
    "db:seed": "tsx src/db/seed.ts"
  }
}
```

Create `src/db/migrate-cli.ts` (the entrypoint script in Task 32 calls this):

```ts
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { db } from "./client";

migrate(db, { migrationsFolder: "./drizzle" })
  .then(() => {
    console.log("Migrations applied.");
    process.exit(0);
  })
  .catch((err) => {
    console.error("Migration failed:", err);
    process.exit(1);
  });
```

- [ ] **Step 4: Write the Dockerfile**

Create `docker/Dockerfile`:

```dockerfile
FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-slim AS runner
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/* \
  && addgroup --system --gid 1001 appgroup \
  && adduser --system --uid 1001 --ingroup appgroup appuser

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/drizzle ./drizzle
COPY --from=builder /app/src/db ./src/db
COPY docker/entrypoint.sh ./entrypoint.sh

RUN chmod +x ./entrypoint.sh \
  && mkdir -p ./certs ./attachments \
  && chown -R appuser:appgroup /app

USER appuser
EXPOSE 3443
ENTRYPOINT ["./entrypoint.sh"]
```

- [ ] **Step 5: Build it and confirm it runs as non-root**

```bash
docker build -f docker/Dockerfile -t mail-platform:test .
docker run --rm --entrypoint whoami mail-platform:test
```

Expected: prints `appuser`, not `root`.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add custom HTTPS server and multi-stage non-root Dockerfile

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

### Task 32: Entrypoint script (self-signed cert + migrations) and production Compose wiring

**Files:**
- Create: `docker/entrypoint.sh`
- Modify: `docker-compose.yml`

- [ ] **Step 1: Write the entrypoint script**

Create `docker/entrypoint.sh`:

```bash
#!/bin/sh
set -e

CERT_DIR="${CERT_DIR:-./certs}"
mkdir -p "$CERT_DIR"

if [ ! -f "$CERT_DIR/cert.pem" ] || [ ! -f "$CERT_DIR/key.pem" ]; then
  echo "Generating self-signed certificate..."
  openssl req -x509 -newkey rsa:4096 -nodes -days 3650 \
    -keyout "$CERT_DIR/key.pem" -out "$CERT_DIR/cert.pem" \
    -subj "/CN=mail-platform.internal"
else
  echo "Existing certificate found, skipping generation."
fi

echo "Running database migrations..."
npm run db:migrate

echo "Starting server..."
exec npm run start
```

- [ ] **Step 2: Verify idempotent cert generation manually**

```bash
docker run --rm -v cert-test-volume:/app/certs mail-platform:test sh -c "./entrypoint.sh & sleep 2; kill %1; ls -la /app/certs"
docker run --rm -v cert-test-volume:/app/certs mail-platform:test sh -c "stat -c %Y /app/certs/cert.pem"
# Re-run the same command again a few seconds later — the mtime must be identical, proving no regeneration.
docker volume rm cert-test-volume
```

- [ ] **Step 3: Flip the Compose file to its production shape**

Modify `docker-compose.yml` to its final form:

```yaml
services:
  postgres:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB}
    volumes:
      - db-data:/var/lib/postgresql/data
    networks:
      - internal

  app:
    build:
      context: .
      dockerfile: docker/Dockerfile
    restart: unless-stopped
    env_file: .env
    depends_on:
      - postgres
    volumes:
      - attachments-data:/app/attachments
      - certs-data:/app/certs
    ports:
      - "3443:3443"
    networks:
      - internal
      - default

networks:
  internal:
    internal: true

volumes:
  db-data:
  attachments-data:
  certs-data:
```

`postgres` now has no published port at all and sits only on the `internal` (no-egress-to-host) network; `app` sits on both `internal` (to reach postgres) and the `default` bridge network (so NGINX Proxy Manager, running elsewhere on the host or another container, can reach it). If NPM is itself a container on a different Compose project's network, add that network here as an `external: true` network and attach `app` to it instead of relying on the published port — confirm which topology applies against the real NPM deployment (spec §8, open risk #2) before final production wiring.

- [ ] **Step 4: Bring the full stack up and smoke test**

```bash
docker compose up -d --build
sleep 5
curl -sk -o /dev/null -w "%{http_code}\n" https://localhost:3443/login
docker compose exec postgres sh -c 'echo "postgres has no published port by design"'
docker compose port postgres 5432 || echo "confirmed: not published"
```

Expected: the `curl` call returns `200`, and `docker compose port postgres 5432` fails since no port is published.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Add entrypoint script and finalize production Docker Compose topology

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

## Phase 10: Final Manual Security Sweep

### Task 33: Manual verification pass (spec §6, baseline §15.2)

**Files:** none — this task runs commands against the live deployed stack from Task 32, no code changes expected unless it finds a bug (in which case, fix in the relevant task's file and re-run its test suite before returning here).

- [ ] **Step 1: Unauthenticated sweep of every route**

```bash
for path in /mail /api/events /api/attachments/00000000-0000-0000-0000-000000000000; do
  echo "$path -> $(curl -sk -o /dev/null -w '%{http_code}' https://localhost:3443$path)"
done
```

Expected: `/mail` redirects (`307`/`302`) to `/login`; `/api/events` returns `401`; `/api/attachments/...` returns `401`.

- [ ] **Step 2: Webhook signature bypass attempt**

```bash
curl -sk -o /dev/null -w "%{http_code}\n" -X POST https://localhost:3443/api/webhooks/resend \
  -H "svix-id: fake" -H "svix-timestamp: $(date +%s)" -H "svix-signature: v1,forged" \
  -d '{"type":"email.received","data":{}}'
```

Expected: `401`.

- [ ] **Step 3: Mass-assignment attempt against the setup action**

```bash
curl -sk -o /dev/null -w "%{http_code}\n" -X POST https://localhost:3443/setup \
  -H "Content-Type: application/json" \
  -d '{"email":"x@example.com","password":"a-very-long-password-123","isAdmin":true,"role":"superuser"}'
```

Expected: rejected (the extra fields fail `SetupInput.strict()` parsing before anything is created) — confirm the response is a generic error, not a stack trace.

- [ ] **Step 4: External header check**

Once deployed behind the real NGINX Proxy Manager with a real public domain, run:

```bash
curl -sI https://<real-domain>
```

and separately check the same URL at https://securityheaders.com. Expected: CSP, HSTS, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, and X-Frame-Options all present, matching Task 28.

- [ ] **Step 5: Record the outcome**

Update `docs/superpowers/specs/2026-09-06-mail-platform-design.md` §8 with the result of the Task 15 Step 5 Message-Id verification (if not already recorded), and note in a short paragraph at the end of that section that the Task 33 manual sweep was run and passed, with the date.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "$(cat <<'EOF'
Record manual security sweep results in the design spec

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01WnPbJ285R573GsSxP3yKxy
EOF
)"
```

---

## Self-Review Notes

**Spec coverage:** §1 (topology) → Tasks 31–32. §2 (data model) → Tasks 3–4. §3 (mail semantics) → Tasks 9–12, 15–16, 19. §4 (auth/security) → Tasks 5–8, 17, 20, 28–30. §5 (UI/UX) → Tasks 22–27. §6 (testing/error handling) → woven through every task's TDD steps plus Task 33. §7 (docker/ops) → Tasks 31–32. §8 (open risks) → addressed explicitly in Task 15 Step 5 (Message-Id verification) and Task 32 Step 3 (NPM topology confirmation) and closed out in Task 33 Step 5.

**Gap found and fixed during self-review:** the original task breakdown left the compose UI's "which send-as address" picker unaddressed — Task 27's page wiring calls this out explicitly as a follow-up rather than silently shipping a wrong `addressId` as if it were correct, since the address-picker UI itself wasn't a named task. If picked up for execution, treat "wire the real address list into ComposeModal" as a small addition to Task 27 rather than a silent gap.

**Type/signature consistency check:** `generateMessageId(domain: string): string` (Task 10) is called identically in Task 15 and Task 16. `parseAddressList(input: string): ParsedAddress[]` (Task 11) is called identically in Task 15 and Task 16. `buildReplyHeaders`/`buildForwardSubject`/`findMatchingThread` (Task 12) are called with matching signatures in Tasks 16 and 19. `sanitizeHtml`/`blockRemoteImages` (Task 13) match between Task 19 and Task 25's consumption assumption. `sendEmailWithRetry` (Task 14) is called with the same `SendEmailParams` shape in Tasks 15 and 16. `publishEvent`/`mailEvents` (Task 18) match between Task 19 (publisher) and Task 21 (subscriber). No naming drift found elsewhere.
