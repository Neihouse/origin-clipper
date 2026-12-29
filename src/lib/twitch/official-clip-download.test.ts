import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./client", () => ({ getAppAccessToken: vi.fn(async () => "app-token") }));
vi.mock("./unofficial-clip-video", () => ({
  fetchClipSourceVideoUrl: vi.fn(async () => ({ videoUrl: "https://fallback.test/v.mp4" })),
}));

import { resolveClipVideoUrl } from "./clip-video";
import { fetchOfficialClipDownload } from "./official-clip-download";

const fetchMock = vi.fn();

describe("official Twitch clip download", () => {
  beforeEach(() => {
    vi.stubEnv("TWITCH_CLIENT_ID", "client");
    vi.stubEnv("TWITCH_BROADCASTER_ID", "42");
    vi.stubGlobal("fetch", fetchMock.mockReset());
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("asks as the broadcaster and returns both formats", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ data: [{ clip_id: "c", landscape_download_url: "https://l", portrait_download_url: null }] }),
    );
    await expect(fetchOfficialClipDownload("c")).resolves.toEqual({ landscapeUrl: "https://l", portraitUrl: null });
    expect(fetchMock.mock.calls[0]![0]).toContain("editor_id=42&broadcaster_id=42&clip_id=c");
  });

  it("explains a missing permission", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
    await expect(fetchOfficialClipDownload("c")).rejects.toThrow("channel:manage:clips");
  });

  it("keeps the Meta path working through the fallback", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
    await expect(resolveClipVideoUrl("c")).resolves.toBe("https://fallback.test/v.mp4");
  });
});
