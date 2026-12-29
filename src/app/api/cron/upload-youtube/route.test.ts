import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runYoutubeUploads = vi.fn();
vi.mock("@/lib/youtube/upload", () => ({ runYoutubeUploads }));

const call = async (authorization?: string) => {
  const { GET } = await import("./route");
  return GET(new Request("https://example.test/", { headers: authorization ? { authorization } : {} }));
};

describe("YouTube upload cron route", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "secret");
    runYoutubeUploads.mockReset().mockResolvedValue({ uploaded: 1, failed: 0, manualReview: 0, blocked: null });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("rejects unauthenticated calls", async () => {
    vi.stubEnv("YOUTUBE_UPLOADS_ENABLED", "true");
    expect((await call()).status).toBe(401);
    expect(runYoutubeUploads).not.toHaveBeenCalled();
  });

  it("does nothing until uploads are switched on", async () => {
    vi.stubEnv("YOUTUBE_UPLOADS_ENABLED", "");
    expect(await (await call("Bearer secret")).json()).toEqual({ ok: true, enabled: false });
    expect(runYoutubeUploads).not.toHaveBeenCalled();
  });

  it("runs when switched on", async () => {
    vi.stubEnv("YOUTUBE_UPLOADS_ENABLED", "true");
    expect(await (await call("Bearer secret")).json()).toMatchObject({ enabled: true, uploaded: 1 });
  });
});
