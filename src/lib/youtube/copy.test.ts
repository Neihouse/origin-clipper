import { describe, expect, it } from "vitest";
import { buildYoutubeCopy, parseEpisode } from "./copy";

const base = {
  clipTitle: "P10",
  creatorName: "c1deejay",
  clipCreatedAt: new Date("2026-12-12T04:30:00Z"),
};

describe("parseEpisode", () => {
  it.each([
    ["ORIGIN: EP 051 -Joe Lanzon and Neihouse", "051", "Joe Lanzon and Neihouse"],
    ["Origin 50 : Pat Jensen, AL7X, Grinch", "050", "Pat Jensen, AL7X, Grinch"],
    ["ORIGIN EP 049. -C1 , Kimber, Poppy T", "049", "C1, Kimber, Poppy T"],
    ["ORIGIN: 047 - SOLUX , DJ NATI, BENU", "047", "SOLUX, DJ NATI, BENU"],
    ["Primordial Groove ORIGIN: 043", "043", ""],
    ["Primordial Groove : Origin 12 with Neihouse , Sir Slush-A-Lot", "012", "Neihouse, Sir Slush-A-Lot"],
  ])("reads %s", (title, episode, artists) => {
    expect(parseEpisode(title)).toEqual({ episode, artists });
  });

  it("returns null when there is no episode", () => {
    expect(parseEpisode("Friday warmup")).toBeNull();
  });
});

describe("buildYoutubeCopy", () => {
  it("leads with the episode and artists", () => {
    const copy = buildYoutubeCopy({
      ...base,
      vod: { title: "ORIGIN EP 049. -C1 , Kimber, Poppy T", createdAt: new Date("2026-12-12T03:00:00Z") },
    });
    expect(copy.title).toBe("ORIGIN 049 ⚡️ | C1, Kimber, Poppy T | P10");
    // Friday evening Pacific is already Saturday in UTC.
    expect(copy.description).toContain("Dec 11, 2026");
  });

  it("uses the Pacific date when the VOD is gone", () => {
    expect(buildYoutubeCopy({ ...base, vod: null }).title).toBe("ORIGIN ⚡️ | Dec 11, 2026 | P10");
  });

  it("does not call a clip from another show ORIGIN", () => {
    const old = { ...base, clipCreatedAt: new Date("2025-04-05T04:00:00Z") };
    expect(buildYoutubeCopy({ ...old, vod: null }).title).toBe("Primordial Groove ⚡️ | Apr 4, 2025 | P10");
    const other = { title: "BPM Fridays", createdAt: base.clipCreatedAt };
    expect(buildYoutubeCopy({ ...base, vod: other }).title).toContain("Primordial Groove ⚡️");
  });

  it("stays within 100 characters, keeps the clip label and drops angle brackets", () => {
    const { title, description } = buildYoutubeCopy({
      ...base,
      clipTitle: "<b>P10</b>",
      vod: { title: `ORIGIN 049 - ${"Very Long Artist Name, ".repeat(10)}`, createdAt: base.clipCreatedAt },
    });
    expect(title.length).toBeLessThanOrEqual(100);
    expect(title.endsWith("| bP10/b")).toBe(true);
    expect(title + description).not.toMatch(/[<>]/);
  });
});
