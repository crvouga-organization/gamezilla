import { t } from '@lingui/core/macro';
import { useTimers } from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadyMemo,
} from '@platform/clock-client/steady';
import {
  type BotDifficulty,
  type GameBotChoices,
  type GameSide,
  gameSides,
} from '@platform/turn-game-shared/game-rules';
import {
  Action,
  type Continuation,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { useRandom } from '@platform/uuid-client/solid';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show, untrack } from 'solid-js';
import type { AnalysisLine } from './companion-analysis';

export function usePracticeLine(
  original: AnalysisLine,
  root: () => GameSide | undefined
) {
  const [side, setSide] = createSignal<GameSide | undefined>();
  const [failed, setFailed] = createSignal(false);
  const turn = () => original.played()?.turn ?? root();
  const waiting = () =>
    original.canPlay() && side() !== undefined && side() !== turn();
  const stop = () => {
    setSide(undefined);
    setFailed(false);
  };
  const navigate = (move: () => void) => {
    stop();
    move();
  };
  const line: AnalysisLine = {
    ...original,
    canPlay: () => original.canPlay() && !waiting(),
    play: (action) => {
      if (waiting()) return false;
      setFailed(false);
      return original.play(action);
    },
    replies: () => (waiting() ? [] : original.replies()),
    continuation: () => (waiting() ? undefined : original.continuation()),
    seek: (step) => navigate(() => original.seek(step)),
    reset: () => navigate(original.reset),
    back: () => navigate(original.back),
  };
  const reply = (action: string | null) => {
    if (!action || !original.play(action)) {
      stop();
      setFailed(true);
    }
  };
  return {
    launcher: useContinuation(),
    seatChoice: useContinuation(),
    line,
    side,
    turn,
    waiting,
    failed,
    reply,
    stop,
    chooseSeat: setSide,
    start: () => {
      setFailed(false);
      setSide(turn());
    },
  };
}

type Practice = ReturnType<typeof usePracticeLine>;
type Controls = {
  practice: Practice;
  bots: GameBotChoices;
  returnTo: Continuation | undefined;
};

export function ComputerPractice(props: {
  practice: Practice;
  close: () => void;
}) {
  const { practice } = untrack(() => props);
  function start() {
    props.close();
    practice.start();
    practice.seatChoice.resume();
  }
  return (
    <Show
      when={
        practice.line.source.bots?.choose &&
        !practice.side() &&
        practice.turn() &&
        practice.line.canPlay()
      }
    >
      <Action
        purpose="alternative"
        label={
          practice.line.variation().length
            ? t`Play computer from here`
            : t`Play against computer`
        }
        continuation={practice.launcher}
        run={start}
        dataSet={{ testid: 'companion-opponent-start' }}
      />
    </Show>
  );
}

function useComputerReplies(practice: Practice, bots: GameBotChoices) {
  const random = useRandom();
  const timers = useTimers();
  const [level, choose] = createSignal<BotDifficulty>(
    bots.difficulties.includes('medium')
      ? 'medium'
      : (bots.difficulties[0] ?? 'easy')
  );
  const path = createSteadyMemo(practice.line.path);
  const pending = () =>
    practice.waiting()
      ? {
          path: path(),
          position: practice.line.position(),
          strength: level(),
        }
      : null;
  createSteadyEffect(pending, (request) => {
    if (!request) return undefined;
    let stop: (() => void) | null = null;
    const standing = () => practice.waiting() && request.path === path();
    const timer = timers.setTimeout(() => {
      if (!standing()) return;
      let move: string | null;
      try {
        stop =
          practice.line.source.tasks?.reply(
            request.position,
            request.strength,
            random,
            (action) => {
              if (standing() && request.strength === level())
                practice.reply(action);
            }
          ) ?? null;
        if (stop) return;
        move =
          bots.choose?.(request.position, request.strength, random, null) ??
          null;
      } catch {
        move = null;
      }
      practice.reply(move);
    }, 340);
    return () => {
      timers.clearTimeout(timer);
      stop?.();
    };
  });
  return { level, choose };
}

function levelName(level: BotDifficulty) {
  if (level === 'hard') return t`Hard`;
  return level === 'easy' ? t`Easy` : t`Medium`;
}

function SeatChoices(props: { practice: Practice }) {
  const { game, rules } = props.practice.line.source;
  return (
    <Section purpose="commands">
      <For each={gameSides(rules)}>
        {(seat) => (
          <Action
            scope="command"
            purpose="alternative"
            label={t`Play as ${game.sideLabel(seat)}`}
            selected={props.practice.side() === seat}
            continuation={
              props.practice.side() === seat
                ? props.practice.seatChoice
                : undefined
            }
            run={() => props.practice.chooseSeat(seat)}
            dataSet={{ testid: 'companion-opponent-seat-' + seat }}
          />
        )}
      </For>
    </Section>
  );
}

export function ComputerReplies(props: Controls): JSX.Element {
  const { practice, bots } = untrack(() => props);
  const { level, choose } = useComputerReplies(practice, bots);
  const name = (side: GameSide) => practice.line.source.game.sideLabel(side);
  function stop() {
    practice.stop();
    (props.returnTo ?? practice.launcher).resume();
  }
  return (
    <Show when={practice.failed() || practice.side()}>
      <Section purpose="sequence">
        <Show when={practice.failed()}>
          <Narrative purpose="instruction" update="event">
            {t`No computer reply was available. Continue by hand or try again.`}
          </Narrative>
        </Show>
        <Show when={practice.side()}>
          {(side) => (
            <>
              <Narrative purpose="metadata" update="event">
                {practice.waiting()
                  ? t`Computer thinking…`
                  : t`Practicing as ${name(side())}. Unrated.`}
              </Narrative>
              <SeatChoices practice={practice} />
              <Section purpose="commands">
                <For each={bots.difficulties}>
                  {(difficulty) => (
                    <Action
                      scope="command"
                      purpose="alternative"
                      label={levelName(difficulty)}
                      selected={level() === difficulty}
                      run={() => choose(difficulty)}
                      dataSet={{ testid: 'companion-opponent-' + difficulty }}
                    />
                  )}
                </For>
                <Action
                  scope="command"
                  purpose="alternative"
                  label={t`Stop computer`}
                  run={stop}
                  dataSet={{ testid: 'companion-opponent-stop' }}
                />
              </Section>
            </>
          )}
        </Show>
      </Section>
    </Show>
  );
}
