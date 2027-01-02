import { expect } from 'bun:test';
import { chessTurnGame } from '@product/chess-game-shared/chess-game';
import { chessCompanion } from '@product/chess-root-client/chess-companion';
import {
  movePracticePawn,
  movePracticeQueen,
  openPracticeLesson,
  playFromLesson,
  practiceQueen,
} from '@product/chess-root-harness/chess-lesson-actions';
import {
  answerGameBack,
  goBackInGame,
  openSpaceMode,
} from '@product/game-session-harness/game-navigation';
import { gameSessionSeatName } from '@product/game-session-harness/game-session-reads';
import {
  gameSessionTimeLeftMs,
  readGameSessionScreen,
} from '@product/game-session-harness/game-session-screen';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';

Given('Alice has recorded f3 e5 g4 and Black played Nc6', (w) => {
  w.memo.set('mate-review-actions', 'f2f3 e7e5 g2g4 b8c6');
});
When('Alice reviews Black’s missed checkmate', (w) => {
  const recorded = w.memo.get('mate-review-actions');
  if (typeof recorded !== 'string') throw new Error('Missing recorded moves');
  const actions = recorded.split(' ');
  const { rules } = chessTurnGame;
  const position = rules.replay(actions, actions.length);
  const review = chessCompanion.review({
    moves: rules.moves(position, '', actions),
    viewer: 'black',
    from: 3,
  });
  w.memo.set('mate-review-message', review.next()?.message);
});
Then('the explanation shows 2... Qh4# from before the knight move', (w) => {
  expect(w.memo.get('mate-review-message')).toContain('2... Qh4#');
});

Given(
  '{actor} reaches checkmate after f3 e5 g4 Qh4 in Chess Study',
  async (w, actor: Actor) => {
    await w.s.apply(startSpace, actor);
    await w.s.apply(openSpaceMode, actor, 'study', 'chess');
    const ui = await w.s.read(actorUi, actor);
    await ui.get('chess-study-board').wait('visible');
    await ui.get('study-tools').tap();
    await ui.get('study-analyze-root').tap();
    for (const square of ['f2', 'f3', 'e7', 'e5', 'g2', 'g4', 'd8', 'h4'])
      await ui.get('chess-study-board-square-' + square).key('enter');
    expect(
      await ui.get('chess-study-board-square-h4').attribute('aria-label')
    ).toContain('Black queen');
  }
);
When(
  '{actor} inspects the king squares in Chess Study',
  async (w, actor: Actor) => {
    const ui = await w.s.read(actorUi, actor);
    await ui.get('study-tools').tap();
    await ui.get('study-engine').tap();
    await ui.get('study-inspect-king').tap();
  }
);
Then(
  '{actor} sees the queen on h4 checking the king on e1',
  async (w, actor: Actor) => {
    const ui = await w.s.read(actorUi, actor);
    expect(await ui.get('study-king-status').text()).toContain(
      'queen on h4 checks the king on e1'
    );
  }
);
Then(
  '{actor} sees that f2 is attacked while her queen occupies d1',
  async (w, actor: Actor) => {
    const ui = await w.s.read(actorUi, actor);
    expect(await ui.get('study-exit-f2').text()).toContain(
      'Covered by the queen on h4'
    );
    expect(await ui.get('study-exit-d1').text()).toContain(
      'Occupied by White’s queen'
    );
  }
);

Then(
  '{actor} cannot start King of the Hill or Three-Check from checkmate',
  async (w, actor: Actor) => {
    const ui = await w.s.read(actorUi, actor);
    expect(await ui.get('study-hill').isVisible()).toBe(false);
    expect(await ui.get('study-three-check').isVisible()).toBe(false);
  }
);

Given(
  '{actor} is practising how to avoid a stalemate',
  async (w, actor: Actor) => {
    await w.s.apply(startSpace, actor);
    await w.s.apply(openSpaceMode, actor, 'classroom', 'chess');
    await w.s.apply(openPracticeLesson, actor, 'avoid-stalemate');
  }
);
When(
  '{actor} moves the practice queen to {word}',
  (w, actor: Actor, square: string) =>
    w.s.apply(movePracticeQueen, actor, square)
);
Then(
  '{actor} is told that the move would be a stalemate',
  async (w, actor: Actor) => {
    const { prompt } = await w.s.read(practiceQueen, actor);
    expect(prompt).toContain('stalemate');
    expect(prompt).toContain('draw');
  }
);
Then(
  '{actor} can still move the practice queen from d7',
  async (w, actor: Actor) => {
    const { square, next } = await w.s.read(practiceQueen, actor);
    expect(square).toContain('queen');
    expect(next).toBe(false);
  }
);
Then(
  '{actor} can continue to the lesson on promoting a pawn',
  async (w, actor: Actor) => {
    const ui = await w.s.read(actorUi, actor);
    await ui.get('practice-next').tap();
    await ui
      .get('practice-prompt')
      .expect.text('from b7 to b8', { exact: false });
  }
);

When(
  '{actor} leaves that practice board for the chess choices',
  async (w, actor: Actor) => {
    await w.s.apply(goBackInGame, actor);
    await w.s.apply(answerGameBack, actor, 'confirm');
    const ui = await w.s.read(actorUi, actor);
    await ui.get('game-session-start').expect.visible();
    await w.s.apply(goBackInGame, actor);
  }
);
When('{actor} opens the first pawn lesson', async (w, actor: Actor) => {
  const ui = await w.s.read(actorUi, actor);
  if (!(await ui.get(Handles.spaceModes).isVisible()))
    await w.s.apply(goBackInGame, actor);
  await w.s.apply(openSpaceMode, actor, 'classroom', 'chess');
  await w.s.apply(openPracticeLesson, actor, 'advance-a-pawn');
});
When(
  '{actor} moves the practice pawn from e2 to {word}',
  (w, actor: Actor, square: string) =>
    w.s.apply(movePracticePawn, actor, square)
);
Then(
  '{actor} hears why a single step works and how to try two',
  async (w, actor: Actor) => {
    const ui = await w.s.read(actorUi, actor);
    await ui
      .get('practice-prompt')
      .expect.text('One step works too', { exact: false });
    await ui.get('practice-prompt').expect.text('Try two', { exact: false });
  }
);
Then(
  '{actor} can still move the practice pawn from e2',
  async (w, actor: Actor) => {
    const ui = await w.s.read(actorUi, actor);
    expect(
      await ui.get('practice-board-square-e2').attribute('aria-label')
    ).toContain('pawn');
    await ui.get('practice-next').expect.hidden();
    await ui.get('practice-play').expect.hidden();
  }
);
When(
  '{actor} chooses to play the computer from the lesson',
  (w, actor: Actor) => w.s.apply(playFromLesson, actor)
);
Then(
  '{actor} has the first move in an easy chess game',
  async (w, actor: Actor) => {
    const screen = await w.s.read(readGameSessionScreen, actor);
    const current = screen?.current;
    expect(current?.black.kind).toBe('bot');
    expect(current?.status).toBe('active');
    expect(await w.s.read(gameSessionSeatName, actor, 'black')).toBe(
      'Bot (easy)'
    );
    expect(current?.turn).toBe('white');
    expect(current?.moves).toHaveLength(0);
    expect(screen?.mySide).toBe('white');
  }
);
Then('{actor} can ask for a lesson from the board', async (w, actor: Actor) => {
  const ui = await w.s.read(actorUi, actor);
  await ui.get('play-bots-learn').expect.visible();
});
Then('{actor} plays without a clock', async (w, actor: Actor) => {
  expect(await w.s.read(gameSessionTimeLeftMs, actor)).toBe(0);
});
