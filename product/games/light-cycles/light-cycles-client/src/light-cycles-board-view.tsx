import { t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans } from '@platform/lingui-solid-client/macro';
import type {
  GameBoardProps,
  GameSimulationControls,
} from '@platform/turn-game-shared/game-presentation';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import {
  Destination,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { TrailRace } from '@product/game-board-ui-client/race';
import { useConfirmedSimulation } from '@product/game-menu-client/game-client';
import {
  grinding,
  initialDrive,
  pickups,
} from '@product/light-cycles-shared/light-cycles-arcade';
import {
  LIGHT_CYCLES_CONFIG,
  LIGHT_CYCLES_RIDERS,
  lightCyclesConfig,
  movementTicksFor,
} from '@product/light-cycles-shared/light-cycles-config';
import {
  courseLayout,
  stormSnapshot,
} from '@product/light-cycles-shared/light-cycles-course';
import {
  isReversal,
  type LightCyclesHeading,
} from '@product/light-cycles-shared/light-cycles-heading';
import { arenaGates } from '@product/light-cycles-shared/light-cycles-spawns';
import type {
  LightCyclesRider,
  LightCyclesState,
} from '@product/light-cycles-shared/light-cycles-state';
import { lightCyclesGlide } from '@product/light-cycles-shared/light-cycles-step';
import {
  countdownCue,
  type GameCuePort,
  useGameCuePort,
} from '@product/turn-game-client/game-cue-port';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show, untrack } from 'solid-js';
import { decodeLightCycles, sameArena } from './light-cycles-decode';
import type { LightCyclesEscape } from './light-cycles-escape';
import { createLightCyclesEscapeCapture } from './light-cycles-escape-capture';
import {
  lightCyclesCameraPreference,
  lightCyclesRiderSizePreference,
  lightCyclesTurnPreviewPreference,
} from './light-cycles-preferences';
import { ScoringReview } from './light-cycles-review';
import {
  arenaDescription,
  awayReport,
  clearCells,
  roundReport,
  steeringOf,
  steeringText,
} from './light-cycles-view';

type ArenaProps = {
  readonly state: LightCyclesState;
  readonly board: GameBoardProps;
  readonly practice?: boolean;
  readonly escape?: LightCyclesEscape | undefined;
};

function steer(
  controls: GameSimulationControls | undefined,
  state: LightCyclesState,
  side: GameSide,
  heading: LightCyclesHeading
): void {
  controls?.onInput(side, { round: state.round, heading });
}

function isSteerable(
  state: LightCyclesState,
  simulation: GameSimulationControls | undefined,
  side: GameSide
): boolean {
  const steering = steeringOf(state, simulation, side);
  return steering === 'riding' || steering === 'countdown';
}

function primarySide(
  simulation: GameSimulationControls | undefined,
  controlled: readonly GameSide[]
): GameSide | undefined {
  return controlled[0] ?? simulation?.elsewhere?.[0];
}

function isAway(simulation: GameSimulationControls | undefined): boolean {
  return simulation?.stale === true || simulation?.paused === true;
}

const config = lightCyclesConfig();

type TurnFeel = {
  readonly cues: GameCuePort;
  readonly asked: Map<
    GameSide,
    {
      readonly board: string;
      readonly turns: readonly LightCyclesHeading[];
    }
  >;
};

function refuses(
  rider: LightCyclesRider,
  turns: readonly LightCyclesHeading[],
  heading: LightCyclesHeading
): boolean {
  return (
    isReversal(turns.at(-1) ?? rider.heading, heading) ||
    turns.length >= LIGHT_CYCLES_CONFIG.maxQueuedTurns
  );
}

function takesTurn(
  feel: TurnFeel,
  state: LightCyclesState,
  rider: LightCyclesRider,
  heading: LightCyclesHeading
): boolean {
  const { cues, asked } = feel;
  const board = `${state.round}:${state.phase}:${state.phaseTick}`;
  const last = asked.get(rider.seat);
  const turns = last?.board === board ? last.turns : rider.turns;
  const repeated = heading === (turns.at(-1) ?? rider.heading);
  if (refuses(rider, turns, heading)) {
    if (!repeated) cues.play('refused');
    return !refuses(rider, rider.turns, heading);
  }
  if (!repeated) {
    cues.feel?.('select');
    asked.set(rider.seat, { board, turns: [...turns, heading] });
  }
  return true;
}

function steerSlot(
  props: ArenaProps,
  slot: number,
  heading: LightCyclesHeading,
  feel: TurnFeel
) {
  const simulation = props.board.simulation;
  const side = simulation?.sides[slot];
  if (side === undefined || !isSteerable(props.state, simulation, side)) return;
  const rider = props.state.riders.find((one) => one.seat === side);
  if (
    !props.practice &&
    rider?.alive &&
    !takesTurn(feel, props.state, rider, heading)
  )
    return;
  steer(simulation, props.state, side, heading);
}

function steeringSummary(
  state: LightCyclesState,
  simulation: GameSimulationControls | undefined,
  controlled: readonly GameSide[]
): string {
  if (controlled.length > 1)
    return controlled
      .map((side) => steeringText(steeringOf(state, simulation, side), side))
      .join(' ');
  const primary = primarySide(simulation, controlled);
  return steeringText(steeringOf(state, simulation, primary), primary);
}

function arenaPreferences() {
  return {
    camera: lightCyclesCameraPreference.use(),
    riderSize: lightCyclesRiderSizePreference.use(),
    turnPreview: lightCyclesTurnPreviewPreference.use(),
  };
}

function useArenaCues(
  props: ArenaProps,
  controlled: () => readonly GameSide[],
  cues: GameCuePort,
  live: () => LightCyclesState
): void {
  createSteadyEffect(
    () =>
      props.state.phase === 'countdown' && !isAway(props.board.simulation)
        ? Math.max(
            1,
            Math.ceil(
              (config.countdownTicks - props.state.phaseTick) / config.tickRate
            )
          )
        : null,
    (seconds) => {
      const cue = seconds === null ? null : countdownCue(seconds);
      if (cue !== null) untrack(() => cues.play(cue));
    }
  );
  createSteadyEffect(
    () => {
      const state = live();
      if (state.phase !== 'running') return null;
      const primary = controlled()[0];
      if (primary === undefined) return null;
      const rider = state.riders.find((one) => one.seat === primary);
      if (rider === undefined || !rider.alive) return null;
      return clearCells(state, rider.x, rider.y, rider.heading);
    },
    (space, before) => {
      if (
        before !== null &&
        before !== undefined &&
        before > 2 &&
        space !== null &&
        space > 0 &&
        space <= 2
      )
        untrack(() => cues.play('danger'));
    }
  );
}

function fadingTailCells(state: LightCyclesState) {
  assert.positiveInteger(
    state.width,
    'light cycles board width must be a positive integer'
  );
  const limit = state.trailLimit;
  const tails = state.tails;
  if (limit === undefined || tails === undefined) return undefined;
  const fading: {
    readonly x: number;
    readonly y: number;
    readonly stage: 0 | 1 | 2;
  }[] = [];
  for (let i = 0; i < tails.length; i++) {
    const history = tails[i];
    if (!state.riders[i]?.alive || !history || history.length < limit - 2)
      continue;
    for (const stage of [0, 1, 2] as const) {
      const cell = history[stage];
      if (cell === undefined) continue;
      fading.push({
        x: cell % state.width,
        y: Math.floor(cell / state.width),
        stage,
      });
    }
  }
  return fading;
}

function arenaStorm(state: LightCyclesState) {
  const current = stormSnapshot(state);
  return current.active
    ? {
        inset: current.inset,
        warning: current.warning,
        maxInset: current.maxInset,
      }
    : undefined;
}

function racePreferences() {
  const view = arenaPreferences();
  return {
    get camera() {
      return view.camera();
    },
    get turnPreview() {
      return view.turnPreview();
    },
    get riderSize() {
      return view.riderSize();
    },
  };
}
function roundReview(props: ArenaProps) {
  const frames: LightCyclesState[] = [];
  const [cursor, seek] = createSignal<LightCyclesState | undefined>(undefined);
  const history = createMemo<readonly LightCyclesState[] | undefined>(
    (last) => {
      const live = props.state;
      if (live.phase === 'countdown' || frames[0]?.round !== live.round)
        frames.length = 0;
      if (live.phase !== 'running')
        return frames.length ? (last ?? frames.slice()) : undefined;
      for (let i = frames.length - 1; i >= 0; i--) {
        const frame = frames[i];
        if (frame && frame.phaseTick < live.phaseTick) break;
        frames.pop();
      }
      frames.push(live);
      if (frames.length > 5 * config.tickRate) frames.shift();
      return undefined;
    }
  );
  const replay = createMemo(() => {
    const past = history();
    if (!past?.length) return undefined;
    const frame = cursor();
    const index = frame ? past.indexOf(frame) : -1;
    return {
      max: past.length,
      value: index < 0 ? past.length : index,
      seek: (at: number) => seek(history()?.[at]),
    };
  });
  const reviewed = () => history()?.[replay()?.value ?? -1];
  return { reviewed, replay };
}

function useLightCyclesEscape(board: GameBoardProps) {
  const capture = createLightCyclesEscapeCapture();
  const [finish, setFinish] = createSignal<ReturnType<typeof capture>>(null);
  useConfirmedSimulation((frame) => setFinish(capture(frame)));
  return () => {
    const result = finish();
    return result &&
      !board.replay &&
      !board.completedReplay &&
      board.position === result.position
      ? result.review
      : undefined;
  };
}

function FinalScoring(
  props: Pick<ArenaProps, 'state' | 'board' | 'escape'>
): JSX.Element {
  return (
    <Show
      when={
        props.state.phase === 'completed' && !isAway(props.board.simulation)
      }
    >
      <ScoringReview
        state={props.state}
        testId={props.board.testId}
        escape={props.escape}
        rider={
          props.board.replay
            ? undefined
            : (props.board.simulation?.sides[0] ?? props.board.orientation)
        }
      />
    </Show>
  );
}

function Arena(props: ArenaProps): JSX.Element {
  const cues = useGameCuePort();
  const feel: TurnFeel = { cues, asked: new Map() };
  const preferences = racePreferences();
  const controlled = createMemo(() => props.board.simulation?.sides ?? []);
  const live = createMemo(() => props.state, { equals: sameArena });
  const activity = createMemo(() =>
    steeringOf(
      live(),
      props.board.simulation,
      primarySide(props.board.simulation, controlled())
    )
  );
  useArenaCues(props, controlled, cues, live);
  const { reviewed, replay } = roundReview(props);
  const shown = () => reviewed() ?? props.state;
  const board = () => reviewed() ?? live();
  const layout = createMemo(() => courseLayout(live()));
  const display = createMemo(() => displayState(shown(), props.state));
  const arcade = createMemo(() =>
    arcadePanel(board(), reviewed() ? undefined : props.board.simulation)
  );
  const fading = createMemo(() => fadingTailCells(board()));
  return (
    <TrailRace
      state={display()}
      replay={replay()}
      scoring={
        <FinalScoring
          state={props.state}
          board={props.board}
          escape={props.escape}
        />
      }
      names={LIGHT_CYCLES_RIDERS}
      controls={controlled()}
      activity={activity()}
      guidance={steeringSummary(live(), props.board.simulation, controlled())}
      description={spokenArena(board(), controlled(), arcade())}
      report={
        isAway(props.board.simulation) ? awayReport() : roundReport(props.state)
      }
      canSteer={(side) => isSteerable(live(), props.board.simulation, side)}
      onSteer={(slot, heading) => steerSlot(props, slot, heading, feel)}
      barriers={layout()?.blocks}
      gates={live().gates ? arenaGates(live()) : undefined}
      torus={props.state.torus}
      portals={layout()?.portals}
      speedPads={layout()?.speedPads}
      storm={arenaStorm(shown())}
      arcade={arcade()}
      fadingCells={fading()}
      preferences={preferences}
      testId={props.board.testId}
    />
  );
}

/**
 * The Light Cycles arena as a person sees it: the arena with every trail
 * and crash, direct steering and a camera on each rider. The stage around it names the riders with
 * their round wins and says the round, who rides and a round's result in
 * its one line; a listener hears the scores and their own steering here. Everything comes from the position and
 * the simulation controls.
 */
export function LightCyclesBoardView(props: GameBoardProps): JSX.Element {
  return arenaView(props, false);
}

/** A lesson needs every attempted turn, including a reversal the live controls would reject. */
export function LightCyclesPracticeBoard(props: GameBoardProps): JSX.Element {
  return arenaView(props, true);
}

function arenaView(props: GameBoardProps, practice: boolean): JSX.Element {
  const state = createMemo(() => decodeLightCycles(props.position));
  const escape = practice ? undefined : useLightCyclesEscape(props);
  return (
    <Show
      when={state()}
      fallback={
        <Alert
          severity="warning"
          dataSet={{ testid: `${props.testId}-unreadable` }}
        >
          <Section purpose="description">
            <Narrative purpose="body" update="urgent">
              <Trans>
                This game cannot be shown by this app. Check your app version,
                install an available update, then reopen this game.
              </Trans>
            </Narrative>
            <Destination
              purpose="recovery"
              href="/more/about"
              testId={`${props.testId}-app-info`}
            >
              <Trans>Check app version</Trans>
            </Destination>
          </Section>
        </Alert>
      }
    >
      {(game) => (
        <Arena
          state={game()}
          board={props}
          practice={practice}
          escape={escape?.()}
        />
      )}
    </Show>
  );
}

function displayState(state: LightCyclesState, live: LightCyclesState) {
  return {
    ...state,
    scores: live.scores,
    phase: live.phase,
    glide: lightCyclesGlide(
      state,
      movementTicksFor(state.speed, config.movementTicks)
    ),
  };
}
function arcadePanel(
  state: LightCyclesState,
  simulation: GameSimulationControls | undefined
) {
  if (!state.powers) return undefined;
  const icons = {
    phase: ['↷', t`Phase`],
    cut: ['✂', t`Cut`],
    shield: ['⬡', t`Shield`],
    ghost: ['◌', t`Ghost`],
    emp: ['ϟ', t`EMP`],
    overdrive: ['»', t`Overdrive`],
    none: ['', ''],
  } as const;
  const drivers = state.riders
    .filter((r) => simulation?.sides.includes(r.seat))
    .map((r) => {
      const d = r.drive ?? initialDrive;
      const effect = d.slow ? t`Slowed` : icons[d.power][1];
      return {
        label: LIGHT_CYCLES_RIDERS[r.seat].name + ' ' + effect,
        energy: d.energy,
        enabled: isSteerable(state, simulation, r.seat),
        activate: (drive: 'boost' | 'brake') =>
          simulation?.onInput(r.seat, {
            round: state.round,
            heading: r.heading,
            drive,
          }),
      };
    });
  const pads = pickups(state).map((p) => ({
    ...p,
    symbol: icons[p.power][0],
    label: icons[p.power][1],
  }));
  return {
    drivers,
    pads,
    sparks: state.riders.filter((r) => r.alive && grinding(state, r)),
  };
}

function spokenArena(
  state: LightCyclesState,
  sides: readonly GameSide[],
  panel: ReturnType<typeof arcadePanel>
) {
  const description = arenaDescription(state, sides);
  if (!panel) return description;
  const locations = panel.pads.map(
    (p) => t`${p.label} at column ${p.x + 1}, row ${p.y + 1}.`
  );
  return [description, ...locations].join(' ');
}
