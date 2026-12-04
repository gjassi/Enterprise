CREATE TABLE "haul_queue" (
	"id" serial PRIMARY KEY NOT NULL,
	"company_id" integer NOT NULL,
	"ship_id" integer NOT NULL,
	"stops" jsonb NOT NULL,
	"station" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ships" ADD COLUMN "cargo" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "haul_queue" ADD CONSTRAINT "haul_queue_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "haul_queue" ADD CONSTRAINT "haul_queue_ship_id_ships_id_fk" FOREIGN KEY ("ship_id") REFERENCES "public"."ships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "haul_queue_ship_idx" ON "haul_queue" USING btree ("ship_id","id");--> statement-breakpoint
UPDATE "ships" SET "cargo" = jsonb_build_object("cargo_commodity", "cargo_qty") WHERE "cargo_commodity" IS NOT NULL AND "cargo_qty" > 0;
