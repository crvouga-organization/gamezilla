import { present } from '@platform/assert-shared/present';
import type {
  Message,
  MessageNamespace,
} from '@platform/message-shared/message';
import type { MessageRouter } from '@platform/message-shared/router';
import type { ROOM_SERVICE_GRANT } from '@platform/room-shared/service-identity';
import type {
  HandleResult,
  RoomEffect,
  RoomModule,
  RoomState,
} from '@platform/room-shared/types';
import type { GameAutomation } from '@platform/turn-game-shared/game-automation';
import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import type {
  RegisteredGame,
  RegisteredTurnGame,
  TurnGames,
} from '@platform/turn-game-shared/game-rules';
import type { Random } from '@platform/uuid-shared/create-id';
import type { AppGrantKey } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import type { CapabilityMap } from './capability';
import { GamesRoomAttr } from './games';
import type { SpaceFeedProjector } from './space-feed';
import { SpaceMembersRoomAttr } from './space-members-messages';
import type { SpaceModeDefinition } from './space-mode';

export type GameRouterEntry<TCtx, TReturn> = {
  readonly namespace: MessageNamespace;
  readonly router: MessageRouter<RoomState, TCtx, TReturn>;
};

export function mergeGameRouterEntries<TCtx, TReturn>(
  entries: readonly GameRouterEntry<TCtx, TReturn>[]
): GameRouterEntry<TCtx, TReturn>[] {
  const byPrefix = new Map<string, GameRouterEntry<TCtx, TReturn>[]>();
  for (const entry of entries) {
    const group = byPrefix.get(entry.namespace.prefix) ?? [];
    group.push(entry);
    byPrefix.set(entry.namespace.prefix, group);
  }
  return [...byPrefix.values()].map((group) =>
    group.length === 1
      ? present(group[0], 'group[0]')
      : {
          namespace: present(group[0], 'group[0]').namespace,
          router: mergedRouter(group.map((entry) => entry.router)),
        }
  );
}

function mergedRouter<TCtx, TReturn>(
  routers: readonly MessageRouter<RoomState, TCtx, TReturn>[]
): MessageRouter<RoomState, TCtx, TReturn> {
  const handling = (msg: Message) => {
    const found = routers.filter((router) => router.has(msg));
    if (found.length > 1)
      throw new Error(
        `${msg.type} is handled by more than one game router — one module owns each message`
      );
    return found[0];
  };
  const merged: MessageRouter<RoomState, TCtx, TReturn> = {
    on() {
      throw new Error('a merged game router takes no further handlers');
    },
    dispatch(state, ctx, msg, fallback) {
      const router = handling(msg);
      return router === undefined
        ? fallback(state, ctx, msg)
        : router.dispatch(state, ctx, msg, fallback);
    },
    has: (msg) => handling(msg) !== undefined,
  };
  return merged;
}

export type GameCommandContext = {
  readonly identity: string;
  readonly ts: number;
  readonly madeAt?: number;
  readonly commandId: string;
  readonly random: Random;
  readonly authority: boolean;
};

export function commandMadeAt(
  ctx: Pick<GameCommandContext, 'madeAt' | 'ts'>
): number {
  return ctx.madeAt ?? ctx.ts;
}

export type SharedGameModule = {
  readonly id: string;
  readonly bind: (rules: TurnGames) => GameDefinition;
};

export type GameOwnRoom = {
  readonly commandRouters: readonly GameRouterEntry<
    GameCommandContext,
    HandleResult
  >[];
  readonly eventRouters: readonly GameRouterEntry<void, RoomState>[];
  readonly initialState?: () => RoomState;
};

export type GroupedSaves = NonNullable<
  RoomModule<RoomState, Message, Message, string>['groupedSaves']
>;

export type HeldGame = {
  readonly game: string | null;
  readonly screen: string;
};

export type GameDefinition = GameOwnRoom & {
  readonly id: string;
  readonly automation?: GameAutomation<never>;
  readonly turnGame?: RegisteredTurnGame;
  readonly puzzlePacks?: PuzzlePacks;
  readonly registration?: RegisteredGame;
  readonly createRuntime?: NonNullable<
    RoomModule<RoomState, Message, Message, string>['live']
  >['start'];
  readonly sharedModules?: readonly SharedGameModule[];
  readonly matchRooms?: readonly RoomModule<
    RoomState,
    Message,
    Message,
    string
  >[];
  readonly recoverLocalEffects?: (state: RoomState) => readonly RoomEffect[];
  readonly startScheduledCommand?: (
    state: RoomState,
    payload: Message,
    turn: {
      at: number;
      random: Random;
      complete: (command: Message | null) => void;
    }
  ) => (() => void) | null;
  readonly prepareLocalCommand?: (
    state: RoomState,
    payload: Message,
    now: number,
    random: Random
  ) => Message;
  readonly audience?: (event: Message) => readonly string[] | null;
  readonly groupedSaves?: GroupedSaves;
  readonly recoverEffects: (state: RoomState) => readonly RoomEffect[];
  readonly availabilityChange?: RoomModule<
    RoomState,
    Message,
    Message,
    string
  >['connections']['availabilityChange'];
  readonly reactToSpaceEvent?: (
    state: RoomState,
    ctx: GameCommandContext,
    event: Message
  ) => HandleResult | null;
  readonly holdsSpace?: (state: RoomState) => HeldGame | null;
  readonly feed?: SpaceFeedProjector;
  readonly permissionForCommand?: (
    command: Message,
    topic: string
  ) => {
    readonly key: AppGrantKey | typeof ROOM_SERVICE_GRANT;
    readonly reason: string;
  } | null;
};

export type GameClientMode = {
  readonly emblem?: 'duel' | 'four-way' | 'hill';
  readonly game: string;
  readonly name: string;
};

export type GameQuickActionKind =
  | 'puzzle-feed'
  | 'puzzle-packs'
  | 'matchmaking'
  | 'vs-bot'
  | 'vs-human'
  | 'puzzle-build'
  | 'learn';

export type GameClientAction = {
  readonly kind: GameQuickActionKind;
  readonly screen: string;
  readonly featured?: boolean;
  readonly requiresConnection?: boolean;
};

export type GameClientDefinition = {
  readonly presentation?: GamePresentation<JSX.Element>;
  readonly id: string;
  readonly title: string;
  readonly caption?: string;
  readonly players?: number;
  readonly bots: boolean;
  readonly family?: string;
  readonly mode?: GameClientMode;
  readonly actions?: readonly GameClientAction[];
  readonly capabilities?: CapabilityMap | undefined;
  readonly modes?: readonly SpaceModeDefinition[] | undefined;
  readonly offlineDisabledModes?: ReadonlySet<string> | undefined;
  readonly preloadMenu?: () => Promise<unknown>;
  readonly SessionEffects?: () => JSX.Element;
};

export function gameRoomMembers(state: RoomState) {
  return SpaceMembersRoomAttr.seats.from(state);
}
export function activeGameId(state: RoomState) {
  return GamesRoomAttr.selected.from(state);
}
