/**
 * Whether these bytes are an MP4 file. Twitch labels some real clip downloads
 * `binary/octet-stream`, and an expired link can answer 200 with an error page,
 * so the content itself is the only reliable check.
 */
export function isMp4(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && String.fromCharCode(...bytes.subarray(4, 8)) === "ftyp";
}
