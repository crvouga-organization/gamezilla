import type { TurnGame } from '@libs/game-session-shared-ts/game-definition';
import { HULLS, parseBoard } from './battleship-board';
import { battleshipBots } from './battleship-bot';
import { parseFleet } from './battleship-fleet';
import { parseProposal } from './battleship-rounds';
import {
  chooseSetupShip,
  placeSetupBow,
  turnSetupShip,
} from './battleship-setup-gestures';

type Driver = Parameters<NonNullable<TurnGame['turnAutomation']['perform']>>[0];

async function performSalvo(
  ui: Driver,
  board: string,
  cells: readonly string[]
): Promise<void> {
  for (const cell of cells) {
    const target = ui.get(`${board}-target-${cell}`);
    await target.wait('enabled');
    await target.tap();
  }
  const fire = ui.get(`${board}-salvo-fire`);
  await fire.wait('enabled');
  await fire.tap();
}

export const battleshipAutomation: TurnGame['turnAutomation'] = {
  choose: (position, random, _hand, strength = 'medium') =>
    battleshipBots.choose(position, strength, random, null),
  async perform(ui, board, proposal) {
    const request = parseProposal(proposal);
    if (!request) throw new Error('Invalid automated Battleship shot');
    await ui.get(`${board}-confirmation`).wait('visible');
    if (request.round === 'salvo') {
      await performSalvo(ui, board, request.cells);
      return;
    }
    const action = request.cell;
    const target = ui.get(`${board}-target-${action}`);
    await target.wait('enabled');
    if (request.round !== 'single')
      await ui.get(`${board}-power-${request.round}`).tap();
    await target.key('enter');
    if (
      request.round === 'single' &&
      (await ui.get(`${board}-patterns`).isVisible())
    ) {
      await target.key('enter');
    }
    const lock = ui.get(`${board}-lock-on`);
    await lock.wait('visible');
    await lock.wait('hidden');
  },
  async arrange(ui, board, setup) {
    const ids = new Set(
      setup
        .slice('fleet:'.length)
        .split(';')
        .map((entry) => entry.split('@')[0])
    );
    const lengths = HULLS.filter((s) => ids.has(s.id)).map((s) => s.length);
    const profile = parseBoard('12.' + lengths.join(''));
    const fleet = profile && parseFleet(setup, profile);
    if (fleet === null) throw new Error('Invalid automated Battleship fleet');
    for (const { ship: id } of fleet) {
      const piece = ui.get(`${board}-ship-${id}`);
      const bow = await piece.attribute('data-bow');
      if (bow) await ui.get(`${board}-cell-${bow}`).key('delete');
    }
    for (const ship of fleet) {
      await chooseSetupShip(ui, board, ship.ship);
      const rotate = ui.get(`${board}-ship-${ship.ship}`);
      if ((await rotate.attribute('data-orientation')) !== ship.orientation)
        await turnSetupShip(ui, board, ship.ship);
      await placeSetupBow(ui, board, ship.bow);
    }
  },
};
