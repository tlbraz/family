CREATE TABLE "workout_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"member_id" integer NOT NULL,
	"day" date NOT NULL,
	"title" text NOT NULL,
	"plan_date" date,
	"sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"score" text,
	"notes" text,
	"mime" text,
	"photo" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workout_logs" ADD CONSTRAINT "workout_logs_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workout_logs_member_day_idx" ON "workout_logs" USING btree ("member_id","day");