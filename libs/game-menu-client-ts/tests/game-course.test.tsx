import { expect, mock, test } from 'bun:test';
import { defineGameClient } from '@libs/game-menu-client-ts/game-client';
import { GameHomeScreenView } from '@libs/game-menu-client-ts/game-home-screen-view';
import type { GameMenuPlace } from '@libs/game-menu-client-ts/game-menu-places';
import { defineGame } from '@libs/game-session-shared-ts/game-definition';
import {
  defineCourse,
  type GameCourse,
} from '@libs/how-to-play-client-ts/course';
import type { GameLesson } from '@libs/how-to-play-client-ts/lesson';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { Loading } from 'solid-js';
import { content, contentFrame } from './game-client-contract-fixtures';

const STEP = {
  id: 'first-push',
  objective: () => 'Push the crate.',
  title: () => 'Push a crate',
  prompt: () => 'Push the crate onto the goal.',
  success: () => 'Done',
  initial: () => '',
  play: () => null,
  Board: () => null,
};
const LESSON: GameLesson = [
  STEP,
  { ...STEP, id: 'second-push', title: () => 'Push two crates' },
];
const IDS = ['first-push', 'second-push'] as const;
const arrive = async () => LESSON;

function menu(lesson: GameCourse, place: GameMenuPlace) {
  const { clock, timers } = createHarnessClock();
  return renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <Loading>
          <GameHomeScreenView
            gameId="crates"
            title="Crates"
            subtitle="Push every crate"
            lesson={lesson}
            progress={{
              completed: (id) => id === 'first-push',
              finish: () => undefined,
            }}
            choices={[]}
            onChoose={() => undefined}
            place={place}
            onOpen={() => undefined}
          />
        </Loading>
      </TaskContext>
    </ClockProvider>
  ));
}

test('the menu counts finished lessons before any lesson has downloaded', () => {
  const download = mock(arrive);
  const course = defineCourse(IDS, download);
  const view = menu(course, { screen: 'home' });
  try {
    expect(view.getByText('1 of 2 lessons complete')).toBeTruthy();
    expect(download).not.toHaveBeenCalled();
    expect(course.peek()).toBeUndefined();
  } finally {
    view.unmount();
  }
});

test('opening how to play downloads the lessons once and lists them', async () => {
  const download = mock(arrive);
  const course = defineCourse(IDS, download);
  const view = menu(course, { screen: 'how-to-play' });
  try {
    const second = await view.findByTestId('practice-lesson-2');
    expect(second.textContent).toContain('Push two crates');
    expect(await course.load()).toBe(LESSON);
    expect(download).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
  }
});

test('lessons already downloaded show without a loading step', async () => {
  const course = defineCourse(IDS, arrive);
  await course.load();
  const view = menu(course, { screen: 'how-to-play' });
  try {
    const first = view.getByTestId('practice-lesson-1');
    expect(first.textContent).toContain('Push a crate');
  } finally {
    view.unmount();
  }
});

test('opening a game prepares its lessons, so how to play works after the network drops', async () => {
  const download = mock(arrive);
  const game = defineGameClient({
    shared: defineGame({ id: 'crates-with-lessons', puzzleContent: content }),
    title: 'Crates',
    caption: 'Push crates onto goals',
    subtitle: () => 'Push every crate onto a goal, one at a time.',
    lesson: defineCourse(IDS, download),
    puzzleContent: { cues: () => [], Player: () => null, frame: contentFrame },
  });
  expect(download).not.toHaveBeenCalled();
  await game.preloadMenu();
  expect(download).toHaveBeenCalledTimes(1);
  expect(game.lesson?.peek()).toBe(LESSON);
}, 30_000);

test('a failed lesson download can be tried again', async () => {
  let online = false;
  const course = defineCourse(IDS, async () => {
    if (!online) throw new Error('offline');
    return LESSON;
  });
  await expect(course.load()).rejects.toThrow('offline');
  online = true;
  expect(await course.load()).toBe(LESSON);
});

test('a course whose listed ids differ from its lessons is refused', async () => {
  const course = defineCourse(['second-push', 'first-push'], arrive);
  await expect(course.load()).rejects.toThrow(
    'a course lists the ids of its lessons in order'
  );
});
