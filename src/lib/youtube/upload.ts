import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull, lte, ne, or, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db/client";
import { clips, clipYoutubeUploads, type Clip } from "@/db/schema";
import { config } from "@/lib/config";
import { isMp4 } from "@/lib/media/mp4";
import { fetchVod } from "@/lib/twitch/client";
import { fetchOfficialClipDownload } from "@/lib/twitch/official-clip-download";
import {
  getYoutubeAccessToken,
  uploadPrivateVideo,
  YoutubeAmbiguousError,
  YoutubeBlockedError,
} from "./client";
import { buildYoutubeCopy } from "./copy";

const LEASE_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
// The cron route may run for 300s; do not start another clip after this.
const RUN_BUDGET_MS = 120 * 1000;

export interface YoutubeUploadSummary {
  uploaded: number;
  failed: number;
  manualReview: number;
  /** Set when YouTube refused all uploads for now and the run stopped early. */
  blocked: string | null;
}

interface Claim {
  clip: Clip;
  token: string;
}

/** Rows whose worker died: retry if no bytes were sent, otherwise a person must look. */
async function releaseExpiredClaims(db: Db, now: Date): Promise<void> {
  const expired = and(
    eq(clipYoutubeUploads.status, "processing"),
    lte(clipYoutubeUploads.lockedUntil, now),
  );
  await db
    .update(clipYoutubeUploads)
    .set({
      status: sql`case when ${clipYoutubeUploads.uploadStartedAt} is null then 'failed'::youtube_upload_status else 'manual_review'::youtube_upload_status end`,
      claimToken: null,
      lockedUntil: null,
      nextAttemptAt: now,
      error: "The upload worker stopped before finishing.",
      updatedAt: now,
    })
    .where(expired);
}

/** Claims the most watched clip still to upload, so the ones to publish first are ready first. Every clip qualifies except ones a person rejected. */
export async function claimNextClip(db: Db, now: Date): Promise<Claim | null> {
  const retryable = and(
    eq(clipYoutubeUploads.status, "failed"),
    sql`${clipYoutubeUploads.attempts} < ${MAX_ATTEMPTS}`,
    lte(clipYoutubeUploads.nextAttemptAt, now),
  );

  // A lost race just means another worker took that clip, so look again.
  for (let i = 0; i < 5; i += 1) {
    const [candidate] = await db
      .select({ clip: clips })
      .from(clips)
      .leftJoin(clipYoutubeUploads, eq(clipYoutubeUploads.clipId, clips.id))
      .where(and(ne(clips.status, "rejected"), or(isNull(clipYoutubeUploads.id), retryable)))
      .orderBy(desc(clips.viewCount), desc(clips.clipCreatedAt))
      .limit(1);
    if (!candidate) return null;

    const token = randomUUID();
    const lease = {
      status: "processing" as const,
      claimToken: token,
      lockedUntil: new Date(now.getTime() + LEASE_MS),
      uploadStartedAt: null,
      error: null,
      updatedAt: now,
    };
    const claimed = await db
      .insert(clipYoutubeUploads)
      .values({ clipId: candidate.clip.id, attempts: 1, ...lease })
      .onConflictDoUpdate({
        target: clipYoutubeUploads.clipId,
        set: { ...lease, attempts: sql`${clipYoutubeUploads.attempts} + 1` },
        setWhere: retryable,
      })
      .returning({ id: clipYoutubeUploads.id });
    if (claimed.length > 0) return { clip: candidate.clip, token };
  }
  return null;
}

async function updateClaim(
  db: Db,
  claim: Claim,
  values: Partial<typeof clipYoutubeUploads.$inferInsert> | Record<string, unknown>,
): Promise<void> {
  const rows = await db
    .update(clipYoutubeUploads)
    .set({ ...values, updatedAt: new Date() })
    .where(
      and(
        eq(clipYoutubeUploads.clipId, claim.clip.id),
        eq(clipYoutubeUploads.claimToken, claim.token),
      ),
    )
    .returning({ id: clipYoutubeUploads.id });
  if (rows.length === 0) throw new Error("This YouTube upload claim is no longer active.");
}

async function downloadClip(clip: Clip): Promise<ArrayBuffer> {
  const download = await fetchOfficialClipDownload(clip.twitchClipId);
  // Portrait first: YouTube only treats vertical or square videos as Shorts.
  const url = download.portraitUrl ?? download.landscapeUrl;
  if (!url) throw new Error("Twitch returned no download for this clip.");
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Clip download failed: ${res.status}`);
  const video = await res.arrayBuffer();
  if (!isMp4(new Uint8Array(video, 0, Math.min(12, video.byteLength)))) {
    throw new Error("Clip download did not return a video.");
  }
  return video;
}

async function uploadClip(db: Db, claim: Claim, accessToken: string): Promise<string> {
  const { clip } = claim;
  const [video, vod] = await Promise.all([
    downloadClip(clip),
    // Only used for a better title, so a failed lookup must not block the upload.
    clip.videoId ? fetchVod(clip.videoId).catch(() => null) : null,
  ]);
  const copy = buildYoutubeCopy({
    clipTitle: clip.title,
    creatorName: clip.creatorName,
    clipCreatedAt: clip.clipCreatedAt,
    vod,
  });
  return uploadPrivateVideo({
    accessToken,
    ...copy,
    video,
    onBeforeSend: () => updateClaim(db, claim, { uploadStartedAt: new Date() }),
  });
}

export async function runYoutubeUploads(
  options: { db?: Db; batchSize?: number } = {},
): Promise<YoutubeUploadSummary> {
  const db = options.db ?? getDb();
  const batchSize = options.batchSize ?? config.youtube.batchSize;
  const summary: YoutubeUploadSummary = { uploaded: 0, failed: 0, manualReview: 0, blocked: null };
  const startedAt = Date.now();

  await releaseExpiredClaims(db, new Date());

  let accessToken: string;
  try {
    accessToken = await getYoutubeAccessToken();
  } catch (error) {
    if (!(error instanceof YoutubeBlockedError)) throw error;
    return { ...summary, blocked: error.message };
  }

  for (let i = 0; i < batchSize && Date.now() - startedAt < RUN_BUDGET_MS; i += 1) {
    const claim = await claimNextClip(db, new Date());
    if (!claim) break;
    const done = { claimToken: null, lockedUntil: null };

    let videoId: string;
    try {
      videoId = await uploadClip(db, claim, accessToken);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Upload failed.";
      if (error instanceof YoutubeAmbiguousError) {
        await updateClaim(db, claim, { ...done, status: "manual_review", error: message });
        summary.manualReview += 1;
        continue;
      }
      const blocked = error instanceof YoutubeBlockedError;
      await updateClaim(db, claim, {
        ...done,
        status: "failed",
        error: message,
        nextAttemptAt: new Date(Date.now() + 60 * 60 * 1000),
        // A quota or sign-in problem is not this clip's fault.
        ...(blocked ? { attempts: sql`${clipYoutubeUploads.attempts} - 1` } : {}),
      });
      if (blocked) {
        summary.blocked = message;
        break;
      }
      summary.failed += 1;
      continue;
    }

    // Outside the try: if this write fails the lease expires into manual_review, never a re-upload.
    await updateClaim(db, claim, {
      ...done,
      status: "uploaded",
      youtubeVideoId: videoId,
      uploadedAt: new Date(),
      error: null,
    });
    summary.uploaded += 1;
  }

  return summary;
}
