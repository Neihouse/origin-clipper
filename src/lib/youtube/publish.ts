import { and, asc, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db/client";
import { clips, clipYoutubeUploads } from "@/db/schema";
import { config } from "@/lib/config";
import { fetchVideoStatus, getYoutubeAccessToken, makeVideoPublic } from "./client";

const DAY_MS = 20 * 60 * 60 * 1000; // a little under a day, so a run that starts late never skips one
const MAX_LOOKED_AT = 20;

export interface YoutubePublishSummary {
  published: string[];
  /** Already public, unlisted, scheduled or deleted by a person, so left alone from now on. */
  leftAlone: number;
  /** Still processing, or refused by YouTube. */
  notReady: number;
}

/**
 * Makes the day's clips public, most watched first. The owner chose three a day
 * (2026-12-28) because YouTube's spam rules cover high volumes of similar
 * videos. Each clip is handled once: if a person later makes it private again,
 * it stays private.
 */
export async function runYoutubePublishing(
  options: { db?: Db; perDay?: number } = {},
): Promise<YoutubePublishSummary> {
  const db = options.db ?? getDb();
  const summary: YoutubePublishSummary = { published: [], leftAlone: 0, notReady: 0 };

  const [recent] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(clipYoutubeUploads)
    .where(gt(clipYoutubeUploads.publicHandledAt, new Date(Date.now() - DAY_MS)));
  const remaining = (options.perDay ?? config.youtube.publishPerDay) - (recent?.n ?? 0);
  if (remaining <= 0) return summary;

  const candidates = await db
    .select({ id: clipYoutubeUploads.id, videoId: clipYoutubeUploads.youtubeVideoId })
    .from(clipYoutubeUploads)
    .innerJoin(clips, eq(clips.id, clipYoutubeUploads.clipId))
    .where(
      and(
        eq(clipYoutubeUploads.status, "uploaded"),
        isNull(clipYoutubeUploads.publicHandledAt),
        ne(clips.status, "rejected"),
      ),
    )
    .orderBy(desc(clips.viewCount), desc(clips.clipCreatedAt), asc(clips.id))
    .limit(MAX_LOOKED_AT);
  if (candidates.length === 0) return summary;

  const accessToken = await getYoutubeAccessToken();
  const markHandled = (id: string) =>
    db
      .update(clipYoutubeUploads)
      .set({ publicHandledAt: new Date(), updatedAt: new Date() })
      .where(eq(clipYoutubeUploads.id, id));

  for (const { id, videoId } of candidates) {
    if (summary.published.length >= remaining) break;
    if (!videoId) continue;
    const status = await fetchVideoStatus(accessToken, videoId);
    if (!status || status.privacyStatus !== "private" || status.publishAt) {
      await markHandled(id);
      summary.leftAlone += 1;
      continue;
    }
    if (status.uploadStatus !== "processed") {
      summary.notReady += 1;
      continue;
    }
    await makeVideoPublic(accessToken, videoId, status);
    summary.published.push(videoId);
    // If this write fails, the next run sees the clip is public and only records it.
    await markHandled(id);
  }
  return summary;
}
