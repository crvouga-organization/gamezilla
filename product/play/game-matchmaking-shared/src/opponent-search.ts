import { present } from '@platform/assert-shared/present';
import { asKeywordRecord } from '@platform/keyword-shared/keyword';
import { SearchCommands } from '@platform/matchmaking-sql-shared/search-commands';
import { Outbox } from '@platform/outbox-shared/outbox';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import {
  gameSides,
  requireTurnGames,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { replayOpponentSearchReceipt } from '@product/game-matchmaking-search-shared/opponent-search-receipt';
import { isMonitorAccount } from '@product/game-matchmaking-search-shared/ready-opponent-pools';
import {
  OPPONENT_POOL_KEY,
  OPPONENT_RATING_KEY,
  OPPONENT_SEARCH_FORMULAS,
  OPPONENT_SEARCH_SCHEMA,
  OPPONENT_TIME_CONTROL_KEY,
  opponentPool,
} from '@product/game-matchmaking-search-shared/search-config';
import { ledgerTimeMs } from '@product/permissions-shared/ledger-time';
import { requireMatchedGameLimitsInMutation } from '@product/permissions-shared/matched-game-allowance';
import {
  type MutationPermissionSnapshot,
  readMutationPermissionSnapshot,
  requireInMutationSnapshot,
} from '@product/permissions-shared/mutation-permission-snapshot';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { MultiplayerGameRepository } from './game-repository';
import type { MultiplayerGame } from './game-state';
import type { MatchChoice } from './match-choice';
import {
  OPPONENT_STAKES_KEY,
  offeredMatchChoices,
  type PlayStakes,
  stakesOf,
} from './match-choice';
import { computerPlays } from './match-turn-limit';
import {
  claimStandaloneDeviceControl,
  type MultiplayerControlArgs,
  type PreparedSearchDevice,
  readStandaloneDeviceControl,
  requireMultiplayerDeviceControl,
} from './multiplayer-device-control';
import {
  type MultiplayerSpaceScope,
  multiplayerSpaceScope,
  requireMultiplayerSpaceScope,
} from './multiplayer-space-access';
import { OpponentRequested } from './opponent-requested';
import { publishMatchGame } from './publish-match-game';
import { searchRating } from './rating-repository';
import {
  readSearchGateGames,
  reconcileLiveGames,
  type SearchGateGame,
  utcDayStartMs,
} from './reconcile-live-games';
import {
  projectOpponentSearch,
  writeStartedOpponentSearchProjection,
} from './search-projection';

type SearchInput = MultiplayerControlArgs & {
  readonly requestId: string;
  readonly timeControl: string;
  readonly stakes?: PlayStakes | undefined;
  readonly spaceId?: string | undefined;
};

function requireOfferedMatchChoice(id: string, rules: TurnGames): MatchChoice {
  const control =
    offeredMatchChoices(rules).find((offered) => offered.id === id) ?? null;
  if (control === null)
    throw new MutationError(
      'CHESS_TIME_CONTROL_NOT_OFFERED',
      `${id} is not an offered time control.`
    );
  return control;
}

function alreadyLooking(): MutationError {
  return new MutationError(
    'CHESS_ALREADY_LOOKING',
    'You are already looking for an opponent.'
  );
}

type ProjectedWait = {
  readonly search_id: string;
  readonly lease_until_ms: number | null;
};

function isWholeRating(value: unknown): value is number {
  return typeof value === 'number';
}

function readProjectedWait(
  tx: SqlTx,
  ownerId: string
): Promise<readonly ProjectedWait[]> {
  return rememberRead(
    tx,
    `opponent-search-looking:${ownerId}`,
    () =>
      tx.query(sql<ProjectedWait>`
        SELECT search_id, lease_until_ms FROM chess_opponent_searches
        WHERE owner_id = ${ownerId} AND standing = ${'waiting'} AND deleted_at IS NULL
        LIMIT 1`),
    (value): value is ProjectedWait[] => Array.isArray(value)
  );
}

export async function readAlreadyLooking(
  tx: SqlTx,
  ownerId: string,
  liveAtMs?: number
): Promise<boolean> {
  const [wait] = await readProjectedWait(tx, ownerId);
  return (
    wait !== undefined &&
    (liveAtMs === undefined ||
      wait.lease_until_ms === null ||
      wait.lease_until_ms > liveAtMs)
  );
}

export function readSearchRatingAhead(
  tx: SqlTx,
  ownerId: string,
  ratingPool: MatchChoice['ratingPool']
): Promise<number> {
  return rememberRead(
    tx,
    `opponent-search-rating:${ownerId}:${ratingPool}`,
    () => searchRating(tx, { ownerId, ratingPool }),
    isWholeRating
  );
}

async function retireExpiredWait({ tx, env }: MutationCtx): Promise<void> {
  const [wait] = await readProjectedWait(tx, env.actorId);
  if (wait === undefined) return;
  if (wait.lease_until_ms === null) throw alreadyLooking();
  const now = env.serverNow?.();
  if (now === undefined) return;
  const nowMs = now.getTime();
  if (wait.lease_until_ms > nowMs) throw alreadyLooking();
  const iso = now.toISOString();
  await tx.run(sql`UPDATE matchmaking_waiting
    SET deleted_at = ${iso}, updated_at = ${iso}, ended_at = ${nowMs}
    WHERE owner_id = ${env.actorId} AND id = ${wait.search_id} AND deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM chess_opponent_searches
        WHERE owner_id = ${env.actorId} AND search_id = ${wait.search_id}
          AND standing = 'waiting' AND deleted_at IS NULL AND lease_until_ms <= ${nowMs})`);
}

async function endRematchOffer(ctx: MutationCtx, iso: string): Promise<void> {
  const updatedGames =
    await ctx.tx.query(sql<MultiplayerGame>`UPDATE chess_multiplayer_games SET rematch_offer_by = ${''}, rematch_votes = ${null}, revision = revision + 1, updated_at = ${iso}
    WHERE id IN (SELECT game_id FROM chess_multiplayer_players WHERE owner_id = ${ctx.env.actorId} AND deleted_at IS NULL)
      AND (rematch_offer_by <> ${''} OR rematch_votes IS NOT NULL) AND deleted_at IS NULL
    RETURNING *`);
  await Promise.all(updatedGames.map((game) => publishMatchGame(ctx, game)));
}

async function searchedRatingFor(
  ctx: MutationCtx,
  control: MatchChoice,
  useCache = false
): Promise<number> {
  return useCache
    ? readSearchRatingAhead(ctx.tx, ctx.env.actorId, control.ratingPool)
    : searchRating(ctx.tx, {
        ownerId: ctx.env.actorId,
        ratingPool: control.ratingPool,
      });
}

function searchData(
  control: MatchChoice,
  rules: TurnGames,
  asked: {
    readonly rating: number;
    readonly stakes: PlayStakes;
    readonly monitor: boolean;
  }
) {
  return asKeywordRecord(
    {
      [OPPONENT_POOL_KEY]: opponentPool(control.id, rules, asked.monitor),
      [OPPONENT_RATING_KEY]: asked.rating,
      [OPPONENT_TIME_CONTROL_KEY]: control.id,
      [OPPONENT_STAKES_KEY]: asked.stakes,
    },
    'opponent search'
  );
}

type PrefetchedSearchGames = {
  readonly sinceMs: number;
  readonly rows: readonly SearchGateGame[];
};

export function searchLimitsFromRows(
  rows: readonly SearchGateGame[],
  ownerId: string,
  sinceMs: number
) {
  const included = rows.filter((row) => {
    if (row.outcome === 'ongoing') return true;
    const at = ledgerTimeMs(row.created_at);
    return !Number.isFinite(at) || at >= sinceMs;
  });
  return {
    unfinished: included.filter(
      (row) => row.outcome === 'ongoing' && !computerPlays(row, ownerId)
    ).length,
    startedAt: included.map((row) => row.created_at),
  };
}

async function requireSearchLimits(
  ctx: MutationCtx,
  games: MultiplayerGameRepository,
  prefetchedGames?: PrefetchedSearchGames
): Promise<void> {
  return requireMatchedGameLimitsInMutation(ctx, (sinceMs) =>
    prefetchedGames !== undefined && sinceMs >= prefetchedGames.sinceMs
      ? Promise.resolve(
          searchLimitsFromRows(prefetchedGames.rows, ctx.env.actorId, sinceMs)
        )
      : games.searchLimits(ctx.env.actorId, sinceMs)
  );
}

async function queueSearch(
  ctx: MutationCtx,
  args: {
    readonly input: SearchInput;
    readonly control: MatchChoice;
    readonly now: () => number;
    readonly prefetchedRating?: Promise<number> | undefined;
    readonly prefetchedGames?: PrefetchedSearchGames | undefined;
    readonly device?: PreparedSearchDevice | undefined;
    readonly deferWrites?: (writes: readonly Promise<unknown>[]) => void;
  }
): Promise<string | null> {
  const { input, control, now, prefetchedRating, prefetchedGames } = args;
  const rules = requireTurnGames(ctx.env);
  const games = new MultiplayerGameRepository(ctx.tx);
  const searchedRating =
    prefetchedRating !== undefined
      ? await prefetchedRating
      : await searchedRatingFor(ctx, control);
  const result = await new SearchCommands(ctx.tx, {
    now,
    schema: OPPONENT_SEARCH_SCHEMA,
    beginGuard: args.device?.guard,
    authorizeBegin: () => requireSearchLimits(ctx, games, prefetchedGames),
  }).begin(
    {
      ownerId: ctx.env.actorId,
      requestId: input.requestId,
      data: searchData(control, rules, {
        monitor:
          ctx.env.synthetic === true &&
          (await isMonitorAccount(ctx.tx, ctx.env.actorId)),
        rating: searchedRating,
        stakes: stakesOf(input),
      }),
      formulas: OPPONENT_SEARCH_FORMULAS,
      groupSize: gameSides(rules.forControl(control.id)).length,
    },
    args.deferWrites === undefined
      ? undefined
      : { deferWrites: args.deferWrites }
  );
  if (result.outcome === 'unavailable')
    throw new MutationError(
      'CHESS_UNAVAILABLE',
      'Multiplayer game is unavailable.'
    );
  if (result.outcome === 'already_waiting') throw alreadyLooking();
  return result.participantId;
}

function requireSearchScope(
  permissions: MutationPermissionSnapshot,
  spaceScope: MultiplayerSpaceScope
): void {
  const scope = requireMultiplayerSpaceScope(spaceScope, permissions);
  requireInMutationSnapshot(
    permissions,
    PERMISSION.matchmakingSeekForSpace,
    scope
  );
}

export async function requireSearchRole(
  ctx: MutationCtx,
  spaceId: string,
  permissions: MutationPermissionSnapshot
) {
  requireSearchScope(permissions, await multiplayerSpaceScope(ctx, spaceId));
}

type SearchGatePrefetch = {
  readonly control: MatchChoice | null;
  readonly rules: TurnGames | undefined;
  readonly checkDeviceControl?: boolean;
};

function prefetchSearchDeviceControl(
  ctx: MutationCtx,
  input: Pick<SearchInput, 'requestId' | 'spaceId'> & {
    readonly spaceControl?: SearchInput['spaceControl'];
  },
  prefetch: SearchGatePrefetch | undefined
) {
  if (prefetch?.checkDeviceControl !== true) return undefined;
  if (input.spaceId !== undefined)
    return requireMultiplayerDeviceControl(ctx, input);
  if (input.spaceControl === undefined) return undefined;
  return readStandaloneDeviceControl(ctx.tx, ctx.env.actorId).then(
    () => undefined
  );
}

function prefetchSearchRating(
  ctx: MutationCtx,
  prefetch: SearchGatePrefetch | undefined
) {
  if (ctx.env.serverNow === undefined) return undefined;
  if (prefetch?.control == null || prefetch.rules === undefined)
    return undefined;
  return searchedRatingFor(ctx, prefetch.control, true);
}

export function readSearchGates(
  ctx: MutationCtx,
  input: Pick<SearchInput, 'requestId' | 'spaceId'> & {
    readonly spaceControl?: SearchInput['spaceControl'];
  },
  prefetch?: SearchGatePrefetch
) {
  const prefetchedSinceMs =
    ctx.env.serverNow === undefined
      ? undefined
      : utcDayStartMs(ctx.env.serverNow().getTime());
  const gates = {
    permissions: readMutationPermissionSnapshot(ctx),
    replayed: replayOpponentSearchReceipt(ctx, input.requestId, 'begin'),
    looking: readAlreadyLooking(ctx.tx, ctx.env.actorId),
    space:
      input.spaceId === undefined
        ? undefined
        : multiplayerSpaceScope(ctx, input.spaceId),
    gateGames:
      prefetchedSinceMs === undefined
        ? Promise.resolve(undefined)
        : readSearchGateGames(ctx.tx, ctx.env.actorId, prefetchedSinceMs).then(
            (rows) => ({ sinceMs: prefetchedSinceMs, rows })
          ),
    deviceControl: prefetchSearchDeviceControl(ctx, input, prefetch),
    rating: prefetchSearchRating(ctx, prefetch),
  };
  return Promise.allSettled(Object.values(gates)).then(() => gates);
}

type SearchGates = Awaited<ReturnType<typeof readSearchGates>>;

function candidateMatchChoice(
  rules: TurnGames | undefined,
  timeControl: string
): MatchChoice | null {
  if (rules === undefined || !Array.isArray(rules.games)) return null;
  return (
    offeredMatchChoices(rules).find((offered) => offered.id === timeControl) ??
    null
  );
}

function ongoingFrom(
  prefetched: PrefetchedSearchGames | undefined
): readonly SearchGateGame[] | undefined {
  return prefetched?.rows.filter((row) => row.outcome === 'ongoing');
}

async function publishStartedSearch(
  ctx: MutationCtx,
  args: {
    readonly input: SearchInput;
    readonly control: MatchChoice;
    readonly participantId: string | null;
    readonly startedAtMs: number;
    readonly device?: PreparedSearchDevice | undefined;
    readonly queuedWrites?: readonly Promise<unknown>[];
  }
): Promise<void> {
  const { input, control, participantId, startedAtMs } = args;
  const iso = new Date(startedAtMs).toISOString();
  const writes = [
    ...(args.queuedWrites ?? []),
    args.device?.claim?.(iso),
    endRematchOffer(ctx, iso),
    participantId === null
      ? projectOpponentSearch(ctx.tx, ctx.env.actorId, startedAtMs)
      : writeStartedOpponentSearchProjection(ctx.tx, {
          ownerId: ctx.env.actorId,
          participantId,
          spaceId: input.spaceId ?? null,
          joinedAtMs: startedAtMs,
          observedAtMs: startedAtMs,
          formulas: OPPONENT_SEARCH_FORMULAS,
          timeControl: control.id,
          stakes: stakesOf(input),
        }),
    new Outbox(ctx).send({
      id: `chess.opponent-requested:${JSON.stringify([ctx.env.actorId, input.requestId])}`,
      message: OpponentRequested({ ownerId: ctx.env.actorId }),
    }),
  ];
  await Promise.allSettled(writes);
  await Promise.all(writes);
}

async function resolveReadyControl(
  ctx: MutationCtx,
  input: SearchInput,
  ready: {
    readonly gates: SearchGates;
    readonly candidateControl: MatchChoice | null;
    readonly device: PreparedSearchDevice | undefined;
  }
): Promise<MatchChoice | null> {
  const { gates, candidateControl, device } = ready;
  const permissions = await gates.permissions;
  requireInMutationSnapshot(permissions, PERMISSION.matchmakingUse);
  if (await gates.replayed) return null;
  if (await gates.looking) await retireExpiredWait(ctx);
  if (input.spaceId === undefined) {
    if (input.spaceControl === undefined) {
      throw new MutationError(
        'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
        'Use this device before changing the game.'
      );
    }
    if (device === undefined)
      await claimStandaloneDeviceControl(ctx, input.spaceControl);
  } else {
    requireSearchScope(permissions, await present(gates.space, 'gates.space'));
    if (gates.deviceControl !== undefined) await gates.deviceControl;
    else await requireMultiplayerDeviceControl(ctx, input);
  }
  return (
    candidateControl ??
    requireOfferedMatchChoice(input.timeControl, requireTurnGames(ctx.env))
  );
}

export async function beginOpponentSearch(
  ctx: MutationCtx,
  input: SearchInput,
  preloadedGates?: SearchGates,
  device?: PreparedSearchDevice
): Promise<void> {
  const rules = ctx.env.turnGames;
  const candidateControl = candidateMatchChoice(rules, input.timeControl);
  const gates =
    preloadedGates ??
    (await readSearchGates(ctx, input, {
      control: candidateControl,
      rules,
      checkDeviceControl: device === undefined,
    }));
  const control = await resolveReadyControl(ctx, input, {
    gates,
    candidateControl,
    device,
  });
  if (control === null) return;
  const prefetchedGames = await gates.gateGames;
  const reconciled = await reconcileLiveGames(
    ctx,
    input.requestId,
    ongoingFrom(prefetchedGames)
  );
  const serverNow = ctx.env.serverNow;
  if (serverNow === undefined) return;
  const now = () => serverNow().getTime();
  let queuedWrites: readonly Promise<unknown>[] = [];
  const participantId = await queueSearch(ctx, {
    input,
    control,
    now,
    prefetchedRating: reconciled ? undefined : gates.rating,
    prefetchedGames: reconciled ? undefined : prefetchedGames,
    device,
    deferWrites: (writes) => {
      queuedWrites = writes;
    },
  });
  await publishStartedSearch(ctx, {
    input,
    control,
    participantId,
    startedAtMs: now(),
    device,
    queuedWrites,
  });
}
