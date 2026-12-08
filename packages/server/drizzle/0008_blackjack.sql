CREATE TABLE "blackjack_tables" (
	"user_id" integer PRIMARY KEY NOT NULL,
	"shoe" jsonb NOT NULL,
	"round" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "blackjack_tables" ADD CONSTRAINT "blackjack_tables_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;