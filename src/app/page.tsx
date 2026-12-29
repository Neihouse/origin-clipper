import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "origin-clipper",
  description: "Primordial Groove's in-house tool for its own ORIGIN livestream clips.",
};

/** Public description of the app. Must never show clips or anything from the review queue. */
export default async function HomePage() {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (token && (await verifySessionToken(token))) redirect("/admin/clips");

  return (
    <main className="public-page">
      <h1>origin-clipper</h1>
      <p>
        origin-clipper is Primordial Groove&rsquo;s in-house tool for clips from ORIGIN, its
        weekly DJ livestream on Twitch.
      </p>
      <h2>What it does</h2>
      <ul>
        <li>Collects clips from Primordial Groove&rsquo;s own Twitch channel.</li>
        <li>
          Uploads those clips to Primordial Groove&rsquo;s own YouTube channel and publishes a few of
          them each day.
        </li>
        <li>
          Lets the channel owner review clips and publish the ones they choose to Primordial
          Groove&rsquo;s Instagram and Facebook.
        </li>
      </ul>
      <p>
        It is only for Primordial Groove&rsquo;s own accounts. There is no public sign-up, and
        nobody else can connect an account.
      </p>
      <p className="public-links">
        <Link href="/privacy">Privacy policy</Link>
        <Link href="/login">Owner sign-in</Link>
      </p>
    </main>
  );
}
