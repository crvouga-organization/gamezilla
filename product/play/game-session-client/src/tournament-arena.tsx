import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { SetupChoice } from '@platform/ui-semantic-client/semantic-selection';
import {
  arenaPaused,
  assignedToTournament,
} from '@product/game-session-shared/arena-membership';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import {
  type Tournament,
  tournamentRevision,
} from '@product/game-session-shared/space-tournament';
import { DefineBackButton } from '@product/spaces-client/spaces-nav-context';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { createSignal, Show } from 'solid-js';
import { createServerTimedValue } from './server-time';
import type { Actions } from './use-tournament-actions';

export function ArenaDuration(props: {
  minutes: number;
  change: (minutes: number) => void;
}) {
  return (
    <SetupChoice
      dataSet={{ testid: 'tournament-duration' }}
      label={t`Arena duration`}
      value={String(props.minutes)}
      change={(value) => props.change(Number(value))}
      options={[5, 15, 30, 60].map((minutes) => ({
        key: String(minutes),
        label: t`${minutes} min`,
        testid: `tournament-duration-${minutes}`,
      }))}
    />
  );
}

export function useArenaExpired(endsAt: () => number | undefined) {
  return createServerTimedValue(
    (now) => {
      const end = endsAt();
      return end !== undefined && now >= end;
    },
    (expired) => (expired ? null : (endsAt() ?? null))
  );
}

function countdown(seconds: number | undefined) {
  if (!seconds) return null;
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return t`${time} remaining`;
}

export function ArenaTime(props: {
  endsAt: number | undefined;
  minutes: number;
  closed: boolean;
}) {
  const seconds = createServerTimedValue(
    (now) => {
      if (props.closed) return 0;
      if (props.endsAt === undefined) return undefined;
      return Math.max(0, Math.ceil((props.endsAt - now) / 1000));
    },
    (left) =>
      left && props.endsAt !== undefined
        ? props.endsAt - (left - 1) * 1000
        : null
  );
  const status = () => {
    if (seconds() === undefined)
      return t`Arena duration · ${props.minutes} min`;
    if (seconds() === 0)
      return t`No new games can start. Games already underway still count.`;
    return t`Arena in progress.`;
  };

  return (
    <Narrative purpose="measurement" testId="tournament-arena-time">
      <Phrase purpose="metadata" update="event">
        {status()}
      </Phrase>{' '}
      {countdown(seconds())}
    </Narrative>
  );
}

type ParticipationActions = Pick<Actions, 'send' | 'disabled'>;

type WithdrawalProps = {
  entry: Tournament;
  me: string;
  actions: ParticipationActions;
};

function useWithdrawalEligibility(props: WithdrawalProps) {
  const reserved = useSpaceRoomSelector((state) =>
    assignedToTournament(
      GameSessionsAttr.from(state).current,
      props.entry,
      props.me
    )
  );
  return () =>
    props.entry.players.includes(props.me) &&
    !props.entry.withdrawals?.some((w) => w.person === props.me) &&
    !reserved();
}

export function TournamentWithdrawal(props: WithdrawalProps) {
  const eligible = useWithdrawalEligibility(props);
  const [confirm, ask] = createSignal<string>();
  const paused = () => arenaPaused(props.entry, props.me);
  const { key, withdraw } = withdrawalActions(props, () => ask(undefined));
  return (
    <Show when={eligible()}>
      <Section purpose="report">
        <Show
          when={confirm() === key()}
          fallback={
            <PairingControls
              entry={props.entry}
              actions={props.actions}
              paused={paused()}
              requestWithdrawal={() => ask(key())}
            />
          }
        >
          <DefineBackButton
            label={t`Tournaments`}
            onPress={() => ask(undefined)}
          />
          <Narrative purpose="metadata" update="event">
            <Trans>
              You keep your points and can stay to watch. You can’t rejoin this
              tournament.
            </Trans>
          </Narrative>
          <Section purpose="quickActions">
            <Action
              purpose="request-removal"
              scope="task"
              label={t`Confirm withdrawal`}
              run={withdraw}
              disabled={props.actions.disabled()}
              dataSet={{ testid: 'tournament-arena-confirm' }}
            />
            <Action
              purpose="alternative"
              scope="task"
              label={paused() ? t`Stay in Arena` : t`Keep playing`}
              run={() => ask(undefined)}
              dataSet={{ testid: 'tournament-arena-stay' }}
            />
          </Section>
        </Show>
      </Section>
    </Show>
  );
}

function PairingControls(props: {
  entry: Tournament;
  actions: ParticipationActions;
  paused: boolean;
  requestWithdrawal: () => void;
}) {
  const changePairings = () => {
    void props.actions.send({
      operation: props.paused ? 'resume' : 'pause',
      id: props.entry.id,
      revision: props.entry.pauseRevision ?? 0,
    });
  };
  const arena = () => props.entry.format === 'arena';
  return (
    <>
      <Show when={arena()}>
        <Narrative purpose="metadata" update="event">
          {props.paused
            ? t`Pairings paused. You keep your points and the Arena timer keeps running.`
            : t`Pause pairings to take a break. You keep your points and the Arena timer keeps running.`}
        </Narrative>
      </Show>
      <Section purpose="quickActions">
        <Show when={arena()}>
          <Action
            purpose="alternative"
            scope="task"
            label={props.paused ? t`Resume pairings` : t`Pause pairings`}
            run={changePairings}
            disabled={props.actions.disabled()}
            dataSet={{
              testid: props.paused
                ? 'tournament-arena-resume'
                : 'tournament-arena-pause',
            }}
          />
        </Show>
        <Action
          purpose="request-removal"
          scope="task"
          label={arena() ? t`Withdraw from Arena` : t`Withdraw from tournament`}
          run={props.requestWithdrawal}
          disabled={props.actions.disabled()}
          dataSet={{
            testid: arena()
              ? 'tournament-arena-withdraw'
              : 'tournament-withdraw',
          }}
        />
      </Section>
    </>
  );
}

function withdrawalActions(props: WithdrawalProps, cancel: () => void) {
  const revision = () =>
    props.entry.format === 'arena'
      ? undefined
      : tournamentRevision(props.entry);
  const key = () => JSON.stringify([props.entry.id, revision()]);
  const withdraw = () => {
    cancel();
    const expected = revision();
    void props.actions.send({
      operation: 'withdraw',
      id: props.entry.id,
      ...(expected ? { expected } : {}),
    });
  };
  return { key, withdraw };
}
