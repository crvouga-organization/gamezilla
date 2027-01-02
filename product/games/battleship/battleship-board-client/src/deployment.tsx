import { t } from '@lingui/core/macro';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { createScrollTarget } from '@platform/ui-client/scroll';
import { StackHorizontal } from '@platform/ui-client/stack';
import { useThemeLayout, useUiCue } from '@platform/ui-client/theme-context';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { dataAttrs } from '@platform/ui-shared/component-id';
import {
  type BattleshipDockShip,
  BattleshipShipDock,
} from '@product/game-board-ui-client/battleship-ship-dock';
import { BattleshipWholeBoard } from '@product/game-board-ui-client/battleship-target-layout';
import { BoardRefusal } from '@product/game-ui-client/game-board-stage';
import { GameActions } from '@product/game-ui-client/game-section';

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
      <div class={styles['feedback']}>
        <Show
          when={props.setup.refusal()}
          fallback={
            <Show when={props.setup.instruction().text}>
              <Narrative
                purpose="annotation"
                update="event"
                testId={`${props.testId}-guidance`}
                liveValue
              >
                {props.setup.instruction().text}
              </Narrative>
            </Show>
          }
        >
          {(reason) => (
            <BoardRefusal
              reason={reason()}
              dataSet={{ testid: `${props.testId}-refusal` }}
            />
          )}
        </Show>
      </div>
    </Show>
  );
}

function keyboardHelp(): string {
  return t`Enter rotates a ship. Space selects it for a move or takes it off the board. Use arrows and Enter to move.`;
}

function SetupProgress(props: {
  setup: SetupController;
  locked: boolean;
  testId: string;
  statusId: string;
}): JSX.Element {
  return (
    <Show when={!props.locked}>
      <div class={styles['placementHeader']}>
        <Section purpose="hint">
          <Narrative
            purpose="annotation"
            update="event"
            testId={`${props.testId}-progress`}
            id={props.statusId}
          >
            <span class={`tabular-nums ${styles['progress']}`}>
              {props.setup.status()}
            </span>
          </Narrative>
        </Section>
        <Details
          purpose="help"
          title={t`Fleet placement`}
          toggleTestId={`${props.testId}-help`}
        >
          <Narrative purpose="body">{props.setup.instruction().hint}</Narrative>
          <Narrative purpose="body">{keyboardHelp()}</Narrative>
        </Details>
      </div>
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

/** Urgent notice, labelled by `id`, that this fleet could not be saved on the device but still works in the current game; it scrolls itself into view on layout changes. */
export function FleetSaveFailure(props: { id: string }): JSX.Element {
  const viewport = useThemeLayout();
  const message = createScrollTarget();
  createSteadyEffect(viewport.layout, () => {
    message.scrollIntoView({
      scope: 'scroller',
      block: 'nearest',
      behavior: 'instant',
    });
  });
  return (
    <StackHorizontal
      width="full"
      justify="center"
      scrollTarget={message.target}
    >
      <Narrative
        purpose="guidance"
        meaning="failure"
        update="urgent"
        id={props.id}
      >
        {t`Couldn’t save this fleet on this device. You can still use it in this game.`}
      </Narrative>
    </StackHorizontal>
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
        <Supplement purpose="instruction">{keyboardHelp()}</Supplement>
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
