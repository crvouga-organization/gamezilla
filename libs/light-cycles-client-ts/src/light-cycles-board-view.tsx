import {
  LIGHT_CYCLES_CONFIG,
  LIGHT_CYCLES_RIDERS,
  lightCyclesConfig,
  movementTicksFor,
} from '@libs/light-cycles-shared-ts/light-cycles-config';
import {
  courseLayout,
  stormSnapshot,
} from '@libs/light-cycles-shared-ts/light-cycles-course';
import {
  isReversal,
  type LightCyclesHeading,
} from '@libs/light-cycles-shared-ts/light-cycles-heading';
import { arenaGates } from '@libs/light-cycles-shared-ts/light-cycles-spawns';
import type {
  LightCyclesRider,
  LightCyclesState,
} from '@libs/light-cycles-shared-ts/light-cycles-state';
import { lightCyclesGlide } from '@libs/light-cycles-shared-ts/light-cycles-step';
import { TrailRace } from '@pkgs/game-board-ui-client-ts/race';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  countdownCue,
  type GameCuePort,
  useGameCuePort,
} from '@pkgs/turn-game-client-ts/game-cue-port';
import type {
  GameBoardProps,
  GameSimulationControls,
} from '@pkgs/turn-game-shared-ts/game-presentation';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import {
  Destination,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';

import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, Show, untrack } from 'solid-js';
import { decodeLightCycles } from './light-cycles-decode';
import {
  lightCyclesCameraPreference,
  lightCyclesRiderSizePreference,
  lightCyclesTurnPreviewPreference,
} from './light-cycles-preferences';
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
  if (rider?.alive && !takesTurn(feel, props.state, rider, heading)) return;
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
  cues: GameCuePort
): void {
  createEffect(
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
  createEffect(
    () => {
      if (props.state.phase !== 'running') return null;
      const primary = controlled()[0];
      if (primary === undefined) return null;
      const rider = props.state.riders.find((one) => one.seat === primary);
      if (rider === undefined || !rider.alive) return null;
      return clearCells(props.state, rider.x, rider.y, rider.heading);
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
function Arena(props: ArenaProps): JSX.Element {
  const cues = useGameCuePort();
  const feel: TurnFeel = { cues, asked: new Map() };
  const preferences = racePreferences();
  const controlled = () => props.board.simulation?.sides ?? [];
  const activity = () =>
    steeringOf(
      props.state,
      props.board.simulation,
      primarySide(props.board.simulation, controlled())
    );
  useArenaCues(props, controlled, cues);
  const layout = () => courseLayout(props.state);
  return (
    <TrailRace
      state={{
        ...props.state,
        glide: lightCyclesGlide(
          props.state,
          movementTicksFor(props.state.speed, config.movementTicks)
        ),
      }}
      names={LIGHT_CYCLES_RIDERS}
      controls={controlled()}
      activity={activity()}
      guidance={steeringSummary(
        props.state,
        props.board.simulation,
        controlled()
      )}
      description={arenaDescription(props.state, controlled())}
      report={
        isAway(props.board.simulation) ? awayReport() : roundReport(props.state)
      }
      canSteer={(side) =>
        isSteerable(props.state, props.board.simulation, side)
      }
      onSteer={(slot, heading) => steerSlot(props, slot, heading, feel)}
      barriers={layout()?.blocks}
      gates={props.state.gates ? arenaGates(props.state) : undefined}
      torus={props.state.torus}
      portals={layout()?.portals}
      speedPads={layout()?.speedPads}
      storm={arenaStorm(props.state)}
      fadingCells={fadingTailCells(props.state)}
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
  const state = createMemo(() => decodeLightCycles(props.position));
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
      {(game) => <Arena state={game()} board={props} />}
    </Show>
  );
}
