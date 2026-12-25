import type { ServiceBinding } from '@libs/app-root-shared-ts/env';

export const PLACED_ROUND_STATUS = 205;
const PLACED_ROUND_URL = 'https://scheduled.internal/api/scheduled-round';

export function isPlacedRoundRequest(request: Request): boolean {
  return request.method === 'POST' && request.url === PLACED_ROUND_URL;
}

export async function runRoundInPlacedFetch(
  self: ServiceBinding
): Promise<void> {
  const response = await self.fetch(
    new Request(PLACED_ROUND_URL, { method: 'POST' })
  );
  await response.body?.cancel();
  if (!response.ok)
    throw new Error(`Scheduled round failed with HTTP ${response.status}`);
}
