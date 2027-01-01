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
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import { displayNotification } from '@product/notifications-shared/notification-display';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createMemo, For, Show, untrack } from 'solid-js';
import { FriendProfileAvatar } from './friend-profile-avatar';
import { profileFromFriendRequestNotification } from './friend-request-notification-profile';
import { requestIsGone, useAnswerFromInbox } from './use-accept-friend-request';
import {
  canAnswerRequest,
  sameRequest,
  useFriendRequestDecision,
} from './use-friend-request-decision';

const ANSWERS = ['accept', 'decline'] as const;

type FriendRequestDecision = ReturnType<typeof useFriendRequestDecision>;
type RequestProfile = ReturnType<typeof profileFromFriendRequestNotification>;
type Answer = (typeof ANSWERS)[number];

export type FailedAnswer = {
  readonly choice: Answer;
  readonly error: Error;
};

type AnswerButtonProps = {
  onFailure: (failed: FailedAnswer) => void;
  retry: Answer | undefined;
  choice: Answer;
  interaction: Notification;
  actions: NotificationCardActions;
  username: string;
  onDone: () => void;
  decision: FriendRequestDecision;
  gone: boolean;
  focus: Continuation;
};

function useAnswerButton(props: AnswerButtonProps) {
  const { t } = useLingui();
  const accepting = () => props.choice === 'accept';
  const retrying = () => props.retry === props.choice;
  const action = createMemo(() =>
    props.interaction.actions.find((item) => item.id === props.choice)
  );
  const answer = useAnswerFromInbox();
  const offered = () =>
    !props.gone &&
    (props.retry === undefined || retrying()) &&
    canAnswerRequest(props.interaction, props.choice);
  const submit = () =>
    answer(props.actions, props.interaction.id, props.choice);
  const mutation = useOperation({
    inlineError: true,
    operation: () => {
      if (!offered()) return Promise.resolve('declined' as const);
      return props.decision.run(submit);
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
      return {
        idle: retrying()
          ? accepting()
            ? t`Retry accept`
            : t`Retry decline`
          : (action()?.label ?? (accepting() ? t`Accept` : t`Decline`)),
        loading: accepting() ? t`Accepting…` : t`Declining…`,
      };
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
        mutation.phase() === 'loading' ||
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
        />
      )}
    </Show>
  );
}

function useRequestAnswer(props: FriendRequestDecisionModalProps) {
  const { t } = useLingui();
  const decision = useFriendRequestDecision();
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
  const failure = createMemo((): FailureNotice | undefined => {
    if (decision.pending()) return undefined;
    const last = failed();
    if (gone() && !requestIsGone(last?.error))
      return { message: t`This friend request is no longer available.` };
    if (!last) return undefined;
    if (!gone() && !canAnswerRequest(props.interaction, last.choice))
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
  return { decision, failed, setFailed, gone, failure };
}

function RequestDialog(props: FriendRequestDecisionModalProps): JSX.Element {
  const { decision, failed, setFailed, gone, failure } =
    useRequestAnswer(props);
  const profile = createMemo(() =>
    profileFromFriendRequestNotification(props.interaction)
  );

  return (
    <Surface
      pending={decision.pending()}
      purpose="decision"
      dataSet={{ testid: 'friend-request-dialog' }}
      visible={props.visible}
      onClose={() => {
        if (!decision.pending()) props.onClose();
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
          />
        }
      >
        <RequestSummary
          failure={failure()}
          profile={profile()}
          interaction={props.interaction}
        />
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
      if (props.decision.pending() || !props.request.visible) return;
      if (props.gone) return 'exit';
      const last = retry();
      if (!last) return;
      return canAnswerRequest(props.request.interaction, last.choice)
        ? last.choice
        : 'change';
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
  return { focus, retry, changeAnswer };
}

function RequestChoices(props: RequestChoicesProps): JSX.Element {
  const { focus, retry, changeAnswer } = useAnswerFocus(props);
  return (
    <>
      <For each={ANSWERS}>
        {(choice) => (
          <AnswerButton
            onFailure={props.onFailure}
            retry={retry()?.choice}
            choice={choice}
            username={props.username}
            interaction={props.request.interaction}
            actions={props.request.actions}
            onDone={props.request.onClose}
            decision={props.decision}
            gone={props.gone}
            focus={focus[choice]}
          />
        )}
      </For>
      <Show when={retry()}>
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
      <Show when={props.gone && !props.decision.pending()}>
        <Action
          purpose="alternative"
          label={<Trans>Back to inbox</Trans>}
          dataSet={{ testid: 'friend-request-back-to-inbox' }}
          continuation={focus.exit}
          run={props.request.onClose}
        />
      </Show>
      <Show
        when={!props.gone && !retry() && props.request.interaction.deepLink}
      >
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
