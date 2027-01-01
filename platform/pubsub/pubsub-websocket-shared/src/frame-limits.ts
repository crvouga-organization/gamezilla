export const MAX_CLIENT_FRAME_BYTES = 64 * 1024;
export const MAX_MUX_SYNC_BYTES = 32 * 1024;
export const MAX_MUX_TELEMETRY_BYTES = 4 * 1024;
export const MAX_MUX_REBIND_BYTES = 8 * 1024;
const UTF8_ENCODER = new TextEncoder();

export function frameBytesAtMost(raw: string, limit: number): boolean {
  if (raw.length > limit) return false;
  if (raw.length * 3 <= limit) return true;
  return UTF8_ENCODER.encode(raw).byteLength <= limit;
}
