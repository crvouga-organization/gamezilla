import { deferredComponent } from '@platform/async-client/deferred-component';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { DecisionSubject } from '@platform/ui-semantic-client/semantic-state';
import { Signal } from '@platform/ui-semantic-client/semantic-status';
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import type { JSX } from '@solidjs/web';
import { createContext, createSignal, useContext } from 'solid-js';
import type {
  FailedAnswer,
  SubmittedAnswer,
} from './friend-request-decision-modal';
import type { useAnswerFromInbox } from './use-accept-friend-request';
import { canAnswerRequest, sameRequest } from './use-friend-request-decision';

const FriendRequestDecisionModal = deferredComponent(
  () => import('./friend-request-decision-modal'),
  'FriendRequestDecisionModal',
  { fallback: () => <Signal event="opening" />, whenMissing: 'say-so' }
);

type RequestSubject = {
  readonly current: () => Notification;
  readonly actions: NotificationCardActions;
  readonly restoreFocus?: (() => void) | undefined;
};

type OpenRequest = RequestSubject & { readonly failure?: FailedAnswer };

type LeftAnswer = {
  readonly item: Notification;
  readonly result: 'waiting' | 'confirmed' | FailedAnswer;
};

function createLeftAnswers() {
  const [rows, setRows] = createSignal<readonly LeftAnswer[]>([]);
  const find = (item: Notification) =>
    rows().find((row) => sameRequest(row.item, item));
  const remove = (item: Notification) =>
    setRows((previous) => previous.filter((row) => row.item.id !== item.id));
  const keep = (item: Notification, answer: SubmittedAnswer | FailedAnswer) => {
    remove(item);
    const row: LeftAnswer = {
      item,
      result: 'error' in answer ? answer : 'waiting',
    };
    setRows((previous) => [...previous, row]);
    if ('error' in answer) return;
    const settle = (result: LeftAnswer['result']) =>
      setRows((previous) =>
        previous.map((old) => (old === row ? { item, result } : old))
      );
    void answer.outcome.then(
      () => settle('confirmed'),
      (cause: unknown) =>
        settle({
          choice: answer.choice,
          error: cause instanceof Error ? cause : new Error('Answer failed'),
        })
    );
  };
  return { find, keep, remove };
}

export function createRequestDecisions() {
  const left = createLeftAnswers();
  const [shown, setShown] = createSignal<OpenRequest | null>(null);
  createSteadyEffect(shown, (current, previous) => {
    if (!current) previous?.restoreFocus?.();
  });
  const [pending, setPending] = createSignal<readonly Notification[]>([]);
  const busy = (item: Notification) =>
    shown() !== null || pending().some((row) => sameRequest(row, item));
  const open = (request: RequestSubject) => {
    const item = request.current();
    const saved = left.find(item)?.result;
    if (busy(item) || typeof saved === 'string') return false;
    if (saved) left.remove(item);
    setShown(saved ? { ...request, failure: saved } : request);
    return true;
  };
  const answer = async (
    request: RequestSubject,
    choice: FailedAnswer['choice'],
    perform: ReturnType<typeof useAnswerFromInbox>
  ) => {
    const item = request.current();
    if (busy(item) || left.find(item) || !canAnswerRequest(item, choice))
      return;
    setPending((rows) => [...rows, item]);
    try {
      await perform(request.actions, item.id, choice);
      request.restoreFocus?.();
    } catch (cause) {
      const current = request.current();
      if (current.isActive && !current.isDismissed) {
        const error =
          cause instanceof Error ? cause : new Error('Answer failed');
        const failure = { choice, error };
        if (shown()) left.keep(current, failure);
        else setShown({ ...request, failure });
      }
      throw cause;
    } finally {
      setPending((rows) => rows.filter((row) => row !== item));
    }
  };
  return {
    shown,
    busy: (item: Notification) => busy(item) || !!left.find(item),
    saved: (item: Notification) => left.find(item)?.result,
    keep: left.keep,
    answer,
    open,
    close: () => setShown(null),
  };
}

export type FriendRequestDecision = ReturnType<typeof createRequestDecisions>;

const FriendRequestDecisionContext =
  createContext<FriendRequestDecision | null>(null);

export function FriendRequestDecisionProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const value = createRequestDecisions();
  return (
    <FriendRequestDecisionContext value={value}>
      {props.children}
      <DecisionSubject subject={value.shown()}>
        {(snapshot, pending) => (
          <FriendRequestDecisionModal
            visible={pending()}
            interaction={snapshot.current()}
            initialFailure={snapshot.failure}
            actions={snapshot.actions}
            onLeaveAnswer={value.keep}
            onClose={value.close}
          />
        )}
      </DecisionSubject>
    </FriendRequestDecisionContext>
  );
}

export function useFriendRequestDecisionOptional(): FriendRequestDecision | null {
  return useContext(FriendRequestDecisionContext);
}
