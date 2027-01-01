import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { GameNoticeText } from '@platform/turn-game-shared/game-rules';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { multiplayerDeadlineMs } from '@product/game-matchmaking-shared/multiplayer-clock';
import { multiplayerLinkRoute } from '@product/game-matchmaking-shared/multiplayer-link';
import type { MultiplayerNoticePerson } from '@product/game-matchmaking-shared/multiplayer-notices';
import { multiplayerTurnNoticeSource } from '@product/game-matchmaking-shared/multiplayer-notices';
import type { Notifications } from '@product/notifications-server/notifications-service';
import { findNotificationBySource } from '@product/notifications-server/publish';
import type { Notification } from '@product/notifications-shared/notification';
import { TIME_CRITICAL_PRIORITY } from '@product/notifications-shared/notifications-sections';
import type { PublishNotificationInput } from '@product/notifications-shared/publish-types';
import type { ProfileReadRepository } from '@product/profile-shared/read-profile';
import { turnNoticeTitle, turnReminderTitle } from './multiplayer-notice-text';

const TURN_NOTICE_PRIORITY = 10;

export type NoticeOpponent = {
  readonly userId: string;
  readonly username: string;
  readonly avatarConfig: string | null;
};

export function opponentLabel(opponent: NoticeOpponent): string {
  return opponent.username.length === 0 ? 'Someone' : `@${opponent.username}`;
}

export async function noticeOpponent(
  profiles: ProfileReadRepository,
  person: MultiplayerNoticePerson
): Promise<NoticeOpponent> {
  const card = await profiles.readCardById(person.opponentId);
  return {
    userId: person.opponentId,
    username: card?.username ?? '',
    avatarConfig: card?.avatarConfig ?? null,
  };
}

export function noticePresentation(
  opponent: NoticeOpponent,
  text: { readonly title: string; readonly body?: string | undefined },
  path: string
): PublishNotificationInput['presentation'] {
  return {
    title: text.title,
    ...(text.body === undefined ? {} : { body: text.body }),
    avatar: {
      fallbackLabel: opponentLabel(opponent),
      avatarConfig: opponent.avatarConfig,
    },
    deepLink: { path },
  };
}

export type NoticeReconcile = {
  readonly gameType: string;
  readonly text?: GameNoticeText | undefined;
  readonly tx: SqlTx;
  readonly notifications: Notifications;
  readonly game: MultiplayerGame;
  readonly person: MultiplayerNoticePerson;
  readonly opponent: NoticeOpponent;
};

export type TurnNoticeReconcile = Omit<NoticeReconcile, 'notifications'> & {
  readonly notifications: {
    readonly send: (input: PublishNotificationInput) => Promise<unknown>;
  };
};

async function heldTurnNotice(
  r: TurnNoticeReconcile
): Promise<Notification | null> {
  const existing = await findNotificationBySource(r.tx, {
    userId: r.person.userId,
    source: multiplayerTurnNoticeSource(r.game.id),
  });
  return existing?.isActive && existing.payload['revision'] === r.game.revision
    ? existing
    : null;
}

function sameReminder(
  held: Notification,
  deadline: number | null,
  opponent: NoticeOpponent
): boolean {
  const previous =
    held.expiresAt === undefined ? null : new Date(held.expiresAt).getTime();
  return (
    previous === deadline &&
    held.payload['opponentUserId'] === opponent.userId &&
    held.payload['opponentUsername'] === opponent.username &&
    held.avatar?.avatarConfig === opponent.avatarConfig
  );
}

function turnPresentation(r: TurnNoticeReconcile, reminder: boolean) {
  const opponent = opponentLabel(r.opponent);
  const title = reminder
    ? turnReminderTitle(opponent)
    : turnNoticeTitle(opponent);
  return noticePresentation(
    r.opponent,
    { title },
    multiplayerLinkRoute(r.gameType)
  );
}

export async function sendTurnNotice(
  r: TurnNoticeReconcile,
  kind: 'turn' | 'reminder'
): Promise<boolean> {
  const held = await heldTurnNotice(r);
  const reminded = held?.payload['reminder'] === true;
  const reminder = reminded || kind === 'reminder';
  const deadline = reminder ? multiplayerDeadlineMs(r.game) : null;
  if (reminded && sameReminder(held, deadline, r.opponent)) return false;

  const urgent = kind === 'reminder' && !reminded;
  await r.notifications.send({
    userId: r.person.userId,
    source: multiplayerTurnNoticeSource(r.game.id),
    category: 'action_required',
    presentation: turnPresentation(r, reminder),
    actions: [],
    payload: {
      gameId: r.game.id,
      revision: r.game.revision,
      opponentUserId: r.opponent.userId,
      opponentUsername: r.opponent.username,
      ...(reminder ? { reminder: true } : {}),
    },
    ...(deadline === null
      ? {}
      : { expiresAt: new Date(deadline).toISOString() }),
    groupKey: 'chess:multiplayer-turns',
    priority: reminder ? TIME_CRITICAL_PRIORITY : TURN_NOTICE_PRIORITY,
    resurface: held === null || urgent,
    urgent,
  });
  return true;
}
