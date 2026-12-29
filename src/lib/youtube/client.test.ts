import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  makeVideoPublic,
  uploadPrivateVideo,
  YoutubeAmbiguousError,
  YoutubeBlockedError,
  YoutubeRejectedError,
} from "./client";

const fetchMock = vi.fn();
const onBeforeSend = vi.fn(async () => undefined);
const input = {
  accessToken: "token",
  title: "t",
  description: "d",
  video: new ArrayBuffer(8),
  onBeforeSend,
};
const session = () => new Response(null, { status: 200, headers: { location: "https://upload.test/s" } });
const refusal = (status: number, reason: string) =>
  Response.json({ error: { errors: [{ reason }] } }, { status });

describe("uploadPrivateVideo", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    onBeforeSend.mockClear();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("always asks for a private video and no subscriber notification", async () => {
    fetchMock.mockResolvedValueOnce(session()).mockResolvedValueOnce(Response.json({ id: "abc" }));
    await expect(uploadPrivateVideo(input)).resolves.toBe("abc");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain("notifySubscribers=false");
    expect(JSON.parse(init.body).status.privacyStatus).toBe("private");
  });

  it("treats quota as blocked before sending any bytes", async () => {
    fetchMock.mockResolvedValueOnce(refusal(403, "quotaExceeded"));
    await expect(uploadPrivateVideo(input)).rejects.toBeInstanceOf(YoutubeBlockedError);
    expect(onBeforeSend).not.toHaveBeenCalled();
  });

  it("treats a bad request as a safe-to-retry rejection", async () => {
    fetchMock.mockResolvedValueOnce(refusal(400, "invalidTitle"));
    await expect(uploadPrivateVideo(input)).rejects.toBeInstanceOf(YoutubeRejectedError);
  });

  it.each([
    ["a dropped connection", () => Promise.reject(new Error("reset"))],
    ["a server error", () => Promise.resolve(new Response(null, { status: 503 }))],
    ["a missing video id", () => Promise.resolve(Response.json({}))],
  ])("treats %s after sending as ambiguous", async (_name, second) => {
    fetchMock.mockResolvedValueOnce(session()).mockImplementationOnce(second);
    await expect(uploadPrivateVideo(input)).rejects.toBeInstanceOf(YoutubeAmbiguousError);
  });
});

describe("makeVideoPublic", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("changes only the visibility and keeps the other settings", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({}));
    await makeVideoPublic("token", "abc", {
      privacyStatus: "private",
      uploadStatus: "processed",
      embeddable: false,
      license: "youtube",
      publicStatsViewable: true,
      selfDeclaredMadeForKids: false,
    });
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({
      id: "abc",
      status: {
        privacyStatus: "public",
        embeddable: false,
        license: "youtube",
        publicStatsViewable: true,
        selfDeclaredMadeForKids: false,
      },
    });
  });

  it("reports a sign-in without the publishing permission as blocked", async () => {
    fetchMock.mockResolvedValueOnce(refusal(403, "insufficientPermissions"));
    await expect(
      makeVideoPublic("token", "abc", { privacyStatus: "private", uploadStatus: "processed" }),
    ).rejects.toBeInstanceOf(YoutubeBlockedError);
  });
});
