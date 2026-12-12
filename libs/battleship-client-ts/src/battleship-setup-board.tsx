import { isShipId, SHIPS } from '@libs/battleship-shared-ts/battleship-board';
import { t } from '@lingui/core/macro';
import { BattleshipNavigableGrid } from '@pkgs/battleship-board-client-ts/navigable-grid';
import {
  type BattleshipDockShip,
  BattleshipShipDock,
} from '@pkgs/game-board-ui-client-ts/battleship-ship-dock';
import { BattleshipWholeBoard } from '@pkgs/game-board-ui-client-ts/battleship-target-layout';
import { useGameAmbience } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameSetupBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { Alert } from '@pkgs/ui-root-client-ts/semantic-alert';
import { Narrative } from '@pkgs/ui-root-client-ts/semantic-content';

import { StackVertical } from '@pkgs/ui-root-client-ts/stack';

import { VisuallyHidden } from '@pkgs/ui-root-client-ts/visually-hidden';
import type { JSX } from '@solidjs/web';
import { createUniqueId, Show } from 'solid-js';
import { COLUMN_LABELS, ROW_LABELS, shipName } from './battleship-copy';
import type { Draft } from './battleship-draft';
import {
  createSetupController,
  type SetupController,
} from './battleship-setup-controller';

function dockShips(
  draft: Draft,
  testId: string
): readonly BattleshipDockShip[] {
  return SHIPS.filter(({ id }) => !draft.has(id)).map(({ id, length }) => ({
    id,
    name: shipName(id),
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
            {`${reason()} `}
            <VisuallyHidden>
              {t`Choose another bow cell or rotate, then try again.`}
            </VisuallyHidden>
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
        {props.setup.status()}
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
    <Show when={props.setup.draft().size < SHIPS.length}>
      <BattleshipShipDock
        label={t`Ships`}
        ships={dockShips(props.setup.draft(), props.testId)}
        value={props.setup.selected() ?? ''}
        onChange={(value) => {
          if (isShipId(value)) props.setup.choose(value);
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
    <BattleshipNavigableGrid
      fill
      pickup={props.locked ? undefined : props.setup.pickup}
      onHold={props.setup.hold}
      battleshipSurface="fleet"
      battleshipShips={props.setup.ships()}
      label={t`Your waters`}
      testId={`${props.testId}-grid`}
      cellTestId={(cell) => `${props.testId}-cell-${cell}`}
      columnLabels={COLUMN_LABELS}
      rowLabels={ROW_LABELS}
      cells={props.setup.cells()}
      describedBy={props.locked ? undefined : props.statusId}
      cue="pick"
      onActivate={props.locked ? undefined : props.setup.activate}
      onPreview={props.setup.preview}
      onCellKey={props.setup.rotateKey}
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

/**
 * Where a side arranges its hidden fleet: choose a ship, turn it, and press
 * the cell for its bow. A placement off the board or over another ship is
 * refused with the reason and leaves the fleet as it was. Its progress is
 * `<testId>-progress`: the screen hosting it keeps `<testId>-status` for
 * its own word on the setup.
 */
export function BattleshipSetupBoard(props: GameSetupBoardProps): JSX.Element {
  const setup = createSetupController(props);
  useGameAmbience(() => (props.locked ? null : 'battleship-ocean'));
  const statusId = createUniqueId();
  return (
    <StackVertical gap="sm" align="center" testId={props.testId}>
      <Show when={!props.locked}>
        <VisuallyHidden>{t`Enter rotates a ship. Space selects it for a move or returns it to port. Use arrows and Enter to move.`}</VisuallyHidden>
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
          <SetupFeedback
            setup={setup}
            locked={props.locked}
            testId={props.testId}
          />
        </Show>
      </BattleshipWholeBoard>
    </StackVertical>
  );
}
