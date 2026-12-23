CREATE TABLE "invites" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "invites_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"endpoint" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "labels" DROP CONSTRAINT "labels_name_unique";--> statement-breakpoint
DROP INDEX "messages_message_id_header_unique";--> statement-breakpoint
ALTER TABLE "addresses" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "labels" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "user_id" text;--> statement-breakpoint
-- Everything stored before this migration belongs to the first (admin) account.
UPDATE "threads" SET "user_id" = (SELECT "id" FROM "user" ORDER BY "created_at" LIMIT 1);--> statement-breakpoint
UPDATE "addresses" SET "user_id" = (SELECT "id" FROM "user" ORDER BY "created_at" LIMIT 1);--> statement-breakpoint
UPDATE "labels" SET "user_id" = (SELECT "id" FROM "user" ORDER BY "created_at" LIMIT 1) WHERE NOT "is_system";--> statement-breakpoint
ALTER TABLE "threads" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "addresses" ADD CONSTRAINT "addresses_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labels" ADD CONSTRAINT "labels_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "threads" ADD CONSTRAINT "threads_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "messages_thread_message_id_unique" ON "messages" USING btree ("thread_id","message_id_header","direction");--> statement-breakpoint
CREATE INDEX "threads_user_id_idx" ON "threads" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "labels" ADD CONSTRAINT "labels_user_name_unique" UNIQUE NULLS NOT DISTINCT("user_id","name");