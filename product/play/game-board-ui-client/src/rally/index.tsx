export { CourtPreview } from '../paddle-court/index';
export { ArcadeEffects } from '../paddle-court/pong-effects';

import { t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import { createSteadySignal } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  createMediaQuery,
  useHoverCapable,
} from '@platform/ui-client/media-query';
import { RangeControl } from '@platform/ui-client/range-control';
import { createScreenSlot } from '@platform/ui-client/screen-slot';
import { useLayoutMode } from '@platform/ui-client/use-layout-mode';
import { Heading, Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import type { JSX } from '@solidjs/web';
import { createMemo, createUniqueId, Match, Show, Switch } from 'solid-js';
import {
  type CourtObstacles,
  type CourtSide,
  PaddleCourt,
  type PaddleCourtProps,
} from '../paddle-court/index';
import {
  paddlePlan,
  reachedTarget,
  sharedInstruction,
} from '../paddle-court/policy';

type PongSide = 'left' | 'right';
type Rally = {
  readonly phase: 'countdown' | 'playing' | 'completed';
  readonly targetScore: number;
  readonly score: Readonly<Record<PongSide, number>>;
  readonly winner: PongSide | null;
  readonly variant?: { readonly scoring: string } | undefined;
  readonly paddles: Readonly<Record<PongSide, { readonly y: number }>>;
  readonly ball: {
    readonly x: number;
    readonly y: number;
    readonly vx?: number;
    readonly vy?: number;
  };
};
type PaddleSeat = 'white' | 'black';
type PaddleInput =
  | { kind: 'target'; target: number }
  | { kind: 'direction'; direction: -1 | 0 | 1 };
type PaddleControls = {
  readonly sides: readonly PaddleSeat[];
  readonly paused: boolean;
  readonly stale: boolean;
  readonly onInput: (side: PaddleSeat, input: PaddleInput) => void;
  readonly onRelease: () => void;
};
type Participants = {
  readonly seats?:
    | readonly { readonly side: string; readonly name?: string | undefined }[]
    | undefined;
  readonly simulation?: PaddleControls | undefined;
  readonly testId: string;
};
type Round = {
  readonly state: Rally;
  readonly board: Participants;
  readonly focusForInput?: boolean | undefined;
  readonly rules: {
    readonly width: number;
    readonly height: number;
    readonly paddleInset: number;
    readonly heights?: Record<PongSide, number>;
    readonly paddleHeight: number;
    readonly paddleWidth: number;
    readonly ballRadius: number;
  };
  readonly enabled: boolean;
  readonly sensitivity: 'normal' | 'high' | 'highest';
  readonly identifyPlayers: boolean;
  readonly serve: (() => void) | undefined;
  readonly situation: string | undefined;
  readonly stakes:
    | { readonly label: () => string; readonly detail: () => string }
    | undefined;
  readonly effects?: JSX.Element;
  readonly followUp?: JSX.Element;
  readonly dimBall?: boolean | undefined;
  readonly obstacles?: CourtObstacles | undefined;
};
const seat = (side: CourtSide) =>
  side === 'first' ? ('white' as const) : ('black' as const);

function useCourtScore(read: () => Rally['score']) {
  const left = createMemo(() => read().left);
  const right = createMemo(() => read().right);
  const score = {
    get left() {
      return left();
    },
    get right() {
      return right();
    },
  };
  const digits = createMemo(() => ({
    first: String(left()),
    second: String(right()),
  }));
  return { score, digits };
}

function Scoreline(props: {
  score: Rally['score'];
  testId: string;
}): JSX.Element {
  return (
    <Section
      purpose="points"
      dataSet={{ kind: 'paddle-scoreline' }}
      testId={`${props.testId}-scoreline`}
    >
      <Heading purpose="score">{props.score.left}</Heading>
      <Phrase purpose="item" meaning="inactive">
        –
      </Phrase>
      <Heading purpose="score">{props.score.right}</Heading>
    </Section>
  );
}
const PADDLE_STEP = 20;

function PaddleSlider(props: {
  side: PaddleSeat;
  fieldHeight: number;
  state: Rally;
  enabled: boolean;
  controls: PaddleControls | undefined;
  testId: string;
}): JSX.Element {
  const mode = useLayoutMode();
  const paddle = createMemo(() => {
    assert.positive(props.fieldHeight, 'rally fieldHeight must be positive');
    return (
      Math.round(
        ((props.state.paddles[props.side === 'white' ? 'left' : 'right'].y /
          props.fieldHeight) *
          1000) /
          PADDLE_STEP
      ) * PADDLE_STEP
    );
  });
  const { t } = useLingui();
  const label = createMemo(() =>
    props.side === 'white' ? t`Left paddle` : t`Right paddle`
  );
  const visible = createMemo(
    () => mode() !== 'wide' && props.controls?.sides.includes(props.side)
  );
  const [target, setTarget] = createSteadySignal(() =>
    visible() && props.enabled ? paddle() : undefined
  );

  return (
    <Show when={visible() ? props.controls : undefined}>
      {(controls) => (
        <RangeControl
          cue="none"
          orientation="vertical"
          paddle={props.side === 'white' ? 'player1' : 'player2'}
          overlay
          label={label()}
          min={0}
          max={1000}
          step={PADDLE_STEP}
          value={target() ?? paddle()}
          disabled={!props.enabled}
          onInput={(value) => {
            if (!props.enabled) return;
            setTarget(value);
            controls().onInput(props.side, {
              kind: 'target',
              target: value / 1000,
            });
          }}
          dataSet={{ testid: `${props.testId}-${props.side}-control` }}
        />
      )}
    </Show>
  );
}

function CourtSummary(props: {
  state: Rally;
  score: Rally['score'];
  testId: string;
  controls: PaddleControls | undefined;
}): JSX.Element {
  const live = createMemo(
    () =>
      props.state.phase === 'playing' &&
      (props.controls?.sides.length ?? 0) > 0 &&
      !props.controls?.paused &&
      !props.controls?.stale
  );
  return (
    <Supplement purpose="description">
      <Phrase
        purpose="citation"
        repeated={!live()}
        testId={live() ? `${props.testId}-status` : undefined}
      >
        {t`Keep the ball in play.`}
      </Phrase>
      <Phrase purpose="citation" testId={`${props.testId}-score-left`}>
        {t`Left ${props.score.left}`}
      </Phrase>{' '}
      <Phrase purpose="citation" testId={`${props.testId}-score-right`}>
        {t`Right ${props.score.right}`}
      </Phrase>
    </Supplement>
  );
}

function CourtHint(props: {
  id: string;
  state: Rally;
  board: Participants;
}): JSX.Element {
  const target = createMemo(() => props.state.targetScore);
  const deuce = createMemo(() => props.state.variant?.scoring === 'deuce');
  const finished = createMemo(() => props.state.phase === 'completed');
  const mode = useLayoutMode();
  const hoverCapable = useHoverCapable();
  const shared = () => (props.board.simulation?.sides.length ?? 0) > 1;
  return (
    <Supplement purpose="description" id={props.id}>
      <Phrase purpose="citation" testId={`${props.board.testId}-target`}>
        {deuce() ? t`Win by two from ${target()}` : t`First to ${target()}`}
      </Phrase>
      {' · '}
      <Show
        when={!props.board.simulation?.stale && !props.board.simulation?.paused}
        fallback={<Trans>Controls are unavailable until play resumes.</Trans>}
      >
        <Show when={!finished()} fallback={<Trans>Match finished.</Trans>}>
          <Show
            when={(props.board.simulation?.sides.length ?? 0) > 0}
            fallback={<Trans>Watching the rally.</Trans>}
          >
            <Show
              when={mode() === 'wide'}
              fallback={
                <>
                  <Show
                    when={shared()}
                    fallback={
                      <Trans>Drag up and down anywhere on the court.</Trans>
                    }
                  >
                    {t`${playerName(props.board, 'left')}: drag the left half. ${playerName(props.board, 'right')}: drag the right half.`}
                  </Show>
                  <Show when={hoverCapable()}>
                    {' '}
                    <PaddleKeys board={props.board} />
                  </Show>
                </>
              }
            >
              <PaddleKeys board={props.board} />{' '}
              <Trans>You can also drag up and down.</Trans>
            </Show>
          </Show>
        </Show>
      </Show>
    </Supplement>
  );
}

function PaddleKeys(props: { board: Participants }): JSX.Element {
  return (
    <Switch fallback={<Trans>The arrow keys move your paddle.</Trans>}>
      <Match when={(props.board.simulation?.sides.length ?? 0) > 1}>
        <Trans>
          W and S move the left paddle; the arrow keys move the right paddle.
        </Trans>
      </Match>
      <Match when={props.board.simulation?.sides[0] === 'white'}>
        <Trans>W and S or the arrow keys move your paddle.</Trans>
      </Match>
    </Switch>
  );
}

function playerName(board: Participants, side: PongSide): string {
  const sides = board.simulation?.sides ?? [];
  const gameSide = side === 'left' ? 'white' : 'black';
  if (sides.length === 1 && sides[0] === gameSide) return t`You`;
  return (
    board.seats?.find((one) => one.side === gameSide)?.name ??
    (side === 'left' ? t`Left` : t`Right`)
  );
}

const HALF_NAME_MAX = 16;

function fitHalf(name: string | undefined): string | undefined {
  if (name === undefined || name.length <= HALF_NAME_MAX) return name;
  return `${name.slice(0, HALF_NAME_MAX - 1)}…`;
}

function sideLabels(
  board: Participants,
  controlled: readonly CourtSide[],
  compact: boolean
): Partial<Record<CourtSide, string | undefined>> {
  const label = (side: CourtSide): string | undefined =>
    controlled.length > 1
      ? (fitHalf(board.seats?.find((one) => one.side === seat(side))?.name) ??
        (compact
          ? playerName(board, side === 'first' ? 'left' : 'right')
          : side === 'first'
            ? t`Left player`
            : t`Right player`))
      : controlled.includes(side)
        ? t`You`
        : fitHalf(board.seats?.find((one) => one.side === seat(side))?.name);
  return { first: label('first'), second: label('second') };
}

function courtPaddles(props: Round) {
  return (['first', 'second'] as const).map((side) => ({
    side,
    get x() {
      return side === 'first'
        ? props.rules.paddleInset
        : props.rules.width - props.rules.paddleInset;
    },
    get y() {
      return props.state.paddles[side === 'first' ? 'left' : 'right'].y;
    },
    get width() {
      return props.rules.paddleWidth;
    },
    get height() {
      return (
        props.rules.heights?.[side === 'first' ? 'left' : 'right'] ??
        props.rules.paddleHeight
      );
    },
    color: side === 'first' ? ('player1' as const) : ('player2' as const),
  }));
}

function courtBall(props: Round) {
  return {
    get x() {
      return props.state.ball.x;
    },
    get y() {
      return props.state.ball.y;
    },
    get vx() {
      return props.state.phase === 'playing' ? (props.state.ball.vx ?? 0) : 0;
    },
    get vy() {
      return props.state.phase === 'playing' ? (props.state.ball.vy ?? 0) : 0;
    },
    get size() {
      return props.rules.ballRadius * 2;
    },
  };
}

function halfSlider(
  props: Round,
  enabled: () => boolean
): (side: CourtSide) => JSX.Element {
  return (side) => (
    <PaddleSlider
      side={seat(side)}
      fieldHeight={props.rules.height}
      state={props.state}
      enabled={enabled()}
      controls={props.board.simulation}
      testId={props.board.testId}
    />
  );
}

function courtInput(
  props: Round
): Pick<PaddleCourtProps, 'onDirection' | 'onTarget' | 'onRelease'> {
  return {
    onDirection: (side, direction) =>
      props.board.simulation?.onInput(seat(side), {
        kind: 'direction',
        direction,
      }),
    onTarget: (side, target, anchor) =>
      props.board.simulation?.onInput(seat(side), {
        kind: 'target',
        target: reachedTarget(target, props.sensitivity, anchor),
      }),
    onRelease: () => props.board.simulation?.onRelease(),
  };
}

function controlledSides(board: Participants): CourtSide[] {
  return (board.simulation?.sides ?? []).map((side) =>
    side === 'white' ? 'first' : 'second'
  );
}

function useCourtSides(props: Round) {
  const compact = createMemo(() => props.state.variant !== undefined);
  const controlled = createMemo(() => controlledSides(props.board));
  const labels = createMemo(() =>
    props.identifyPlayers
      ? sideLabels(props.board, controlled(), compact())
      : undefined
  );
  return { controlled, labels };
}

function useCourtFeedback(props: Round) {
  const status = () => props.situation;
  const statusData = createMemo(
    () =>
      status()
        ? pongStatusStage(props.state, props.board.simulation)
        : undefined,
    { equals: (a, b) => a?.stage === b?.stage && a?.winner === b?.winner }
  );
  const countdown = createMemo(() => props.state.phase === 'countdown');
  return { status, statusData, countdown };
}

/** Run the paddle round with the supplied controller and input capabilities. */
export function PaddlePlay(props: Round): JSX.Element {
  const instructionsId = createUniqueId();
  const followUp = createScreenSlot(() => props.followUp);
  const mode = useLayoutMode();
  const { controlled, labels } = useCourtSides(props);
  const enabled = () => props.enabled;
  const { score, digits } = useCourtScore(() => props.state.score);
  const { status, statusData, countdown } = useCourtFeedback(props);

  const paddles = courtPaddles(props);
  const ball = courtBall(props);
  const portrait = createMediaQuery('(orientation: portrait)');

  const plan = createMemo(() => paddlePlan(mode(), portrait(), countdown()));
  const input = courtInput(props);

  return (
    <>
      <CourtSummary
        score={score}
        state={props.state}
        testId={props.board.testId}
        controls={props.board.simulation}
      />
      <Show when={plan().scoreline && !followUp.present()}>
        <Scoreline score={score} testId={props.board.testId} />
      </Show>
      <PaddleCourt
        focusForInput={props.focusForInput}
        onServe={props.serve}
        activity={props.stakes}
        followUp={followUp.present() ? followUp.content() : undefined}
        status={status()}
        statusData={statusData()}
        touchHint={plan().hint ? t`Drag` : undefined}
        score={digits()}
        scoreboard="short-landscape"
        sideLabels={labels()}
        halfControl={halfSlider(props, enabled)}
        width={props.rules.width}
        height={props.rules.height}
        testId={props.board.testId}
        label={t`Pong court`}
        instructionsId={instructionsId}
        paddles={paddles}
        ball={ball}
        effects={props.effects}
        dimBall={props.dimBall}
        obstacles={props.obstacles}
        controlled={controlled()}
        enabled={enabled()}
        onDirection={input.onDirection}
        onTarget={input.onTarget}
        onRelease={input.onRelease}
      />
      <CourtHint id={instructionsId} state={props.state} board={props.board} />
    </>
  );
}

function pongStatusStage(
  state: Rally,
  controls: PaddleControls | undefined
): { stage: string; winner?: string | undefined } {
  if (state.phase === 'completed')
    return { stage: 'finished', winner: state.winner ?? undefined };
  if (controls?.stale) return { stage: 'reconnecting' };
  if (controls?.paused) return { stage: 'paused' };
  return { stage: state.phase };
}

export function usePaddleGuidance(shared: () => boolean) {
  const mode = useLayoutMode();
  return () => sharedInstruction(shared() ? 'shared' : 'independent', mode());
}
