import {
  expectGameSessionReady,
  playGameSessionE4,
} from '@product/app-shell-harness/game-session-journey';
import { withBoardMoves } from '@product/app-shell-harness/game-session-move-list';
import { openGameSetupInSpace } from '@product/app-shell-harness/journey-gestures';
import type { Director } from '@product/walkthrough-harness/director';
import { reviewBot, session } from './sessions';
import { hosting } from './variants';

async function chess960AgainstBot(d: Director) {
  await hosting(d);
  const a = d.actor('A');
  await d.step(
    ['rules', 'Chess960', 'A'],
    'Choose Chess960 for a game against the computer',
    'The setup says what the choice changes before the game starts',
    async () => {
      await openGameSetupInSpace(a.ui, 'chess', 'vs-bot');
      await a.hit('play-bots-settings', 'game-session-option-rules-chess960');
      await a.see('game-session-option-rules-summary', 'Shuffled back row');
    }
  );
  await d.step(
    ['shuffled', 'Chess960', 'A'],
    'Start from a shuffled back row',
    'The board names the rules and White moves first',
    async () => {
      await a.hit('game-session-start');
      await expectGameSessionReady(a.ui);
      await a.see('game-session-variant', 'Chess960');
    }
  );
  await d.step(
    ['reply', 'Chess960', 'A'],
    'Move the king pawn two squares',
    'The bot gives a legal reply from its own shuffled row',
    async () => {
      await playGameSessionE4(a.ui);
      await withBoardMoves(a.ui, async () => {
        await a.see('game-session-review-move-1', 'e4');
        await a.see('game-session-review-move-2');
      });
      await a.see('game-session-status', 'Your turn');
    }
  );
  return a;
}

export const chess960 = session(
  {
    id: 'bot-chess960',
    title: 'Chess960 against the computer',
    description:
      'Choose Chess960, start from a shuffled back row, answer the bot, resign and review.',
    roles: ['Player'],
    states: ['rules chosen', 'shuffled start', 'bot reply', 'review', 'result'],
    sources: ['chess/chess960'],
  },
  (d) => reviewBot(d, chess960AgainstBot)
);
