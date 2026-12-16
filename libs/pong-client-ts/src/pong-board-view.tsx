import { pongConfig } from '@libs/pong-shared-ts/pong-config';
import { pongPositionCodec } from '@libs/pong-shared-ts/pong-game';
import type { PongSide, PongState } from '@libs/pong-shared-ts/pong-state';
import {
  pointValue,
  suddenDeathTarget,
  winsPointTarget,
} from '@libs/pong-shared-ts/pong-variant';
import { t } from '@lingui/core/macro';
import {
  type CourtGoalImpact,
  PaddlePlay,
} from '@pkgs/game-board-ui-client-ts/rally';
import {
  countdownCue,
  useGameCuePort,
} from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameFrameSeat } from '@pkgs/turn-game-shared-ts/game-frame';
import type {
  GameBoardProps,
  GameSimulationControls,
} from '@pkgs/turn-game-shared-ts/game-presentation';
import { requireTwoPlayerSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { useOptionalRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { Failure } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  createSignal,
  Show,
  untrack,
} from 'solid-js';
import { courtNames, dragSensitivity, serveBanner } from './pong-preferences';
import { pongStatus } from './pong-status';
import { useVariantDisplay } from './pong-variant';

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
  return samePlayState(a, b) && sameScore(a, b);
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
        props.state.phase === 'playing' &&
        !controls?.paused &&
        !controls?.stale
      )
        return undefined;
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
    return untrack(() =>
      pongStatus(props.state, props.board.simulation, {
        name: (side) => playerName(props.board, side),
        own: ownSide(props.board),
        banner: detail === 'off' ? 'full' : detail,
      })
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

type LiveBall = {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
};

function reflectY(rawY: number): number {
  const minY = config.ballRadius;
  const span = config.height - config.ballRadius * 2;
  const wrapped = (((rawY - minY) % (2 * span)) + 2 * span) % (2 * span);
  return minY + (wrapped <= span ? wrapped : 2 * span - wrapped);
}

function projectGoalImpact(ball: LiveBall, scorer: PongSide): CourtGoalImpact {
  const side = scorer === 'left' ? 'second' : 'first';
  const wallX =
    side === 'first' ? config.ballRadius : config.width - config.ballRadius;
  const towardWall = side === 'first' ? ball.vx < 0 : ball.vx > 0;
  const dt = towardWall ? Math.max(0, (wallX - ball.x) / ball.vx) : 0;
  return { side, x: wallX, y: reflectY(ball.y + ball.vy * dt) };
}

function bouncePitchRate(vx: number, vy: number): number {
  const speed = Math.hypot(vx, vy);
  return Math.min(
    1.35,
    Math.max(0.85, 0.85 + (speed / config.ballSpeed - 0.5) * 0.35)
  );
}

function pongTensionKey(state: PongState): string | null {
  if (state.winner !== null) return null;
  const { left, right } = state.score;
  const value = pointValue(state);
  const matchPoint =
    winsPointTarget(state, 'left', left + value) ||
    winsPointTarget(state, 'right', right + value);
  const deuceTie =
    state.variant?.scoring === 'deuce' &&
    left >= state.targetScore - 1 &&
    left === right;
  if (!matchPoint && !deuceTie) return null;
  if (deuceTie && left >= suddenDeathTarget(state) - 1)
    return `sudden-death:${left}-${right}`;
  return deuceTie ? `deuce:${left}-${right}` : `match-point:${left}-${right}`;
}

function detectScorer(
  before: {
    readonly phase: PongState['phase'];
    readonly left: number;
    readonly right: number;
  },
  after: {
    readonly phase: PongState['phase'];
    readonly left: number;
    readonly right: number;
    readonly winner: PongSide | null;
  }
): PongSide | null {
  if (after.left > before.left) return 'left';
  if (after.right > before.right) return 'right';
  const ended = after.phase === 'completed' && before.phase === 'playing';
  return ended ? after.winner : null;
}

function useGoalImpact(
  props: PongSceneProps
): () => CourtGoalImpact | undefined {
  const [impact, setImpact] = createSignal<CourtGoalImpact | undefined>(
    undefined
  );
  let lastLiveBall: LiveBall | undefined;
  const clearImpact = () => {
    if (untrack(impact) !== undefined) setImpact(undefined);
  };
  createEffect(
    () => ({
      phase: props.state.phase,
      winner: props.state.winner,
      left: props.state.score.left,
      right: props.state.score.right,
      points: props.state.feedback.points,
      ball: props.state.ball,
    }),
    (after, before) => {
      if (after.phase === 'playing') {
        lastLiveBall = after.ball;
        clearImpact();
        return;
      }
      if (after.points === 0 && after.phase === 'countdown') {
        lastLiveBall = undefined;
        clearImpact();
        return;
      }
      if (before === undefined || lastLiveBall === undefined) return;
      const scorer = detectScorer(before, after);
      if (scorer !== null) setImpact(projectGoalImpact(lastLiveBall, scorer));
    }
  );
  return impact;
}

function useCountdownCues(props: PongSceneProps): void {
  const cues = useGameCuePort();
  createEffect(
    () => {
      const controls = props.board.simulation;
      if (
        controls === undefined ||
        controls.paused ||
        controls.stale ||
        props.state.phase !== 'countdown'
      )
        return null;
      return Math.ceil(props.state.countdown / config.tickRate);
    },
    (seconds, before) => {
      const cue = seconds === null ? null : countdownCue(seconds);
      if (cue === null) return;
      const pointPause =
        cue === 'countdown-final' &&
        (before === undefined || before === null) &&
        untrack(() => props.state.feedback.points) > 0;
      if (!pointPause) untrack(() => cues.play(cue));
    }
  );
}

function useRallyCues(props: PongSceneProps): void {
  const cues = useGameCuePort();
  let rallyHits = 0;
  createEffect(
    () => ({
      phase: props.state.phase,
      paddles: props.state.feedback.paddles,
      points: props.state.feedback.points,
      vx: props.state.ball.vx,
      vy: props.state.ball.vy,
    }),
    (after, before) => {
      if (
        before === undefined ||
        after.phase !== 'playing' ||
        after.points > before.points
      ) {
        rallyHits = 0;
        return;
      }
      const delta = Math.max(0, after.paddles - before.paddles);
      if (delta === 0) return;
      const hasIncoming = before.vx !== 0 || before.vy !== 0;
      const rate = bouncePitchRate(
        hasIncoming ? before.vx : after.vx,
        hasIncoming ? before.vy : after.vy
      );
      untrack(() => cues.play('bounce-paddle', { playbackRate: rate }));
      const nextHits = rallyHits + delta;
      if (Math.floor(nextHits / 4) > Math.floor(rallyHits / 4))
        untrack(() => cues.play('combo'));
      rallyHits = nextHits;
    }
  );
}

function usePongSceneCues(props: PongSceneProps): void {
  const cues = useGameCuePort();
  useCountdownCues(props);
  useRallyCues(props);
  createEffect(
    () => pongTensionKey(props.state),
    (key, before) => {
      if (before !== undefined && key !== null && key !== before)
        untrack(() => cues.play('danger'));
    }
  );
}

function PongScene(props: PongSceneProps): JSX.Element {
  const enabled = createMemo(() =>
    canMovePaddles(props.board.simulation, props.state.phase)
  );
  usePongSceneCues(props);
  const goalImpact = useGoalImpact(props);
  const serve = useServe(props, enabled);
  const session = paddleSession(props);
  const stakes = useVariantDisplay(() => props.state);
  const status = useCourtStatus(props);
  const names = courtNames.use();
  const sensitivity = dragSensitivity.use();
  return (
    <PaddlePlay
      rules={config}
      state={props.state}
      board={session}
      enabled={enabled()}
      serve={serve()}
      stakes={stakes()}
      goalImpact={goalImpact()}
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
  const [reading, setReading] = createSignal(0);
  const state = createMemo(() => {
    reading();
    return pongPositionCodec.decode(props.position);
  });
  return (
    <Show
      when={state()}
      fallback={<PongUnreadable retry={() => setReading((n) => n + 1)} />}
    >
      {(game) => <PongScene state={game()} board={props} />}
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
              onClick: () => router.push('/'),
              dataSet: { testid: 'pong-unreadable-back' },
            }
      }
    />
  );
}
