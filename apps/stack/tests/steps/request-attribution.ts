import type { SignedInRequests } from '@product/infra-observability-server/trail-probes';
import { eventually } from './define';

export async function attributionOfOwnRequest(
  probe: {
    readonly ask: () => Promise<unknown>;
    readonly read: () => Promise<SignedInRequests>;
  },
  wait: Parameters<typeof eventually>[1]
): Promise<SignedInRequests> {
  await probe.ask();
  let seen: SignedInRequests = { answered: 0, nameless: 0 };
  await eventually(async () => {
    seen = await probe.read();
    return seen.answered > 0;
  }, wait);
  return seen;
}
