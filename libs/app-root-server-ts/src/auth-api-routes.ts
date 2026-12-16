import type { ServerEnv } from '@libs/app-root-shared-ts/server-env';
import { AuthApiRoutes } from '@libs/auth-server-ts/auth-routes';
import { settleAfterResponse } from './after-response';
import { notifyUserChannels } from './notify-user-channels';

export function buildAuthApiRoutes(
  env: Pick<ServerEnv, 'clock' | 'createId' | 'events'>,
  nextCheckpoint: () => string
) {
  return new AuthApiRoutes(env.clock, env.createId, (userIds, tables, rows) =>
    settleAfterResponse(() =>
      notifyUserChannels(userIds, 'auth-domain-write', {
        tables,
        ...(rows === undefined ? {} : { rows, checkpoint: nextCheckpoint() }),
        pubsub: env.events ?? undefined,
      })
    )
  ).build();
}
