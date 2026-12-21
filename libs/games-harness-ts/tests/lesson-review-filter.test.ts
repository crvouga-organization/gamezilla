import { expect, test } from 'bun:test';
import type { GameClientRegistration } from '@libs/game-menu-client-ts/game-client';
import { GAME_CLIENT_DEFINITIONS } from '@libs/games-client-ts/game-plugins.client';
import { ClassroomView } from '@libs/how-to-play-client-ts/tour';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { createComponent, flush } from 'solid-js';
import { mountMenu } from './lesson-menu';
import { memoryProgress } from './lesson-progress-fixture';
import { present } from './present-value';

type LessonUi = ReturnType<typeof mountMenu>;

function filter(ui: LessonUi, label: string) {
  return Array.from(
    ui.document.querySelectorAll<HTMLElement>('[role="radio"]')
  ).find((node) => node.textContent?.trim() === label);
}

function choose(ui: LessonUi, label: string) {
  present(filter(ui, label), label).click();
  flush();
  expect(filter(ui, label)?.getAttribute('aria-checked')).toBe('true');
}

function skills(game: GameClientRegistration) {
  const lesson = present(game.lesson, game.id);
  const checks = lesson
    .map((step, i) => ({ step, row: `practice-lesson-${i + 1}` }))
    .filter(({ step }) => step.challenge);
  const assisted = present(checks[0], game.id + ' first skill check');
  const clean = present(checks[1], game.id + ' second skill check');
  return { lesson, assisted, clean };
}

const registrations = GAME_CLIENT_DEFINITIONS.map(
  (game) => [game.id, game] as const
);

test.each(registrations)(
  '%s keeps skill check title searches inside the selected review filter',
  async (_, game) => {
    const { assisted, clean } = skills(game);
    const { progress, saved } = memoryProgress();
    const review = present(progress.recordReview, 'record review');
    const ui = mountMenu(game, { progress });
    try {
      await ui.launch();
      await ui.get('game-choice-how-to-play').tap();
      const assistedRow = ui.get(assisted.row);
      const cleanRow = ui.get(clean.row);
      await assistedRow.expect.visible();
      await cleanRow.expect.visible();
      for (const label of ['Needs review', 'Solved unaided', 'Unfinished'])
        expect(filter(ui, label)).toBeUndefined();
      progress.finish(assisted.step.id);
      review(assisted.step.id, 'assisted');
      progress.finish(clean.step.id);
      review(clean.step.id, 'clean');
      flush();
      choose(ui, 'Needs review');
      await assistedRow.expect.text('Review again', { exact: false });
      await cleanRow.expect.hidden();
      const retry = ui.get('practice-review');
      await retry.expect.text('Retry ' + assisted.step.title());
      const search = ui.get('practice-search');
      await search.input(clean.step.title());
      await retry.expect.hidden();
      await cleanRow.expect.hidden();
      await assistedRow.expect.hidden();
      choose(ui, 'Solved unaided');
      await cleanRow.expect.text('Solved unaided', { exact: false });
      await retry.expect.hidden();
      await assistedRow.expect.hidden();
      await search.clear();
      await search.input(assisted.step.title());
      await cleanRow.expect.hidden();
      await assistedRow.expect.hidden();
      choose(ui, 'Needs review');
      await assistedRow.expect.visible();
      await cleanRow.expect.hidden();
      await retry.expect.text('Retry ' + assisted.step.title());
      expect([...saved]).toEqual([assisted.step.id, clean.step.id]);
    } finally {
      await ui.close();
    }
  }
);

test.each(registrations)(
  '%s viewers see skill checks without personal filters or results',
  (_, game) =>
    new Promise<void>((resolve) => {
      const { lesson, assisted, clean } = skills(game);
      const { progress } = memoryProgress([assisted.step.id, clean.step.id]);
      const review = present(progress.recordReview, 'record review');
      review(assisted.step.id, 'assisted');
      review(clean.step.id, 'clean');
      const view = renderWithI18n(() =>
        createComponent(ThemeProvider, {
          fixedLayout: { width: 390, height: 844 },
          get children() {
            return createComponent(ClassroomView, {
              title: game.title,
              lesson,
              room: {
                ...progress,
                board: () => null,
                watching: () => true,
                choose: () => {},
                change: () => {},
              },
            });
          },
        })
      );
      try {
        expect(view.getByTestId(assisted.row).textContent).not.toContain(
          'Review again'
        );
        expect(view.getByTestId(clean.row).textContent).not.toContain(
          'Solved unaided'
        );
        expect(view.queryByTestId('practice-search')).toBeNull();
        expect(view.queryByTestId('practice-review')).toBeNull();
        expect(view.queryAllByRole('radio')).toHaveLength(0);
      } finally {
        view.unmount();
      }

      resolve();
    })
);
