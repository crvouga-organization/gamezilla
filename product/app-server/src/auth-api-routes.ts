import { apiRequestAsyncLocalStorage } from '@product/app-shared/request-scope';
import type { ServerEnv } from '@product/app-shared/server-env';
import { AuthApiRoutes } from '@product/auth-server/auth-routes';
import { settleAfterResponse } from './after-response';
import { notifyUserChannels } from './notify-user-channels';
import type { SaveAuthHintCache } from './resolve-save-auth';

export function buildAuthApiRoutes(
  env: Pick<ServerEnv, 'clock' | 'createId' | 'events'>,
  nextCheckpoint: () => string,
  authHintCache?: SaveAuthHintCache
) {
  return new AuthApiRoutes(
    env.clock,
    env.createId,
    (userIds, tables, readRows) => {
      const request = apiRequestAsyncLocalStorage.getStore();
      return settleAfterResponse(async () => {
        let rows: Awaited<ReturnType<NonNullable<typeof readRows>>>;
        try {
          rows = await readRows?.();
        } finally {
          await notifyUserChannels(userIds, 'auth-domain-write', {
            tables,
            ...(rows === undefined
              ? {}
              : { rows, checkpoint: nextCheckpoint() }),
            ...(request === undefined ? {} : { sql: request.sqlClient }),
            now: () => env.clock.now(),
            pubsub: env.events ?? undefined,
          });
        }
      });
    },
    {
      revocationPublisher: env.events ?? null,
      ...(authHintCache === undefined
        ? {}
        : {
            onAuthResolved: (request, auth) => {
              authHintCache.remember(request, auth);
            },
          }),
    }
  ).build();
}
