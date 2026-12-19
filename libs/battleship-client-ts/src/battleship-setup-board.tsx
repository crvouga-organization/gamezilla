import { CLASSIC, isShipId } from '@libs/battleship-shared-ts/battleship-board';
import {
  Deployment,
  type PlacementFeedback,
} from '@pkgs/battleship-board-client-ts/deployment';
import { useGameAmbience } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameSetupBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import { shipName } from './battleship-copy';
import { FormationTools } from './battleship-formations';
import { createSetupController } from './battleship-setup-controller';

/**
 * Where a side arranges its hidden fleet: choose a ship, turn it, and press
 * the cell for its bow. A placement off the board or over another ship is
 * refused with the reason and leaves the fleet as it was. Its progress is
 * `<testId>-progress`: the screen hosting it keeps `<testId>-status` for
 * its own word on the setup.
 */
export function BattleshipSetupBoard(props: GameSetupBoardProps): JSX.Element {
  useGameAmbience(() => (props.locked ? null : 'battleship-ocean'));
  return (
    <Deployment
      locked={props.locked}
      testId={props.testId}
      tools={
        <FormationTools
          setup={props.setup}
          position={props.position}
          locked={props.locked}
          onChange={props.onChange}
        />
      }
      begin={(report) => createPlacement(props, report)}
    />
  );
}
function createPlacement(
  props: GameSetupBoardProps,
  report: PlacementFeedback
) {
  const setup = createSetupController(props, report);
  const remaining = createMemo(() =>
    (setup.draft().board ?? CLASSIC).ships
      .filter((ship) => !setup.draft().has(ship.id))
      .map(({ id, length }) => ({ id, length, name: shipName(id) }))
  );
  const choose = (id: string) => {
    if (isShipId(id)) setup.choose(id);
  };
  return {
    remaining,
    choose,
    selected: setup.selected,
    orientation: setup.orientation,
    refusal: setup.refusal,
    cells: setup.cells,
    ships: setup.ships,
    status: setup.status,
    instruction: setup.instruction,
    pickup: setup.pickup,
    hold: setup.hold,
    activate: setup.activate,
    rotate: setup.rotate,
    command: setup.command,
    preview: setup.preview,
  };
}
