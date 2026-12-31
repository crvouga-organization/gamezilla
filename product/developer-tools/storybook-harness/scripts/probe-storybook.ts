// @io-wall-ok network
import { wallTimeoutSignal } from '@platform/clock-shared/wall-timers';

type ProbeRequest = (
  url: string,
  init: { signal: AbortSignal }
) => Promise<Response>;

export async function probeStorybook(
  url: string,
  timeoutMs: number,
  request: ProbeRequest = fetch
): Promise<true | string> {
  try {
    const response = await request(url, {
      signal: wallTimeoutSignal(timeoutMs),
    });
    await response.body?.cancel().catch(() => undefined);
    return response.ok ? true : `HTTP ${response.status}`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
