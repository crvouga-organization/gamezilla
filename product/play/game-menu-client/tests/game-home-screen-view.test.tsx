import { expect, mock, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  GameHomeScreenView,
  type GameMenuChoiceView,
} from '@product/game-menu-client/game-home-screen-view';
import type { GameMenuPlace } from '@product/game-menu-client/game-menu-places';
import { flush } from 'solid-js';

const PROMPT = 'Drop your disc in the middle column.';
const step = {
  id: 'drop-a-disc',
  objective: () => 'Claim the middle column.',
  title: () => 'Drop a disc',
  prompt: () => PROMPT,
  success: () => 'Centre claimed',
  initial: () => '',
  play: () => '4',
  Board: () => null,
};
const LESSON = [
  step,
  { ...step, id: 'line-up-discs', title: () => 'Connect four' },
] as const;
const TAGLINE = 'Drop discs and line up four';

const PLAY_CHOICES: readonly GameMenuChoiceView[] = [
  {
    screen: 'vs-human',
    title: 'Play with friends',
  },
  {
    screen: 'history',
    title: 'History and stats',
  },
];

const FIND_AN_OPPONENT: GameMenuChoiceView = {
  screen: 'multiplayer',
  title: 'Find opponents',
};

const FEED = { screen: 'puzzle', title: 'Puzzle Feed' };
const DAILY = { screen: 'puzzle-daily', title: 'Daily Puzzle' };
const SPRINT = { screen: 'puzzle-sprint', title: 'Puzzle Sprint' };
const SURVIVAL = { screen: 'puzzle-survival', title: 'Puzzle Survival' };

function menu(options: {
  width: number;
  Study?: () => null;
  lesson: typeof LESSON | undefined;
  place: GameMenuPlace;
  onOpen?: (place: GameMenuPlace) => void;
  onChoose?: (screen: string) => void;
  choices?: readonly GameMenuChoiceView[];
  finished?: readonly string[];
}) {
  const { clock, timers } = createHarnessClock();
  return renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext
        scope="task"
        viewport={{ width: options.width, height: 900 }}
      >
        <GameHomeScreenView
          Study={options.Study}
          gameId="test-game"
          title="Connect Four"
          subtitle={TAGLINE}
          lesson={options.lesson}
          progress={
            options.finished && {
              completed: (id) => options.finished?.includes(id) === true,
              finish: () => undefined,
            }
          }
          choices={options.choices ?? PLAY_CHOICES}
          onChoose={options.onChoose ?? (() => undefined)}
          place={options.place}
          onOpen={options.onOpen ?? (() => undefined)}
        />
      </TaskContext>
    </ClockProvider>
  ));
}

test.each([
  { screen: 'how-to-play' },
  { screen: 'lesson', id: 'drop-a-disc' },
  { screen: 'study' },
] as const)(
  'a saved %p place with no matching course or study opens the game menu',
  (place) => {
    const onChoose = mock((_screen: string) => undefined);
    const view = menu({ width: 320, lesson: undefined, place, onChoose });
    view.getByRole('button', { name: 'Play with friends' }).click();
    expect(onChoose).toHaveBeenCalledWith('vs-human');
    view.unmount();
  }
);

// regression: game-menu-tagline-repeats-rules
test.each([390, 1440])(
  'at %ipx the menu keeps its subtitle in help, and how to play is a direct row',
  (width) => {
    const view = menu({
      width,
      lesson: LESSON,
      place: { screen: 'home' },
    });
    const title = view.getByRole('heading', { level: 1 });
    expect(title.parentElement?.textContent).toBe('Connect Four');
    expect(view.queryByText(TAGLINE)).toBeNull();
    view.getByTestId('game-menu-help').click();
    expect(view.getAllByText(TAGLINE)).toHaveLength(1);
    expect(view.queryByText(PROMPT)).toBeNull();

    expect(view.getByTestId('game-choice-how-to-play')).toBeTruthy();
    view.unmount();
  }
);

test.each([390, 1440])(
  'at %ipx play leads into history and lessons without hiding either',
  (width) => {
    const view = menu({
      width,
      lesson: LESSON,
      place: { screen: 'home' },
      choices: [FIND_AN_OPPONENT, ...PLAY_CHOICES],
    });
    const choices = view
      .getAllByRole('listitem')
      .map((item) => item.querySelector('button'));
    expect(
      choices.map((button) => button?.closest('li')?.dataset['activity'])
    ).toEqual(['play', 'play', 'support', 'support']);
    for (const choice of choices) {
      expect(choice?.getAttribute('data-emphasis')).toBeNull();
      expect(choice?.className).toBe(
        view.getByTestId('game-choice-multiplayer').className
      );
    }
    expect(view.queryByText('Recommended')).toBeNull();
    view.unmount();
  }
);

// regression: game-menu-retired-emphasis-caller
// regression: game-menu-puzzle-stats-not-quiet
test('puzzles lead into statistics in the supplied catalog order', () => {
  const puzzle: GameMenuChoiceView = {
    screen: 'puzzle',
    title: 'Puzzle Feed',
  };
  const stats: GameMenuChoiceView = {
    screen: 'stats',
    title: 'History and stats',
  };
  const destinations = (choices: readonly GameMenuChoiceView[]): string[] => {
    const view = menu({
      width: 390,
      lesson: undefined,
      place: { screen: 'home' },
      choices,
    });
    const buttons = view
      .getAllByRole('listitem')
      .map((item) => item.querySelector('button'));
    const statsChoice = view.getByTestId('game-choice-stats');
    expect(statsChoice.closest('li')?.dataset['activity']).toBe('support');
    expect(
      view.getByTestId('game-choice-puzzle').closest('li')?.dataset['activity']
    ).toBe('play');
    for (const button of buttons)
      expect(button?.className).toBe(statsChoice.className);
    const keys = buttons.map(
      (button) => button?.getAttribute('data-testid') ?? ''
    );
    view.unmount();
    return keys;
  };
  expect(
    destinations([
      FIND_AN_OPPONENT,
      present(PLAY_CHOICES[0], 'PLAY_CHOICES[0]'),
      puzzle,
      stats,
    ])
  ).toEqual([
    'game-choice-multiplayer',
    'game-choice-vs-human',
    'game-choice-puzzle',
    'game-choice-stats',
  ]);
  expect(
    destinations([present(PLAY_CHOICES[0], 'PLAY_CHOICES[0]'), puzzle, stats])
  ).toEqual([
    'game-choice-vs-human',
    'game-choice-puzzle',
    'game-choice-stats',
  ]);
  expect(destinations([puzzle, stats])).toEqual([
    'game-choice-puzzle',
    'game-choice-stats',
  ]);
});

test('a row says what is happening behind it, and stays a peer of the others', () => {
  const view = menu({
    width: 390,
    lesson: LESSON,
    place: { screen: 'home' },
    choices: [
      { ...FIND_AN_OPPONENT, status: 'Searching for an opponent…' },
      ...PLAY_CHOICES,
    ],
  });
  const searching = view.getByTestId('game-choice-multiplayer');
  expect(searching.textContent).toBe(
    'Find opponentsSearching for an opponent…'
  );
  const quiet = view.getByTestId('game-choice-vs-human');
  expect(quiet.textContent).toBe('Play with friends');
  expect(quiet.className).toBe(searching.className);
  expect(searching.children).toHaveLength(quiet.children.length);
  view.unmount();
});

test('the how to play row counts finished lessons once there are any', () => {
  const standing = (finished: readonly string[] | undefined) => {
    const view = menu({
      width: 390,
      lesson: LESSON,
      place: { screen: 'home' },
      ...(finished && { finished }),
    });
    const text = view.getByTestId('game-choice-how-to-play').textContent;
    view.unmount();
    return text;
  };
  expect(standing(undefined)).toBe('How to play');
  expect(standing([])).toBe('How to play');
  expect(standing(['drop-a-disc'])).toBe('How to play1 of 2 lessons complete');
  expect(standing(['drop-a-disc', 'line-up-discs'])).toBe(
    'How to playCourse complete'
  );
});

test('the other ways to play are full-width rows', () => {
  const view = menu({
    width: 390,
    lesson: LESSON,
    place: { screen: 'home' },
    choices: [FIND_AN_OPPONENT, ...PLAY_CHOICES],
  });
  const custom = view.getByTestId('game-choice-vs-human');
  expect(custom.closest('ul')).not.toBeNull();
  expect(custom.getAttribute('data-emphasis')).toBeNull();
  expect(custom.textContent).toContain('Play with friends');
  view.unmount();
});

test.each([390, 1440])(
  'at %ipx practice and lessons precede settings',
  (width) => {
    const view = menu({
      width,
      Study: () => null,
      lesson: LESSON,
      place: { screen: 'home' },
      choices: [
        FIND_AN_OPPONENT,
        { screen: 'settings', title: 'Settings' },
        ...PLAY_CHOICES,
      ],
    });
    expect(
      view.getAllByRole('listitem').map((item) => item.textContent)
    ).toEqual([
      'Find opponents',
      'Play with friends',
      'History and stats',
      'Practice and analysis',
      'How to play',
      'Settings',
    ]);
    view.unmount();
  }
);

test.each([390, 1440])(
  'at %ipx Create puzzles is a compact choice just before Settings',
  (width) => {
    const onChoose = mock((_screen: string) => undefined);
    const view = menu({
      width,
      lesson: LESSON,
      place: { screen: 'home' },
      choices: [
        { screen: 'puzzle-library', title: 'Solve puzzles' },
        { screen: 'puzzle-build', title: 'Create puzzles' },
        { screen: 'puzzle-history', title: 'History and stats' },
        { screen: 'settings', title: 'Settings' },
      ],
      onChoose,
    });
    const items = view.getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Solve puzzles',
      'History and stats',
      'How to play',
      'Create puzzles',
      'Settings',
    ]);
    const create = view.getByTestId('game-choice-puzzle-build');
    expect(create.closest('li')?.dataset['activity']).toBe('support');
    create.click();
    expect(onChoose).toHaveBeenCalledWith('puzzle-build');
    view.unmount();
  }
);

test('a supporting choice opens through the same onChoose', () => {
  const onChoose = mock((_screen: string) => undefined);
  const view = menu({
    width: 390,
    lesson: LESSON,
    place: { screen: 'home' },
    onChoose,
  });

  view.getByTestId('game-choice-history').click();
  expect(onChoose).toHaveBeenCalledWith('history');
  view.getByTestId('game-choice-vs-human').click();
  expect(onChoose).toHaveBeenCalledWith('vs-human');
  expect(view.queryByTestId('game-choice-vs-human-settings')).toBeNull();
  expect(onChoose).toHaveBeenCalledTimes(2);
  view.unmount();
});

test('the how to play row opens its place, and the syllabus links to each playable lesson', () => {
  const onOpen = mock((_place: GameMenuPlace) => undefined);
  const hub = menu({
    width: 390,
    lesson: LESSON,
    place: { screen: 'home' },
    onOpen,
  });

  hub.getByTestId('game-choice-how-to-play').click();
  expect(onOpen).toHaveBeenCalledWith({ screen: 'how-to-play' });
  hub.unmount();
  const rules = menu({
    width: 390,
    lesson: LESSON,
    place: { screen: 'how-to-play' },
  });
  expect(rules.queryByText(PROMPT)).toBeNull();
  expect(rules.getByText('Connect four')).toBeTruthy();
  expect(rules.getAllByText('Claim the middle column.')).toHaveLength(2);
  expect(rules.getByText('Drop a disc')).toBeTruthy();
  expect(
    rules.getByRole('progressbar', { name: 'Course progress' })
  ).toBeTruthy();
  expect(rules.queryByTestId('practice-retry')).toBeNull();
  expect(rules.queryByTestId('game-choice-vs-human')).toBeNull();
  rules.unmount();
});

test('a game that says nothing about how to play offers no such row', () => {
  const view = menu({
    width: 390,
    lesson: undefined,
    place: { screen: 'home' },
  });

  expect(view.queryByTestId('game-choice-how-to-play')).toBeNull();
  view.getByTestId('game-menu-help').click();
  expect(view.getAllByText(TAGLINE)).toHaveLength(1);
  view.unmount();
});

test('the game menu offers its destinations without a mode choice', () => {
  const view = menu({
    width: 390,
    lesson: LESSON,
    place: { screen: 'home' },
  });
  expect(view.queryByTestId('game-modes')).toBeNull();
  view.unmount();
});

test.each([390, 1440])(
  'at %ipx the feed stays direct and More puzzles names and opens only the other modes offered',
  (width) => {
    const onChoose = mock((_screen: string) => undefined);
    const view = menu({
      width,
      lesson: LESSON,
      place: { screen: 'home' },
      choices: [
        FIND_AN_OPPONENT,
        FEED,
        SURVIVAL,
        SPRINT,
        { screen: 'history', title: 'History and stats' },
        { screen: 'settings', title: 'Settings' },
      ],
      onChoose,
    });
    expect(view.getAllByRole('listitem').map((row) => row.textContent)).toEqual(
      [
        'Find opponents',
        'Puzzle Feed',
        'More puzzlesSurvival · Sprint',
        'History and stats',
        'How to play',
        'Settings',
      ]
    );
    view.getByTestId('game-choice-puzzle').click();
    const more = view.getByRole('button', { name: /More puzzles/ });
    expect(more.getAttribute('aria-haspopup')).toBe('dialog');
    more.click();
    flush();
    expect(onChoose.mock.calls).toEqual([['puzzle']]);
    const dialog = view.getByRole('dialog', { name: 'More puzzles' });
    expect(dialog.textContent).not.toContain(DAILY.title);
    expect(
      [...dialog.querySelectorAll('li')].map((row) => row.textContent)
    ).toEqual([SURVIVAL.title, SPRINT.title]);
    view.getByRole('button', { name: SPRINT.title }).click();
    flush();
    expect(onChoose.mock.calls).toEqual([['puzzle'], ['puzzle-sprint']]);
    view.unmount();
  }
);

test('a single extra mode stays direct alongside the feed', () => {
  const onChoose = mock((_screen: string) => undefined);
  const view = menu({
    width: 390,
    lesson: undefined,
    place: { screen: 'home' },
    choices: [FIND_AN_OPPONENT, FEED, DAILY],
    onChoose,
  });
  expect(view.queryByRole('button', { name: /More puzzles/ })).toBeNull();
  view.getByRole('button', { name: DAILY.title }).click();
  expect(onChoose.mock.calls).toEqual([['puzzle-daily']]);
  view.unmount();
});

// regression: game-menu-puzzles-show-books
test('a puzzle-only game keeps each mode on its own play row with distinct artwork', () => {
  const choices = [
    { screen: 'puzzle-library', title: 'Puzzle Packs' },
    FEED,
    DAILY,
    SPRINT,
    SURVIVAL,
  ];
  const view = menu({
    width: 390,
    lesson: undefined,
    place: { screen: 'home' },
    choices,
  });
  const artwork = choices.map(({ screen, title }) => {
    const row = view.getByTestId(`game-choice-${screen}`);
    expect(row.textContent).toBe(title);
    expect(row.closest('li')?.dataset['activity']).toBe('play');
    return row.querySelector('svg[data-art]')?.getAttribute('data-art');
  });
  expect(artwork).toEqual([
    'file-box',
    'puzzle-piece',
    'calendar',
    'stopwatch',
    'heart',
  ]);
  view.unmount();
});
