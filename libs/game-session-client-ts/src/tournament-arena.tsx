import { assignedToArena } from '@libs/game-session-shared-ts/arena-membership';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import type { Tournament } from '@libs/game-session-shared-ts/space-tournament';
import { useSpaceRoomSelector } from '@libs/spaces-client-ts/use-space-room-selector';
import { t } from '@lingui/core/macro';
import { createTimedValue } from '@pkgs/clock-client-ts/solid';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { createSignal, Show } from 'solid-js';
import type { Actions } from './use-tournament-actions';

export function ArenaDuration(props: {
  minutes: number;
  change: (minutes: number) => void;
}) {
  return (
    <Choice
      purpose="mode"
      label={<Trans>Arena duration</Trans>}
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
  return createTimedValue(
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
  const seconds = createTimedValue(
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

export function ArenaWithdrawal(props: {
  entry: Tournament;
  me: string;
  actions: Actions;
}) {
  const reserved = useSpaceRoomSelector((state) =>
    assignedToArena(GameSessionsAttr.from(state).current, props.entry, props.me)
  );
  const [confirm, ask] = createSignal<string>();
  const canLeave = () =>
    props.entry.players.includes(props.me) &&
    !props.entry.withdrawals?.some((w) => w.person === props.me) &&
    !reserved();
  const send = () => {
    ask(undefined);
    void props.actions.send({ operation: 'withdraw', id: props.entry.id });
  };
  return (
    <Show when={canLeave()}>
      <Show
        when={confirm() === props.entry.id}
        fallback={
          <Action
            purpose="support"
            scope="item"
            label={t`Withdraw from Arena`}
            run={() => ask(props.entry.id)}
            disabled={props.actions.disabled()}
            dataSet={{ testid: 'tournament-arena-withdraw' }}
          />
        }
      >
        <Narrative purpose="metadata" update="event">
          <Trans>
            Keep your points and stay in the space as a spectator. You can’t
            rejoin this Arena.
          </Trans>
        </Narrative>
        <Action
          purpose="support"
          scope="item"
          label={t`Confirm withdrawal`}
          run={send}
          disabled={props.actions.disabled()}
          dataSet={{ testid: 'tournament-arena-confirm' }}
        />
        <Action
          purpose="support"
          scope="item"
          label={t`Keep playing`}
          run={() => ask(undefined)}
          dataSet={{ testid: 'tournament-arena-stay' }}
        />
      </Show>
    </Show>
  );
}
