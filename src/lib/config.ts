function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/**
 * Central, lazy accessor for environment configuration. Values are read via
 * getters (not resolved eagerly) so importing this module never throws —
 * Next.js evaluates route modules during `next build`, before real env vars
 * are necessarily available.
 */
export const config = {
  twitch: {
    get clientId() {
      return required("TWITCH_CLIENT_ID");
    },
    get clientSecret() {
      return required("TWITCH_CLIENT_SECRET");
    },
    get broadcasterLogin() {
      return required("TWITCH_BROADCASTER_LOGIN");
    },
    get broadcasterId() {
      return required("TWITCH_BROADCASTER_ID");
    },
  },
  cron: {
    get secret() {
      return required("CRON_SECRET");
    },
  },
  admin: {
    get passwordHash() {
      return required("ADMIN_PASSWORD_HASH");
    },
    get sessionSecret() {
      return required("SESSION_SECRET");
    },
  },
  status: {
    get apiKey() {
      return required("STATUS_API_KEY");
    },
  },
  collection: {
    get windowDays() {
      return Number(process.env.COLLECTION_WINDOW_DAYS ?? 7);
    },
    get topClipLimit() {
      return Number(process.env.TOP_CLIP_LIMIT ?? 5);
    },
  },
  meta: {
    get pageId() {
      return required("META_PAGE_ID");
    },
    get igUserId() {
      return required("META_IG_USER_ID");
    },
    get pageAccessToken() {
      return required("META_PAGE_ACCESS_TOKEN");
    },
    get graphApiVersion() {
      return process.env.META_GRAPH_API_VERSION || "v21.0";
    },
  },
  blob: {
    get readWriteToken() {
      return required("BLOB_READ_WRITE_TOKEN");
    },
    get retentionDays() {
      const value = Number(process.env.VIDEO_ASSET_RETENTION_DAYS ?? 7);
      if (!Number.isInteger(value) || value < 1 || value > 30) {
        throw new Error("VIDEO_ASSET_RETENTION_DAYS must be an integer from 1 to 30");
      }
      return value;
    },
  },
  youtube: {
    /** Off unless explicitly "true", so deploying the code uploads nothing by itself. */
    get uploadsEnabled() {
      return process.env.YOUTUBE_UPLOADS_ENABLED === "true";
    },
    get clientId() {
      return required("YOUTUBE_CLIENT_ID");
    },
    get clientSecret() {
      return required("YOUTUBE_CLIENT_SECRET");
    },
    get refreshToken() {
      return required("YOUTUBE_REFRESH_TOKEN");
    },
    get batchSize() {
      const value = Number(process.env.YOUTUBE_BATCH_SIZE ?? 4);
      if (!Number.isInteger(value) || value < 1 || value > 20) {
        throw new Error("YOUTUBE_BATCH_SIZE must be an integer from 1 to 20");
      }
      return value;
    },
    /** Clips made public per day. 0 (the default) keeps everything private. */
    get publishPerDay() {
      const value = Number(process.env.YOUTUBE_PUBLISH_PER_DAY || 0);
      if (!Number.isInteger(value) || value < 0 || value > 10) {
        throw new Error("YOUTUBE_PUBLISH_PER_DAY must be an integer from 0 to 10");
      }
      return value;
    },
  },
  insights: {
    get refreshWindowDays() {
      return Number(process.env.INSIGHTS_REFRESH_WINDOW_DAYS ?? 14);
    },
    get batchSize() {
      return Number(process.env.INSIGHTS_BATCH_SIZE ?? 20);
    },
  },
};
