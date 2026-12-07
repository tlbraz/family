CREATE TABLE "lift_sets" (
	"workout_id" integer NOT NULL,
	"exercise" text NOT NULL,
	"set" integer NOT NULL,
	"grams" integer NOT NULL,
	CONSTRAINT "lift_sets_workout_id_exercise_set_pk" PRIMARY KEY("workout_id","exercise","set")
);
--> statement-breakpoint
CREATE TABLE "workout_plans" (
	"member_id" integer PRIMARY KEY NOT NULL,
	"program" text NOT NULL,
	"start" date NOT NULL,
	"week" integer DEFAULT 1 NOT NULL,
	"day" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workouts" (
	"id" serial PRIMARY KEY NOT NULL,
	"member_id" integer NOT NULL,
	"program" text NOT NULL,
	"week" integer NOT NULL,
	"day_of_week" integer NOT NULL,
	"title" text NOT NULL,
	"day" date NOT NULL,
	"done_at" timestamp with time zone,
	"skipped" boolean DEFAULT false NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lift_sets" ADD CONSTRAINT "lift_sets_workout_id_workouts_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."workouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_plans" ADD CONSTRAINT "workout_plans_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workouts" ADD CONSTRAINT "workouts_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workouts_member_program_slot_idx" ON "workouts" USING btree ("member_id","program","week","day_of_week");--> statement-breakpoint
CREATE INDEX "workouts_member_day_idx" ON "workouts" USING btree ("member_id","day");