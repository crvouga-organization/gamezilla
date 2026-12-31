import sql from '@platform/sql-shared/sql';
import {
  MULTIPLAYER_NOTICE_NAMESPACE,
  MULTIPLAYER_RESULT_NOTICE,
  MULTIPLAYER_TURN_NOTICE,
  multiplayerTurnNoticeSource,
} from '@product/game-matchmaking-shared/multiplayer-notices';
import { openInbox } from '@product/notifications-harness/notifications-actions';
import type { Notification } from '@product/notifications-shared/notification';
import {
  buildNotificationId,
  notificationCardOpenTestId,
  notificationCardTestId,
} from '@product/notifications-shared/notification-id';
import { inboxListSql } from '@product/notifications-shared/notifications-queries';
import { clientRowToInteraction } from '@product/notifications-shared/row-mapper';
import { Handles } from '@product/test-ids-shared/handles';
import {
  actorUi,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  actorLocalSql,
  signedInAccountOf,
} from '@product/test-world-harness/identity';
import { multiplayerFixture } from './multiplayer-fixtures-core';
import { present } from './present-value';

export type MultiplayerNoticeKind = 'turn' | 'result';

export type ShownMultiplayerNotice = {
  readonly kind: MultiplayerNoticeKind;
  readonly gameId: string;
  readonly opponentUserId: string;
  readonly unread: boolean;
  readonly reminder: boolean;
  readonly result: string | null;
  readonly reason: string | null;
  readonly flaggedSide: string | null;
  readonly text: string;
};

const MULTIPLAYER_SURFACES = [
  'multiplayer-game',
  'multiplayer-waiting',
  'multiplayer-find',
] as const;

const KINDS: Readonly<Record<string, MultiplayerNoticeKind>> = {
  [MULTIPLAYER_TURN_NOTICE]: 'turn',
  [MULTIPLAYER_RESULT_NOTICE]: 'result',
};

function field(notice: Notification, key: string): string | null {
  const value = notice.payload[key];
  return typeof value === 'string' ? value : null;
}

function sourceOf(notice: Notification) {
  return {
    namespace: notice.sourceNamespace,
    type: notice.sourceType,
    id: notice.sourceId,
  };
}

async function inboxNotices(
  s: ProductHarness,
  actor: string
): Promise<readonly Notification[]> {
  const db = actorLocalSql(s, actor);
  const owner = await signedInAccountOf(s, actor);
  if (db === null || owner === null) return [];
  const rows = await db.query(inboxListSql(owner, 'all'));
  return rows
    .map((row) => clientRowToInteraction({ ...row }))
    .filter(
      (notice) =>
        notice.sourceNamespace === MULTIPLAYER_NOTICE_NAMESPACE &&
        KINDS[notice.sourceType] !== undefined
    );
}

function shownAs(notice: Notification, text: string): ShownMultiplayerNotice {
  return {
    kind: present(KINDS[notice.sourceType], 'KINDS[notice.sourceType]'),
    gameId: notice.sourceId,
    opponentUserId: field(notice, 'opponentUserId') ?? '',
    unread: notice.isUnread,
    reminder: notice.payload['reminder'] === true,
    result: field(notice, 'result'),
    reason: field(notice, 'reason'),
    flaggedSide: field(notice, 'flaggedSide'),
    text,
  };
}

export async function heldMultiplayerNotices(
  s: ProductHarness,
  actor: string
): Promise<readonly ShownMultiplayerNotice[]> {
  return (await inboxNotices(s, actor)).map((notice) =>
    shownAs(notice, notice.title)
  );
}

export async function shownMultiplayerNotices(
  s: ProductHarness,
  actor: string
): Promise<readonly ShownMultiplayerNotice[]> {
  await Promise.resolve(openInbox.act(s, actor));
  const ui = await actorUi(s, actor);
  await ui
    .get(Handles.notificationsFilterAll)
    .expect.visible({ timeoutMs: 10_000 });
  const shown: ShownMultiplayerNotice[] = [];
  for (const notice of await inboxNotices(s, actor)) {
    const card = ui.get(notificationCardTestId(sourceOf(notice)));
    if (!(await card.isVisible())) continue;
    shown.push(shownAs(notice, (await card.text()) ?? ''));
  }
  return shown;
}

export const openYourTurn = scenarioAction({
  name: 'openYourTurn',
  act: async (s, actor: string) => {
    await Promise.resolve(openInbox.act(s, actor));
    const ui = await actorUi(s, actor);
    await ui.get(Handles.notificationsFilterTurns).tap();
    await s.session.waitForIdle();
  },
});

export async function turnBoardListed(
  s: ProductHarness,
  actor: string,
  gameId: string
) {
  const ui = await actorUi(s, actor);
  const tab = ui.get(Handles.notificationsFilterTurns);
  if ((await tab.attribute('aria-selected')) !== 'true') return null;
  return ui
    .get(notificationCardTestId(multiplayerTurnNoticeSource(gameId)))
    .isVisible();
}

export const openMultiplayerNotice = scenarioAction({
  name: 'openMultiplayerNotice',
  act: async (s, actor: string, kind: MultiplayerNoticeKind) => {
    await Promise.resolve(openInbox.act(s, actor));
    const notice = (await inboxNotices(s, actor)).find(
      (candidate) => KINDS[candidate.sourceType] === kind
    );
    if (notice === undefined)
      throw new Error(`${actor}'s inbox shows no ${kind} notice`);
    const ui = await actorUi(s, actor);
    const target =
      notice.actions.length > 0
        ? notificationCardOpenTestId(sourceOf(notice))
        : notificationCardTestId(sourceOf(notice));
    await ui.get(target).tap();
    await s.session.waitForIdle();
    await pollUntil(
      s,
      async () => {
        for (const surface of MULTIPLAYER_SURFACES)
          if (await ui.get(surface).isVisible()) return true;
        return null;
      },
      { maxMs: 5000, actor, description: 'finding an opponent from the notice' }
    );
  },
});

export const givenOpenedTurnNotice = scenarioAction({
  name: 'givenOpenedTurnNotice',
  act: (s, actor: string, gameId: string) =>
    multiplayerFixture(s, actor, async (tx, env) => {
      const nowIso = env.now().toISOString();
      const id = buildNotificationId(
        multiplayerTurnNoticeSource(gameId),
        env.actorId
      );
      await tx.run(
        sql`UPDATE notifications SET read_at = ${nowIso}, updated_at = ${nowIso} WHERE id = ${id}`
      );
      return [env.actorId];
    }),
});
