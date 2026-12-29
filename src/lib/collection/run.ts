import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db/client";
import { clips, type NewClip } from "@/db/schema";
import { config } from "@/lib/config";
import { fetchClipsInWindow } from "@/lib/twitch/client";
import type { TwitchClip } from "@/lib/twitch/types";
import { generateProposedCopy } from "@/lib/caption";
import { explainScore, selectTopClips, type RankableClip } from "@/lib/ranking/score";

// Clips in a terminal or human-decided state are never touched by the
// weekly collector — only clips still awaiting a decision are re-ranked.
const ELIGIBLE_STATUSES = ["discovered", "shortlisted"] as const;

// Keeps each upsert statement small so large backfills don't send one
// giant multi-row INSERT over the pooled connection.
const INSERT_CHUNK_SIZE = 200;

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function toNewClipRow(clip: TwitchClip): NewClip {
  const clipCreatedAt = new Date(clip.created_at);
  return {
    twitchClipId: clip.id,
    broadcasterId: clip.broadcaster_id,
    title: clip.title,
    creatorName: clip.creator_name,
    url: clip.url,
    embedUrl: clip.embed_url,
    thumbnailUrl: clip.thumbnail_url,
    viewCount: clip.view_count,
    durationSeconds: clip.duration,
    clipCreatedAt,
    streamDate: clipCreatedAt.toISOString().slice(0, 10),
    videoId: clip.video_id || null,
    vodOffsetSeconds: clip.vod_offset ?? null,
  };
}

export interface CollectionSummary {
  windowStart: string;
  windowEnd: string;
  fetched: number;
  shortlisted: number;
}

/**
 * Fetches the last `collection.windowDays` of ORIGIN clips, upserts them
 * (idempotent on twitchClipId), then re-ranks every clip still awaiting a
 * decision and sets `shortlisted` to exactly the current top N. Approved,
 * rejected, and published clips are never touched.
 */
export async function runWeeklyCollection(): Promise<CollectionSummary> {
  const db = getDb();

  const windowEnd = new Date();
  const windowStart = new Date(
    windowEnd.getTime() - config.collection.windowDays * 24 * 60 * 60 * 1000,
  );

  const twitchClips = await fetchClipsInWindow({
    broadcasterId: config.twitch.broadcasterId,
    startedAt: windowStart,
    endedAt: windowEnd,
  });

  if (twitchClips.length > 0) {
    // Twitch's pagination can return the same clip on more than one page
    // over a long backfill window; ON CONFLICT DO UPDATE can't affect the
    // same target row twice within one statement, so dedupe first.
    const uniqueClips = Array.from(new Map(twitchClips.map((c) => [c.id, c])).values());
    const rows = uniqueClips.map(toNewClipRow);
    for (const batch of chunk(rows, INSERT_CHUNK_SIZE)) {
      await db
        .insert(clips)
        .values(batch)
        .onConflictDoUpdate({
          target: clips.twitchClipId,
          set: {
            title: sql`excluded.title`,
            url: sql`excluded.url`,
            embedUrl: sql`excluded.embed_url`,
            thumbnailUrl: sql`excluded.thumbnail_url`,
            viewCount: sql`excluded.view_count`,
            durationSeconds: sql`excluded.duration_seconds`,
            youtubeOnly: false,
            updatedAt: sql`now()`,
          },
        });
    }
  }

  const candidates = await db
    .select()
    .from(clips)
    .where(and(inArray(clips.status, ELIGIBLE_STATUSES), eq(clips.youtubeOnly, false)));

  const rankable = candidates.map((c) => ({
    id: c.id,
    viewCount: c.viewCount,
    durationSeconds: c.durationSeconds,
    clipCreatedAt: c.clipCreatedAt,
    videoId: c.videoId,
    vodOffsetSeconds: c.vodOffsetSeconds,
  }));

  const top = selectTopClips<RankableClip & { id: string }>(
    rankable,
    { start: windowStart, end: windowEnd },
    config.collection.topClipLimit,
  );
  const topById = new Map(top.map((t) => [t.clip.id, t]));

  await Promise.all(
    top.map(async ({ clip: rankedClip, score }) => {
      const source = candidates.find((c) => c.id === rankedClip.id);
      if (!source) return;

      const { proposedTitle, proposedCaption } = generateProposedCopy({
        title: source.title,
        creatorName: source.creatorName,
      });

      await db
        .update(clips)
        .set({
          status: "shortlisted",
          rankingScore: score.total,
          rankingReason: explainScore(score),
          proposedTitle,
          proposedCaption,
          updatedAt: sql`now()`,
        })
        .where(eq(clips.id, rankedClip.id));
    }),
  );

  const demoteIds = candidates
    .filter((c) => c.status === "shortlisted" && !topById.has(c.id))
    .map((c) => c.id);

  if (demoteIds.length > 0) {
    await db
      .update(clips)
      .set({ status: "discovered", updatedAt: sql`now()` })
      .where(inArray(clips.id, demoteIds));
  }

  return {
    windowStart: windowStart.toISOString(),
    windowEnd: windowEnd.toISOString(),
    fetched: twitchClips.length,
    shortlisted: top.length,
  };
}

const SYNC_WINDOW_DAYS = 30;
const SYNC_HISTORY_DAYS = 3 * 365;

/**
 * Adds every clip Twitch still has that is not stored yet, so YouTube uploads
 * cover older clips and ones the weekly window missed. Existing rows are never
 * changed. New rows are `youtubeOnly` until the weekly collection picks them up.
 */
export async function syncAllClips(
  options: { db?: Db; now?: Date } = {},
): Promise<{ found: number; added: number }> {
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();
  const dayMs = 24 * 60 * 60 * 1000;
  const found = new Map<string, TwitchClip>();

  // Twitch limits how deep one query can page, so walk back a month at a time.
  for (let day = 0; day < SYNC_HISTORY_DAYS; day += SYNC_WINDOW_DAYS) {
    const batch = await fetchClipsInWindow({
      broadcasterId: config.twitch.broadcasterId,
      startedAt: new Date(now.getTime() - (day + SYNC_WINDOW_DAYS) * dayMs),
      endedAt: new Date(now.getTime() - day * dayMs),
    });
    for (const clip of batch) found.set(clip.id, clip);
  }

  let added = 0;
  const rows = Array.from(found.values(), (clip) => ({ ...toNewClipRow(clip), youtubeOnly: true }));
  for (const batch of chunk(rows, INSERT_CHUNK_SIZE)) {
    const inserted = await db
      .insert(clips)
      .values(batch)
      .onConflictDoNothing({ target: clips.twitchClipId })
      .returning({ id: clips.id });
    added += inserted.length;
  }
  return { found: found.size, added };
}
