import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/auth/cron";
import { config } from "@/lib/config";
import { syncAllClips } from "@/lib/collection/run";

export const maxDuration = 300;

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!config.youtube.uploadsEnabled) {
    return NextResponse.json({ ok: true, enabled: false });
  }

  try {
    const summary = await syncAllClips();
    return NextResponse.json({ ok: true, enabled: true, ...summary });
  } catch (error) {
    console.error("Clip sync failed:", {
      name: error instanceof Error ? error.name : typeof error,
    });
    return NextResponse.json({ ok: false, error: "Clip sync failed" }, { status: 500 });
  }
}
