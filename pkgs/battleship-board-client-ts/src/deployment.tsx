import { t } from '@lingui/core/macro';
import {
  type BattleshipDockShip,
  BattleshipShipDock,
} from '@pkgs/game-board-ui-client-ts/battleship-ship-dock';
import { BattleshipWholeBoard } from '@pkgs/game-board-ui-client-ts/battleship-target-layout';
import { GameActions } from '@pkgs/game-ui-client-ts/game-section';
import { useUiCue } from '@pkgs/ui-root-client-ts/theme-context';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { createUniqueId, Show, untrack } from 'solid-js';
import styles from './deployment.module.css';
import type { ShipDrag } from './navigable-grid/contact';
import {
  type PlacementCommand,
  type Vessel,
  type Water,
  Waters,
} from './waters';

const signals = {
  invalid: 'warning',
  placed: 'pick',
  selected: 'pick',
  rotated: 'tick',
} as const;
export type PlacementFeedback = (event: keyof typeof signals) => void;
function usePlacementFeedback(): PlacementFeedback {
  const cue = useUiCue();
  return (event) => cue(signals[event]);
}
type WaitingShip = {
  id: BattleshipDockShip['id'];
  name: string;
  length: number;
};
type SetupController = {
  readonly remaining: () => readonly WaitingShip[];
  readonly selected: () => string | null;
  readonly orientation: () => 'h' | 'v';
  readonly refusal: () => string | null;
  readonly cells: () => readonly Water[];
  readonly ships: () => readonly Vessel[];
  readonly status: () => string;
  readonly instruction: () => { text: string; hint: string };
  readonly choose: (value: string) => void;
  readonly pickup: (cell: string) => ShipDrag | undefined;
  readonly hold: (cell: string) => boolean;
  readonly activate: (cell: string) => void;
  readonly rotate: () => void;
  readonly command: (key: PlacementCommand, cell: string) => boolean;
  readonly preview: (cell: string | null) => void;
};
function dockShips(
  setup: SetupController,
  testId: string
): readonly BattleshipDockShip[] {
  return setup.remaining().map(({ id, length, name }) => ({
    id,
    name,
    detail: t`${length} cells`,
    placed: false,
    testId: `${testId}-ship-${id}`,
  }));
}

function SetupFeedback(props: {
  setup: SetupController;
  locked: boolean;
  testId: string;
}): JSX.Element {
  return (
    <Show when={!props.locked}>
      <Show
        when={props.setup.refusal()}
        fallback={
          <Narrative
            purpose="setup"
            update="event"
            testId={`${props.testId}-guidance`}
            liveValue
          >
            {`${props.setup.instruction().text} ${props.setup.instruction().hint}`}
          </Narrative>
        }
      >
        {(reason) => (
          <Narrative
            purpose="setup"
            meaning="failure"
            update="urgent"
            testId={`${props.testId}-refusal`}
          >
            <Show when={reason()} keyed>
              {(text) => (
                <span>
                  {`${text} `}
                  <Supplement purpose="instruction">
                    {t`Choose another cell or rotate the ship, then try again.`}
                  </Supplement>
                </span>
              )}
            </Show>
          </Narrative>
        )}
      </Show>
    </Show>
  );
}

function SetupProgress(props: {
  setup: SetupController;
  locked: boolean;
  testId: string;
  statusId: string;
}): JSX.Element {
  return (
    <Show when={!props.locked}>
      <Narrative
        purpose="label"
        update="event"
        testId={`${props.testId}-progress`}
        id={props.statusId}
      >
        <span class="tabular-nums">{props.setup.status()}</span>
      </Narrative>
    </Show>
  );
}

function SetupChoices(props: {
  setup: SetupController;
  locked: boolean;
  testId: string;
}): JSX.Element {
  return (
    <Show when={props.setup.remaining().length > 0}>
      <BattleshipShipDock
        label={t`Ships`}
        ships={dockShips(props.setup, props.testId)}
        value={props.setup.selected() ?? ''}
        onChange={(value) => {
          props.setup.choose(value);
        }}
        orientation={props.setup.orientation()}
        onRepeat={props.setup.rotate}
        disabled={props.locked}
      />
    </Show>
  );
}

function SetupOverview(props: {
  setup: SetupController;
  locked: boolean;
  testId: string;
  statusId: string;
}): JSX.Element {
  return (
    <Waters
      activity="arrange"
      label={t`Your waters`}
      testId={props.testId}
      cells={props.setup.cells()}
      vessels={props.setup.ships()}
      pickup={props.locked ? undefined : props.setup.pickup}
      onHold={props.setup.hold}
      status={props.locked ? undefined : props.statusId}
      onPick={props.locked ? undefined : props.setup.activate}
      onPreview={props.setup.preview}
      command={props.setup.command}
    />
  );
}

function SetupLockedNotice(props: {
  locked: boolean;
  testId: string;
}): JSX.Element {
  return (
    <Show when={props.locked}>
      <Alert severity="neutral" dataSet={{ testid: `${props.testId}-locked` }}>
        {t`Your fleet is locked in and can no longer change.`}
      </Alert>
    </Show>
  );
}

function SetupTools(props: {
  setup: SetupController;
  testId: string;
  tools?: JSX.Element;
}): JSX.Element {
  return (
    <GameActions sizing="share">
      <Action
        purpose="alternative"
        task="refresh"
        label={t`Rotate ship`}
        disabled={props.setup.selected() === null}
        run={props.setup.rotate}
        dataSet={{ testid: `${props.testId}-rotate` }}
      />
      {props.tools}
    </GameActions>
  );
}

/**
 * Connect the placement controller to fleet setup and stop accepting changes
 * when the fleet is locked. The board comes first; what to do with the chosen
 * ship sits directly under it, then the ships still to place, then the tools.
 * Where the setup has the width, those sit beside the board instead, so
 * nothing the person needs is below the fold.
 */
export function Deployment(props: {
  locked: boolean;
  testId: string;
  tools?: JSX.Element;
  begin: (report: PlacementFeedback) => SetupController;
}): JSX.Element {
  const report = usePlacementFeedback();
  const setup = untrack(() => props.begin(report));
  const statusId = createUniqueId();
  return (
    <Section purpose="setup" testId={props.testId}>
      <Show when={!props.locked}>
        <Supplement purpose="instruction">{t`Enter rotates a ship. Space selects it for a move or takes it off the board. Use arrows and Enter to move.`}</Supplement>
      </Show>
      <SetupLockedNotice locked={props.locked} testId={props.testId} />
      <div
        class={styles['deployment']}
        {...dataAttrs({ component: 'BattleshipDeployment' })}
      >
        <div class={styles['columns']} data-locked={String(props.locked)}>
          <BattleshipWholeBoard scrolls>
            <SetupProgress
              setup={setup}
              locked={props.locked}
              testId={props.testId}
              statusId={statusId}
            />
            <SetupOverview
              setup={setup}
              locked={props.locked}
              testId={props.testId}
              statusId={statusId}
            />
          </BattleshipWholeBoard>
          <Show when={!props.locked}>
            <div class={styles['panel']}>
              <SetupFeedback
                setup={setup}
                locked={props.locked}
                testId={props.testId}
              />
              <SetupChoices
                setup={setup}
                locked={props.locked}
                testId={props.testId}
              />
              <SetupTools
                setup={setup}
                testId={props.testId}
                tools={props.tools}
              />
            </div>
          </Show>
        </div>
      </div>
    </Section>
  );
}
