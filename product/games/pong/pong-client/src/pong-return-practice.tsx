import { t } from '@lingui/core/macro';
import { useClockContext } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import {
  Action,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { PaddlePlay } from '@product/game-board-ui-client/rally';
import { useConfirmedSimulation } from '@product/game-menu-client/game-client';
import { PONG_CONFIG } from '@product/pong-shared/pong-config';
import {
  PONG_NEUTRAL_INPUT,
  type PongInput,
} from '@product/pong-shared/pong-state';
import { effectivePongConfig } from '@product/pong-shared/pong-variant';
import { createMemo, createSignal, Show, untrack } from 'solid-js';
import { dragSensitivity } from './pong-preferences';
import {
  advanceReturn,
  beginReturn,
  createPongReturnCapture,
  type PongRetry,
  RETURN_STEP_MS,
  type ReturnAttempt,
} from './pong-return';
import { createObstacles } from './pong-variant';

export function usePongRetry(board: GameBoardProps) {
  const record = createPongReturnCapture();
  const [retry, setRetry] = createSignal<PongRetry | null>(null);
  useConfirmedSimulation((frame) => setRetry(record(frame)));
  return createMemo(() => {
    const item = retry();
    if (!item || board.replay || board.simulation || board.interactive)
      return null;
    return item.result === board.finalPosition && item.result === board.position
      ? item
      : null;
  });
}

function useReturnClock(
  playing: () => boolean,
  advance: (ticks: number) => void
) {
  const source = useClockContext();
  const { timers, frame } = untrack(() => ({
    timers: source.timers,
    frame: source.frame,
  }));

  createSteadyEffect(playing, (running) => {
    if (!running) return;
    if (!frame) {
      const timer = timers.setInterval(() => advance(1), RETURN_STEP_MS);
      return () => timers.clearInterval(timer);
    }
    let last: number | undefined;
    let handle: number;
    const loop: { draw: (now: number) => void } = { draw: () => undefined };
    loop.draw = (now) => {
      last ??= now - RETURN_STEP_MS;
      const ticks = Math.floor((now - last) / RETURN_STEP_MS);
      if (ticks > 0) {
        last += ticks * RETURN_STEP_MS;
        advance(Math.min(ticks, PONG_CONFIG.maxCatchUpTicks));
      }
      if (playing()) handle = frame.request(loop.draw);
    };
    handle = frame.request(loop.draw);
    return () => frame.cancel(handle);
  });
}

function useAttempt(retry: PongRetry) {
  const [attempt, setAttempt] = createSignal(beginReturn(retry.start));
  const [started, setStarted] = createSignal(false);
  const enabled = () => attempt().outcome === 'playing';
  const side = retry.start.side === 'left' ? 'white' : 'black';
  let input: PongInput = PONG_NEUTRAL_INPUT;
  const release = () => {
    input = PONG_NEUTRAL_INPUT;
  };
  const move = (paddle: 'white' | 'black', value: PongInput) => {
    if (!enabled() || paddle !== side || value.kind === 'serve') return;
    input = value;
    if (value.kind === 'target' || value.direction !== 0) setStarted(true);
  };
  const reset = () => {
    release();
    setStarted(false);
    setAttempt(beginReturn(retry.start));
  };
  useReturnClock(
    () => started() && enabled(),
    (ticks) => {
      setAttempt((before) => {
        let next = before;
        for (let i = 0; i < ticks; i++) next = advanceReturn(next, input);
        return next;
      });
    }
  );
  const board = {
    testId: 'pong-retry',
    simulation: {
      sides: [side] as const,
      paused: false,
      stale: false,
      onInput: move,
      onRelease: release,
    },
  };
  return { attempt, started, enabled, board, reset };
}

function cue(attempt: ReturnAttempt, started: boolean) {
  if (attempt.outcome === 'returned')
    return t`Returned! You reached the ball in time.`;
  if (attempt.outcome === 'missed')
    return t`Missed. Try again from the same spot.`;
  if (started)
    return attempt.side === 'left'
      ? t`Return the ball with the left paddle.`
      : t`Return the ball with the right paddle.`;
  return attempt.side === 'left'
    ? t`Move the left paddle to start.`
    : t`Move the right paddle to start.`;
}

function PrivateReturn(props: {
  readonly retry: PongRetry;
  readonly close: () => void;
}) {
  const play = useAttempt(untrack(() => props.retry));
  const sensitivity = dragSensitivity.use();
  const state = () => play.attempt().state;
  const rules = untrack(() =>
    effectivePongConfig(PONG_CONFIG, state().variant)
  );
  const obstacles = createObstacles(
    () => state().variant,
    () => rules
  );
  const message = createMemo(() => cue(play.attempt(), play.started()));
  return (
    <Section purpose="description">
      <Narrative purpose="metadata">{t`Private practice. Your game result stays the same.`}</Narrative>
      <Narrative purpose="instruction">{t`Drag on the court or use the Up and Down arrows.`}</Narrative>
      <PaddlePlay
        rules={rules}
        state={state()}
        board={play.board}
        focusForInput={!play.started()}
        enabled={play.enabled()}
        serve={undefined}
        stakes={undefined}
        identifyPlayers={true}
        situation={undefined}
        obstacles={obstacles()}
        sensitivity={sensitivity()}
      />
      <Section purpose="resultNotice">
        <Narrative
          purpose="instruction"
          update="event"
          testId="pong-retry-feedback"
        >
          {message()}
        </Narrative>
      </Section>
      <Section purpose="playCommands">
        <Action
          purpose="alternative"
          scope="turn"
          label={t`Try again`}
          disabled={!play.started()}
          run={play.reset}
        />
        <Action
          purpose="support"
          scope="turn"
          label={t`Back to results`}
          run={props.close}
        />
      </Section>
    </Section>
  );
}

export function PongReturnPractice(props: { readonly retry: PongRetry }) {
  const [open, setOpen] = createSignal(false);
  const launcher = useContinuation();
  const close = () => {
    setOpen(false);
    launcher.resume();
  };
  return (
    <>
      <Action
        purpose="alternative"
        opens="dialog"
        label={t`Retry your last missed return`}
        run={() => setOpen(true)}
        continuation={launcher}
        dataSet={{ testid: 'pong-retry-open' }}
      />
      <Surface
        purpose="review"
        visible={open()}
        onClose={close}
        title={t`Retry your return`}
      >
        <Show when={open()}>
          <PrivateReturn retry={props.retry} close={close} />
        </Show>
      </Surface>
    </>
  );
}
