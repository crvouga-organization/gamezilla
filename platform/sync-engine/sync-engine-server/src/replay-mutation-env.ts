import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import type {
  ContentRules,
  MutationEnv,
  MutationRegistry,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';

type ReplayEnvDeps = {
  readonly auth: {
    readonly synthetic?: boolean;
    readonly actorId: string;
    readonly deviceId: string;
    readonly accountId: string | null;
    readonly isAnon: boolean;
    readonly authenticatedAtMs?: number;
  };
  readonly createId: CreateId;
  readonly now: () => number;
  readonly turnGames?: TurnGames;
  readonly rooms?: RoomServicePort;
  readonly contentRulesAt?: (atMs: number) => ContentRules;
};

export function buildReplayMutationEnv(args: {
  readonly deps: ReplayEnvDeps;
  readonly mutation: NonNullable<MutationRegistry[string]>;
  readonly serverNowMs: number;
  readonly clampedClientMs: number;
}): MutationEnv {
  const { deps, mutation, serverNowMs, clampedClientMs } = args;
  return {
    ...(deps.auth.synthetic === undefined
      ? {}
      : { synthetic: deps.auth.synthetic }),
    actorId: deps.auth.actorId,
    deviceId: deps.auth.deviceId,
    accountId: deps.auth.accountId,
    isAnon: deps.auth.isAnon,
    now: () => new Date(clampedClientMs),
    createId: deps.createId,
    serverNow: () => new Date(deps.now()),
    ...(deps.auth.authenticatedAtMs === undefined
      ? {}
      : { authenticatedAtMs: deps.auth.authenticatedAtMs }),
    ...(deps.turnGames === undefined ? {} : { turnGames: deps.turnGames }),
    ...(deps.rooms === undefined ? {} : { rooms: deps.rooms }),
    ...(deps.contentRulesAt === undefined
      ? {}
      : {
          contentRules: deps.contentRulesAt(
            mutation.contentRulesTime === 'replayed'
              ? serverNowMs
              : clampedClientMs
          ),
        }),
  };
}
