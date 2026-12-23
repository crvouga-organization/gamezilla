import type { Logger } from '@pkgs/logger-shared-ts/logger';

export const PAYLOAD_MAX_BYTES = 32 * 1024;

function stringifyJson(value: unknown): string | undefined {
  return JSON.stringify(value);
}

export function encodePayload(data: unknown): string {
  let encoded: string | undefined;
  try {
    encoded = stringifyJson(data);
  } catch (cause) {
    throw new Error('Payload is not JSON-serializable', { cause });
  }
  if (encoded === undefined) {
    throw new Error('Payload is not JSON-serializable');
  }
  const bytes = new TextEncoder().encode(encoded).byteLength;
  if (bytes > PAYLOAD_MAX_BYTES) {
    throw new Error(
      `Payload exceeds ${String(PAYLOAD_MAX_BYTES)} bytes (got ${String(bytes)})`
    );
  }
  return encoded;
}

export function decodePayload(raw: string, logger: Logger): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    logger.warn('malformed payload dropped');
    return undefined;
  }
}
