import { t } from '@lingui/core/macro';
import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { deviceChoices } from '@platform/kv-client/device-choices';
import { jsonKvCodec } from '@platform/kv-shared/kv-state-codec';
import { Trans } from '@platform/lingui-solid-client/macro';
import { createRoomStatus } from '@platform/room-client/room-signals';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Subject } from '@platform/ui-semantic-client/semantic-state';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import {
  MatchReaction,
  REACTION_IDS,
  REACTION_POLICY,
  type ReactionId,
  ReactToMatch,
} from '@product/game-session-shared/simulation-match-input';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import type { MatchRoomClient } from './use-match-room';
import type { MultiplayerData } from './use-multiplayer-data';
import { useUnavailableOpponent } from './use-unavailable-opponent';

const key = asKeyword('chess.multiplayer/muted-reactions');
const useMute = deviceChoices<boolean>(
  key,
  jsonKvCodec(
    key,
    (value): value is Record<string, boolean> =>
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      Object.values(value).every((choice) => typeof choice === 'boolean')
  )
);

const phrases = {
  'good-game': ['friends', () => t`Good game`],
  'well-played': ['tournaments', () => t`Well played`],
  thanks: ['rewards', () => t`Thanks`],
  oops: ['puzzle', () => t`Oops`],
  'good-luck': ['victory', () => t`Good luck`],
  'nice-move': ['fire', () => t`Nice move`],
} as const;

function PhraseLabel(props: { id: ReactionId }): JSX.Element {
  const [subject, words] = phrases[props.id];
  return (
    <Section purpose="property">
      <Subject subject={subject} />
      {words()}
    </Section>
  );
}

type Props = {
  readonly me: string;
  readonly live: Pick<MatchRoomClient['live'], 'send' | 'watch'> | null;
  readonly phase: 'turn' | 'waiting' | 'finished';
};

function useIncomingReaction(props: Props, enabled: () => boolean) {
  const timers = useTimers();
  const [shown, show] = createSignal<
    ReturnType<typeof MatchReaction>['payload'] | null
  >(null);
  createSteadyEffect(
    () => props.live,
    (live) =>
      live?.watch((message) => {
        if (MatchReaction.is(message) && enabled()) show(message.payload);
      })
  );
  createSteadyEffect(shown, (value) => {
    if (!value) return;
    const timer = timers.setTimeout(() => show(null), 4_000);
    return () => timers.clearTimeout(timer);
  });
  return { shown, clear: () => show(null) };
}

function useReactions(props: Props) {
  const timers = useTimers();
  const mute = useMute();
  const muted = () => mute.choices()[props.me] === true;
  const incoming = useIncomingReaction(
    props,
    () => mute.hydrated() && !muted()
  );
  const [sent, count] = createSignal(0);
  const [waiting, wait] = createSignal(false);
  createSteadyEffect(
    () => props.phase === 'finished',
    (finished) => {
      if (finished) {
        count(0);
        wait(false);
      }
    }
  );
  createSteadyEffect(waiting, (active) => {
    if (!active) return;
    const timer = timers.setTimeout(
      () => wait(false),
      REACTION_POLICY.intervalMs
    );
    return () => timers.clearTimeout(timer);
  });
  const left = () =>
    (props.phase === 'finished' ? 1 : REACTION_POLICY.perPlayer) - sent();
  const ready = () =>
    props.live !== null &&
    props.phase !== 'waiting' &&
    !waiting() &&
    left() > 0;
  return {
    hydrated: mute.hydrated,
    muted,
    shown: incoming.shown,
    ready,
    left,
    waiting,
    toggle() {
      incoming.clear();
      mute.save(props.me, !muted());
    },
    send(id: ReactionId) {
      if (!ready() || muted() || !props.live?.send(ReactToMatch(id))) return;
      count((n) => n + 1);
      wait(true);
    },
  };
}

function instructions(
  phase: Props['phase'],
  state: ReturnType<typeof useReactions>
) {
  if (state.left() === 0)
    return phase === 'finished'
      ? t`No reactions left.`
      : t`One more when the game ends.`;
  if (phase === 'finished')
    return t`Send one last reaction while you’re both here.`;
  if (phase === 'waiting') return t`You can react on your turn.`;
  if (state.waiting()) return t`Wait a moment before reacting again.`;
  return t`You have ${state.left()} left during play and one at the end.`;
}

function ReactionPicker(props: {
  readonly phase: Props['phase'];
  readonly state: ReturnType<typeof useReactions>;
  readonly open: boolean;
  readonly close: () => void;
}) {
  const state = props.state;
  return (
    <Surface
      purpose="commands"
      title={<Trans>Quick reactions</Trans>}
      visible={props.open}
      onClose={props.close}
    >
      <Section purpose="workflow">
        <Narrative purpose="metadata">
          {instructions(props.phase, state)}
        </Narrative>
        <For each={[0, 2, 4]}>
          {(offset) => (
            <Section purpose="commands">
              <For each={REACTION_IDS.slice(offset, offset + 2)}>
                {(id) => (
                  <Action
                    purpose="alternative"
                    scope="choice"
                    disabled={!state.ready()}
                    label={<PhraseLabel id={id} />}
                    run={() => {
                      state.send(id);
                      props.close();
                    }}
                    dataSet={{ testid: 'react-' + id }}
                  />
                )}
              </For>
            </Section>
          )}
        </For>
      </Section>
    </Surface>
  );
}

export function MatchReactions(props: Props): JSX.Element {
  const state = useReactions(props);
  const [open, change] = createSignal(false);
  const close = () => change(false);
  return (
    <>
      <Show when={!state.muted()}>
        <Action
          purpose="alternative"
          scope="item"
          disabled={!state.hydrated() || props.live === null}
          opens="dialog"
          label={
            <Show when={state.shown()} keyed fallback={<Trans>React</Trans>}>
              {(message) => (
                <Phrase purpose="citation" update="event">
                  {message.from === props.me ? t`You` + ' · ' : ''}
                  {phrases[message.id][1]()}
                </Phrase>
              )}
            </Show>
          }
          run={() => change(true)}
          dataSet={{ testid: 'match-react' }}
        />
      </Show>
      <Action
        purpose="support"
        scope="item"
        label={state.muted() ? t`Unmute` : t`Mute`}
        name={state.muted() ? t`Unmute reactions` : t`Mute reactions`}
        disabled={!state.hydrated()}
        run={state.toggle}
        dataSet={{ testid: 'match-mute' }}
      />
      <ReactionPicker
        phase={props.phase}
        state={state}
        open={open()}
        close={close}
      />
    </>
  );
}

export function PlayerReactions(props: {
  readonly data: MultiplayerData;
}): JSX.Element {
  const data = props.data;
  const status = createRoomStatus(data.room);
  const unavailable = useUnavailableOpponent(data.game, data.myId);
  const playing = createMemo<string | undefined>((before) => {
    const game = data.game();
    if (!game || !data.participant() || unavailable()) return undefined;
    const reachable = game.outcome === 'ongoing' || data.room() !== null;
    return reachable || before === game.id ? game.id : undefined;
  });
  const live = createMemo(() => {
    const gameId = playing();
    if (
      gameId === undefined ||
      gameId !== data.stored()?.id ||
      !status().isSynced
    )
      return null;
    return data.room()?.live ?? null;
  });
  return (
    <Show when={playing()} keyed>
      <MatchReactions
        me={data.myId()}
        live={live()}
        phase={
          data.game()?.outcome !== 'ongoing'
            ? 'finished'
            : data.execution() || data.game()?.turn === data.myId()
              ? 'turn'
              : 'waiting'
        }
      />
    </Show>
  );
}
