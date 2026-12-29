import { config } from "@/lib/config";
import { getAppAccessToken } from "./client";

export interface OfficialClipDownload {
  landscapeUrl: string | null;
  portraitUrl: string | null;
}

interface ClipDownloadsResponse {
  data?: {
    clip_id: string;
    landscape_download_url: string | null;
    portrait_download_url: string | null;
  }[];
}

/**
 * Helix "Get Clips Download". Needs the broadcaster to have authorized this
 * Twitch app once with `channel:manage:clips` (README "Twitch download
 * permission"); after that the ordinary app token works. The URLs are
 * temporary, so use them straight away.
 */
export async function fetchOfficialClipDownload(clipId: string): Promise<OfficialClipDownload> {
  const token = await getAppAccessToken();
  const params = new URLSearchParams({
    editor_id: config.twitch.broadcasterId,
    broadcaster_id: config.twitch.broadcasterId,
    clip_id: clipId,
  });
  const res = await fetch(`https://api.twitch.tv/helix/clips/downloads?${params}`, {
    headers: { Authorization: `Bearer ${token}`, "Client-Id": config.twitch.clientId },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const hint =
      res.status === 401 || res.status === 403
        ? " The channel may not have granted this app channel:manage:clips yet."
        : "";
    throw new Error(`Twitch clip download request failed: ${res.status}.${hint}`);
  }
  const json = (await res.json()) as ClipDownloadsResponse;
  const entry = json.data?.find((item) => item.clip_id === clipId);
  if (!entry || (!entry.landscape_download_url && !entry.portrait_download_url)) {
    throw new Error("Twitch returned no download for this clip.");
  }
  return {
    landscapeUrl: entry.landscape_download_url,
    portraitUrl: entry.portrait_download_url,
  };
}
