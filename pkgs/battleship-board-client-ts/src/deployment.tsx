import { t } from '@lingui/core/macro';
import {
  type BattleshipDockShip,
  BattleshipShipDock,
} from '@pkgs/game-board-ui-client-ts/battleship-ship-dock';
import { BattleshipWholeBoard } from '@pkgs/game-board-ui-client-ts/battleship-target-layout';
import { GameActions } from '@pkgs/game-ui-client-ts/game-section';
import { useUiCue } from '@pkgs/ui-root-client-ts/theme-context';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { createUniqueId, Show, untrack } from 'solid-js';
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
                    {t`Choose another bow cell or rotate, then try again.`}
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

/** Connect the placement controller to fleet setup and stop accepting changes when the fleet is locked. */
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
        <Supplement purpose="instruction">{t`Enter rotates a ship. Space selects it for a move or returns it to port. Use arrows and Enter to move.`}</Supplement>
      </Show>
      <SetupLockedNotice locked={props.locked} testId={props.testId} />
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
        <Show when={!props.locked}>
          <SetupChoices
            setup={setup}
            locked={props.locked}
            testId={props.testId}
          />
          <GameActions sizing="content">{props.tools}</GameActions>
          <SetupFeedback
            setup={setup}
            locked={props.locked}
            testId={props.testId}
          />
        </Show>
      </BattleshipWholeBoard>
    </Section>
  );
}
