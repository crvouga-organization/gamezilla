import sql, { idents } from '@platform/sql-shared/sql';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { MULTIPLAYER_GAME_COLUMNS } from '@product/game-matchmaking-shared/game-state';
import {
  matchRoomGame,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import type { ClockSpeed } from '@product/game-matchmaking-shared/time-control';
import { gameSpeed } from '@product/game-matchmaking-shared/time-control';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type {
  HarnessActor,
  ProductHarness,
} from '@product/test-world-harness/harness';
import {
  actorLocalSql,
  localAccountIdOf,
  playerIdOf,
} from '@product/test-world-harness/identity';
import { bringToFront } from '@product/test-world-harness/observations';
import {
  multiplayerPlaceHolding,
  onMultiplayerPlace,
  returnToMultiplayerHome,
  showMultiplayerMoveList,
} from './multiplayer-places';
import { MAX_SHOWN_PLIES } from './multiplayer-ply-limit';

export type MultiplayerSearchView = {
  readonly search_id: string;
  readonly standing: string;
  readonly match_id: string | null;
  readonly time_control: string | null;
  readonly stakes: string | null;
  readonly joined_at_ms: number | null;
};

export type MultiplayerRatingView = {
  readonly speed: string;
  readonly rating: number;
  readonly games: number;
};

const GAME_COLUMNS = idents(
  MULTIPLAYER_GAME_COLUMNS.map((column) => `g.${column}`)
);

const NOTHING = { game: null, search: null, ratings: [] } as const;

function isActorCutOff(s: ProductHarness, actor: string): boolean {
  return (
    s.actors.get(actor)?.network?.isOffline() === true ||
    (s.session?.caps?.has('partition') === true &&
      s.session.network.isPartitioned(s.harness.loadBalancer.id, actor))
  );
}

async function shownBoardRevision(
  s: ProductHarness,
  actor: string,
  gameId: string
): Promise<number | null> {
  const ui = s.actors.get(actor)?.ui;
  if (ui === undefined) return null;
  const html = await ui.snapshotHtml();
  const tag = html?.match(/<[^>]*data-testid="multiplayer-game"[^>]*>/)?.[0];
  if (tag === undefined) return null;
  const shownId = tag.match(/data-game-id="([^"]+)"/)?.[1];
  if (shownId !== gameId) return null;
  const raw = tag.match(/data-revision="([^"]+)"/)?.[1];
  const parsed = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

async function readAheadOngoingTurnRoom(
  s: ProductHarness,
  row: MultiplayerGame
) {
  const readRoom = s.harness?.roomNode?.services?.read;
  if (readRoom === undefined) return null;
  const room = matchRoomGame(await readRoom(matchRoomTopic(row.id)));
  const ahead =
    room !== null &&
    room.id === row.id &&
    room.execution === undefined &&
    room.outcome === 'ongoing' &&
    room.revision > row.revision;
  return ahead ? room : null;
}

async function overlayLiveOngoingTurnRoom(
  s: ProductHarness,
  actor: string,
  row: MultiplayerGame | null
): Promise<MultiplayerGame | null> {
  if (row === null || row.outcome !== 'ongoing' || isActorCutOff(s, actor))
    return row;
  const room = await readAheadOngoingTurnRoom(s, row);
  if (room === null) return row;
  const screenRevision = await shownBoardRevision(s, actor, row.id);
  if (screenRevision !== null && screenRevision < room.revision) return row;
  const defined = Object.fromEntries(
    Object.entries(room).filter(([, value]) => value !== undefined)
  );
  return { ...row, ...defined };
}

async function shownAccountOf(
  s: ProductHarness,
  actor: string
): Promise<string | null> {
  const live = await playerIdOf(s, actor);
  if (live !== null) return live;
  return isActorCutOff(s, actor) ? localAccountIdOf(s, actor) : null;
}

async function localMultiplayerGame(
  s: ProductHarness,
  actor: string
): Promise<MultiplayerGame | null> {
  const db = actorLocalSql(s, actor);
  const owner = await shownAccountOf(s, actor);
  if (db === null || owner === null) return null;
  const games = await db.query(sql<MultiplayerGame>`SELECT ${GAME_COLUMNS}
    FROM chess_multiplayer_games AS g
    JOIN chess_multiplayer_players AS p ON p.game_id = g.id
    WHERE p.owner_id = ${owner} AND p.deleted_at IS NULL AND g.deleted_at IS NULL
      AND (g.white_id = ${owner} OR g.black_id = ${owner} OR g.red_id = ${owner} OR g.blue_id = ${owner})`);
  return games[0] ?? null;
}

export async function multiplayerView(
  s: ProductHarness,
  actor: string
): Promise<{
  readonly game: MultiplayerGame | null;
  readonly search: MultiplayerSearchView | null;
  readonly ratings: readonly MultiplayerRatingView[];
}> {
  const db = actorLocalSql(s, actor);
  const owner = await shownAccountOf(s, actor);
  if (db === null || owner === null) return NOTHING;
  const games = await db.query(sql<MultiplayerGame>`SELECT ${GAME_COLUMNS}
    FROM chess_multiplayer_games AS g
    JOIN chess_multiplayer_players AS p ON p.game_id = g.id
    WHERE p.owner_id = ${owner} AND p.deleted_at IS NULL AND g.deleted_at IS NULL
      AND (g.white_id = ${owner} OR g.black_id = ${owner} OR g.red_id = ${owner} OR g.blue_id = ${owner})`);
  const searches = await db.query(sql<MultiplayerSearchView>`
    SELECT search_id, standing, match_id, time_control, stakes, joined_at_ms FROM chess_opponent_searches
    WHERE owner_id = ${owner} AND deleted_at IS NULL`);
  const ratings = await db.query(sql<MultiplayerRatingView>`
    SELECT speed, rating, games FROM chess_multiplayer_ratings
    WHERE owner_id = ${owner} AND deleted_at IS NULL ORDER BY speed`);
  const game = await overlayLiveOngoingTurnRoom(s, actor, games[0] ?? null);
  return { game, search: searches[0] ?? null, ratings };
}

export async function multiplayerGameCaughtUp(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  const shown = await localMultiplayerGame(s, actor);
  if (shown === null) return false;
  const held = await s.harness.serverSql.sqlClient.query(sql<{
    revision: number;
    setup_ready: string | null;
  }>`SELECT revision, setup_ready FROM chess_multiplayer_games
    WHERE id = ${shown.id} AND deleted_at IS NULL`);
  const game = held[0];
  return (
    game !== undefined &&
    Number(game.revision) === shown.revision &&
    (game.setup_ready ?? '') === (shown.setup_ready ?? '')
  );
}

export async function multiplayerRatingAt(
  s: ProductHarness,
  actor: string,
  namespace: string,
  speed: ClockSpeed
): Promise<MultiplayerRatingView | null> {
  const wanted = gameSpeed(namespace, speed);
  return (
    (await multiplayerView(s, actor)).ratings.find(
      (rating) => rating.speed === wanted
    ) ?? null
  );
}

export async function multiplayerText(
  s: ProductHarness,
  actor: string,
  target: string
): Promise<string | null> {
  const ui = await actorUi(s, actor);
  return (await ui.get(target).isVisible())
    ? await ui.get(target).text()
    : null;
}

const SETUP_HELP = new Set([
  'multiplayer-clock-budget',
  'multiplayer-find-space',
  'multiplayer-find-players',
  'multiplayer-guide-points',
  'multiplayer-unavailable',
]);

export async function shownMultiplayerText(
  s: ProductHarness,
  actor: string,
  target: string
): Promise<string | null> {
  const rating =
    target.startsWith('multiplayer-rating-') &&
    target !== 'multiplayer-rating-change';
  const needsHelp = rating || SETUP_HELP.has(target);
  await bringToFront(s, actor);
  return onMultiplayerPlace(
    s,
    actor,
    multiplayerPlaceHolding(target),
    async () => {
      const ui = await actorUi(s, actor);
      if (!needsHelp || (await ui.get(target).isVisible()))
        return multiplayerText(s, actor, target);
      const clock = ui.get('multiplayer-clock-select');
      const clockHelp = ui.get('multiplayer-clock-guide');
      const timed =
        rating && ((await clockHelp.isVisible()) || (await clock.isVisible()));
      const openPicker = timed && !(await clockHelp.isVisible());
      if (openPicker) await clock.tap();
      try {
        const help = timed ? clockHelp : ui.get('multiplayer-guide');
        if (!(await help.isVisible())) return null;
        await help.tap();
        try {
          return await multiplayerText(s, actor, target);
        } finally {
          await ui.key('escape');
        }
      } finally {
        if (openPicker) await ui.key('escape');
      }
    }
  );
}

export async function shownMultiplayerClock(
  s: ProductHarness,
  actor: string,
  side: 'white' | 'black'
): Promise<number | null> {
  const text = await shownMultiplayerText(
    s,
    actor,
    `multiplayer-${side}-clock`
  );
  const parts = /^(\d+):(\d{2})(?:\.(\d))?$/.exec(text?.trim() ?? '');
  if (parts === null) return null;
  const tenths = parts[3] === undefined ? 0 : Number(parts[3]);
  return Number(parts[1]) * 60 + Number(parts[2]) + (tenths > 0 ? 1 : 0);
}

export async function shownMultiplayerClockDays(
  s: ProductHarness,
  actor: string,
  side: 'white' | 'black'
): Promise<number | null> {
  const text = await shownMultiplayerText(
    s,
    actor,
    `multiplayer-${side}-clock`
  );
  const parts = /^(\d+)d$/.exec(text?.trim() ?? '');
  return parts === null ? null : Number(parts[1]);
}

export async function waitingSearchCount(s: ProductHarness): Promise<number> {
  const rows = await s.harness.serverSql.sqlClient.query(sql<{
    readonly waiting: number | string;
  }>`SELECT COUNT(*) AS waiting FROM chess_opponent_searches
    WHERE standing = 'waiting' AND deleted_at IS NULL`);
  return Number(rows[0]?.waiting ?? 0);
}

export async function storedMultiplayerSnapshot(s: ProductHarness) {
  return s.harness.serverSql.sqlClient.transaction(async (tx) => ({
    games: await tx.query(sql<
      MultiplayerGame & { match_id: string }
    >`SELECT COALESCE(g.match_id, g.id) AS match_id, ${GAME_COLUMNS}
      FROM chess_multiplayer_games AS g WHERE g.deleted_at IS NULL ORDER BY g.id`),
    current: await tx.query(sql<{ owner_id: string; game_id: string }>`
      SELECT owner_id, game_id FROM chess_multiplayer_players
      WHERE deleted_at IS NULL AND owner_id IS NOT NULL AND game_id IS NOT NULL ORDER BY owner_id`),
  }));
}

async function countShownMoves(ui: HarnessActor['ui']): Promise<number> {
  for (let ply = 1; ply <= MAX_SHOWN_PLIES; ply++)
    if (!(await ui.get(`multiplayer-move-${String(ply)}`).isVisible()))
      return ply - 1;
  throw new Error(`more than ${String(MAX_SHOWN_PLIES)} moves are shown`);
}

export async function shownMoveCount(
  s: ProductHarness,
  actor: string
): Promise<number> {
  await bringToFront(s, actor);
  const ui = await actorUi(s, actor);
  const opened = await showMultiplayerMoveList(s, actor);
  const shown = await countShownMoves(ui);
  if (opened) await returnToMultiplayerHome(s, actor);
  return shown;
}

export async function matchedGamesLeftShown(
  s: ProductHarness,
  actor: string
): Promise<number | null> {
  const ui = await actorUi(s, actor);
  if (!(await ui.get('multiplayer-games-left').isVisible())) return null;
  const left = await ui.get('multiplayer-games-left').attribute('data-left');
  if (left === null) return null;
  const parsed = Number(left);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function findOffered(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  return (await actorUi(s, actor)).get('multiplayer-find').isVisible();
}
