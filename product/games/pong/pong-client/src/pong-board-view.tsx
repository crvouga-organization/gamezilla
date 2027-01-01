import { t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { GameFrameSeat } from '@platform/turn-game-shared/game-frame';
import type {
  GameBoardProps,
  GameSimulationControls,
} from '@platform/turn-game-shared/game-presentation';
import { requireTwoPlayerSide } from '@platform/turn-game-shared/game-rules';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { useOptionalRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Failure } from '@platform/ui-semantic-client/semantic-state';
import { ArcadeEffects, PaddlePlay } from '@product/game-board-ui-client/rally';
import { ResultPractice } from '@product/how-to-play-client/lesson';
import { paddleSize } from '@product/pong-shared/pong-arcade';
import { pongConfig } from '@product/pong-shared/pong-config';
import type { PongSide, PongState } from '@product/pong-shared/pong-state';
import {
  effectivePongConfig,
  effectiveSpinEnabled,
} from '@product/pong-shared/pong-variant';
import {
  countdownCue,
  useGameCuePort,
} from '@product/turn-game-client/game-cue-port';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show, untrack } from 'solid-js';
import { readPosition } from './pong-position';
import { courtNames, dragSensitivity, serveBanner } from './pong-preferences';
import type { PongRetry } from './pong-return';
import { PongReturnPractice, usePongRetry } from './pong-return-practice';
import { pongStatus } from './pong-status';
import {
  createObstacles,
  flightSummary,
  useVariantDisplay,
} from './pong-variant';

const config = pongConfig();

type StatusInput = {
  readonly phase: PongState['phase'];
  readonly winner: PongState['winner'];
  readonly paused: boolean;
  readonly stale: boolean;
  readonly seconds: number;
  readonly left: number;
  readonly right: number;
  readonly servingToward: PongSide;
};
const samePlayState = (a: StatusInput, b: StatusInput): boolean =>
  a.phase === b.phase &&
  a.winner === b.winner &&
  a.paused === b.paused &&
  a.stale === b.stale;
const sameScore = (a: StatusInput, b: StatusInput): boolean =>
  a.seconds === b.seconds &&
  a.left === b.left &&
  a.right === b.right &&
  a.servingToward === b.servingToward;
const sameStatusInput = (
  a: StatusInput | undefined,
  b: StatusInput | undefined
): boolean => {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  return a.phase !== 'completed' && samePlayState(a, b) && sameScore(a, b);
};
export type PongBoardViewProps = GameBoardProps & {
  readonly seats?: readonly GameFrameSeat[] | undefined;
};

function ownSide(board: PongBoardViewProps): PongSide | undefined {
  const sides = board.simulation?.sides ?? [];
  if (sides.length !== 1) return undefined;
  return sides[0] === 'white' ? 'left' : 'right';
}

function playerName(board: PongBoardViewProps, side: PongSide): string {
  const sides = board.simulation?.sides ?? [];
  const gameSide = side === 'left' ? 'white' : 'black';
  if (sides.length === 1 && sides[0] === gameSide) return t`You`;
  return (
    board.seats?.find((one) => one.side === gameSide)?.name ??
    (side === 'left' ? t`Left` : t`Right`)
  );
}

type PongSceneProps = {
  readonly state: PongState;
  readonly board: PongBoardViewProps;
  readonly retry: PongRetry | null;
};

function hidesServeBanner(
  input: StatusInput,
  banner: 'full' | 'count' | 'off'
): boolean {
  return (
    banner === 'off' &&
    input.phase === 'countdown' &&
    !input.paused &&
    !input.stale
  );
}

function useCourtStatus(props: PongSceneProps): () => string | undefined {
  const banner = serveBanner.use();
  const statusInput = createMemo(
    (): StatusInput | undefined => {
      const controls = props.board.simulation;
      if (
        props.board.finalPosition !== undefined &&
        props.state.phase !== 'completed'
      )
        return undefined;
      if (
        props.state.phase === 'playing' &&
        !controls?.paused &&
        !controls?.stale
      )
        return undefined;
      assert.positive(config.tickRate, 'pong tick rate must be positive');
      return {
        phase: props.state.phase,
        winner: props.state.winner,
        paused: controls?.paused === true,
        stale: controls?.stale === true,
        seconds: Math.ceil(props.state.countdown / config.tickRate),
        left: props.state.score.left,
        right: props.state.score.right,
        servingToward: props.state.servingToward,
      };
    },
    { equals: sameStatusInput }
  );
  return createMemo(() => {
    const input = statusInput();
    const detail = banner();
    if (input === undefined || hidesServeBanner(input, detail))
      return undefined;
    return pongStatus(
      untrack(() => props.state),
      props.board.simulation,
      {
        name: (side) => playerName(props.board, side),
        own: ownSide(props.board),
        banner: detail === 'off' ? 'full' : detail,
      }
    );
  });
}

function canMovePaddles(
  controls: GameSimulationControls | undefined,
  phase: PongState['phase']
): boolean {
  return (
    controls !== undefined &&
    !controls.paused &&
    !controls.stale &&
    phase !== 'completed'
  );
}

function useServe(props: PongSceneProps, enabled: () => boolean) {
  const cues = useGameCuePort();
  const server = createMemo(() => {
    if (
      !props.state.variant?.spin ||
      props.state.phase !== 'countdown' ||
      !enabled()
    )
      return undefined;
    const side = props.state.servingToward === 'left' ? 'black' : 'white';
    return props.board.simulation?.sides.includes(side) ? side : undefined;
  });
  const serve = () => {
    const side = server();
    if (!side) return;
    cues.feel?.('select');
    props.board.simulation?.onInput(side, {
      kind: 'serve',
      point: props.state.feedback.points,
    });
  };
  return () => (server() ? serve : undefined);
}

function paddleSession(props: PongSceneProps) {
  const simulation = createMemo(() => {
    const session = props.board.simulation;
    if (!session) return undefined;
    return {
      sides: session.sides.map(requireTwoPlayerSide),
      get paused() {
        return session.paused;
      },
      get stale() {
        return session.stale;
      },
      onInput: session.onInput,
      onRelease: session.onRelease,
    };
  });
  return {
    get simulation() {
      return simulation();
    },
    get seats() {
      return props.board.seats;
    },
    get testId() {
      return props.board.testId;
    },
  };
}

function usePongSceneCues(props: PongSceneProps, enabled: () => boolean): void {
  const cues = useGameCuePort();
  createSteadyEffect(
    () => {
      assert.positive(config.tickRate, 'pong tick rate must be positive');
      return props.state.phase === 'countdown' && enabled()
        ? Math.ceil(props.state.countdown / config.tickRate)
        : null;
    },
    (seconds) => {
      const cue = seconds === null ? null : countdownCue(seconds);
      if (cue !== null) untrack(() => cues.play(cue));
    }
  );
  let rallyHits = 0;
  const rally = createMemo(() => props.state, {
    equals: (a, b) =>
      a.phase === b.phase &&
      a.feedback.points === b.feedback.points &&
      a.feedback.paddles === b.feedback.paddles,
  });
  createSteadyEffect(rally, (after, before) => {
    if (
      before === undefined ||
      after.phase !== 'playing' ||
      after.feedback.points > before.feedback.points
    ) {
      rallyHits = 0;
      return;
    }
    const delta = Math.max(0, after.feedback.paddles - before.feedback.paddles);
    if (delta === 0) return;
    untrack(() => cues.feel?.('bounce-paddle'));
    const nextHits = rallyHits + delta;
    if (Math.floor(nextHits / 4) > Math.floor(rallyHits / 4))
      untrack(() => cues.play('combo'));
    rallyHits = nextHits;
  });
  createSteadyEffect(
    () =>
      props.state.winner === null &&
      Math.max(props.state.score.left, props.state.score.right) ===
        props.state.targetScore - 1,
    (matchPoint, before) => {
      if (before === false && matchPoint) untrack(() => cues.play('danger'));
    }
  );
}

function SharedRallyReview(props: PongSceneProps): JSX.Element {
  return (
    <Section purpose="report" testId={props.board.testId}>
      <Heading purpose="destination">{t`Endless rally`}</Heading>
      <Narrative
        purpose="conclusion"
        update="event"
        testId={`${props.board.testId}-status`}
        dataSet={{ stage: 'finished' }}
      >
        {pongStatus(props.state, undefined)}
      </Narrative>
      <Show when={flightSummary(props.state)}>
        {(summary) => <Narrative purpose="overview">{summary()}</Narrative>}
      </Show>
      <ReturnPractice
        board={props.board}
        state={props.state}
        retry={props.retry}
      />
    </Section>
  );
}

function ReturnPractice(props: PongSceneProps): JSX.Element {
  const drill = createMemo(() => {
    if (props.state.phase !== 'completed' || props.board.replay) return;
    const { variant, stats, feedback } = props.state;
    if (effectiveSpinEnabled(variant))
      return { step: 'bend-a-return', label: t`Practice spin returns` };
    const rally = stats?.rally ?? variant?.rally ?? feedback.paddles;
    if (rally > 0 && feedback.walls > 0)
      return { step: 'intercept-a-bank-shot', label: t`Practice bank shots` };
    return { step: 'read-an-angled-shot', label: t`Practice angled returns` };
  });
  return (
    <Show when={drill()}>
      {(lesson) => (
        <Show
          when={props.retry}
          keyed
          fallback={
            <ResultPractice step={lesson().step} label={lesson().label} />
          }
        >
          {(retry) => <PongReturnPractice retry={retry} />}
        </Show>
      )}
    </Show>
  );
}

function usePaddleSizes(props: PongSceneProps) {
  const sizing = createMemo(() => props.state.variant, {
    equals: (a, b) =>
      a?.paddle === b?.paddle &&
      a?.pace === b?.pace &&
      a?.acceleration === b?.acceleration &&
      a?.scoring === b?.scoring &&
      a?.arcade?.active === b?.arcade?.active &&
      a?.arcade?.beneficiary === b?.arcade?.beneficiary,
  });
  return createMemo(() => {
    const rules = effectivePongConfig(config, sizing());
    const a = sizing()?.arcade;
    return {
      ...rules,
      heights: {
        left: paddleSize(rules.paddleHeight, a, 'left'),
        right: paddleSize(rules.paddleHeight, a, 'right'),
      },
    };
  });
}

function PongScene(props: PongSceneProps): JSX.Element {
  const enabled = createMemo(
    () =>
      props.board.finalPosition === undefined &&
      canMovePaddles(props.board.simulation, props.state.phase)
  );
  usePongSceneCues(props, enabled);
  const serve = useServe(props, enabled);
  const session = paddleSession(props);
  const stakes = useVariantDisplay(() => props.state);
  const status = useCourtStatus(props);
  const names = courtNames.use();
  const sensitivity = dragSensitivity.use();
  const rules = usePaddleSizes(props);
  const obstacles = createObstacles(() => props.state.variant, rules);
  return (
    <PaddlePlay
      rules={rules()}
      state={props.state}
      board={session}
      enabled={enabled()}
      serve={serve()}
      stakes={stakes}
      followUp={
        <ReturnPractice
          board={props.board}
          state={props.state}
          retry={props.retry}
        />
      }
      effects={<ArcadeEffects state={props.state} />}
      dimBall={
        props.state.variant?.arcade?.active === 'ghost' &&
        props.state.variant.arcade.remaining % 36 < 15
      }
      obstacles={obstacles()}
      identifyPlayers={names()}
      sensitivity={sensitivity()}
      situation={status()}
    />
  );
}

/**
 * The Pong court as a person sees it: the court with its paddles and ball,
 * its status over the play (the serve's count, a pause, the final score),
 * and a paddle slider per side this device controls. The stage around it
 * names the players with their points, the points that win and how to play.
 * `PongBoard` releases the controls when the court closes.
 */
export function PongBoardView(props: PongBoardViewProps): JSX.Element {
  const retry = usePongRetry(props);
  const [reading, setReading] = createSignal(0);
  const state = createMemo(() => {
    reading();
    return readPosition(props.position);
  });
  return (
    <Show
      when={state()}
      fallback={<PongUnreadable retry={() => setReading((n) => n + 1)} />}
    >
      {(game) => (
        <Show
          when={
            game().phase === 'completed' &&
            game().variant?.scoring === 'survival'
          }
          fallback={<PongScene state={game()} board={props} retry={retry()} />}
        >
          <SharedRallyReview state={game()} board={props} retry={retry()} />
        </Show>
      )}
    </Show>
  );
}

function PongUnreadable(props: { readonly retry: () => void }): JSX.Element {
  const router = useOptionalRouter();
  return (
    <Failure
      scope="section"
      title={t`Pong could not be opened`}
      body={t`Return to your spaces to choose a game. If you're playing, resigning ends this one.`}
      retry={{
        label: t`Try again`,
        onClick: props.retry,
        dataSet: { testid: 'pong-unreadable-retry' },
      }}
      secondary={
        router === undefined
          ? undefined
          : {
              label: t`Back to Spaces`,
              cue: 'back',
              onClick: () => router.push('/'),
              dataSet: { testid: 'pong-unreadable-back' },
            }
      }
    />
  );
}
