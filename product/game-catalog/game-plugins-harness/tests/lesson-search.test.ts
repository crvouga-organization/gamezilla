import { expect, test } from 'bun:test';
import { GAME_CLIENT_DEFINITIONS } from '@product/game-plugins-client/game-plugins.client';
import { flush } from 'solid-js';
import { mountMenu } from './lesson-menu';
import { memoryProgress } from './lesson-progress-fixture';
import { present } from './present-value';

type LessonUi = ReturnType<typeof mountMenu>;

function syllabusControl(ui: LessonUi, label: string) {
  return Array.from(
    ui.document.querySelectorAll<HTMLElement>('button, [role="radio"]')
  ).find((element) => element.textContent?.trim() === label);
}

function selectSyllabusControl(ui: LessonUi, label: string) {
  present(syllabusControl(ui, label), label).click();
  flush();
}

const game = present(
  GAME_CLIENT_DEFINITIONS.find((client) => client.id === 'connect-four'),
  'connect-four'
);
const phone = { width: 320, height: 568 };

test('syllabus search on a small phone combines title and progress, announces no results and clears both filters', async () => {
  const store = memoryProgress(['block-the-threat']);
  const ui = mountMenu(game, { progress: store.progress, viewport: phone });
  try {
    await ui.launch();
    await ui.get('game-choice-how-to-play').tap();
    await ui.get('practice-search').expect.hidden();
    await ui.get('practice-find').tap();
    const search = ui.get('practice-search');
    await search.input('  THREAT   block  ');
    await ui
      .get('practice-lesson-3')
      .expect.text('Completed', { exact: false });
    await ui.get('practice-lesson-1').expect.hidden();
    await ui.get('practice-lesson-6').expect.hidden();
    await ui.get('practice-continue').expect.text('Continue: Drop a disc');
    selectSyllabusControl(ui, 'Unfinished');
    await ui.get('practice-lesson-3').expect.hidden();
    expect(ui.document.querySelector('[role="status"]')?.textContent).toContain(
      'No matching lessons or skill checks'
    );
    selectSyllabusControl(ui, 'Show all lessons');
    expect(syllabusControl(ui, 'All')?.getAttribute('aria-checked')).toBe(
      'true'
    );
    await ui.get('practice-lesson-1').expect.visible();
    await ui.get('practice-lesson-3').expect.visible();
    await ui.get('practice-lesson-6').expect.visible();
    selectSyllabusControl(ui, 'Unfinished');
    await search.input('block');
    await ui.get('practice-lesson-3').expect.hidden();
    await ui
      .get('practice-lesson-6')
      .expect.text('Block and attack', { exact: false });
    await search.clear();
    await ui.get('practice-lesson-1').expect.visible();
    await ui.get('practice-lesson-3').expect.hidden();
    await ui.get('practice-find').tap();
    await ui.get('practice-search').expect.hidden();
    await ui.get('practice-lesson-3').expect.visible();
    expect([...store.saved]).toEqual(['block-the-threat']);
  } finally {
    await ui.close();
  }
});

test('syllabus search opens the last unfinished lesson by its original number and still allows review after completion', async () => {
  const lesson = present(game.lesson, 'connect-four lessons');
  const store = memoryProgress(lesson.slice(1).map((step) => step.id));
  const ui = mountMenu(game, { progress: store.progress, viewport: phone });
  try {
    await ui.launch();
    await ui.get('game-choice-how-to-play').tap();
    await ui.get('practice-find').tap();
    selectSyllabusControl(ui, 'Unfinished');
    await ui.get('practice-search').input('Disc DROP');
    await ui.get('practice-lesson-1').key('enter');
    await ui.get('practice-board-column-4').tap();
    await ui.get('practice-complete-dialog').expect.visible();
    await ui.get('practice-next').tap();
    await ui.get('game-choice-how-to-play').tap();
    await ui.get('practice-find').tap();
    await ui.get('practice-course-complete').expect.visible();
    expect(store.saved.size).toBe(lesson.length);
    expect(syllabusControl(ui, 'Unfinished')).toBeUndefined();
    await ui.get('practice-search').input('EDGE  center');
    await ui.get('practice-lesson-1').expect.hidden();
    await ui
      .get('practice-lesson-9')
      .expect.text('Completed', { exact: false });
    await ui.get('practice-lesson-9').tap();
    await ui
      .get('practice-prompt')
      .expect.text('Win in three red drops', { exact: false });
  } finally {
    await ui.close();
  }
});

test('filter completed skill checks by assistance and reopen the chosen skill, even after course completion', async () => {
  const lesson = present(game.lesson, 'lesson');
  const store = memoryProgress(lesson.map((step) => step.id));
  const review = present(store.progress.recordReview, 'recordReview');
  review('drop-a-disc', 'assisted');
  review('block-the-threat', 'assisted');
  review('win-on-the-diagonal', 'clean');
  review('counterattack', 'assisted');
  const ui = mountMenu(game, { progress: store.progress, viewport: phone });
  try {
    await ui.launch();
    await ui.get('game-choice-how-to-play').tap();
    await ui.get('practice-find').tap();
    await ui.get('practice-course-complete').expect.visible();
    selectSyllabusControl(ui, 'Needs review');
    await ui.get('practice-lesson-1').expect.hidden();
    await ui.get('practice-lesson-3').expect.visible();
    await ui.get('practice-lesson-4').expect.hidden();
    await ui.get('practice-lesson-6').expect.visible();
    const search = ui.get('practice-search');
    await search.input('attack');
    await ui.get('practice-review').expect.text('Retry Block and attack');
    await ui.get('practice-lesson-3').expect.hidden();
    await ui.get('practice-lesson-6').expect.visible();
    await search.clear();
    review('block-the-threat', 'clean');
    flush();
    await ui.get('practice-lesson-3').expect.hidden();
    selectSyllabusControl(ui, 'Solved unaided');
    await ui.get('practice-review').expect.hidden();
    await ui.get('practice-lesson-3').expect.visible();
    await ui.get('practice-lesson-4').expect.visible();
    await ui.get('practice-lesson-6').expect.hidden();
    await ui.get('practice-lesson-3').key('enter');
    await ui.get('practice-prompt').expect.visible();
    expect(store.saved.size).toBe(lesson.length);
  } finally {
    await ui.close();
  }
});

test('castling after syllabus search completes the lesson when the board paints before submission', async () => {
  const chess = present(
    GAME_CLIENT_DEFINITIONS.find((client) => client.id === 'chess'),
    'chess'
  );
  const store = memoryProgress();
  const ui = mountMenu(chess, { progress: store.progress, afterPaint: true });
  try {
    await ui.launch();
    await ui.get('game-choice-how-to-play').tap();
    await ui.get('practice-find').tap();
    await ui.get('practice-search').input('Castle');
    await ui.get('practice-lesson-5').tap();
    await ui.get('practice-board-square-e1').wait('visible');
    await ui.get('practice-board-square-e1').key('enter');
    await ui.get('practice-board-square-g1').key('enter');
    await ui.get('practice-next').wait('visible');
    expect([...store.saved]).toEqual(['castle-your-king']);
    await ui.get('practice-next').tap();
    await ui
      .get('practice-prompt')
      .expect.text('rook from f1 to e1', { exact: false });
    await ui.get('practice-syllabus').tap();
    await ui
      .get('practice-lesson-5')
      .expect.text('Completed', { exact: false });
  } finally {
    await ui.close();
  }
});
