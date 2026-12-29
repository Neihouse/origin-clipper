import { describe, expect, it } from "vitest";
import { isMp4 } from "./mp4";

describe("isMp4", () => {
  it("accepts an MP4 header and refuses error pages and empty files", () => {
    expect(isMp4(new TextEncoder().encode("\0\0\0\x20ftypisom...."))).toBe(true);
    expect(isMp4(new TextEncoder().encode("<html>Access denied</html>"))).toBe(false);
    expect(isMp4(new Uint8Array())).toBe(false);
  });
});
