import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db/client";
import * as schema from "@/db/schema";
import { clips } from "@/db/schema";

vi.mock("@/lib/twitch/client", () => ({ fetchClipsInWindow: vi.fn() }));
import { fetchClipsInWindow } from "@/lib/twitch/client";
import { syncAllClips } from "./run";

const url = process.env.TEST_DATABASE_URL?.trim();
if (!url) throw new Error("TEST_DATABASE_URL is required. Use a disposable database only.");
const client = postgres(url, { prepare: false });
const db: Db = drizzle(client, { schema });
const ids = [randomUUID(), randomUUID()];
const twitchClip = (id: string) => ({
  id, url: "u", embed_url: "u", broadcaster_id: "1", broadcaster_name: "b", creator_id: "1",
  creator_name: "c", video_id: "", game_id: "", language: "en", title: "new title", view_count: 1,
  created_at: "2026-03-01T00:00:00Z", thumbnail_url: "u", duration: 30, vod_offset: null, is_featured: false,
});

describe("syncAllClips", () => {
  afterAll(async () => {
    vi.unstubAllEnvs();
    await db.delete(clips).where(inArray(clips.twitchClipId, ids));
    await client.end();
  });

  it("adds missing clips as YouTube-only and leaves existing rows alone", async () => {
    vi.stubEnv("TWITCH_BROADCASTER_ID", "1");
    await db.insert(clips).values({
      twitchClipId: ids[0]!, broadcasterId: "1", title: "kept", creatorName: "c", url: "u", embedUrl: "u",
      thumbnailUrl: "u", durationSeconds: 30, clipCreatedAt: new Date(), streamDate: "2026-03-01", status: "approved",
    });
    vi.mocked(fetchClipsInWindow).mockResolvedValue(ids.map(twitchClip));
    expect(await syncAllClips({ db })).toEqual({ found: 2, added: 1 });
    const rows = await db.select().from(clips).where(inArray(clips.twitchClipId, ids));
    expect(rows.find((r) => r.twitchClipId === ids[0])).toMatchObject({ title: "kept", status: "approved", youtubeOnly: false });
    expect(rows.find((r) => r.twitchClipId === ids[1])).toMatchObject({ youtubeOnly: true, status: "discovered" });
  });
});
