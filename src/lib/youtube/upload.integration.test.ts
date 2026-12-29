import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db/client";
import * as schema from "@/db/schema";
import { clips, clipYoutubeUploads } from "@/db/schema";

vi.mock("@/lib/twitch/client", () => ({ fetchVod: vi.fn(async () => null) }));
vi.mock("@/lib/twitch/official-clip-download", () => ({
  fetchOfficialClipDownload: vi.fn(async () => ({ landscapeUrl: "https://clip.test/l", portraitUrl: null })),
}));
vi.mock("./client", async (original) => ({
  ...(await original<typeof import("./client")>()),
  getYoutubeAccessToken: vi.fn(async () => "token"),
  uploadPrivateVideo: vi.fn(),
}));

import { uploadPrivateVideo, YoutubeAmbiguousError, YoutubeBlockedError } from "./client";
import { claimNextClip, runYoutubeUploads } from "./upload";

const url = process.env.TEST_DATABASE_URL?.trim();
if (!url) throw new Error("TEST_DATABASE_URL is required. Use a disposable database only.");
const client = postgres(url, { max: 8, prepare: false });
const db: Db = drizzle(client, { schema });
const ids: string[] = [];

async function addClip(status: schema.ClipStatus = "discovered") {
  const [row] = await db
    .insert(clips)
    .values({
      twitchClipId: `yt-test-${randomUUID()}`,
      broadcasterId: "1",
      title: "P10",
      creatorName: "tester",
      url: "https://x.test",
      embedUrl: "https://x.test",
      thumbnailUrl: "https://x.test",
      durationSeconds: 30,
      clipCreatedAt: new Date(),
      streamDate: "2026-12-11",
      status,
    })
    .returning();
  ids.push(row!.id);
  return row!;
}
const uploadRow = async (clipId: string) =>
  (await db.select().from(clipYoutubeUploads).where(eq(clipYoutubeUploads.clipId, clipId)))[0];

describe("YouTube uploads", () => {
  beforeAll(async () => {
    // Claims are global, so refuse to run against a database that holds real clips.
    if ((await db.select({ id: clips.id }).from(clips).limit(1)).length > 0) {
      throw new Error("The test database already contains clips. Use an empty disposable database.");
    }
  });
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("\0\0\0\x20ftypisom", { headers: { "content-type": "binary/octet-stream" } })),
    );
    vi.mocked(uploadPrivateVideo)
      .mockReset()
      .mockImplementation(async (input) => {
        await input.onBeforeSend();
        return "video-id";
      });
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    if (ids.length) await db.delete(clips).where(inArray(clips.id, ids.splice(0)));
  });
  afterAll(() => client.end());

  it("uploads each clip once and skips rejected clips", async () => {
    const clip = await addClip();
    const rejected = await addClip("rejected");
    expect(await runYoutubeUploads({ db, batchSize: 5 })).toMatchObject({ uploaded: 1 });
    expect(await runYoutubeUploads({ db, batchSize: 5 })).toMatchObject({ uploaded: 0 });
    expect(await uploadRow(clip.id)).toMatchObject({ status: "uploaded", youtubeVideoId: "video-id" });
    expect(await uploadRow(rejected.id)).toBeUndefined();
  });

  it("never gives one clip to two workers", async () => {
    await addClip();
    const claims = await Promise.all(Array.from({ length: 6 }, () => claimNextClip(db, new Date())));
    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it("does not retry when a video may already exist", async () => {
    const clip = await addClip();
    vi.mocked(uploadPrivateVideo).mockRejectedValue(new YoutubeAmbiguousError("dropped"));
    expect(await runYoutubeUploads({ db, batchSize: 5 })).toMatchObject({ manualReview: 1 });
    expect((await uploadRow(clip.id))?.status).toBe("manual_review");
    expect(await claimNextClip(db, new Date(Date.now() + 86_400_000))).toBeNull();
  });

  it("stops on a quota problem without using up an attempt", async () => {
    await addClip();
    await addClip();
    vi.mocked(uploadPrivateVideo).mockRejectedValue(new YoutubeBlockedError("quota"));
    expect(await runYoutubeUploads({ db, batchSize: 5 })).toMatchObject({ blocked: "quota", failed: 0 });
    expect(uploadPrivateVideo).toHaveBeenCalledTimes(1);
    const rows = await db.select().from(clipYoutubeUploads);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "failed", attempts: 0 });
  });

  it("retries a stopped worker only if no bytes were sent", async () => {
    const early = await addClip();
    const late = await addClip();
    const past = new Date(Date.now() - 1000);
    const stale = { status: "processing" as const, attempts: 1, claimToken: "x", lockedUntil: past };
    await db.insert(clipYoutubeUploads).values([
      { clipId: early.id, ...stale },
      { clipId: late.id, ...stale, uploadStartedAt: past },
    ]);
    expect(await runYoutubeUploads({ db, batchSize: 5 })).toMatchObject({ uploaded: 1 });
    expect((await uploadRow(early.id))?.status).toBe("uploaded");
    expect((await uploadRow(late.id))?.status).toBe("manual_review");
  });
});
