import { MultiplayerSearchingView } from '@product/game-matchmaking-client/multiplayer-searching-view';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import type { ClassroomProgress } from '@product/how-to-play-client/classroom';
import { LessonPlayContext } from '@product/how-to-play-client/tour';
import { SpacesNavProvider } from '@product/spaces-client/spaces-nav-context';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { GameHomeScreenView } from './game-home-screen-view';
import {
  GameHowToPlay,
  type StoryGame,
  savedProgress,
  storyGame,
  storyLesson,
} from './game-menu-catalog.example';
import { PracticeBesidePlay } from './practice-beside-play';

const meta = {
  id: 'screens-game-home-lessons',
  title: 'Screens/Space/Game home/Lessons',
  component: GameHomeScreenView,
  parameters: {
    appRouter: true,
    catalogLesson: true,
    controls: { disable: true },
  },
} satisfies Meta;
export default meta;
type Story = StoryObj;

type Loaded = { readonly loaded: Record<string, unknown> };

/** A quiet queue offers the game's own interactive lesson without leaving the search. */
export const WarmUpWhileSearching: Story = {
  render: (_args, context) => {
    const game = storyGame(context.loaded, { id: games.quoridor });
    return (
      <SpacesNavProvider>
        <PracticeBesidePlay
          gameId={game.id}
          title={game.title}
          lesson={storyLesson(game)}
          progress={savedProgress(game, 0)}
        >
          <MultiplayerSearchingView
            stage="searching"
            notices={null}
            search={{
              gameId: game.id,
              gameName: game.title,
              timeControl: '5+0',
              players: 2,
              seconds: 34,
            }}
            crowd={{ others: 0, here: 0 }}
            cancel={fn()}
            help={{
              otherStakes: {
                stakes: 'rated',
                searching: 0,
                choose: fn(() => Promise.resolve()),
              },
            }}
          />
        </PracticeBesidePlay>
      </SpacesNavProvider>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const warmUp = () =>
      canvas.findByRole('button', { name: 'Warm up while we search' });
    await userEvent.click(await warmUp());
    await userEvent.click(
      await canvas.findByTestId('practice-board-action-e2')
    );
    await expect(await canvas.findByTestId('practice-next')).toBeEnabled();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Back to search' })
    );
    await expect(await warmUp()).toHaveFocus();
    await expect(canvas.getByTestId('multiplayer-cancel-search')).toBeVisible();
  },
};

function syllabus(progress: (game: StoryGame) => ClassroomProgress) {
  return (context: Loaded) => {
    const game = storyGame(context.loaded, { id: games.quoridor });
    return (
      <GameHowToPlay
        game={game}
        place={{ screen: 'how-to-play' }}
        progress={progress(game)}
      />
    );
  };
}

function openLesson(context: Loaded, gameId: string, lessonId: string) {
  return (
    <GameHowToPlay
      game={storyGame(context.loaded, { id: gameId })}
      place={{ screen: 'lesson', id: lessonId }}
    />
  );
}

const resetFails = (game: StoryGame) => {
  let refused = false;
  const saved = savedProgress(game, 3);
  return savedProgress(game, 3, {
    completed: (id) => saved.completed(id),
    reset: () => {
      if (!refused) {
        refused = true;
        return Promise.reject(new Error('Connection lost'));
      }
      return Promise.resolve(saved.reset?.());
    },
  });
};

async function openCourseSettings(canvasElement: HTMLElement) {
  const page = within(canvasElement.ownerDocument.body);
  await userEvent.click(await page.findByTestId('practice-settings'));
  await expect(
    await page.findByTestId('practice-settings-progress')
  ).toHaveTextContent('3 /');
  return page;
}

/** Course settings: how many lessons are done, and the way to clear them. */
export const CourseSettings: Story = {
  render: (_args, context) =>
    syllabus((game) => savedProgress(game, 3))(context),
  play: async ({ canvasElement }) => {
    const page = await openCourseSettings(canvasElement);
    await expect(page.getByTestId('practice-reset-progress')).toBeEnabled();
  },
};

/** Clearing a course asks first, and says what will be lost. */
export const ResetProgressAsks: Story = {
  render: (_args, context) =>
    syllabus((game) => savedProgress(game, 3))(context),
  play: async ({ canvasElement }) => {
    const page = await openCourseSettings(canvasElement);
    await userEvent.click(page.getByTestId('practice-reset-progress'));
    await expect(
      await page.findByTestId('practice-reset-confirm')
    ).toBeVisible();
    await expect(
      page.getByText('Reset Classic Quoridor progress?')
    ).toBeVisible();
  },
};

/** The reset did not go through: the lessons are still saved, and it can be tried again. */
export const ResetProgressFails: Story = {
  render: (_args, context) => syllabus(resetFails)(context),
  play: async ({ canvasElement }) => {
    const page = await openCourseSettings(canvasElement);
    await userEvent.click(page.getByTestId('practice-reset-progress'));
    await userEvent.click(await page.findByTestId('practice-reset-confirm'));
    await expect(
      await page.findByText('Couldn’t reset progress')
    ).toBeVisible();
  },
};

async function openHowItWorks(canvasElement: HTMLElement) {
  const page = within(canvasElement.ownerDocument.body);
  await userEvent.click(await page.findByTestId('practice-details'));
  return page.findByTestId('practice-explanation');
}

/** How it works, opened mid-lesson: the lesson's aim and the rule behind it. */
export const HowItWorks: Story = {
  render: (_args, context) =>
    openLesson(context, games.quoridor, 'advance-your-pawn'),
  play: async ({ canvasElement }) => {
    await expect(await openHowItWorks(canvasElement)).toHaveTextContent(
      'How it works'
    );
  },
};

/** The lesson is done: How it works now says what was learned. */
export const WhatYouLearned: Story = {
  render: (_args, context) =>
    openLesson(context, games.quoridor, 'advance-your-pawn'),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByTestId('practice-board-action-e2'));
    await page.findByTestId('practice-next');
    const explanation = within(await openHowItWorks(canvasElement));
    await expect(explanation.getByText('What you learned')).toBeVisible();
    await expect(explanation.getByTestId('practice-takeaway')).toBeVisible();
  },
};

/** A Quoridor route trial after one round: routes compared, the hint out, and Undo round on offer. */
export const RouteTrial: Story = {
  render: (_args, context) => openLesson(context, games.quoridor, 'route-race'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('practice-board-action-e2')
    );
    await userEvent.click(await canvas.findByTestId('compare-routes'));
    await userEvent.click(canvas.getByTestId('practice-hint'));
    await expect(await canvas.findByTestId('trial-example')).toBeVisible();
    await expect(canvas.getByTestId('route-0')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(canvas.getByTestId('undo-round')).toBeVisible();
  },
};

/** The worked example of a route trial, one move at a time, with the way back to the trial. */
export const RouteTrialExample: Story = {
  render: (_args, context) => openLesson(context, games.quoridor, 'route-race'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('practice-hint'));
    await userEvent.click(await canvas.findByTestId('trial-example'));
    await userEvent.click(canvas.getByTestId('trial-next'));
    await expect(canvas.getByTestId('trial-example-step')).toHaveTextContent(
      /^Example 1 of \d+/
    );
    await expect(canvas.getByTestId('trial-return')).toBeVisible();
  },
};

/** Pop Out defense: the lesson asks whether to drop a disc or pop one, with more defenses to practise. */
export const PopOutDefense: Story = {
  render: (_args, context) =>
    openLesson(context, games.connectFour, 'pop-out-defense'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('practice-board-pop'));
    await expect(canvas.getByTestId('practice-board')).toHaveAttribute(
      'data-pop-mode',
      'true'
    );
    await expect(canvas.getByTestId('practice-series')).toBeVisible();
  },
};

/** Extra practice: one defense of the series, its hint out, with the previous and next beside it. */
export const DefenseSeries: Story = {
  render: (_args, context) =>
    openLesson(context, games.connectFour, 'connect-five-gap'),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByTestId('practice-series'));
    await userEvent.click(await page.findByTestId('series-help'));
    await expect(page.getByTestId('series-prompt')).toHaveTextContent(
      'Choose Pop bottom, then column 6.'
    );
    await expect(page.getByTestId('series-previous')).toBeDisabled();
    await expect(page.getByTestId('series-next')).toBeEnabled();
  },
};

/** The companion explains a short pawn push. Finishing offers a game straight away. */
export const FirstChessGame: Story = {
  render: (_args, context) => (
    <LessonPlayContext value={{ resume: false, play: fn() }}>
      {openLesson(context, games.chess, 'advance-a-pawn')}
    </LessonPlayContext>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const select = async (square: string) => {
      (await canvas.findByTestId('practice-board-square-' + square)).focus();
      await userEvent.keyboard('{Enter}');
    };
    await select('e2');
    await select('e3');
    await expect(canvas.getByTestId('practice-prompt')).toHaveTextContent(
      'One step works too'
    );
    await expect(canvas.queryByTestId('practice-play')).toBeNull();
    await select('e2');
    await select('e4');
    await expect(await canvas.findByTestId('practice-play')).toHaveTextContent(
      'Easy'
    );
    await expect(canvas.getByTestId('practice-next')).toBeVisible();
  },
};
