import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db/client";
import * as schema from "@/db/schema";
import { clips, clipYoutubeUploads } from "@/db/schema";

vi.mock("./client", async (original) => ({
  ...(await original<typeof import("./client")>()),
  getYoutubeAccessToken: vi.fn(async () => "token"),
  fetchVideoStatus: vi.fn(),
  makeVideoPublic: vi.fn(),
}));

import { fetchVideoStatus, makeVideoPublic, YoutubeBlockedError } from "./client";
import { runYoutubePublishing } from "./publish";

const url = process.env.TEST_DATABASE_URL?.trim();
if (!url) throw new Error("TEST_DATABASE_URL is required. Use a disposable database only.");
const client = postgres(url, { max: 4, prepare: false });
const db: Db = drizzle(client, { schema });
const ids: string[] = [];
const ready = { privacyStatus: "private" as const, uploadStatus: "processed" };

async function addUploaded(videoId: string, viewCount: number, status: schema.ClipStatus = "discovered") {
  const [clip] = await db
    .insert(clips)
    .values({
      twitchClipId: `yt-publish-${randomUUID()}`,
      broadcasterId: "1",
      title: "P10",
      creatorName: "tester",
      url: "https://x.test",
      embedUrl: "https://x.test",
      thumbnailUrl: "https://x.test",
      durationSeconds: 30,
      clipCreatedAt: new Date(),
      streamDate: "2026-12-11",
      viewCount,
      status,
    })
    .returning();
  ids.push(clip!.id);
  await db
    .insert(clipYoutubeUploads)
    .values({ clipId: clip!.id, status: "uploaded", youtubeVideoId: videoId, uploadedAt: new Date() });
}
const handled = async (videoId: string) =>
  (await db.select().from(clipYoutubeUploads).where(eq(clipYoutubeUploads.youtubeVideoId, videoId)))[0]
    ?.publicHandledAt;

describe("daily YouTube publishing", () => {
  beforeAll(async () => {
    if ((await db.select({ id: clips.id }).from(clips).limit(1)).length > 0) {
      throw new Error("The test database already contains clips. Use an empty disposable database.");
    }
  });
  beforeEach(() => {
    vi.mocked(fetchVideoStatus).mockReset().mockResolvedValue(ready);
    vi.mocked(makeVideoPublic).mockReset().mockResolvedValue(undefined);
  });
  afterEach(async () => {
    if (ids.length) await db.delete(clips).where(inArray(clips.id, ids.splice(0)));
  });
  afterAll(() => client.end());

  it("publishes the most watched clips up to the daily number, once a day", async () => {
    await addUploaded("low", 1);
    await addUploaded("top", 90);
    await addUploaded("rejected", 99, "rejected");
    await addUploaded("mid", 20);
    expect((await runYoutubePublishing({ db, perDay: 2 })).published).toEqual(["top", "mid"]);
    expect((await runYoutubePublishing({ db, perDay: 2 })).published).toEqual([]);
  });

  it("does not republish a clip a person made private again", async () => {
    await addUploaded("again", 5);
    await runYoutubePublishing({ db, perDay: 1 });
    await db.update(clipYoutubeUploads).set({ publicHandledAt: new Date(Date.now() - 3 * 86_400_000) });
    expect((await runYoutubePublishing({ db, perDay: 1 })).published).toEqual([]);
    expect(makeVideoPublic).toHaveBeenCalledTimes(1);
  });

  it("leaves clips a person already dealt with and skips ones still processing", async () => {
    await addUploaded("deleted", 9);
    await addUploaded("scheduled", 8);
    await addUploaded("processing", 7);
    await addUploaded("ok", 6);
    vi.mocked(fetchVideoStatus).mockImplementation(async (_token, id) => {
      if (id === "deleted") return null;
      if (id === "scheduled") return { ...ready, publishAt: "2027-01-01T00:00:00Z" };
      return id === "processing" ? { ...ready, uploadStatus: "uploaded" } : ready;
    });
    expect(await runYoutubePublishing({ db, perDay: 3 })).toEqual({
      published: ["ok"],
      leftAlone: 2,
      notReady: 1,
    });
    expect(await handled("processing")).toBeNull();
  });

  it("stops and records nothing when YouTube refuses", async () => {
    await addUploaded("a", 2);
    vi.mocked(makeVideoPublic).mockRejectedValue(new YoutubeBlockedError("insufficientPermissions"));
    await expect(runYoutubePublishing({ db, perDay: 3 })).rejects.toBeInstanceOf(YoutubeBlockedError);
    expect(await handled("a")).toBeNull();
  });
});
