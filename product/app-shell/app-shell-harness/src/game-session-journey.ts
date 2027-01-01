import type { Driver } from '@platform/ui-testing-shared/driver';
import { chessBoardSquareTestId } from '@product/chess-board-core-shared/probe';
import { Handles } from '@product/test-ids-shared/handles';
import { Chess } from 'chess.js';
import {
  expectGameSessionMoveText,
  expectGameSessionMoveVisible,
  readGameSessionMoveText,
} from './game-session-move-record';
import { OWN_BLACK_SEAT, takeBlack } from './game-session-readiness-wait';
import { attemptSucceeds } from './journey-attempt';
import { check, expectVisible, JOURNEY_WAIT_MS, tap } from './journey-gestures';

async function openConnectedGameSession(ui: Driver): Promise<void> {
  await tap(ui, Handles.gameMenu('chess'));
  await tap(ui, 'game-choice-vs-bot');
  await expectVisible(ui, 'game-session-content');
  await ui.get('game-session-connection-needed').expect.hidden({
    timeoutMs: JOURNEY_WAIT_MS,
  });
}

export async function prepareGameSession(ui: Driver): Promise<void> {
  await openConnectedGameSession(ui);
  await expectStartable(ui);
}

export async function startGameSession(ui: Driver): Promise<void> {
  await ui.get(Handles.statusConnectionMissing).expect.visible({
    timeoutMs: JOURNEY_WAIT_MS,
  });
  await tap(ui, 'game-session-start');
}

export async function startGameSessionAgainstBot(ui: Driver): Promise<void> {
  await tap(ui, Handles.gameMenu('chess'));
  await tap(ui, Handles.gameChoice('vs-bot'));
  await ui.get('game-session-board').wait('visible', {
    timeoutMs: JOURNEY_WAIT_MS,
    visibleOr: ['game-session-start'],
  });
  if (await ui.get('game-session-start').isVisible())
    await tap(ui, 'game-session-start');
}

async function expectOpenBoard(ui: Driver): Promise<void> {
  await expectVisible(ui, 'game-session-board');
  check(
    !(await ui.get('game-session-versus').isVisible()),
    'An introduction covers the ready game session'
  );
}

export async function expectGameSessionReady(ui: Driver): Promise<void> {
  await ui.get('game-session-status').expect.text('Your turn.', {
    exact: false,
    timeoutMs: JOURNEY_WAIT_MS,
  });
  await expectOpenBoard(ui);
  const box = await ui.get('game-session-board').layout();
  check(box !== null && box.width > 0 && box.height > 0, 'board has no size');
}

const MOVE_ATTEMPTS = 6;
const MOVE_SETTLE_MS = JOURNEY_WAIT_MS / MOVE_ATTEMPTS;

export async function playGameSessionE4(ui: Driver): Promise<void> {
  const board = ui.get('game-session-board');
  for (let attempt = 0; attempt < MOVE_ATTEMPTS; attempt += 1) {
    await board.layout();
    await board.tapAt({ xRatio: 4.5 / 8, yRatio: 6.5 / 8 });
    await board.tapAt({ xRatio: 4.5 / 8, yRatio: 4.5 / 8 });
    if (
      await attemptSucceeds(() =>
        expectGameSessionMoveText(ui, 1, 'e4', MOVE_SETTLE_MS)
      )
    )
      return;
  }
  await expectGameSessionMoveText(ui, 1, 'e4', MOVE_SETTLE_MS);
}

export async function expectGameSessionBotReply(ui: Driver): Promise<void> {
  await expectGameSessionMoveVisible(ui, 2);
  await expectGameSessionMoveText(ui, 1, 'e4');
  const reply = await readGameSessionMoveText(ui, 2);
  check(reply !== null && reply.trim() !== '', 'bot reply is missing');
  const chess = new Chess();
  chess.move('e4');
  chess.move(reply.trim());
  check(chess.turn() === 'w', 'bot reply did not return White’s turn');
  await ui.get('game-session-status').expect.text('Your turn.', {
    exact: false,
    timeoutMs: JOURNEY_WAIT_MS,
  });
}

export async function resignGameSession(ui: Driver): Promise<void> {
  if (await ui.get('play-bots-resign-now').isVisible())
    await tap(ui, 'play-bots-resign-now');
  else if (await ui.get('game-session-resign-now').isVisible())
    await tap(ui, 'game-session-resign-now');
  else {
    if (await ui.get('game-session-commands').isVisible())
      await tap(ui, 'game-session-commands');
    await tap(ui, 'game-session-resign');
  }
  await tap(ui, 'game-session-resign-confirm');
  await ui.get('game-session-resign-done').wait('visible', {
    timeoutMs: JOURNEY_WAIT_MS,
    visibleOr: ['game-result-close', 'play-bots-outcome'],
  });
  if (await ui.get('game-session-resign-done').isVisible())
    await tap(ui, 'game-session-resign-done');
  await ui.get('game-result-close').wait('visible', {
    timeoutMs: JOURNEY_WAIT_MS,
    visibleOr: ['play-bots-outcome', 'game-show-result'],
  });
  if (
    !(await ui.get('game-result-close').isVisible()) &&
    ((await ui.get('play-bots-outcome').isVisible()) ||
      (await ui.get('game-show-result').isVisible()))
  ) {
    await ui.get('game-show-result').wait('visible', {
      timeoutMs: JOURNEY_WAIT_MS,
    });
    await tap(ui, 'game-show-result');
  }
  await expectVisible(ui, 'game-result-close');
}

export async function expectBlackWinsByResignation(ui: Driver): Promise<void> {
  await ui
    .get('game-session-status')
    .expect.text('Black wins by resignation.', {
      exact: false,
      timeoutMs: JOURNEY_WAIT_MS,
    });
  if (
    !(await ui.get('game-session-rematch').isVisible()) &&
    (await ui.get('game-result-close').isVisible())
  )
    await tap(ui, 'game-result-close');
  await expectVisible(ui, 'game-session-rematch');
  await ui.get('game-session-commands').expect.hidden();
}
export async function expectGameSessionResigned(ui: Driver): Promise<void> {
  await expectBlackWinsByResignation(ui);
  await expectGameSessionMoveText(ui, 1, 'e4');
  await expectGameSessionMoveVisible(ui, 2);
}

const SCREEN_POLLS = 10;
const SCREEN_SETTLE_MS = JOURNEY_WAIT_MS / SCREEN_POLLS;

async function tapIfShown(ui: Driver, testId: string): Promise<void> {
  if (!(await ui.get(testId).isVisible())) return;
  await attemptSucceeds(() =>
    ui.get(testId).tap({ timeoutMs: SCREEN_SETTLE_MS })
  );
}

async function openGameSessionJourney(ui: Driver): Promise<void> {
  for (let poll = 0; poll < SCREEN_POLLS; poll += 1) {
    if (await ui.get('game-session-content').isVisible()) break;
    await tapIfShown(ui, Handles.gameMenu('chess'));
    await tapIfShown(ui, 'game-choice-vs-human');
    await attemptSucceeds(() =>
      ui
        .get('game-session-content')
        .expect.visible({ timeoutMs: SCREEN_SETTLE_MS })
    );
  }
  await expectVisible(ui, 'game-session-content');
  await ui.get('game-session-connection-needed').expect.hidden({
    timeoutMs: JOURNEY_WAIT_MS,
  });
}

export async function inviteToBlack(
  ui: Driver,
  chooseInvitee: (id: string) => Promise<void> = (id) => tap(ui, id)
): Promise<void> {
  await openGameSessionJourney(ui);
  await tap(ui, 'game-session-create');
  await tap(ui, 'game-session-black-choices');
  await chooseInvitee('game-session-black-invitable');
  await ui.get('game-session-black-invited').expect.visible({
    timeoutMs: JOURNEY_WAIT_MS,
  });
}

export async function readWhiteName(ui: Driver): Promise<string> {
  await expectVisible(ui, 'game-session-white-person');
  const name = (await ui.get('game-session-white-person').text())?.trim();
  check(name !== undefined && name !== '', 'White shows no name');
  return name;
}

export function expectInvitationToBlack(
  creator: string
): (ui: Driver) => Promise<void> {
  return async (ui) => {
    await openGameSessionJourney(ui);
    const invitation = ui.get('game-session-black-invitation');
    await invitation.expect.text('invites you to play Black.', {
      exact: false,
      timeoutMs: JOURNEY_WAIT_MS,
    });
    await invitation.expect.text(creator, {
      exact: false,
      timeoutMs: JOURNEY_WAIT_MS,
    });
  };
}

export async function acceptBlack(ui: Driver): Promise<void> {
  await takeBlack(ui, 'game-session-black-accept');
}

export async function readOwnBlackName(ui: Driver): Promise<string> {
  await expectVisible(ui, OWN_BLACK_SEAT);
  const name = (await ui.get('game-session-black-person').text())?.trim();
  check(name !== undefined && name !== '', 'Black shows no name');
  return name;
}

export function expectBlackNamed(name: string): (ui: Driver) => Promise<void> {
  return (ui) =>
    ui.get('game-session-black-person').expect.text(name, {
      exact: true,
      timeoutMs: JOURNEY_WAIT_MS,
    });
}

export async function becomeReady(ui: Driver): Promise<void> {
  await openGameSessionJourney(ui);
  await ui.get('game-session-black-invited').expect.hidden({
    timeoutMs: JOURNEY_WAIT_MS,
  });
  await tap(ui, 'game-session-ready');
  await ui.get('game-session-ready').expect.text("I'm not ready", {
    exact: false,
    timeoutMs: JOURNEY_WAIT_MS,
  });
}

export async function expectStartable(ui: Driver): Promise<void> {
  await ui.get('game-session-start').wait('enabled', {
    timeoutMs: JOURNEY_WAIT_MS,
  });
}

export async function startReadyGame(ui: Driver): Promise<void> {
  await expectStartable(ui);
  await tap(ui, 'game-session-start');
  await ui.get('game-session-status').expect.text('Your turn.', {
    exact: false,
    timeoutMs: JOURNEY_WAIT_MS,
  });
}

export function expectBoardFacing(
  side: 'white' | 'black'
): (ui: Driver) => Promise<void> {
  return async (ui) => {
    await expectOpenBoard(ui);
    const a1 = await readCornerPosition(ui, 'a1');
    const h8 = await readCornerPosition(ui, 'h8');
    const white = a1.x < h8.x && a1.y > h8.y;
    const black = a1.x > h8.x && a1.y < h8.y;
    check(side === 'white' ? white : black, `the board does not face ${side}`);
  };
}

async function readCornerPosition(
  ui: Driver,
  square: 'a1' | 'h8'
): Promise<{ x: number; y: number }> {
  const style = await ui
    .get(chessBoardSquareTestId('game-session-board', square))
    .attribute('style');
  const position = style?.match(
    /translate\(\s*(\d+(?:\.\d+)?)cqw,\s*(\d+(?:\.\d+)?)cqw\s*\)/
  );
  check(
    position !== undefined && position !== null,
    'board square positions are missing'
  );
  return { x: Number(position[1]), y: Number(position[2]) };
}

export function expectMoveListed(san: string): (ui: Driver) => Promise<void> {
  return async (ui) => {
    await expectGameSessionMoveText(ui, 1, san);
  };
}

export function expectOutcome(
  description: string
): (ui: Driver) => Promise<void> {
  return (ui) =>
    ui.get('game-session-status').expect.text(description, {
      exact: false,
      timeoutMs: JOURNEY_WAIT_MS,
    });
}
