import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';

const PLACED_ROUND_HOST = 'scheduled.internal';

export function isPlacedRound(request: Request): boolean {
  return new URL(request.url).hostname === PLACED_ROUND_HOST;
}

export async function runNearDatabase(
  env: Pick<ApiWorkerEnv, 'SELF'>,
  runHere: () => Promise<void>
): Promise<void> {
  if (env.SELF === undefined) return runHere();
  const response = await env.SELF.fetch(
    new Request(`https://${PLACED_ROUND_HOST}/api/scheduled-round`, {
      method: 'POST',
    })
  );
  if (!response.ok)
    throw new Error(`The scheduled round answered HTTP ${response.status}`);
}
