import { LIGHT_CYCLES_RIDERS } from '@libs/light-cycles-shared-ts/light-cycles-config';
import {
  courseLayout,
  GATES,
} from '@libs/light-cycles-shared-ts/light-cycles-course';
import type { LightCyclesHeading } from '@libs/light-cycles-shared-ts/light-cycles-heading';
import type { LightCyclesState } from '@libs/light-cycles-shared-ts/light-cycles-state';
import { TrailRace } from '@pkgs/game-board-ui-client-ts/race';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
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
import { createMemo, Show } from 'solid-js';
import { decodeLightCycles } from './light-cycles-decode';
import {
  lightCyclesCameraPreference,
  lightCyclesRiderSizePreference,
  lightCyclesTurnPreviewPreference,
} from './light-cycles-preferences';
import {
  arenaDescription,
  awayReport,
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

function steerSlot(
  props: ArenaProps,
  slot: number,
  heading: LightCyclesHeading
) {
  const simulation = props.board.simulation;
  const side = simulation?.sides[slot];
  if (side !== undefined && isSteerable(props.state, simulation, side))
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

function Arena(props: ArenaProps): JSX.Element {
  const view = arenaPreferences();
  const preferences = {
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
  const controlled = () => props.board.simulation?.sides ?? [];
  const activity = () =>
    steeringOf(
      props.state,
      props.board.simulation,
      primarySide(props.board.simulation, controlled())
    );
  return (
    <TrailRace
      state={props.state}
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
      onSteer={(slot, heading) => steerSlot(props, slot, heading)}
      barriers={courseLayout(props.state)?.blocks}
      gates={props.state.gates ? GATES : undefined}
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
