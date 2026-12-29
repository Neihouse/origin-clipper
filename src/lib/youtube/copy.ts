export interface YoutubeCopyInput {
  clipTitle: string;
  creatorName: string;
  clipCreatedAt: Date;
  vod: { title: string; createdAt: Date } | null;
}

const MAX_TITLE = 100;
const ORIGIN_START = new Date("2026-01-01T08:00:00Z");

/** YouTube rejects angle brackets in titles and descriptions. */
function clean(text: string): string {
  return text.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
}

function truncate(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("").trimEnd()}…`;
}

function pacificDate(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

/** Reads "ORIGIN: EP 051 -Joe Lanzon and Neihouse" as episode 051 plus its artists. */
export function parseEpisode(vodTitle: string): { episode: string; artists: string } | null {
  const match = clean(vodTitle).match(/\borigin\b[\s:.#-]*(?:ep(?:isode)?\b[\s.:#-]*)?(\d{1,4})\b(.*)$/i);
  if (!match?.[1]) return null;
  const artists = (match[2] ?? "")
    .replace(/^[\s:.,|⚡️-]+/u, "")
    .replace(/^with\s+/i, "")
    .replace(/\s+,/g, ",")
    .trim();
  return { episode: match[1].padStart(3, "0"), artists };
}

/**
 * Deterministic YouTube title and description. Clip titles are often shorthand
 * ("P10"), so the title leads with the episode and artists from the source VOD,
 * or with the date once Twitch has deleted that VOD.
 */
export function buildYoutubeCopy(input: YoutubeCopyInput): { title: string; description: string } {
  const episode = input.vod ? parseEpisode(input.vod.title) : null;
  const label = clean(input.clipTitle) || "Clip";
  const date = pacificDate(input.vod?.createdAt ?? input.clipCreatedAt);

  // ORIGIN began in 2026. Never label a clip from another show as ORIGIN.
  const isOrigin = input.vod
    ? /\borigin\b/i.test(input.vod.title)
    : input.clipCreatedAt >= ORIGIN_START;
  const show = isOrigin ? "ORIGIN" : "Primordial Groove";
  const lead = episode ? `ORIGIN ${episode.episode} ⚡️` : `${show} ⚡️ | ${date}`;
  const suffix = ` | ${truncate(label, 40)}`;
  const middle = episode?.artists ? ` | ${episode.artists}` : "";
  const title = `${truncate(`${lead}${middle}`, MAX_TITLE - Array.from(suffix).length)}${suffix}`;

  const description = [
    episode
      ? `A clip from ORIGIN ${episode.episode}, streamed live ${date}.`
      : input.vod
        ? `A clip from ${show}, streamed live ${date}.`
        : `A clip from ${show}, clipped ${date}.`,
    ...(episode?.artists ? [`Featuring: ${episode.artists}`] : []),
    `Clip: ${label} (clipped by ${clean(input.creatorName)})`,
    "",
    "ORIGIN is a weekly live broadcast from Primordial Groove, every Friday 7–10PM Pacific.",
    "Watch live: https://www.twitch.tv/primordial_groove",
  ].join("\n");

  return { title, description };
}
