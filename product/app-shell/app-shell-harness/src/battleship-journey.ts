import type { Driver } from '@platform/ui-testing-shared/driver';
import {
  type BattleshipBoardsShown,
  boardsShownIn,
  fleetSeenBeyondShots,
  fleetShown,
  wholeFleetShown,
} from '@product/battleship-harness/battleship-boards-shown';
import { BATTLESHIP_PLAYABLE } from '@product/battleship-harness/battleship-playable';
import { Handles } from '@product/test-ids-shared/handles';
import {
  publicJourneyCaption,
  publicJourneyText,
  publicJourneyVisible,
} from './journey-failure-context';
import { JOURNEY_WAIT_MS } from './journey-gestures';
import type { JourneyHost } from './journey-types';

// The turn can change while a phone still shows the incoming shot.
export function fireBattleshipShot(ui: Driver, cell: string): Promise<void> {
  return BATTLESHIP_PLAYABLE.shared.automation.turns.perform(
    ui,
    Handles.multiplayerBoard,
    cell
  );
}

type ScreenShown = {
  readonly html: string;
  readonly boards: BattleshipBoardsShown;
};

async function screenShown(ui: Driver, playing = true): Promise<ScreenShown> {
  await ui
    .get(Handles.multiplayerBoard)
    .expect.visible({ timeoutMs: JOURNEY_WAIT_MS });
  if (playing) {
    // Wide boards hide the switch. Only the owner’s legend includes “Ship”.
    const key = ui.get(`${Handles.multiplayerBoard}-own-key`);
    const options = { exact: false, timeoutMs: JOURNEY_WAIT_MS };
    if (await key.isVisible()) await key.expect.text('Ship', options);
    else
      await ui
        .get(`${Handles.multiplayerBoard}-view-own`)
        .expect.text('Your fleet', options);
  }
  const html = await ui.snapshotHtml();
  const boards = boardsShownIn(html ?? '', Handles.multiplayerBoard);
  if (!wholeFleetShown(boards.own)) {
    const fleet = fleetShown(boards.own);
    const context = {
      boardPresent: await publicJourneyVisible(ui, Handles.multiplayerBoard),
      snapshotPresent: typeof html === 'string',
      htmlChars: html?.length ?? 0,
      ownCells: Object.keys(boards.own).length,
      targetCells: Object.keys(boards.target).length,
      ownShips: fleet.size,
      ownShipCells: [...fleet.values()].reduce(
        (count, cells) => count + cells.length,
        0
      ),
      caption: await publicJourneyCaption(
        ui,
        `${Handles.multiplayerBoard}-own-grid`
      ),
      status: await publicJourneyText(ui, `${Handles.multiplayerBoard}-status`),
    };
    throw new Error(
      `A Battleship screen does not show its own whole fleet; ${JSON.stringify(context)}`
    );
  }
  return { html: html ?? '', boards };
}

export async function expectRevealedFleets(
  host: Pick<JourneyHost, 'act' | 'actAsGuest'>
): Promise<void> {
  const check = async (ui: Driver) => {
    const { boards } = await screenShown(ui, false);
    if (!wholeFleetShown(boards.target))
      throw new Error(
        'The final review does not show the whole opposing fleet'
      );
  };
  await host.act('reviewBattleshipFleets', check);
  await host.actAsGuest('reviewBattleshipFleets', check);
}

export async function battleshipFleetsSeenBeyondShots(
  host: Pick<JourneyHost, 'act' | 'actAsGuest'>
): Promise<{ readonly host: number; readonly guest: number }> {
  const read = new Map<'host' | 'guest', ScreenShown>();
  await host.act('readBattleshipScreen', async (ui) => {
    read.set('host', await screenShown(ui));
  });
  await host.actAsGuest('readBattleshipScreen', async (ui) => {
    read.set('guest', await screenShown(ui));
  });
  const a = read.get('host');
  const b = read.get('guest');
  if (a === undefined || b === undefined)
    throw new Error('A Battleship screen is unread');
  return {
    host: fleetSeenBeyondShots({
      viewerHtml: a.html,
      viewer: a.boards,
      rivalOwn: b.boards.own,
    }),
    guest: fleetSeenBeyondShots({
      viewerHtml: b.html,
      viewer: b.boards,
      rivalOwn: a.boards.own,
    }),
  };
}
