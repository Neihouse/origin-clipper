import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy policy | origin-clipper",
  description: "What origin-clipper accesses, stores and shares.",
};

export default function PrivacyPage() {
  return (
    <main className="public-page">
      <h1>Privacy policy</h1>
      <p className="public-meta">origin-clipper, run by Primordial Groove. Updated December 28, 2026.</p>
      <p>
        origin-clipper is an in-house tool. It connects only to Primordial Groove&rsquo;s own
        Twitch, YouTube, Instagram and Facebook accounts, and has no public sign-up.
      </p>

      <h2>Google and YouTube data</h2>
      <p>
        origin-clipper uses YouTube API Services. When the channel owner approves access, it
        asks Google for two permissions:
      </p>
      <ul>
        <li>
          <strong>Upload videos,</strong> to add Primordial Groove&rsquo;s own Twitch clips and streams
          to its YouTube channel.
        </li>
        <li>
          <strong>Manage YouTube videos,</strong> to confirm that the right channel was connected,
          check which videos are already there, and make uploaded clips public.
        </li>
      </ul>
      <p>
        It stores the access credential Google issues, kept as a protected setting with its
        hosting provider, and the ID and upload status of each video it uploads. It does not
        read viewers&rsquo; data, comments or watch history.
      </p>
      <p>
        Google data is used only to upload and publish these videos. It is not sold, used for advertising, used
        to train AI models, or shared with anyone except the service providers that host the app
        and its database. origin-clipper&rsquo;s use of information received from Google APIs
        follows the{" "}
        <a href="https://developers.google.com/terms/api-services-user-data-policy">
          Google API Services User Data Policy
        </a>
        , including its Limited Use requirements.
      </p>
      <p>
        The owner can remove access at any time in{" "}
        <a href="https://myaccount.google.com/permissions">Google Account permissions</a>. Use of
        YouTube is also covered by the{" "}
        <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a> and the{" "}
        <a href="https://policies.google.com/privacy">Google Privacy Policy</a>.
      </p>

      <h2>Twitch, Instagram and Facebook data</h2>
      <p>
        From Twitch, it stores details of clips made on Primordial Groove&rsquo;s channel, such as
        the title, date, view count and the public name of the person who made the clip. When the
        owner publishes a clip to Instagram or Facebook, it stores the post&rsquo;s ID, link,
        status and performance numbers.
      </p>

      <h2>Visitors to this site</h2>
      <p>
        These public pages set no cookies and use no analytics. Signing in sets one cookie that
        keeps the owner signed in for up to 14 days. IP addresses are used briefly to limit
        repeated sign-in attempts, and the hosting provider may keep standard request logs.
      </p>

      <h2>Keeping and deleting data</h2>
      <p>
        Clip and upload records are kept while the tool is in use. Deleting them, or asking what
        is stored about you, is done by messaging Primordial Groove through its{" "}
        <a href="https://www.twitch.tv/primordial_groove">Twitch channel</a>.
      </p>

      <p className="public-links">
        <Link href="/">About origin-clipper</Link>
      </p>
    </main>
  );
}
