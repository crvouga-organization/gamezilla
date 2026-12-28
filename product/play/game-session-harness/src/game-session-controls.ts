import { controlIsEnabled } from '@platform/ui-testing-shared/control-is-enabled';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import {
  gameSessionStartable,
  type PlayMode,
} from '@product/game-session-shared/game-session-state';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { backInGame, showGameSessions } from './game-navigation';
import {
  closeGameSessionSheets,
  openGameSessionPlace,
} from './game-session-places';
import type { GameSessionProbe } from './game-session-probe';
import { readGameSessionProbe } from './game-session-probe';
import {
  chooseGameSession,
  configureGameSession,
  waitGameSessionSettled,
} from './game-session-ui';
import { isTurnHarnessGame } from './harness-game';
import { harnessGameAt } from './harness-game-of';
import { keepsOwnPrivateSetup } from './own-private-setups';
import { dealKnownHandsOnStart } from './room-draws';

function gameSessionControl(input: GameSessionInput): string {
  if ('side' in input) return `game-session-${input.side}-${input.operation}`;
  switch (input.operation) {
    case 'create':
      return 'game-session-create';
    case 'rematch':
      return 'game-session-rematch';
    case 'unready':
      return 'game-session-ready';
    case 'setup':
      return 'game-session-setup-choose';
    case 'move':
      return 'game-session-board';
    case 'claimWin':
      return 'game-session-claim-win';
    default:
      return `game-session-${input.operation}`;
  }
}

const SEAT_PLACE_OPERATIONS: readonly string[] = [
  'take',
  'bot',
  'local',
  'open',
  'close',
  'release',
  'claim',
  'revoke',
];

const GAME_MENU_OPERATIONS: readonly string[] = ['offer', 'resign', 'cancel'];

function placeRow(input: GameSessionInput, probe: GameSessionProbe): string {
  if ('side' in input && SEAT_PLACE_OPERATIONS.includes(input.operation))
    return `game-session-${input.side}-choices`;
  if (
    GAME_MENU_OPERATIONS.includes(input.operation) &&
    probe.current?.status === 'active'
  )
    return 'game-session-commands';
  return '';
}

function setupSelector(input: GameSessionInput): string | null {
  if (input.operation === 'untimed') return 'game-session-time';
  if (
    'side' in input &&
    ['take', 'open', 'local', 'close'].includes(input.operation)
  )
    return `game-session-${input.side}-holder`;
  return null;
}

async function revealChoice(
  s: ProductHarness,
  actor: string,
  row: string,
  input: GameSessionInput
): Promise<void> {
  const ui = await actorUi(s, actor);
  const target = gameSessionControl(input);
  const selector = setupSelector(input);
  await openGameSessionPlace(s, actor, row, selector ?? target);
  if (
    selector !== null &&
    !(await ui.get(target).isVisible()) &&
    (await controlUsable(s, actor, selector)) &&
    (await ui.get(selector).attribute('data-value')) !== input.operation
  ) {
    await ui.get(selector).tap();
    if (!(await ui.get(target).isVisible())) await ui.key('escape');
  }
}

async function ownSideControl(
  s: ProductHarness,
  actor: string,
  input: GameSessionInput
): Promise<string | null> {
  if (input.operation !== 'take') return null;
  const ui = await actorUi(s, actor);
  const sides = ui.get('game-session-play-as');
  if (!(await sides.isVisible())) return null;
  return (await sides.attribute('data-value')) === input.side
    ? null
    : `game-session-play-as-${input.side}`;
}

async function revealControl(
  s: ProductHarness,
  actor: string,
  input: GameSessionInput,
  probe: GameSessionProbe
): Promise<void> {
  const ui = await actorUi(s, actor);
  const row = placeRow(input, probe);
  if (
    input.operation === 'create' &&
    (await ui.get('game-session-new').isVisible())
  ) {
    await ui.get('game-session-new').tap();
  } else if (input.operation === 'untimed')
    await revealChoice(s, actor, 'game-session-time', input);
  else if (row === '') await closeGameSessionSheets(s, actor);
  else await revealChoice(s, actor, row, input);
  if (
    input.operation === 'clock' &&
    (await ui.get('game-session-minutes').isVisible())
  ) {
    await ui.get('game-session-minutes').clear();
    await ui.get('game-session-minutes').input(String(input.minutes));
    await ui.get('game-session-increment').clear();
    await ui.get('game-session-increment').input(String(input.increment));
  }
}

function confirmUnavailable(
  probe: GameSessionProbe,
  input: GameSessionInput
): boolean {
  if (input.operation !== 'cancel' && input.operation !== 'resign')
    return false;
  if (!probe.connected || probe.current === null) return true;
  if (input.operation === 'resign')
    return (
      probe.current.status !== 'active' ||
      probe.mySide === null ||
      !probe.gates['play']
    );
  return (
    !['configuring', 'active'].includes(probe.current.status) ||
    !probe.gates['cancel']
  );
}

function ownSeatReady(probe: GameSessionProbe): boolean {
  return (
    probe.mySide !== null &&
    probe.current?.ready.includes(probe.mySide) === true
  );
}

function roomStateNeedsDevice(
  probe: GameSessionProbe,
  input: GameSessionInput
): boolean {
  return (
    (probe.current === null && input.operation !== 'create') ||
    (input.operation === 'start' &&
      (probe.current === null || !gameSessionStartable(probe.current)))
  );
}

function operationNeedsDevice(
  input: GameSessionInput,
  ready: boolean
): boolean {
  return (
    input.operation === 'invite' ||
    input.operation === 'move' ||
    (input.operation === 'ready' && ready) ||
    (input.operation === 'unready' && !ready)
  );
}

function seatPlaceUnavailable(
  probe: GameSessionProbe,
  input: GameSessionInput
): boolean {
  return !probe.connected && placeRow(input, probe).endsWith('-choices');
}

function needsModifiedDevice(
  probe: GameSessionProbe,
  input: GameSessionInput
): boolean {
  return (
    seatPlaceUnavailable(probe, input) ||
    roomStateNeedsDevice(probe, input) ||
    operationNeedsDevice(input, ownSeatReady(probe)) ||
    confirmUnavailable(probe, input)
  );
}

async function controlUsable(
  s: ProductHarness,
  actor: string,
  target: string
): Promise<boolean> {
  const ui = await actorUi(s, actor);
  if (!(await ui.get(target).isVisible())) return false;
  if (
    !controlIsEnabled(
      await ui.get(target).attribute('disabled'),
      await ui.get(target).attribute('aria-disabled')
    )
  )
    return false;
  return true;
}

async function arrangeSetup(
  s: ProductHarness,
  actor: string,
  input: GameSessionInput,
  probe: GameSessionProbe
): Promise<void> {
  if (
    input.operation !== 'setup' ||
    probe.current === null ||
    keepsOwnPrivateSetup(s, actor)
  )
    return;
  const game = harnessGameAt(s, probe.current.fen);
  const arrange = isTurnHarnessGame(game)
    ? game.shared.automation.turns.arrange
    : undefined;
  if (arrange === undefined) return;
  await arrange(await actorUi(s, actor), 'game-session-setup', input.setup);
}

function isCancelOrResign(input: GameSessionInput): boolean {
  return input.operation === 'cancel' || input.operation === 'resign';
}

async function tapAndSettle(
  s: ProductHarness,
  actor: string,
  input: GameSessionInput,
  probe: GameSessionProbe
): Promise<void> {
  const target =
    (await ownSideControl(s, actor, input)) ?? gameSessionControl(input);
  const ui = await actorUi(s, actor);
  const cancellingSetup =
    input.operation === 'cancel' && probe.current?.status === 'configuring';
  if (cancellingSetup) await backInGame(s, actor);
  else {
    await ui.get(target).tap();
    if (isCancelOrResign(input)) await ui.get(`${target}-confirm`).tap();
  }
  const refusal = await waitGameSessionSettled(
    s,
    actor,
    probe.settled,
    cancellingSetup ? () => ui.get(Handles.gameChoices).isVisible() : undefined
  );
  if (cancellingSetup) return;
  if (input.operation === 'offer' && refusal === '') {
    await ui.get('game-session-resume').expect.hidden();
    return;
  }
  if (isCancelOrResign(input) && (await ui.get(`${target}-done`).isVisible()))
    await ui.get(`${target}-done`).tap();
  await closeGameSessionSheets(s, actor);
}

export async function operateGameSessionControls(
  s: ProductHarness,
  actor: string,
  input: GameSessionInput
): Promise<void> {
  const probe = await readGameSessionProbe(s, actor);
  if (probe === null) throw new Error(`${actor} sees no game session screen`);
  const target = gameSessionControl(input);
  if (needsModifiedDevice(probe, input)) {
    await chooseGameSession(s, actor, input);
    return;
  }
  if (
    (input.operation === 'cancel' && probe.current?.status === 'configuring') ||
    (await ownSideControl(s, actor, input)) !== null
  )
    return tapAndSettle(s, actor, input, probe);
  await revealControl(s, actor, input, probe);
  if (!(await controlUsable(s, actor, target))) {
    await closeGameSessionSheets(s, actor);
    await chooseGameSession(s, actor, input);
    return;
  }
  await arrangeSetup(s, actor, input, probe);
  await dealKnownHandsOnStart(s, actor, input.operation);
  await tapAndSettle(s, actor, input, probe);
}

export const operateGameSession = scenarioAction({
  name: 'operateGameSession',
  act: operateGameSessionControls,
});

export async function chooseOfflineArrangedGameSessionSetup(
  s: ProductHarness,
  actor: string
): Promise<void> {
  const probe = await readGameSessionProbe(s, actor);
  const arranged = probe?.privateSetup?.arranged;
  if (arranged && !probe.connected)
    await chooseGameSession(s, actor, {
      operation: 'setup',
      setup: arranged,
    });
}

export const createGameSessionIn = scenarioAction({
  name: 'createGameSessionIn',
  act: async (
    s,
    gameId: string,
    who: {
      readonly host: string;
      readonly actor: string;
      readonly mode?: PlayMode;
    }
  ) => {
    const { host, actor, mode = 'vs-human' } = who;
    await showGameSessions(s, host, gameId, mode);
    if (actor !== host) await showGameSessions(s, actor, gameId, mode);
    await operateGameSessionControls(s, actor, { operation: 'create', mode });
  },
});

export const agreeToRematch = scenarioAction({
  name: 'agreeToRematch',
  act: async (s, first: string, ...others: readonly string[]) => {
    const people = [first, ...others];
    for (const [index, person] of people.entries()) {
      if (index === people.length - 1)
        await dealKnownHandsOnStart(s, person, 'start');
      await configureGameSession(s, person, { operation: 'rematch' });
    }
  },
});
