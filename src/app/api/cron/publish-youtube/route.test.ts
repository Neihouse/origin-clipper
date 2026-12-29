import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runYoutubePublishing = vi.fn();
vi.mock("@/lib/youtube/publish", () => ({ runYoutubePublishing }));

const call = async (authorization?: string) => {
  const { GET } = await import("./route");
  return GET(new Request("https://example.test/", { headers: authorization ? { authorization } : {} }));
};

describe("YouTube publish cron route", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "secret");
    runYoutubePublishing.mockReset().mockResolvedValue({ published: ["a"], leftAlone: 0, notReady: 0 });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("rejects unauthenticated calls", async () => {
    vi.stubEnv("YOUTUBE_PUBLISH_PER_DAY", "3");
    expect((await call()).status).toBe(401);
    expect(runYoutubePublishing).not.toHaveBeenCalled();
  });

  it("publishes nothing unless a daily number is set", async () => {
    vi.stubEnv("YOUTUBE_PUBLISH_PER_DAY", undefined);
    expect(await (await call("Bearer secret")).json()).toEqual({ ok: true, enabled: false });
    expect(runYoutubePublishing).not.toHaveBeenCalled();
  });

  it("refuses a daily number above the limit", async () => {
    vi.stubEnv("YOUTUBE_PUBLISH_PER_DAY", "50");
    expect((await call("Bearer secret")).status).toBe(500);
    expect(runYoutubePublishing).not.toHaveBeenCalled();
  });

  it("runs when a daily number is set", async () => {
    vi.stubEnv("YOUTUBE_PUBLISH_PER_DAY", "3");
    expect(await (await call("Bearer secret")).json()).toMatchObject({ enabled: true, published: ["a"] });
  });
});
