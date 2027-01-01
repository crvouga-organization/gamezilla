import { useTimers } from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  type Continuation,
  useConfirmNavigation,
  useContinuation,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Prompt, Surface } from '@platform/ui-semantic-client/semantic-surface';
import { useModeration } from '@product/moderation-client/moderation-context';
import { storedText } from '@product/moderation-shared/user-written';
import { notificationOutcome } from '@product/notifications-client/notification-outcome';
import { InboxAnswerUnconfirmed } from '@product/notifications-client/use-notifications-actions';
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import { displayNotification } from '@product/notifications-shared/notification-display';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Show,
  untrack,
} from 'solid-js';
import { FriendProfileAvatar } from './friend-profile-avatar';
import { profileFromFriendRequestNotification } from './friend-request-notification-profile';
import { requestIsGone, useAnswerFromInbox } from './use-accept-friend-request';
import {
  canAnswerRequest,
  sameRequest,
  useFriendRequestDecision,
} from './use-friend-request-decision';

const ANSWERS = ['accept', 'decline'] as const;

type FriendRequestDecision = ReturnType<typeof useSubmittedAnswer>;
type RequestProfile = ReturnType<typeof profileFromFriendRequestNotification>;
type Answer = (typeof ANSWERS)[number];

export type FailedAnswer = {
  readonly choice: Answer;
  readonly error: Error;
};

export type SubmittedAnswer = {
  readonly choice: Answer;
  readonly outcome: Promise<void>;
};

const SLOW_ANSWER_MS = 8_000;

function useSubmittedAnswer(props: FriendRequestDecisionModalProps) {
  const timers = useTimers();
  const decision = useFriendRequestDecision();
  const [last, setLast] = createSignal<SubmittedAnswer>();
  const [slow, setSlow] = createSignal(false);
  const pending = () => props.visible && decision.pending();
  createSteadyEffect(pending, (waiting) => {
    setSlow(false);
    if (!waiting) return;
    const timer = timers.setTimeout(() => setSlow(true), SLOW_ANSWER_MS);
    return () => timers.clearTimeout(timer);
  });
  const run = (choice: Answer, perform: () => Promise<void>) => {
    const outcome = decision.run(perform);
    setLast({ choice, outcome });
    return outcome;
  };
  return { pending, run, last, slow, statusId: createUniqueId() };
}

type AnswerButtonProps = {
  onFailure: (failed: FailedAnswer) => void;
  retry: FailedAnswer | undefined;
  choice: Answer;
  interaction: Notification;
  actions: NotificationCardActions;
  username: string;
  onDone: () => void;
  decision: FriendRequestDecision;
  gone: boolean;
  focus: Continuation;
};

function useAnswerChoice(props: AnswerButtonProps) {
  const { t } = useLingui();
  const accepting = () => props.choice === 'accept';
  const retrying = () => props.retry?.choice === props.choice;
  const check = () =>
    props.retry?.error instanceof InboxAnswerUnconfirmed
      ? props.retry.error.check
      : undefined;
  const action = createMemo(() =>
    props.interaction.actions.find((item) => item.id === props.choice)
  );
  const labels = () => {
    return {
      idle: check()
        ? t`Check answer`
        : retrying()
          ? accepting()
            ? t`Retry accept`
            : t`Retry decline`
          : (action()?.label ?? (accepting() ? t`Accept` : t`Decline`)),
      loading: check()
        ? t`Checking…`
        : accepting()
          ? t`Accepting…`
          : t`Declining…`,
    };
  };
  return { accepting, retrying, check, action, labels };
}

function useAnswerButton(props: AnswerButtonProps) {
  const { accepting, retrying, check, action, labels } = useAnswerChoice(props);
  const answer = useAnswerFromInbox();
  const offered = () =>
    !props.gone &&
    (props.retry === undefined || retrying()) &&
    canAnswerRequest(props.interaction, props.choice);
  const submit = () => {
    const confirm = check();
    return answer(
      confirm ? { ...props.actions, performAction: confirm } : props.actions,
      props.interaction.id,
      props.choice
    );
  };
  const mutation = useOperation({
    inlineError: true,
    operation: (allowDeparture, whilePersonDecides) => {
      if (!offered()) return Promise.resolve('declined' as const);
      allowDeparture();
      return whilePersonDecides(props.decision.run(props.choice, submit));
    },
    onSuccess: () => props.onDone(),
    onError: (error) => {
      if (props.decision.pending()) return;
      props.onFailure({ choice: props.choice, error });
    },
    get disabled() {
      return props.decision.pending() || !offered();
    },
    get labels() {
      return labels();
    },
    get outcome() {
      return (
        notificationOutcome(action()) ??
        (accepting() ? 'friend-request-accepted' : 'friend-request-declined')
      );
    },
  });
  return { accepting, retrying, mutation, action };
}

function AnswerButton(props: AnswerButtonProps): JSX.Element {
  const { accepting, retrying, mutation, action } = useAnswerButton(props);
  const testId = () =>
    accepting()
      ? Handles.notificationsFriendRequestAccept(props.username)
      : Handles.notificationsFriendRequestDecline(props.username);
  return (
    <Show
      when={
        (props.decision.pending() && mutation.phase() === 'loading') ||
        (!props.gone &&
          action() &&
          (props.retry === undefined || (retrying() && !action()?.disabled)))
      }
    >
      <Action
        purpose={accepting() || retrying() ? 'primary' : 'support'}
        operation={mutation}
        continuation={props.focus}
        dataSet={props.username.length > 0 ? { testid: testId() } : undefined}
      />
    </Show>
  );
}

function ViewProfileButton(props: {
  interaction: Notification;
  username: string;
  decision: FriendRequestDecision;
  onClose: () => void;
}): JSX.Element {
  const router = useRouter();
  const confirmNavigation = useConfirmNavigation();
  const onViewProfile = () => {
    if (props.decision.pending()) return;
    confirmNavigation(() =>
      untrack(() => {
        if (props.decision.pending()) return;
        const deepLink = props.interaction.deepLink;
        if (deepLink === undefined) return;
        props.onClose();
        router.push({
          pathname: deepLink.path,
          ...(deepLink.params !== undefined ? { params: deepLink.params } : {}),
        });
      })
    );
  };
  return (
    <Action
      purpose="support"
      label={<Trans>View profile</Trans>}
      disabled={props.decision.pending()}
      run={onViewProfile}
      dataSet={
        props.username.length > 0
          ? {
              testid: Handles.notificationsFriendRequestViewProfile(
                props.username
              ),
            }
          : undefined
      }
    />
  );
}

type FailureNotice = { message: string; reason?: Error };

function RequestSummary(props: {
  failure: FailureNotice | undefined;
  profile: RequestProfile;
  interaction: Notification;
}): JSX.Element {
  const moderation = useModeration();
  const title = createMemo(
    () => displayNotification(moderation(), props.interaction).title
  );
  return (
    <Section purpose="setup">
      <Show when={!props.failure && props.profile.userId.length > 0}>
        <FriendProfileAvatar profile={props.profile} purpose="invitation" />
      </Show>
      <Narrative purpose="conclusion">{title()}</Narrative>
      <Show when={props.failure}>
        {(failure) => (
          <Narrative
            purpose="annotation"
            meaning="failure"
            update="urgent"
            failure={failure().reason}
            testId={Handles.friendRequestRefusal}
          >
            {failure().message}
          </Narrative>
        )}
      </Show>
    </Section>
  );
}

export type FriendRequestDecisionModalProps = {
  readonly visible: boolean;
  readonly initialFailure?: FailedAnswer | undefined;
  readonly interaction: Notification;
  readonly actions: NotificationCardActions;
  readonly onClose: () => void;
  readonly onLeaveAnswer?:
    | ((item: Notification, answer: SubmittedAnswer | FailedAnswer) => void)
    | undefined;
};

export function FriendRequestDecisionModal(
  props: FriendRequestDecisionModalProps
): JSX.Element {
  const subject = createMemo(() => props.interaction, { equals: sameRequest });
  return (
    <Show when={subject()} keyed>
      {(_subject) => (
        <RequestDialog
          visible={props.visible}
          initialFailure={props.initialFailure}
          interaction={props.interaction}
          actions={props.actions}
          onClose={props.onClose}
          onLeaveAnswer={props.onLeaveAnswer}
        />
      )}
    </Show>
  );
}

function useRequestAnswer(props: FriendRequestDecisionModalProps) {
  const { t } = useLingui();
  const decision = useSubmittedAnswer(props);
  const [failed, setFailed] = createSteadySignal<
    boolean,
    FailedAnswer | undefined
  >(
    () => props.visible,
    (visible) => (visible ? props.initialFailure : undefined)
  );
  const gone = () =>
    requestIsGone(failed()?.error) ||
    !ANSWERS.some((choice) => canAnswerRequest(props.interaction, choice));
  const unavailable = (last: FailedAnswer) =>
    !gone() && !canAnswerRequest(props.interaction, last.choice);
  const failure = createMemo((): FailureNotice | undefined => {
    if (decision.pending()) return undefined;
    const last = failed();
    if (gone() && !requestIsGone(last?.error))
      return { message: t`This friend request is no longer available.` };
    if (!last) return undefined;
    if (last.error instanceof InboxAnswerUnconfirmed)
      return {
        message:
          last.choice === 'accept'
            ? t`Acceptance hasn't been confirmed yet.`
            : t`Decline hasn't been confirmed yet.`,
      };
    if (unavailable(last))
      return {
        message:
          last.choice === 'accept'
            ? t`You can no longer accept this request.`
            : t`You can no longer decline this request.`,
      };
    return {
      message:
        last.choice === 'accept' ? t`Couldn't accept.` : t`Couldn't decline.`,
      reason: last.error,
    };
  });
  const leave = () => {
    const last = failed();
    const waiting = decision.pending()
      ? decision.last()
      : last?.error instanceof InboxAnswerUnconfirmed
        ? last
        : undefined;
    if (last && requestIsGone(last.error))
      props.onLeaveAnswer?.(props.interaction, last);
    else if (waiting && !gone())
      props.onLeaveAnswer?.(props.interaction, waiting);
    props.onClose();
  };
  return { decision, failed, setFailed, gone, failure, leave };
}

function RequestDialog(props: FriendRequestDecisionModalProps): JSX.Element {
  const { decision, failed, setFailed, gone, failure, leave } =
    useRequestAnswer(props);
  const profile = createMemo(() =>
    profileFromFriendRequestNotification(props.interaction)
  );

  return (
    <Surface
      pending={decision.pending() && !decision.slow()}
      purpose="decision"
      dataSet={{ testid: 'friend-request-dialog' }}
      visible={props.visible}
      onClose={() => {
        if (!decision.pending() || decision.slow()) leave();
      }}
      title={<Trans>Friend request</Trans>}
    >
      <Prompt
        outcome="choose"
        choices={
          <RequestChoices
            request={props}
            username={storedText(profile().username)}
            decision={decision}
            gone={gone()}
            failed={failed()}
            onFailure={setFailed}
            leave={leave}
          />
        }
      >
        <RequestSummary
          failure={failure()}
          profile={profile()}
          interaction={props.interaction}
        />
        <Show when={decision.pending()}>
          <Narrative purpose="guidance" id={decision.statusId} update="event">
            {decision.slow() ? (
              <Trans>
                Still waiting for confirmation. You can return to the inbox.
              </Trans>
            ) : failed()?.error instanceof InboxAnswerUnconfirmed ? (
              <Trans>Checking your answer…</Trans>
            ) : decision.last()?.choice === 'accept' ? (
              <Trans>Accepting the friend request…</Trans>
            ) : (
              <Trans>Declining the friend request…</Trans>
            )}
          </Narrative>
        </Show>
      </Prompt>
    </Surface>
  );
}

type RequestChoicesProps = {
  request: FriendRequestDecisionModalProps;
  username: string;
  decision: FriendRequestDecision;
  gone: boolean;
  failed: FailedAnswer | undefined;
  onFailure: (failure: FailedAnswer | undefined) => void;
  leave: () => void;
};

function useAnswerFocus(props: RequestChoicesProps) {
  const retry = () => (props.gone ? undefined : props.failed);
  const focus = {
    accept: useContinuation(),
    decline: useContinuation(),
    change: useContinuation(),
    exit: useContinuation(),
  };
  createSteadyEffect(
    () => {
      if (!props.request.visible) return;
      if (props.decision.pending()) return 'exit';
      if (props.gone) return 'exit';
      const last = retry();
      if (!last) return;
      if (canAnswerRequest(props.request.interaction, last.choice))
        return last.choice;
      return last.error instanceof InboxAnswerUnconfirmed ? 'exit' : 'change';
    },
    (target) => {
      if (target) focus[target].resume();
    }
  );
  const changeAnswer = () => {
    const previous = retry();
    if (!previous || props.decision.pending()) return;
    props.onFailure(undefined);
    const choice = canAnswerRequest(props.request.interaction, previous.choice)
      ? previous.choice
      : ANSWERS.find((answer) =>
          canAnswerRequest(props.request.interaction, answer)
        );
    if (choice) focus[choice].resume();
  };
  const checking = () => retry()?.error instanceof InboxAnswerUnconfirmed;
  const done = () => {
    if (!props.request.visible) return;
    const submitted = props.decision.last();
    if (submitted && checking())
      props.request.onLeaveAnswer?.(props.request.interaction, submitted);
    props.request.onClose();
  };
  return { focus, retry, changeAnswer, checking, done };
}

function RequestChoices(props: RequestChoicesProps): JSX.Element {
  const { focus, retry, changeAnswer, checking, done } = useAnswerFocus(props);
  const showProfile = () =>
    !props.gone && !retry() && props.request.interaction.deepLink;
  return (
    <>
      <For each={ANSWERS}>
        {(choice) => (
          <AnswerButton
            onFailure={props.onFailure}
            retry={retry()}
            choice={choice}
            username={props.username}
            interaction={props.request.interaction}
            actions={props.request.actions}
            onDone={done}
            decision={props.decision}
            gone={props.gone}
            focus={focus[choice]}
          />
        )}
      </For>
      <Show when={retry() && !checking()}>
        <Action
          purpose="alternative"
          label={<Trans>Change answer</Trans>}
          disabled={props.decision.pending()}
          continuation={focus.change}
          run={changeAnswer}
        />
        <Action
          purpose="support"
          label={<Trans>Cancel</Trans>}
          disabled={props.decision.pending()}
          run={props.request.onClose}
        />
      </Show>
      <Show when={props.gone || props.decision.pending() || checking()}>
        <Action
          purpose="alternative"
          label={<Trans>Back to inbox</Trans>}
          dataSet={{ testid: 'friend-request-back-to-inbox' }}
          continuation={focus.exit}
          describedBy={
            props.decision.pending() ? props.decision.statusId : undefined
          }
          run={props.leave}
        />
      </Show>
      <Show when={showProfile()}>
        <ViewProfileButton
          interaction={props.request.interaction}
          username={props.username}
          decision={props.decision}
          onClose={props.request.onClose}
        />
      </Show>
    </>
  );
}
