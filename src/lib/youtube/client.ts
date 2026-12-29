import { config } from "@/lib/config";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const UPLOAD_URL = "https://www.googleapis.com/upload/youtube/v3/videos";
const MUSIC_CATEGORY_ID = "10";

/** Nothing can be uploaded right now (quota, channel limit or sign-in). The clip itself is fine. */
export class YoutubeBlockedError extends Error {}
/** YouTube definitely did not create a video, so retrying is safe. */
export class YoutubeRejectedError extends Error {}
/** The bytes were sent but the outcome is unknown, so a video may exist. */
export class YoutubeAmbiguousError extends Error {}

const BLOCKING_REASONS = new Set([
  "quotaExceeded",
  "dailyLimitExceeded",
  "rateLimitExceeded",
  "userRateLimitExceeded",
  "uploadLimitExceeded",
  "youtubeSignupRequired",
  "authorizationRequired",
  "insufficientPermissions",
  "accessNotConfigured",
]);

async function errorReason(res: Response): Promise<string> {
  try {
    const json = (await res.json()) as { error?: { errors?: { reason?: string }[]; status?: string } };
    return json.error?.errors?.[0]?.reason ?? json.error?.status ?? "unknown";
  } catch {
    return "unknown";
  }
}

async function toError(res: Response): Promise<Error> {
  const reason = await errorReason(res);
  const message = `YouTube refused the request: ${res.status} ${reason}`;
  if (res.status === 401 || res.status === 429 || BLOCKING_REASONS.has(reason)) {
    return new YoutubeBlockedError(message);
  }
  return new YoutubeRejectedError(message);
}

export async function getYoutubeAccessToken(): Promise<string> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.youtube.clientId,
      client_secret: config.youtube.clientSecret,
      refresh_token: config.youtube.refreshToken,
      grant_type: "refresh_token",
    }).toString(),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new YoutubeBlockedError(
      `YouTube sign-in failed: ${res.status}. Run "npm run youtube:auth" again if this keeps happening.`,
    );
  }
  return ((await res.json()) as { access_token: string }).access_token;
}

export interface PrivateUpload {
  accessToken: string;
  title: string;
  description: string;
  video: ArrayBuffer;
  /** Called after YouTube accepts the metadata and just before any video bytes are sent. */
  onBeforeSend: () => Promise<void>;
}

/**
 * Uploads one video with a resumable session. Visibility is fixed to private
 * here on purpose: YouTube defaults to public when it is left out, and clips go
 * public only through the daily step in `publish.ts`.
 */
export async function uploadPrivateVideo(input: PrivateUpload): Promise<string> {
  const params = new URLSearchParams({
    uploadType: "resumable",
    part: "snippet,status",
    notifySubscribers: "false",
  });
  const start = await fetch(`${UPLOAD_URL}?${params}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": "video/mp4",
      "X-Upload-Content-Length": String(input.video.byteLength),
    },
    body: JSON.stringify({
      snippet: {
        title: input.title,
        description: input.description,
        categoryId: MUSIC_CATEGORY_ID,
      },
      status: { privacyStatus: "private", selfDeclaredMadeForKids: false },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!start.ok) throw await toError(start);
  const session = start.headers.get("location");
  if (!session) throw new YoutubeRejectedError("YouTube did not open an upload session.");

  await input.onBeforeSend();

  let res: Response;
  try {
    res = await fetch(session, {
      method: "PUT",
      headers: { "Content-Type": "video/mp4" },
      body: input.video,
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new YoutubeAmbiguousError("The connection to YouTube dropped during the upload.");
  }
  if (res.status >= 500 || res.status === 308) {
    throw new YoutubeAmbiguousError(`YouTube answered ${res.status} after the upload.`);
  }
  if (!res.ok) throw await toError(res);

  const body = (await res.json().catch(() => null)) as { id?: string } | null;
  if (!body?.id) throw new YoutubeAmbiguousError("YouTube accepted the upload without a video id.");
  return body.id;
}

export interface VideoStatus {
  privacyStatus: "private" | "unlisted" | "public";
  uploadStatus: string;
  embeddable?: boolean;
  license?: string;
  publicStatsViewable?: boolean;
  selfDeclaredMadeForKids?: boolean;
  /** Set when a person scheduled the video to go public in YouTube Studio. */
  publishAt?: string;
}

const VIDEOS_URL = "https://www.googleapis.com/youtube/v3/videos";

/** Null when the video no longer exists. */
export async function fetchVideoStatus(accessToken: string, id: string): Promise<VideoStatus | null> {
  const res = await fetch(`${VIDEOS_URL}?${new URLSearchParams({ part: "status", id })}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw await toError(res);
  const body = (await res.json()) as { items?: { status: VideoStatus }[] };
  return body.items?.[0]?.status ?? null;
}

/**
 * Only for clips, and only from the daily publishing step. YouTube replaces the
 * whole status, so the video's other settings are sent back unchanged.
 */
export async function makeVideoPublic(
  accessToken: string,
  id: string,
  current: VideoStatus,
): Promise<void> {
  const { embeddable, license, publicStatsViewable, selfDeclaredMadeForKids } = current;
  const res = await fetch(`${VIDEOS_URL}?part=status`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      id,
      status: {
        privacyStatus: "public",
        embeddable,
        license,
        publicStatsViewable,
        selfDeclaredMadeForKids,
      },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw await toError(res);
}
