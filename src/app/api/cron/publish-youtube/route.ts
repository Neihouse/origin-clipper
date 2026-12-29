import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/auth/cron";
import { config } from "@/lib/config";
import { runYoutubePublishing } from "@/lib/youtube/publish";

export const maxDuration = 120;

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    if (config.youtube.publishPerDay === 0) {
      return NextResponse.json({ ok: true, enabled: false });
    }
    const summary = await runYoutubePublishing();
    console.log("YouTube publishing:", summary);
    return NextResponse.json({ ok: true, enabled: true, ...summary });
  } catch (error) {
    console.error("YouTube publishing failed:", {
      message: error instanceof Error ? error.message : "unknown error",
    });
    return NextResponse.json({ ok: false, error: "YouTube publishing failed" }, { status: 500 });
  }
}
