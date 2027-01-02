import { validation } from '@platform/assert-shared/singleton';
import type { Driver } from '@platform/ui-testing-shared/driver';
import { chessBoardSquareTestId } from '@product/chess-board-core-shared/probe';
import { Handles } from '@product/test-ids-shared/handles';
import { Chess } from 'chess.js';
import { withBoardMoves } from './game-session-move-list';
import { OWN_BLACK_SEAT, takeBlack } from './game-session-readiness-wait';
import { attemptSucceeds } from './journey-attempt';
import { expectVisible, JOURNEY_WAIT_MS, tap } from './journey-gestures';
import { selectSpaceGameInMode } from './space-mode-gestures';

async function openConnectedGameSession(ui: Driver): Promise<void> {
  await tap(ui, Handles.spaceMode('vs-bot'));
  await selectSpaceGameInMode(ui, 'chess');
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
  await tap(ui, Handles.spaceMode('vs-bot'));
  await selectSpaceGameInMode(ui, 'chess');
  await tap(ui, 'game-session-start');
}

async function expectOpenBoard(ui: Driver): Promise<void> {
  await expectVisible(ui, 'game-session-board');
  const introVisible = await ui.get('game-session-versus').isVisible();
  validation.ok(!introVisible, 'An introduction covers the ready game session');
}

export async function expectGameSessionReady(ui: Driver): Promise<void> {
  await ui.get('game-session-status').expect.text('Your turn.', {
    exact: false,
    timeoutMs: JOURNEY_WAIT_MS,
  });
  await expectOpenBoard(ui);
  const box = await ui.get('game-session-board').layout();
  validation.ok(
    box !== null && box.width > 0 && box.height > 0,
    'board has no size'
  );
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
        withBoardMoves(ui, () =>
          ui
            .get('game-session-review-move-1')
            .expect.text('e4', { exact: true, timeoutMs: MOVE_SETTLE_MS })
        )
      )
    )
      return;
  }
  await withBoardMoves(ui, () =>
    ui
      .get('game-session-review-move-1')
      .expect.text('e4', { exact: true, timeoutMs: MOVE_SETTLE_MS })
  );
}

export async function expectGameSessionBotReply(ui: Driver): Promise<void> {
  const reply = await withBoardMoves(ui, async () => {
    await expectVisible(ui, 'game-session-review-move-2');
    await ui
      .get('game-session-review-move-1')
      .expect.text('e4', { exact: true });
    return ui.get('game-session-review-move-2').text();
  });
  validation.ok(reply !== null && reply.trim() !== '', 'bot reply is missing');
  const chess = new Chess();
  chess.move('e4');
  chess.move(reply.trim());
  validation.ok(chess.turn() === 'w', 'bot reply did not return White’s turn');
  await ui.get('game-session-status').expect.text('Your turn.', {
    exact: false,
    timeoutMs: JOURNEY_WAIT_MS,
  });
}

export async function resignGameSession(ui: Driver): Promise<void> {
  if (await ui.get('game-session-commands').isVisible())
    await tap(ui, 'game-session-commands');
  await tap(ui, 'game-session-resign');
  await tap(ui, 'game-session-resign-confirm');
  await ui.get('game-result-close').wait('visible', {
    timeoutMs: JOURNEY_WAIT_MS,
    visibleOr: ['play-bots-outcome', 'game-session-resign-done'],
  });
  if (await ui.get('game-session-resign-done').isVisible()) {
    await tap(ui, 'game-session-resign-done');
    await ui.get('game-result-close').wait('visible', {
      timeoutMs: JOURNEY_WAIT_MS,
      visibleOr: ['play-bots-outcome'],
    });
  }
}

export async function expectBlackWinsByResignation(ui: Driver): Promise<void> {
  await ui
    .get('game-session-status')
    .expect.text('Black wins by resignation.', {
      exact: false,
      timeoutMs: JOURNEY_WAIT_MS,
    });
  await expectVisible(ui, 'game-session-rematch');
  await ui.get('game-session-commands').expect.hidden();
}
export async function expectGameSessionResigned(ui: Driver): Promise<void> {
  await expectBlackWinsByResignation(ui);
  await withBoardMoves(ui, async () => {
    await ui
      .get('game-session-review-move-1')
      .expect.text('e4', { exact: true });
    await expectVisible(ui, 'game-session-review-move-2');
  });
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
    await tapIfShown(ui, Handles.spaceMode('vs-human'));
    await attemptSucceeds(() =>
      ui
        .get('game-session-content')
        .expect.visible({ timeoutMs: SCREEN_SETTLE_MS })
    );
  }
  await expectVisible(ui, 'game-session-content');
  await selectSpaceGameInMode(ui, 'chess');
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
  validation.ok(name !== undefined && name !== '', 'White shows no name');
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
  validation.ok(name !== undefined && name !== '', 'Black shows no name');
  return name;
}

export function expectBlackNamed(name: string): (ui: Driver) => Promise<void> {
  return (ui) =>
    ui.get('game-session-black-person').expect.text(name, {
      exact: true,
      timeoutMs: JOURNEY_WAIT_MS,
    });
}

async function readinessGiven(ui: Driver): Promise<boolean> {
  const readiness = ui.get('game-session-ready');
  if (!(await readiness.isVisible()))
    return ui.get('game-session-start').isVisible();
  return (await readiness.text())?.includes("I'm not ready") === true;
}

export async function becomeReady(ui: Driver): Promise<void> {
  await openGameSessionJourney(ui);
  await ui.get('game-session-black-invited').expect.hidden({
    timeoutMs: JOURNEY_WAIT_MS,
  });
  if (await readinessGiven(ui)) return;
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
    validation.ok(
      side === 'white' ? white : black,
      `the board does not face ${side}`
    );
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
  validation.ok(
    position !== undefined && position !== null,
    'board square positions are missing'
  );
  return { x: Number(position[1]), y: Number(position[2]) };
}

export function expectMoveListed(san: string): (ui: Driver) => Promise<void> {
  return async (ui) => {
    await withBoardMoves(ui, () =>
      ui.get('game-session-review-move-1').expect.text(san, {
        exact: true,
        timeoutMs: JOURNEY_WAIT_MS,
      })
    );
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
