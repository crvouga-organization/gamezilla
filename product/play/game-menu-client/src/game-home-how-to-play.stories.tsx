import { present } from '@platform/assert-shared/present';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import type {
  Classroom,
  ClassroomProgress,
} from '@product/how-to-play-client/classroom';
import type {
  GameLesson,
  LessonStep,
} from '@product/how-to-play-client/lesson';
import { ClassroomView } from '@product/how-to-play-client/tour';
import { type LessonAttempt, startLesson } from '@product/spaces-shared/games';
import { Show } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  GameHomeScreenView,
  type GameHomeScreenViewProps,
} from './game-home-screen-view';
import {
  GameHowToPlay,
  type StoryGame,
  savedProgress,
  storyGame,
  storyLesson,
} from './game-menu-catalog.example';

const meta = {
  id: 'screens-game-home-how-to-play',
  title: 'Screens/Space/Game home/How to play',
  component: GameHomeScreenView,
  tags: ['autodocs'],
  parameters: { appRouter: true, catalogLesson: true },
  args: { gameId: games.quoridor },
  argTypes: { gameId: { type: 'string', control: 'select' } },
  render: (args, context) => (
    <Show when={storyGame(context.loaded, { id: args.gameId })} keyed>
      {(game) => (
        <GameHowToPlay
          game={game}
          place={{ screen: 'lesson', id: storyLesson(game)[0].id }}
        />
      )}
    </Show>
  ),
} satisfies Meta<GameHomeScreenViewProps>;
export default meta;
type Story = StoryObj<{ gameId?: string }>;

/** Quoridor's first lesson, open on its board: the companion says what to do. */
export const FirstMove: Story = {};
/** After the first lesson, the second asks for a wall: a released gap previews it until Place wall. */
export const PlaceAWall: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('practice-board-action-e2')
    );
    await userEvent.click(await canvas.findByTestId('practice-next'));
    const d6 = canvas.getByTestId('practice-board-action-d6');
    const tapGap = () => {
      const lower = d6.getBoundingClientRect();
      const upper = canvas
        .getByTestId('practice-board-action-d7')
        .getBoundingClientRect();
      return userEvent.pointer({
        target: canvas.getByTestId('practice-board'),
        coords: {
          clientX: lower.left + lower.width * 0.75,
          clientY: (upper.bottom + lower.top) / 2,
        },
        keys: '[MouseLeft]',
      });
    };
    await tapGap();
    await expect(d6).toHaveAttribute('data-edge-top', 'false');
    await userEvent.click(canvas.getByTestId('practice-board-wall-commit'));
    await expect(d6).toHaveAttribute('data-edge-top', 'true');
    await expect(
      canvas.getByTestId('practice-board-action-e6')
    ).toHaveAttribute('data-edge-top', 'true');
    await expect(canvas.getByTestId('practice-next')).toBeEnabled();
  },
};

function spectatingLesson(
  loaded: Record<string, unknown>,
  gameId: string | undefined
) {
  if (gameId === undefined) return undefined;
  const game = storyGame(loaded, { id: gameId });
  const lesson = game.lesson;
  const active = lesson?.[0];
  if (lesson === undefined || active === undefined) return undefined;
  return { title: game.title, lesson, activeId: active.id };
}

function spectatorRoom(lessonId: string) {
  const attempt = startLesson(lessonId, 'spectator-demo');
  return {
    board: () => attempt,
    watching: () => true,
    completed: () => false,
    choose: () => undefined,
    change: () => undefined,
    finish: () => undefined,
  };
}

/** A guest watches the host's lesson: no hint, retry or next, only the host's turn. */
export const Spectating: Story = {
  render: (args, context) => {
    const opened = spectatingLesson(context.loaded, args.gameId);
    return (
      <Show when={opened} keyed>
        {(lesson) => (
          <ClassroomView
            title={lesson.title}
            lesson={lesson.lesson}
            room={spectatorRoom(lesson.activeId)}
          />
        )}
      </Show>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText('Host’s turn');
    await expect(canvas.getByText('Spectating')).toBeVisible();
    await expect(canvas.queryByTestId('practice-hint')).toBeNull();
    await expect(canvas.queryByTestId('practice-retry')).toBeNull();
    await expect(canvas.queryByTestId('practice-next')).toBeNull();
  },
};

function chosenGame(
  args: { readonly gameId?: string | undefined },
  loaded: Record<string, unknown>
): StoryGame {
  if (args.gameId === undefined)
    throw new Error('The how to play story requires a gameId');
  return storyGame(loaded, { id: args.gameId });
}

function syllabus(
  progress?: (game: StoryGame) => ClassroomProgress
): NonNullable<Story['render']> {
  return (args, context) => {
    const game = chosenGame(args, context.loaded);
    return (
      <GameHowToPlay
        game={game}
        place={{ screen: 'how-to-play' }}
        progress={progress?.(game)}
      />
    );
  };
}

/** Before any lesson: what the game is, every lesson listed, and Start course. */
export const Syllabus: Story = {
  render: (args, context) => syllabus()(args, context),
};

/** Part of the way through: the count leads, finished lessons carry a check, and Continue names the next. */
export const SyllabusInProgress: Story = {
  render: (args, context) =>
    syllabus((game) => savedProgress(game, 2))(args, context),
};

/** Every lesson done: the course says so and any lesson can be practised again. */
export const SyllabusCourseComplete: Story = {
  render: (args, context) =>
    syllabus((game) => savedProgress(game, storyLesson(game).length))(
      args,
      context
    ),
};

/** Skill checks solved with help: each says Review again, a filter finds them, and one retry is offered. */
export const SyllabusNeedsReview: Story = {
  render: (args, context) =>
    syllabus((game) =>
      savedProgress(game, storyLesson(game).length, {
        reviewStatus: () => 'assisted',
      })
    )(args, context),
};

/** A search that matches nothing: the list says so and offers every lesson again. */
export const SyllabusNoMatches: Story = {
  render: (args, context) =>
    syllabus((game) => savedProgress(game, 2))(args, context),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('practice-find'));
    const search = await canvas.findByRole('searchbox');
    await userEvent.type(search, 'zzz');
    const nothing = await canvas.findByText(
      'No matching lessons or skill checks'
    );
    await expect(nothing).toBeVisible();
  },
};

/** Saved progress has not answered yet: the syllabus waits rather than show none done. */
export const SyllabusLoadingProgress: Story = {
  render: (args, context) =>
    syllabus((game) => savedProgress(game, 0, { ready: () => false }))(
      args,
      context
    ),
};

function fixedRoom(options: {
  readonly attempt: LessonAttempt | null;
  readonly watching?: boolean;
  readonly completed?: (id: string) => boolean;
  readonly saveFailed?: boolean;
}): Classroom {
  return {
    board: () => options.attempt,
    watching: () => options.watching ?? false,
    completed: options.completed ?? (() => false),
    choose: fn(),
    change: fn(),
    finish: fn(),
    saveFailed: () => options.saveFailed ?? false,
  };
}

type ClassroomCase = {
  readonly lesson: GameLesson;
  readonly room: Classroom;
};

function classroom(
  build: (lesson: GameLesson) => ClassroomCase
): NonNullable<Story['render']> {
  return (args, context) => {
    const game = chosenGame(args, context.loaded);
    const shown = build(storyLesson(game));
    return (
      <ClassroomView
        title={game.title}
        lesson={shown.lesson}
        cues={game.puzzlePacks?.cues ?? game.presentation?.cues}
        room={shown.room}
      />
    );
  };
}

function attemptOn(
  step: LessonStep,
  change: Partial<LessonAttempt> = {}
): LessonAttempt {
  return { ...startLesson(step.id, `story-${step.id}`), ...change };
}

function finishedQuoridor(
  state: 'lesson' | 'course' | 'save-failed' | 'spectating'
): Story {
  const course = state === 'course';
  const render = classroom((lesson) => {
    const id = course ? 'route-jump' : 'advance-your-pawn';
    const step = present(
      lesson.find((item) => item.id === id),
      id
    );
    return {
      lesson,
      room: fixedRoom({
        attempt: attemptOn(step, { moves: course ? ['d8', 'e9'] : ['e2'] }),
        completed: () => course,
        watching: state === 'spectating',
        saveFailed: state === 'save-failed',
      }),
    };
  });
  return {
    parameters: { controls: { exclude: ['gameId'] } },
    render: (_args, context) => render({ gameId: games.quoridor }, context),
  };
}

async function expectSouthPawn(canvasElement: HTMLElement, square: string) {
  const canvas = within(canvasElement);
  await expect(
    await canvas.findByTestId(`practice-board-action-${square}`)
  ).toHaveAttribute('data-identity', 'one');
  await expect(canvas.getByTestId('practice-prompt')).toHaveTextContent(square);
}

function skillCheck(lesson: GameLesson): LessonStep {
  return lesson.find((step) => step.challenge !== undefined) ?? lesson[0];
}

/** A guest in a classroom the host leads: the lessons show, but only the host picks. */
export const SyllabusSpectating: Story = {
  render: (args, context) =>
    classroom((lesson) => ({
      lesson,
      room: fixedRoom({ attempt: null, watching: true }),
    }))(args, context),
};

/** A skill check: the challenge alone, with Show hint for the guided prompt. */
export const SkillCheck: Story = {
  render: (args, context) =>
    classroom((lesson) => ({
      lesson,
      room: fixedRoom({ attempt: attemptOn(skillCheck(lesson)) }),
    }))(args, context),
};

/** The hint is out: the guided prompt and the board's guide replace the bare challenge. */
export const SkillCheckHint: Story = {
  render: (args, context) =>
    classroom((lesson) => ({
      lesson,
      room: fixedRoom({
        attempt: attemptOn(skillCheck(lesson), { hint: true }),
      }),
    }))(args, context),
};

/** A move the lesson refused: the companion says try again and repeats what to do. */
export const WrongMove: Story = {
  render: (args, context) =>
    classroom((lesson) => ({
      lesson,
      room: fixedRoom({
        attempt: attemptOn(lesson[0], { refused: true, retries: 1 }),
      }),
    }))(args, context),
};

/** A shared lesson whose moves no longer replay: the companion says the host can restart it. */
export const PositionLost: Story = {
  render: (args, context) =>
    classroom((lesson) => ({
      lesson,
      room: fixedRoom({
        attempt: attemptOn(lesson[0], { moves: ['invalid-move'] }),
        watching: true,
      }),
    }))(args, context),
};

/** The board stays visible with the next lesson ready. */
export const LessonComplete: Story = {
  ...finishedQuoridor('lesson'),
  play: async ({ canvasElement }) => {
    await expectSouthPawn(canvasElement, 'e2');
    const body = within(canvasElement.ownerDocument.body);
    const next = await body.findByTestId('practice-next');
    await expect(next).toHaveTextContent('Next lesson');
    const controls = present(
      next.closest('[data-game-slot="controls"]'),
      'Lesson commands'
    );
    await expect(controls.scrollHeight).toBeLessThanOrEqual(
      controls.clientHeight + 1
    );
    await expect(body.queryByTestId('practice-complete-dialog')).toBeNull();
  },
};

/** The last lesson finished with every other one done: Course complete! and Done. */
export const CourseComplete: Story = {
  ...finishedQuoridor('course'),
  play: async ({ canvasElement }) => {
    await expectSouthPawn(canvasElement, 'e9');
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      await body.findByTestId('practice-complete-dialog')
    ).toHaveTextContent('Course complete!');
  },
};

/** The lesson was done but its progress was not saved: a warning and Retry saving progress. */
export const SaveFailed: Story = {
  ...finishedQuoridor('save-failed'),
  play: async ({ canvasElement }) => {
    await expectSouthPawn(canvasElement, 'e2');
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      await body.findByText('Progress could not be saved.')
    ).toBeVisible();
  },
};

/** A guest watching the host finish a lesson: waiting for the host to choose the next. */
export const SpectatingLessonComplete: Story = {
  ...finishedQuoridor('spectating'),
  play: async ({ canvasElement }) => {
    await expectSouthPawn(canvasElement, 'e2');
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByText('Waiting for host')).toBeVisible();
  },
};

function lessonParameters(spaceTitle: string) {
  return {
    controls: { exclude: ['gameId'] },
    storyRoute: {
      pathname: '/space/story-room',
      tab: false,
      spaceBody: 'shell',
      spaceTitle,
    },
  };
}

export const Game1FirstLesson: Story = {
  name: 'Chess first lesson',
  parameters: lessonParameters('Chess'),
  args: { gameId: games.chess },
};

export const Game2FirstLesson: Story = {
  name: 'Connect Four first lesson',
  parameters: lessonParameters('Connect Four'),
  args: { gameId: games.connectFour },
};

export const Game3FirstLesson: Story = {
  name: 'Battleship first lesson',
  parameters: lessonParameters('Battleship'),
  args: { gameId: games.battleship },
};

export const Game4FirstLesson: Story = {
  name: 'Numberlink first lesson',
  parameters: lessonParameters('Numberlink'),
  args: { gameId: games.numberlink },
};

export const Game5FirstLesson: Story = {
  name: 'Sokoban first lesson',
  parameters: lessonParameters('Sokoban'),
  args: { gameId: games.sokoban },
};

export const Game6FirstLesson: Story = {
  name: 'Classic Quoridor first lesson',
  parameters: lessonParameters('Classic Quoridor'),
  args: { gameId: games.quoridor },
};

export const Game7FirstLesson: Story = {
  name: 'Four-Player Quoridor first lesson',
  parameters: lessonParameters('Four-Player Quoridor'),
  args: { gameId: games.quoridorFour },
};

export const Game8FirstLesson: Story = {
  name: 'Quoridor: King of the Hill first lesson',
  parameters: lessonParameters('Quoridor: King of the Hill'),
  args: { gameId: games.quoridorHill },
};

export const Game9FirstLesson: Story = {
  name: 'Word Tiles first lesson',
  parameters: lessonParameters('Word Tiles'),
  args: { gameId: games.wordTiles },
};

export const Game10FirstLesson: Story = {
  name: 'Word Tiles for three first lesson',
  parameters: lessonParameters('Word Tiles for three'),
  args: { gameId: games.wordTilesThree },
};

export const Game11FirstLesson: Story = {
  name: 'Word Tiles for four first lesson',
  parameters: lessonParameters('Word Tiles for four'),
  args: { gameId: games.wordTilesFour },
};

export const Game12FirstLesson: Story = {
  name: 'Hearts first lesson',
  parameters: lessonParameters('Hearts'),
  args: { gameId: games.hearts },
};

export const Game13FirstLesson: Story = {
  name: 'Pong first lesson',
  parameters: lessonParameters('Pong'),
  args: { gameId: games.pong },
};

export const Game14FirstLesson: Story = {
  name: 'Light Cycles Duel first lesson',
  parameters: lessonParameters('Light Cycles Duel'),
  args: { gameId: games.lightCycles },
};

export const Game15FirstLesson: Story = {
  name: 'Light Cycles Trio first lesson',
  parameters: lessonParameters('Light Cycles Trio'),
  args: { gameId: games.lightCyclesTrio },
};

export const Game16FirstLesson: Story = {
  name: 'Light Cycles Quad first lesson',
  parameters: lessonParameters('Light Cycles Quad'),
  args: { gameId: games.lightCyclesQuad },
};
