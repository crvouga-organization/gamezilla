import { expect } from 'bun:test';
import {
  movePracticeQueen,
  openPracticeLesson,
  practiceQueen,
} from '@product/chess-root-harness/chess-lesson-actions';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { startSpace } from '@product/spaces-harness/space-actions';

Given(
  '{actor} is practising how to avoid a stalemate',
  async (w, actor: Actor) => {
    await w.s.apply(startSpace, actor);
    await w.s.apply(pickGame, actor, 'chess');
    await w.s.apply(openGameChoice, actor, 'how-to-play');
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
