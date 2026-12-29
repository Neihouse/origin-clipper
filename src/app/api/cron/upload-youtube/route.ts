import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/auth/cron";
import { config } from "@/lib/config";
import { runYoutubeUploads } from "@/lib/youtube/upload";

export const maxDuration = 300;

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!config.youtube.uploadsEnabled) {
    return NextResponse.json({ ok: true, enabled: false });
  }

  try {
    const summary = await runYoutubeUploads();
    if (summary.blocked || summary.failed || summary.manualReview) {
      console.error("YouTube uploads need attention:", summary);
    } else {
      console.log("YouTube uploads:", summary);
    }
    return NextResponse.json({ ok: true, enabled: true, ...summary });
  } catch (error) {
    console.error("YouTube upload worker failed:", {
      name: error instanceof Error ? error.name : typeof error,
    });
    return NextResponse.json({ ok: false, error: "YouTube upload failed" }, { status: 500 });
  }
}
