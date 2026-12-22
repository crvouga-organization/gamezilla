import { expect, test } from 'bun:test';
import { GAME_CLIENT_DEFINITIONS } from '@libs/games-client-ts/game-plugins.client';
import { mountMenu } from './lesson-menu';
import { memoryProgress } from './lesson-progress-fixture';
import { present } from './present-value';

test.each(GAME_CLIENT_DEFINITIONS.map((game) => [game.id, game] as const))(
  '%s offers course settings on its syllabus to reset completed progress',
  async (id, game) => {
    const lesson = present(game.lesson?.peek(), `${id} lesson`);
    const store = memoryProgress(lesson.map((step) => step.id));
    const ui = mountMenu(game, { progress: store.progress });
    try {
      await ui.launch();
      await ui.get('game-choice-how-to-play').tap();
      await ui.get('practice-course-complete').wait('visible');
      await ui.get('practice-settings').tap();
      await ui.get('practice-settings-surface').wait('visible');
      await ui.get('practice-reset-progress').tap();
      await ui.get('practice-reset-confirm').tap();
      await ui.get('practice-reset-dismiss').tap();
      await ui.get('practice-continue').wait('visible');
      expect(store.saved.size).toBe(0);
      expect(
        await ui.get('practice-lesson-1').attribute('data-state')
      ).not.toBe('done');
    } finally {
      await ui.close();
    }
  }
);
