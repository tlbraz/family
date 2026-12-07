CREATE TABLE "health_records" (
	"id" serial PRIMARY KEY NOT NULL,
	"member_id" integer NOT NULL,
	"type" text NOT NULL,
	"hc_id" text NOT NULL,
	"start" timestamp with time zone NOT NULL,
	"end" timestamp with time zone,
	"value" double precision,
	"data" jsonb,
	"source" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fitness_settings" ADD COLUMN "hc_key" text;--> statement-breakpoint
ALTER TABLE "fitness_settings" ADD COLUMN "height_cm" integer;--> statement-breakpoint
ALTER TABLE "fitness_settings" ADD COLUMN "sex" text;--> statement-breakpoint
ALTER TABLE "health_records" ADD CONSTRAINT "health_records_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "health_records_member_type_id_idx" ON "health_records" USING btree ("member_id","type","hc_id");--> statement-breakpoint
CREATE INDEX "health_records_member_type_start_idx" ON "health_records" USING btree ("member_id","type","start");--> statement-breakpoint
ALTER TABLE "fitness_settings" ADD CONSTRAINT "fitness_settings_hc_key_unique" UNIQUE("hc_key");