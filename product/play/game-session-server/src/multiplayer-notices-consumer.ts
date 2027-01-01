import { defineOutboxConsumer } from '@platform/outbox-shared/define-consumer';
import { numberedTransaction } from '@platform/sync-engine-server/numbered-transaction';
import { changesToOwners } from '@platform/sync-engine-shared/owner-changes';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import { dismissMultiplayerResultNotice } from '@product/game-matchmaking-shared/match-result-mutations';
import { multiplayerLinkRoute } from '@product/game-matchmaking-shared/multiplayer-link';
import {
  DISMISS_RESULT_NOTICE_ACTION,
  MULTIPLAYER_NOTICE_NAMESPACE,
  MULTIPLAYER_RESULT_NOTICE,
  type MultiplayerNoticePerson,
  MultiplayerNoticesDue,
  multiplayerNotices,
  multiplayerResultNoticeSource,
  multiplayerTurnNoticeSource,
} from '@product/game-matchmaking-shared/multiplayer-notices';
import { registerNotificationActionHandler } from '@product/notifications-server/action-registry';
import { Notifications } from '@product/notifications-server/notifications-service';
import { NotificationsError } from '@product/notifications-shared/notifications-errors';
import type { ProfileCard } from '@product/profile-shared/profile-card';
import { ProfileReadRepository } from '@product/profile-shared/read-profile';
import {
  flaggedSide,
  resultNoticeTitle,
  resultReasonText,
} from './multiplayer-notice-text';
import type {
  NoticeOpponent,
  NoticeReconcile,
} from './multiplayer-turn-notice';
import {
  noticePresentation,
  opponentLabel,
  sendTurnNotice,
} from './multiplayer-turn-notice';

async function reconcileTurnNotice(r: NoticeReconcile): Promise<boolean> {
  if (r.person.turn) return sendTurnNotice(r, 'turn');
  return r.notifications.deactivate({
    userId: r.person.userId,
    source: multiplayerTurnNoticeSource(r.game.id),
  });
}

async function reconcileResultNotice(r: NoticeReconcile): Promise<boolean> {
  if (r.person.result === null) return false;
  await r.notifications.send({
    userId: r.person.userId,
    source: multiplayerResultNoticeSource(r.game.id),
    category: 'informational',
    presentation: {
      ...noticePresentation(
        r.opponent,
        {
          title: resultNoticeTitle(r.person.result, opponentLabel(r.opponent)),
          body:
            r.person.result === 'aborted'
              ? undefined
              : resultReasonText(r.game, r.text),
        },
        r.gameType
      ),
      deepLink: {
        path: `${multiplayerLinkRoute(r.gameType)}?result=${encodeURIComponent(r.game.id)}`,
      },
    },
    actions: [
      { id: DISMISS_RESULT_NOTICE_ACTION, label: 'Dismiss', variant: 'ghost' },
    ],
    payload: {
      gameId: r.game.id,
      result: r.person.result,
      reason: r.game.reason,
      flaggedSide: flaggedSide(r.game),
      opponentUserId: r.opponent.userId,
      opponentUsername: r.opponent.username,
    },
    groupKey: 'chess:multiplayer-results',
    priority: 5,
  });
  return true;
}

async function readNoticeProfiles(
  profiles: ProfileReadRepository,
  people: readonly MultiplayerNoticePerson[]
): Promise<ReadonlyMap<string, ProfileCard | null>> {
  const ids = [
    ...new Set(
      people.flatMap((person) =>
        person.opponentId.length > 0
          ? [person.userId, person.opponentId]
          : [person.userId]
      )
    ),
  ];
  const loaded = await Promise.all(
    ids.map(
      async (userId) => [userId, await profiles.readCardById(userId)] as const
    )
  );
  return new Map(loaded);
}

function opponentFromCards(
  cards: ReadonlyMap<string, ProfileCard | null>,
  opponentId: string
): NoticeOpponent {
  const card = opponentId.length === 0 ? null : (cards.get(opponentId) ?? null);
  return {
    userId: opponentId,
    username: card?.username ?? '',
    avatarConfig: card?.avatarConfig ?? null,
  };
}

export function createMultiplayerNoticesConsumer(rules: TurnGames) {
  return defineOutboxConsumer({
    id: 'chess.multiplayer-notices',
    on: MultiplayerNoticesDue,
    async handler({ tx, clock, createId }, payload) {
      const game = await new MultiplayerGameRepository(tx).byId(payload.gameId);
      if (game === null) return;
      const people = multiplayerNotices(game);
      if (people.length === 0) return;
      const notifications = new Notifications({ tx, clock, createId });
      const cards = await readNoticeProfiles(
        new ProfileReadRepository(tx),
        people
      );
      const gameType = rules.forPosition(game.fen).id;
      const text = rules.capability(gameType, 'matchmaking')?.notice;
      const reconciles = people
        .filter((person) => (cards.get(person.userId) ?? null) !== null)
        .map((person) => ({
          tx,
          notifications,
          game,
          person,
          opponent: opponentFromCards(cards, person.opponentId),
          gameType,
          text,
        }));
      const outcomes = await Promise.all(
        reconciles.map(async (reconcile) => {
          const [turnChanged, resultChanged] = await Promise.all([
            reconcileTurnNotice(reconcile),
            reconcileResultNotice(reconcile),
          ]);
          return turnChanged || resultChanged ? reconcile.person.userId : null;
        })
      );
      const notified = outcomes.filter((id): id is string => id !== null);
      return notified.length === 0 ? undefined : { notifyUserIds: notified };
    },
  });
}

export function registerMultiplayerNoticeActions(): void {
  registerNotificationActionHandler(
    MULTIPLAYER_NOTICE_NAMESPACE,
    async (ctx) => {
      const gameId = ctx.interaction.payload['gameId'];
      if (
        ctx.actionId !== DISMISS_RESULT_NOTICE_ACTION ||
        ctx.interaction.sourceType !== MULTIPLAYER_RESULT_NOTICE ||
        typeof gameId !== 'string'
      )
        throw new NotificationsError(
          'NOTIFICATIONS_UNKNOWN_ACTION',
          'Unknown multiplayer notice action'
        );
      const tables = ['notifications'];
      const { result: rows, numbers } = await numberedTransaction(
        ctx.db,
        (tx) =>
          dismissMultiplayerResultNotice(
            tx,
            { gameId, userId: ctx.actorId },
            ctx.clock.now()
          ),
        {
          now: () => ctx.clock.now(),
          changed: (dismissed) =>
            changesToOwners(
              dismissed.length === 0 ? [] : [ctx.actorId],
              tables
            ),
        }
      );
      return {
        notifyUserIds: [ctx.actorId],
        numbers,
        ...(rows.length === 0 ? {} : { tables, rows: { notifications: rows } }),
      };
    }
  );
}
