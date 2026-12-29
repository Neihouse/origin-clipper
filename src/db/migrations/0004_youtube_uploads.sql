CREATE TYPE "public"."youtube_upload_status" AS ENUM('processing', 'uploaded', 'failed', 'manual_review');--> statement-breakpoint
CREATE TABLE "clip_youtube_uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clip_id" uuid NOT NULL,
	"status" "youtube_upload_status" NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"claim_token" text,
	"locked_until" timestamp with time zone,
	"upload_started_at" timestamp with time zone,
	"next_attempt_at" timestamp with time zone,
	"youtube_video_id" text,
	"uploaded_at" timestamp with time zone,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clip_youtube_uploads_claim_check" CHECK (("clip_youtube_uploads"."status" = 'processing') = ("clip_youtube_uploads"."claim_token" IS NOT NULL AND "clip_youtube_uploads"."locked_until" IS NOT NULL)),
	CONSTRAINT "clip_youtube_uploads_uploaded_check" CHECK ("clip_youtube_uploads"."status" <> 'uploaded' OR "clip_youtube_uploads"."youtube_video_id" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "clips" ADD COLUMN "youtube_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "clip_youtube_uploads" ADD CONSTRAINT "clip_youtube_uploads_clip_id_clips_id_fk" FOREIGN KEY ("clip_id") REFERENCES "public"."clips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "clip_youtube_uploads_clip_id_unique" ON "clip_youtube_uploads" USING btree ("clip_id");