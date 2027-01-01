import { assert } from '@platform/assert-shared/singleton';
import { useTimers } from '@platform/clock-client/solid';
import type { Timers } from '@platform/clock-shared/types';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type {
  AnyServerMutation,
  MutateResult,
  Mutation,
} from '@platform/sync-engine-shared/mutations-types';
import type {
  OperationSelection,
  OperationWatch,
} from '@platform/sync-engine-snapshots-client/operation-observer';
import {
  archiveNotification,
  dismissNotification,
  markAllNotificationsRead,
  markNotificationRead,
  setTurnMuted,
} from '@product/notifications-shared/notification-mutations';
import { performNotificationAction } from '@product/notifications-shared/perform-notification-action';
import { InboxChoiceRefused } from './inbox-choice-failure';
import { waitForSettledOperation } from './wait-for-settled-operation';

export class InboxAnswerUnconfirmed extends Error {
  readonly check: () => Promise<void>;

  constructor(check: () => Promise<void>, options?: ErrorOptions) {
    super('The inbox has not confirmed this answer yet.', options);
    assert.ok(
      typeof check === 'function',
      'A submitted answer needs an operation check'
    );
    this.name = 'InboxAnswerUnconfirmed';
    this.check = check;
  }
}

export type NotificationsActions = {
  readonly muteTurn: (interactionId: string, muted: boolean) => Promise<void>;
  readonly markRead: (interactionId: string) => Promise<void>;
  readonly markAllRead: () => Promise<void>;
  readonly archive: (interactionId: string) => Promise<void>;
  readonly dismiss: (interactionId: string) => Promise<void>;
  readonly performAction: (
    interactionId: string,
    actionId: string
  ) => Promise<void>;
};

async function accepted(submitting: Promise<MutateResult>): Promise<string> {
  const submitted = await submitting;
  if (submitted.ok) return submitted.mutationId;
  const [refusal] = submitted.failures;
  throw new InboxChoiceRefused(
    refusal?.code ?? 'REFUSED',
    refusal?.message ?? 'The change was refused.'
  );
}

export type NotificationsActionDeps = {
  readonly mutate: <A>(m: Mutation<A>, args: A) => Promise<MutateResult>;
  readonly openOperation: (
    def: AnyServerMutation,
    selection: OperationSelection
  ) => OperationWatch<unknown>;
  readonly timers: Timers;
};

export function createNotificationsActions(
  deps: NotificationsActionDeps
): NotificationsActions {
  const choose = async (submitting: Promise<MutateResult>): Promise<void> => {
    await accepted(submitting);
  };

  const performAction = async (
    notificationId: string,
    actionId: string
  ): Promise<void> => {
    const mutationId = await accepted(
      deps.mutate(performNotificationAction, { notificationId, actionId })
    );
    const observe = async () =>
      waitForSettledOperation(
        deps.openOperation(performNotificationAction, { mutationId }),
        deps.timers
      );
    const submitted: InboxAnswerUnconfirmed = new InboxAnswerUnconfirmed(
      async () => {
        const outcome = await observe().catch((cause: unknown) => {
          throw new InboxAnswerUnconfirmed(submitted.check, { cause });
        });
        if (outcome.phase === 'succeeded') return;
        if (outcome.phase === 'rejected')
          throw new InboxChoiceRefused(outcome.code, outcome.message);
        throw submitted;
      }
    );
    await submitted.check();
  };

  return {
    muteTurn: (notificationId, muted) =>
      choose(deps.mutate(setTurnMuted, { notificationId, muted })),
    markRead: (notificationId) =>
      choose(deps.mutate(markNotificationRead, { notificationId })),
    markAllRead: () => choose(deps.mutate(markAllNotificationsRead, {})),
    archive: (notificationId) =>
      choose(deps.mutate(archiveNotification, { notificationId })),
    dismiss: (notificationId) =>
      choose(deps.mutate(dismissNotification, { notificationId })),
    performAction,
  };
}

export function useNotificationsActions(): NotificationsActions {
  const client = useMutationClient();
  const engine = useSyncEngine();
  const timers = useTimers();
  return createNotificationsActions({
    mutate: (m, args) => client.mutate(m, args),
    openOperation: (def, selection) => engine.openOperation(def, selection),
    timers,
  });
}
