import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { dismissOwnNotification } from '@product/notifications-shared/dismiss-notification';
import { buildNotificationId } from '@product/notifications-shared/notification-id';
import { requireInMutation } from '@product/permissions-shared/mutation-permission';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import * as z from 'zod';
import { MultiplayerGameRepository } from './game-repository';
import { isFinished } from './game-state';
import { multiplayerResultNoticeSource } from './multiplayer-notices';
import {
  type MultiplayerRoster,
  multiplayerPeople,
} from './multiplayer-roster';

export async function dismissMultiplayerResultNotice(
  tx: SqlTx,
  notice: { readonly gameId: string; readonly userId: string },
  nowMs: number
): Promise<readonly Record<string, unknown>[]> {
  await new MultiplayerGameRepository(tx).owned(notice.gameId, notice.userId);
  return dismissOwnNotification(
    tx,
    {
      id: buildNotificationId(
        multiplayerResultNoticeSource(notice.gameId),
        notice.userId
      ),
      userId: notice.userId,
    },
    new Date(nowMs).toISOString()
  );
}

export const dismissMultiplayerResultNoticeMutation = defineMutation({
  name: 'dismissMultiplayerResultNotice',
  requiresOnline: true,
  pendingUx: 'pending',
  args: z.object({ gameId: z.string().min(1) }),
  run: async (ctx, args) => {
    const serverNow = ctx.env.serverNow;
    if (serverNow === undefined) return;
    await dismissMultiplayerResultNotice(
      ctx.tx,
      { gameId: args.gameId, userId: ctx.env.actorId },
      serverNow().getTime()
    );
  },
});

export const REPORTS_PER_DAY = 10;
const DAY_MS = 86_400_000;

export const OPPONENT_REPORT_LIMIT = 'OPPONENT_REPORT_LIMIT';
export const OPPONENT_REPORT_TOO_EARLY = 'OPPONENT_REPORT_TOO_EARLY';
export const OPPONENT_REPORT_UNAVAILABLE = 'OPPONENT_REPORT_UNAVAILABLE';

const DELETED = 'deleted:';

export function reportableOpponents(
  game: MultiplayerRoster,
  person: string
): readonly string[] {
  const people = multiplayerPeople(game);
  if (!people.includes(person)) return [];
  return people.filter((id) => id !== person && !id.startsWith(DELETED));
}

type Report = { readonly gameId: string; readonly userId: string };

async function requireReportable(
  games: MultiplayerGameRepository,
  { gameId, userId }: Report,
  actorId: string
): Promise<void> {
  const game = await games.owned(gameId, actorId);
  if (!isFinished(game.outcome))
    throw new MutationError(
      OPPONENT_REPORT_TOO_EARLY,
      'You can report an opponent once the match has a result.'
    );
  if (!reportableOpponents(game, actorId).includes(userId))
    throw new MutationError(
      OPPONENT_REPORT_UNAVAILABLE,
      'Only an opponent from this match can be reported here.'
    );
}

async function reportOpponent(
  { tx, env }: MutationCtx,
  report: Report,
  nowMs: number
): Promise<void> {
  const games = new MultiplayerGameRepository(tx);
  await requireReportable(games, report, env.actorId);
  await games.lockParticipants([env.actorId], nowMs);
  const since = new Date(nowMs - DAY_MS).toISOString();
  const recent = await tx.query(sql<{
    readonly game_id: string;
    readonly subject_id: string;
  }>`SELECT game_id, subject_id FROM chess_multiplayer_reports
    WHERE reporter_id = ${env.actorId} AND created_at > ${since}
    ORDER BY created_at DESC, id LIMIT ${REPORTS_PER_DAY}`);
  const isKnown = recent.some(
    (row) => row.game_id === report.gameId && row.subject_id === report.userId
  );
  if (isKnown) return;
  if (recent.length >= REPORTS_PER_DAY)
    throw new MutationError(
      OPPONENT_REPORT_LIMIT,
      'You have sent every report you can send today. Try again tomorrow.'
    );
  const now = new Date(nowMs).toISOString();
  await tx.run(sql`INSERT INTO chess_multiplayer_reports
    (id, game_id, reporter_id, subject_id, created_at, updated_at)
    VALUES (${env.createId()}, ${report.gameId}, ${env.actorId}, ${report.userId}, ${now}, ${now})
    ON CONFLICT (reporter_id, game_id, subject_id) DO NOTHING`);
}

export const reportOpponentMutation = defineMutation({
  name: 'reportMultiplayerOpponent',
  requiresOnline: true,
  pendingUx: 'pending',
  args: z.object({ gameId: z.string().min(1), userId: z.string().min(1) }),
  run: async (ctx, args) => {
    await requireInMutation(ctx, PERMISSION.gameMultiplayerPlay);
    const serverNow = ctx.env.serverNow;
    if (serverNow === undefined) return;
    await reportOpponent(ctx, args, serverNow().getTime());
  },
});
