/**
 * One-time YouTube sign-in. Opens a local callback, asks Google for upload
 * access, shows which channel was chosen, and saves the refresh token to
 * .env.local without printing it.
 *
 *   npm run youtube:auth -- --client=/path/to/client_secret.json --vercel
 *
 * --client reads the file Google offers when you create the OAuth client.
 * --vercel also stores the values in the linked Vercel project (production).
 */
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local", quiet: true });

const SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  // Confirms the right channel was picked, and lets the daily step make clips public.
  "https://www.googleapis.com/auth/youtube.force-ssl",
];

function saveEnv(name: string, value: string) {
  const path = ".env.local";
  const current = existsSync(path) ? readFileSync(path, "utf8") : "";
  const kept = current.split("\n").filter((line) => !line.startsWith(`${name}=`));
  while (kept.at(-1) === "") kept.pop();
  writeFileSync(path, `${[...kept, `${name}="${value}"`].join("\n")}\n`, { mode: 0o600 });
}

/** Passes the value on stdin so it never shows up in the process list. */
function saveToVercel(name: string, value: string) {
  const result = spawnSync("vercel", ["env", "add", name, "production", "--sensitive", "--force"], {
    input: value,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`Could not save ${name} to Vercel. Check "vercel login" and "vercel link".`);
  }
  console.log(`Saved ${name} to Vercel.`);
}

function readClient(): { clientId?: string; clientSecret?: string } {
  const path = process.argv.find((arg) => arg.startsWith("--client="))?.slice("--client=".length);
  if (!path) {
    return {
      clientId: process.env.YOUTUBE_CLIENT_ID,
      clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
    };
  }
  const file = JSON.parse(readFileSync(path, "utf8")) as {
    installed?: { client_id: string; client_secret: string };
  };
  if (!file.installed) throw new Error("That file is not for a Desktop app OAuth client.");
  saveEnv("YOUTUBE_CLIENT_ID", file.installed.client_id);
  saveEnv("YOUTUBE_CLIENT_SECRET", file.installed.client_secret);
  return { clientId: file.installed.client_id, clientSecret: file.installed.client_secret };
}

async function main() {
  const { clientId, clientSecret } = readClient();
  if (!clientId || !clientSecret) {
    throw new Error("Add YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET to .env.local first.");
  }

  const state = randomBytes(16).toString("hex");
  const verifier = randomBytes(32).toString("base64url");
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const consent = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  consent.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent select_account",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  console.log(`Open this link and choose the primordial groove channel:\n\n${consent}\n`);

  const code = await new Promise<string>((resolve, reject) => {
    server.on("request", (req, res) => {
      const params = new URL(req.url ?? "/", redirectUri).searchParams;
      if (params.get("state") !== state) {
        res.writeHead(404).end();
        return;
      }
      res.end("You can close this tab and go back to the terminal.");
      const value = params.get("code");
      if (value) resolve(value);
      else reject(new Error(`Google sign-in was not completed: ${params.get("error")}`));
    });
  }).finally(() => {
    server.close();
    server.closeIdleConnections();
  });

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }).toString(),
  });
  if (!tokenRes.ok) throw new Error(`Google token exchange failed: ${tokenRes.status}`);
  const tokens = (await tokenRes.json()) as { access_token: string; refresh_token?: string };
  if (!tokens.refresh_token) throw new Error("Google did not return a refresh token. Run this again.");

  const channelRes = await fetch(
    "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
    { headers: { Authorization: `Bearer ${tokens.access_token}` } },
  );
  if (!channelRes.ok) throw new Error(`Could not read the channel: ${channelRes.status}`);
  const channel = ((await channelRes.json()) as { items?: { id: string; snippet: { title: string } }[] })
    .items?.[0];
  if (!channel) throw new Error("That Google account has no YouTube channel. Nothing was saved.");

  saveEnv("YOUTUBE_REFRESH_TOKEN", tokens.refresh_token);
  console.log(`Connected to "${channel.snippet.title}" (${channel.id}). Token saved to .env.local.`);
  if (process.argv.includes("--vercel")) {
    saveToVercel("YOUTUBE_CLIENT_ID", clientId);
    saveToVercel("YOUTUBE_CLIENT_SECRET", clientSecret);
    saveToVercel("YOUTUBE_REFRESH_TOKEN", tokens.refresh_token);
  }
  console.log("If that is the wrong channel, run this again and choose the other one.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
