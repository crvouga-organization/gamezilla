import { t } from '@lingui/core/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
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
import { createMemo, createSignal, Show } from 'solid-js';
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
  const revision = createMemo(() => {
    const current = entry();
    if (!actions.host() || current?.first !== null || current.limit !== null)
      return;
    return JSON.stringify([current.id, tournamentRevision(current)]);
  });
  // A different roster or a change of host needs a fresh decision.
  const [open, setOpen] = createSignal<boolean>(() => {
    revision();
    return false;
  });
  return { open, ask: () => setOpen(true), dismiss: () => setOpen(false) };
}

type Cancellation = ReturnType<typeof useRegistrationCancellation>;

function ManageRegistration(props: {
  entry: Tournament;
  actions: Actions;
  cancellation: Cancellation;
}) {
  const { actions, cancellation } = props;
  const blocked = () => actions.disabled() || actions.playing();
  const cancel = () => {
    if (!cancellation.open() || blocked()) return;
    cancellation.dismiss();
    void actions.send({
      operation: 'close',
      id: props.entry.id,
      expected: tournamentRevision(props.entry),
    });
  };
  return (
    <Show when={actions.host() && props.entry.limit === null}>
      <Show when={actions.playing()}>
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
          disabled={blocked()}
          run={cancellation.ask}
        />
      </Details>
      <Show when={cancellation.open()}>
        <DefineBackButton
          label={t`Tournaments`}
          onPress={cancellation.dismiss}
        />
        <Surface
          purpose="decision"
          visible
          title={t`Cancel registration for everyone?`}
          onClose={cancellation.dismiss}
        >
          <Section purpose="workflow">
            <Narrative purpose="body">
              {t`Everyone loses their place. To play, you’ll need to create a new tournament.`}
            </Narrative>
            <Action
              purpose="request-removal"
              label={t`Cancel for everyone`}
              dataSet={{ testid: 'tournament-confirm' }}
              disabled={blocked()}
              run={cancel}
            />
            <Action
              purpose="alternative"
              label={t`Go back`}
              run={cancellation.dismiss}
            />
          </Section>
        </Surface>
      </Show>
    </Show>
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
  const canStart = () => available() && ready() && missing() <= 0;
  const rosterStatus = () => {
    if (!joined() && !canJoin()) return t`Registration is full.`;
    if (!joined() && !props.actions.host()) return;
    if (missing() > 0)
      return missing() === 1
        ? t`Waiting for one more player.`
        : t`Waiting for ${missing()} more players.`;
    if (joined() && !props.actions.host() && !props.entry.startsAt)
      return t`You’re in. Waiting for the host to start.`;
    return undefined;
  };
  const waiting = () =>
    available()
      ? rosterStatus()
      : props.actions.host()
        ? t`These rules are unavailable. Cancel registration and start over.`
        : t`These rules are unavailable. Ask the host to start over.`;
  const joinFirst = () =>
    !joined() && canJoin() && (!props.actions.host() || missing() > 0);
  const startDisabled = () =>
    !canStart() || props.actions.disabled() || props.actions.playing();
  return { joined, canJoin, joinFirst, startDisabled, waiting };
}

/** Where registration stands, over starting the tournament and taking or giving up a place. */
export function RegistrationStep(
  props: RegistrationProps & { cancelling: boolean }
) {
  const { joined, canJoin, joinFirst, startDisabled, waiting } =
    useRegistration(props);
  return (
    <PreparationStep
      task="start"
      progress={
        <Show when={waiting()}>
          <Narrative purpose="guidance" update="event">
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
          dataSet={{
            testid: joined() ? 'tournament-leave' : 'tournament-join',
          }}
          disabled={
            props.cancelling ||
            props.actions.disabled() ||
            (!joined() && !canJoin())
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
          run={() =>
            void props.actions.send({
              operation: 'start',
              id: props.entry.id,
              expected: tournamentRevision(props.entry),
            })
          }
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
          props.entry.players.includes(props.me)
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
      <ManageRegistration
        entry={props.entry}
        actions={props.actions}
        cancellation={props.cancellation}
      />
    </Section>
  );
}
