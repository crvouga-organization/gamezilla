import { validation } from '@platform/assert-shared/singleton';
import type { Driver } from '@platform/ui-testing-shared/driver';
import type { PlayableGame } from '@product/game-session-harness/harness-game';
import { playedRulesOf } from '@product/game-session-harness/played-rules';
import { Handles } from '@product/test-ids-shared/handles';
import { withBoardMoves } from './game-session-move-list';
import {
  hostSpace,
  JOURNEY_WAIT_MS,
  openGameSetupInSpace,
} from './journey-gestures';
import type { JourneyHost } from './journey-types';
import {
  expectMultiplayerLoss,
  expectMultiplayerWin,
  expectSharedMultiplayerGame,
  tapFindOpponent,
} from './multiplayer-journey';
import {
  retirePreviousMultiplayer,
  stopMultiplayerSpace,
} from './multiplayer-search-recovery';
import { chooseMultiplayerTimeControl } from './multiplayer-time-control-gesture';

function findOpponent(game: PlayableGame): (ui: Driver) => Promise<void> {
  return async (ui) => {
    await hostSpace(ui);
    await openGameSetupInSpace(
      ui,
      game.shared.id,
      'multiplayer',
      game.shared.registration?.rules.family
    );
    await retirePreviousMultiplayer(ui);
    await chooseMultiplayerTimeControl(ui, '5+0');
    await tapFindOpponent(ui);
  };
}

async function playsFirst(ui: Driver): Promise<boolean> {
  await ui
    .get('multiplayer-colour')
    .expect.visible({ timeoutMs: JOURNEY_WAIT_MS });
  return (
    (await ui.get('multiplayer-game').attribute('data-can-move')) === 'true'
  );
}

type Side = 'white' | 'black';

async function setupSide(ui: Driver): Promise<Side> {
  const seat = ui.get('multiplayer-seat-near');
  await seat.expect.visible({ timeoutMs: JOURNEY_WAIT_MS });
  const side = await seat.attribute('data-side');
  if (side === 'white' || side === 'black') return side;
  throw new Error('The matched game does not identify the near seat');
}

function readyKnownSetup(
  game: PlayableGame,
  found: (side: Side) => unknown
): (ui: Driver) => Promise<void> {
  return async (ui) => {
    const { arrange } = game.shared.automation.turns;
    const setups = game.fixtures.setups;
    if (arrange === undefined || setups === undefined)
      throw new Error(`${game.label} has no known setups to arrange`);
    await ui
      .get('multiplayer-setup')
      .expect.visible({ timeoutMs: JOURNEY_WAIT_MS });
    const side = await setupSide(ui);
    await ui.get('multiplayer-offline').expect.hidden({
      timeoutMs: JOURNEY_WAIT_MS,
    });
    await arrange(ui, 'multiplayer-setup', setups[side]);
    const choose = ui.get('multiplayer-setup-choose');
    await choose.wait('enabled', { timeoutMs: JOURNEY_WAIT_MS });
    await choose.tap({ timeoutMs: JOURNEY_WAIT_MS });
    await choose.expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
    found(side);
  };
}

async function setupsChosen(ui: Driver): Promise<void> {
  await ui
    .get('multiplayer-setup-status')
    .expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
}

export async function readyKnownSetups(
  host: Pick<JourneyHost, 'act' | 'actAsGuest'>,
  game: PlayableGame
): Promise<boolean> {
  const hostSides: Side[] = [];
  await host.act(
    'readyPrivateSetup',
    readyKnownSetup(game, (side) => hostSides.push(side))
  );
  await host.actAsGuest(
    'readyPrivateSetup',
    readyKnownSetup(game, () => undefined)
  );
  await host.act('awaitPrivateSetups', setupsChosen);
  await host.actAsGuest('awaitPrivateSetups', setupsChosen);
  return hostSides[0] === 'white';
}

async function playMove(
  ui: Driver,
  game: PlayableGame,
  action: string,
  move: { readonly ply: number; readonly accepted: string }
): Promise<void> {
  if (move.ply > 1)
    await withBoardMoves(ui, () =>
      ui
        .get(`multiplayer-move-${move.ply - 1}`)
        .expect.visible({ timeoutMs: JOURNEY_WAIT_MS })
    );
  await ui.get('multiplayer-offline').expect.hidden({
    timeoutMs: JOURNEY_WAIT_MS,
  });
  await game.shared.automation.turns.perform(
    ui,
    Handles.multiplayerBoard,
    action
  );
  if (move.accepted.startsWith('multiplayer-move-'))
    await withBoardMoves(ui, () =>
      ui.get(move.accepted).expect.visible({ timeoutMs: JOURNEY_WAIT_MS })
    );
  else
    await ui.get(move.accepted).expect.visible({ timeoutMs: JOURNEY_WAIT_MS });
}

export async function playJourneyMove(
  ui: Driver,
  game: PlayableGame,
  action: string,
  ply: number
): Promise<void> {
  await playMove(ui, game, action, {
    ply,
    accepted: `multiplayer-move-${ply}`,
  });
}

async function playEndingMove(
  ui: Driver,
  game: PlayableGame,
  action: string,
  ply: number
): Promise<void> {
  await playMove(ui, game, action, { ply, accepted: 'multiplayer-open-moves' });
}

type FirstPlayer = 'host' | 'guest';

export function isFirstPlayer(value: unknown): value is FirstPlayer {
  return value === 'host' || value === 'guest';
}

function playersInOrder(host: JourneyHost, first: FirstPlayer) {
  return first === 'host'
    ? ([host.act, host.actAsGuest] as const)
    : ([host.actAsGuest, host.act] as const);
}

export async function playGameJourney(
  host: JourneyHost,
  game: PlayableGame,
  beforeMove?: () => Promise<void>
): Promise<FirstPlayer> {
  const id = game.shared.id;
  await host.open('signed-in');
  await host.openPeer('signed-in');
  host.defer(`${id}-host-space`, stopMultiplayerSpace);
  host.defer(`${id}-peer-space`, () =>
    host.actAsGuest('stopPeerSpace', stopMultiplayerSpace)
  );
  await host.act('findGameOpponent', findOpponent(game));
  await host.actAsGuest('findGameOpponent', findOpponent(game));
  await expectSharedMultiplayerGame(host, JOURNEY_WAIT_MS);
  let hostStarts = false;
  if (game.fixtures.setups === undefined)
    await host.act('readGameSide', async (ui) => {
      hostStarts = await playsFirst(ui);
    });
  else hostStarts = await readyKnownSetups(host, game);
  const first = hostStarts ? 'host' : 'guest';
  const [mover, opponent] = playersInOrder(host, first);
  const victory = game.fixtures.firstSideVictory;
  for (const [index, action] of victory.entries()) {
    await beforeMove?.();
    const play =
      index === victory.length - 1 ? playEndingMove : playJourneyMove;
    await (index % 2 === 0 ? mover : opponent)('playJourneyMove', (ui) =>
      play(ui, game, action, index + 1)
    );
  }
  return first;
}

export async function observeGameJourney(
  host: JourneyHost,
  game: PlayableGame,
  first: FirstPlayer
): Promise<void> {
  const [winner, loser] = playersInOrder(host, first);
  const victory = game.fixtures.firstSideVictory;
  const finished = playedRulesOf(game, 'matched').replay(
    victory,
    victory.length
  );
  const sameGame = async (ui: Driver) => {
    const recordedPosition = await ui
      .get('multiplayer-game')
      .attribute('data-fen');
    validation.ok(
      recordedPosition === finished,
      'The finished game lost a move'
    );
  };
  await winner('observeGameVictory', async (ui) => {
    await expectMultiplayerWin(ui);
    await sameGame(ui);
  });
  await loser('observeGameDefeat', async (ui) => {
    await expectMultiplayerLoss(ui);
    await sameGame(ui);
  });
}
