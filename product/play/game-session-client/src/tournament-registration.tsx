import { t } from '@lingui/core/macro';
import { createSteadySignal } from '@platform/clock-client/steady';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Confirmation } from '@platform/ui-semantic-client/semantic-surface';
import {
  type Tournament,
  tournamentRevision,
  tournamentSize,
} from '@product/game-session-shared/space-tournament';
import { tournamentRulesAvailable } from '@product/game-session-shared/tournament-options';
import {
  PreparationStep,
  TournamentRoster,
} from '@product/game-ui-client/game-menu-screen';
import { UserProfileAvatar } from '@product/profile-client/user-profile-avatar';
import { UserUsername } from '@product/profile-client/user-username';
import { DefineBackButton } from '@product/spaces-client/spaces-nav-context';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { createMemo, createUniqueId, Show } from 'solid-js';
import { usePersonName } from './game-session-status';
import { Schedule, useStartReady } from './tournament-schedule';
import type { Actions } from './use-tournament-actions';

function EntrantAvatar(props: { id: string }) {
  const name = usePersonName(() => props.id);
  return (
    <UserProfileAvatar profileId={props.id} name={name()} purpose="roster" />
  );
}

function RegistrationList(props: {
  entry: Tournament;
  limit: number;
  me: string;
}) {
  return (
    <TournamentRoster
      players={props.entry.players}
      limit={props.limit}
      me={props.me}
      closed={props.entry.limit !== null}
      avatar={(id) => <EntrantAvatar id={id} />}
      name={(id) => (
        <UserUsername profileId={id} purpose="player" withAt={false} />
      )}
    />
  );
}

type RegistrationProps = {
  entry: Tournament;
  me: string;
  actions: Actions;
};

export function useRegistrationCancellation(
  entry: () => Tournament | undefined,
  actions: Actions
) {
  const request = createMemo(() => {
    const current = entry();
    if (
      current?.first !== null ||
      current.limit !== null ||
      !actions.host() ||
      actions.disabled() ||
      actions.playing()
    )
      return;
    return { id: current.id, expected: tournamentRevision(current) };
  });
  const [open, setOpen] = createSteadySignal(request, () => false);
  const dismiss = () => setOpen(false);
  return {
    open,
    dismiss,
    disabled: () => !request(),
    ask: () => setOpen(!!request()),
    confirm: () => {
      const target = request();
      if (!open() || !target) return;
      dismiss();
      void actions.send({ operation: 'close', ...target });
    },
  };
}

type Cancellation = ReturnType<typeof useRegistrationCancellation>;

function ManageRegistration(props: {
  playing: boolean;
  cancellation: Cancellation;
}) {
  const { cancellation } = props;
  return (
    <>
      <Show when={props.playing}>
        <Narrative purpose="metadata">
          {t`Finish the current game before changing the tournament.`}
        </Narrative>
      </Show>
      <Details
        purpose="alternatives"
        title={t`Manage registration`}
        toggleTestId="tournament-manage"
      >
        <Action
          purpose="request-removal"
          scope="task"
          label={t`Cancel registration`}
          opens="dialog"
          dataSet={{ testid: 'tournament-close' }}
          disabled={cancellation.disabled()}
          run={cancellation.ask}
        />
      </Details>
      <Show when={cancellation.open()}>
        <DefineBackButton
          label={t`Tournaments`}
          onPress={cancellation.dismiss}
        />
        <Confirmation
          consequence="destructive"
          visible
          title={t`Cancel registration for everyone?`}
          message={t`Everyone loses their place. You can’t reopen this registration.`}
          confirmLabel={t`Cancel for everyone`}
          cancelLabel={t`Go back`}
          confirmDataSet={{ testid: 'tournament-confirm' }}
          onConfirm={cancellation.confirm}
          onCancel={cancellation.dismiss}
        />
      </Show>
    </>
  );
}

function useRulesAvailable(props: { entry: Tournament }) {
  const rules = useTurnGames();
  return createMemo(() => tournamentRulesAvailable(rules, props.entry));
}

function useRegistration(props: RegistrationProps) {
  const available = useRulesAvailable(props);
  const joined = createMemo(() => props.entry.players.includes(props.me));
  const size = createMemo(() =>
    tournamentSize(props.entry.seats, props.entry.format)
  );
  const ready = useStartReady(() => props.entry.startsAt);
  const missing = () => size().min - props.entry.players.length;
  const canJoin = () => available() && props.entry.players.length < size().max;
  const canStart = () =>
    props.actions.host() &&
    available() &&
    ready() &&
    missing() <= 0 &&
    !props.actions.playing();
  const rosterStatus = () => {
    if (!joined()) {
      if (!canJoin()) return t`Registration is full.`;
      if (!props.actions.host()) return;
    }
    if (missing() > 0)
      return missing() === 1
        ? t`Waiting for one more player.`
        : t`Waiting for ${missing()} more players.`;
    if (props.actions.host())
      return ready() ? undefined : t`Waiting for the scheduled start time.`;
    return ready() ? t`You’re in. Waiting for the host to start.` : undefined;
  };
  const waiting = () =>
    available()
      ? rosterStatus()
      : props.actions.host()
        ? t`These rules are unavailable. Cancel registration and start over.`
        : t`These rules are unavailable. Ask the host to start over.`;
  const joinFirst = () => !joined() && canJoin() && !canStart();
  const startDisabled = () => !canStart() || props.actions.disabled();
  const start = () =>
    void props.actions.send({
      operation: 'start',
      id: props.entry.id,
      expected: tournamentRevision(props.entry),
    });
  return { joined, canJoin, joinFirst, startDisabled, waiting, start };
}

/** Where registration stands, over starting the tournament and taking or giving up a place. */
export function RegistrationStep(
  props: RegistrationProps & { cancelling: boolean }
) {
  const reasonId = createUniqueId();
  const { joined, canJoin, joinFirst, startDisabled, waiting, start } =
    useRegistration(props);
  const joinBlocked = () => !joined() && !canJoin();
  const reason = (blocked: boolean) =>
    blocked && waiting() ? reasonId : undefined;
  return (
    <PreparationStep
      task="start"
      progress={
        <Show when={waiting()}>
          <Narrative id={reasonId} purpose="guidance" update="event">
            {waiting()}
          </Narrative>
        </Show>
      }
      secondary={
        <Action
          purpose={joinFirst() ? 'primary' : 'alternative'}
          scope="step"
          task={joined() ? 'leave' : undefined}
          label={joined() ? t`Leave tournament` : t`Join tournament`}
          describedBy={reason(joinBlocked())}
          dataSet={{
            testid: joined() ? 'tournament-leave' : 'tournament-join',
          }}
          disabled={
            props.cancelling || props.actions.disabled() || joinBlocked()
          }
          run={() =>
            void props.actions.send({
              operation: joined() ? 'leave' : 'join',
              id: props.entry.id,
            })
          }
        />
      }
    >
      <Show when={props.actions.host()}>
        <Action
          purpose={joinFirst() ? 'alternative' : 'primary'}
          scope="step"
          task="play"
          label={t`Start tournament`}
          dataSet={{ testid: 'tournament-start' }}
          disabled={props.cancelling || startDisabled()}
          describedBy={reason(startDisabled())}
          run={start}
        />
      </Show>
    </PreparationStep>
  );
}

export function Registration(
  props: RegistrationProps & { cancellation: Cancellation }
) {
  const available = useRulesAvailable(props);
  const ready = useStartReady(() => props.entry.startsAt);
  const size = createMemo(() =>
    tournamentSize(props.entry.seats, props.entry.format)
  );
  return (
    <Section purpose="workflow">
      <Schedule
        startsAt={props.entry.startsAt}
        ready={available() && ready()}
      />
      <RegistrationList entry={props.entry} limit={size().max} me={props.me} />
      <Show
        when={
          props.entry.limit === null &&
          available() &&
          props.entry.players.length < size().max &&
          (props.actions.host() || props.entry.players.includes(props.me))
        }
      >
        <Section purpose="quickActions">
          <Action
            purpose="alternative"
            scope="task"
            task="share"
            label={t`Invite friends by link`}
            dataSet={{ testid: 'tournament-share' }}
            disabled={props.cancellation.open()}
            run={props.actions.share}
          />
        </Section>
      </Show>
      <Show when={props.actions.host() && props.entry.limit === null}>
        <ManageRegistration
          playing={props.actions.playing()}
          cancellation={props.cancellation}
        />
      </Show>
    </Section>
  );
}
