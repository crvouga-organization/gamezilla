import sql from '@platform/sql-shared/sql';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';

export async function snapshotGameSessions(
  ctx: MutationCtx,
  rooms: Parameters<AccountPrivacyContribution['snapshot']>[1]
): Promise<readonly GameSession[]> {
  const spaces = await ctx.tx.query(
    sql<{
      id: string;
    }>`
      SELECT id FROM spaces WHERE host_id = ${ctx.env.actorId}
      UNION
      SELECT id FROM spaces WHERE host_account_id = ${ctx.env.actorId}
      UNION
      SELECT id FROM spaces WHERE host_member_id = ${ctx.env.actorId}
      UNION
      SELECT s.id FROM spaces_users u INNER JOIN spaces s ON s.id = u.space_id WHERE u.user_id = ${ctx.env.actorId}
    `
  );
  const result: GameSession[] = [];
  for (const space of spaces) {
    const games = GameSessionsAttr.from(await rooms.read(`space:${space.id}`));
    const retained =
      games.current === null
        ? games.history
        : [...games.history, games.current];
    result.push(
      ...retained.filter(
        (game) =>
          game.creator === ctx.env.actorId ||
          game.sides.some(
            (side) =>
              game[side].kind === 'person' &&
              game[side].person === ctx.env.actorId
          )
      )
    );
  }
  return result;
}
