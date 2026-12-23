import type { ResolvedAdapterConfig } from '@pkgs/room-adapter-durable-object-shared-ts/adapter-base-types';
import type { DurableObjectInstanceState } from '@pkgs/room-adapter-durable-object-shared-ts/types';
import type { RoomServer } from '@pkgs/room-root-server-ts/room-server';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomModuleName,
  RoomState,
} from '@pkgs/room-root-shared-ts/types';

type Config<S extends RoomState, Env> = ResolvedAdapterConfig<
  S,
  RoomCommandPayload,
  RoomEvent,
  string,
  Env
>;

type Server<S extends RoomState> = RoomServer<
  S,
  RoomCommandPayload,
  RoomEvent,
  string
>;

export function createAuthorityTracker<S extends RoomState, Env>(
  ctx: DurableObjectInstanceState,
  config: Config<S, Env>,
  env: Env
) {
  const hasGrants = (
    moduleName: RoomModuleName,
    grants: readonly string[]
  ): boolean =>
    config.modulesByName.get(moduleName)?.connections.view?.(grants).mode ===
    'authority';

  const notify = (topic: string, online: boolean): Promise<void> => {
    const handler = config.onAuthorityChange;
    if (handler === undefined) return Promise.resolve();
    return handler(env, topic, online).catch(() => undefined);
  };

  return {
    hasGrants,
    lost: (topic: string): void => {
      ctx.waitUntil(notify(topic, false));
    },
    upgraded: async (
      moduleName: RoomModuleName,
      topic: string,
      grants: readonly string[]
    ): Promise<void> => {
      if (hasGrants(moduleName, grants)) await notify(topic, true);
    },
    detach: (
      server: Server<S> | undefined,
      connId: string,
      topic: string
    ): void => {
      if (server === undefined) return;
      const hadAuthority = server.hasAuthority();
      server.detach(connId);
      if (hadAuthority && !server.hasAuthority()) {
        ctx.waitUntil(notify(topic, false));
      }
    },
    restored: (servers: Iterable<Server<S>>): void => {
      for (const server of servers) {
        if (server.hasAuthority()) ctx.waitUntil(notify(server.topic, true));
      }
    },
  };
}
