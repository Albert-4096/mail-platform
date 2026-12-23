import {
  pgTable, uuid, text, boolean, timestamp, jsonb, integer, primaryKey, uniqueIndex, unique, index,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { user } from "./auth-schema";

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
  // null = the admin's (addresses seeded before the first account exists).
  userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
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
  // null = a system label shared by every user.
  userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  isSystem: boolean("is_system").notNull().default(false),
  color: text("color").notNull().default("#6b7280"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique("labels_user_name_unique").on(t.userId, t.name).nullsNotDistinct(),
]);

export const threads = pgTable("threads", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  subject: text("subject").notNull().default(""),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("threads_user_id_idx").on(t.userId),
]);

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
  // One email can be in several mailboxes, and mail to yourself is in one thread twice.
  uniqueIndex("messages_thread_message_id_unique").on(t.threadId, t.messageIdHeader, t.direction),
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

export const invites = pgTable("invites", {
  tokenHash: text("token_hash").primaryKey(),
  userId: text("user_id").notNull().unique().references(() => user.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const pushSubscriptions = pgTable("push_subscriptions", {
  endpoint: text("endpoint").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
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
