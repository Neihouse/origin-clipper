import { fetchOfficialClipDownload } from "./official-clip-download";
import { fetchClipSourceVideoUrl } from "./unofficial-clip-video";

/**
 * Source video for the Instagram/Facebook publish path. Uses Twitch's official
 * download and falls back to the older unofficial lookup, so that path keeps
 * working until the channel has granted the download permission.
 */
export async function resolveClipVideoUrl(clipId: string): Promise<string> {
  try {
    const official = await fetchOfficialClipDownload(clipId);
    const url = official.landscapeUrl ?? official.portraitUrl;
    if (url) return url;
  } catch (error) {
    console.warn("Official Twitch clip download unavailable; using the fallback:", {
      message: error instanceof Error ? error.message : "unknown error",
    });
  }
  return (await fetchClipSourceVideoUrl(clipId)).videoUrl;
}
