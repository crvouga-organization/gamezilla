import { Handles as H } from '@product/test-ids-shared/handles';
import type { Director, Plan } from '@product/walkthrough-harness/director';
import { journey, spaceRoutes } from '@platform/experience-harness/catalog';
import { hosting } from './actions/variants';

async function stalemate(d: Director) {
  await hosting(d);
  const a = d.actor('A');
  const prompt = 'practice-prompt';
  const moveQueen = async (to: string) => {
    await a.loc('practice-board-square-d7').press('Enter');
    await a.loc('practice-board-square-' + to).press('Enter');
  };
  await d.step(
    ['syllabus', 'Chess', 'A'],
    'Choose How to play',
    'The syllabus runs from the first pawn move to saving a draw',
    async () => {
      await a.hit(H.gameMenu('chess'), H.gameChoice('how-to-play'));
      await a.see('practice-lesson-1', 'Advance a pawn');
      await a.see('practice-lesson-14');
    }
  );
  await d.step(
    ['challenge', 'Lesson', 'A'],
    'Open Avoid stalemate',
    'White must finish with checkmate, not a draw',
    async () => {
      await a.hit('practice-lesson-10');
      await a.see(prompt, 'not a draw');
      await a.see('practice-board-square-d7');
    }
  );
  await d.step(
    ['stalemate', 'Lesson', 'A'],
    'Move the queen to c7',
    'The move is named as a stalemate and the queen returns to d7',
    async () => {
      await moveQueen('c7');
      await a.see(prompt, 'That is stalemate');
      await a.absent('practice-next');
    }
  );
  await d.step(
    ['checkmate', 'Lesson', 'A'],
    'Move the queen to d8 instead',
    'Checkmate completes the lesson',
    async () => {
      await moveQueen('d8');
      await a.see(prompt, 'Lesson complete');
      await a.see('practice-next');
    }
  );
}
export const chessLessons: Plan[] = [
  {
    spec: journey({
      id: 'learn-stalemate',
      title: 'Tell checkmate from stalemate in a chess lesson',
      description:
        'Throw a won practice position away with a stalemate, read why, then finish it with checkmate.',
      roles: ['Learner'],
      features: ['games', 'chess'],
      routes: spaceRoutes,
      states: ['syllabus', 'retry', 'completed'],
      sources: ['chess/learning-chess'],
    }),
    perform: stalemate,
  },
];
