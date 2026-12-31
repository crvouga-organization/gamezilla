import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { AchievementList } from '@product/profile-client/profile-achievements';
import type { AchievementFacts } from '@product/profile-shared/user-achievements-query';
import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

const empty: AchievementFacts = {
  played: [],
  won: [],
  inSpaces: [],
  drew: false,
  rematched: false,
  gainedRating: false,
  sharedWin: false,
};

function show(facts: Partial<AchievementFacts>, owner = true) {
  return renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <AchievementList facts={{ ...empty, ...facts }} owner={owner} />
    </TaskContext>
  ));
}

const examples: readonly [string, Partial<AchievementFacts>][] = [
  ['In the books', { played: ['hearts'] }],
  ['Better together', { inSpaces: ['chess'] }],
  ['Double feature', { inSpaces: ['chess', 'connect-four'] }],
  ['Opening moves', { played: ['chess'] }],
  ['First drop', { played: ['connect-four'] }],
  ['Branching out', { played: ['chess', 'connect-four', 'pong'] }],
  ['All square', { drew: true }],
  ['Another round', { rematched: true }],
  ['First win', { won: ['chess'] }],
  ['Two ways to win', { won: ['chess', 'pong'] }],
  ['Shared victory', { sharedWin: true }],
  ['Moving up', { gainedRating: true }],
];

test.each(examples)(
  '%s appears on a friend’s profile only once earned',
  (title, facts) => {
    show(empty, false);
    expect(screen.queryByText(title)).toBeNull();
    cleanup();
    show(facts, false);
    expect(screen.getByText(title)).toBeVisible();
  }
);

test('a single game leaves the cross-game goals open, even after another round', () => {
  show(
    { played: ['chess'], won: ['chess'], inSpaces: ['chess'], rematched: true },
    false
  );
  for (const name of [
    'Double feature',
    'Branching out',
    'Two ways to win',
    'First drop',
  ])
    expect(screen.queryByText(name)).toBeNull();
});

test('an owner can discover every goal before the first game', () => {
  show(empty);
  expect(screen.getByTestId('achievement-together')).toHaveTextContent('Goal');
  for (const [name] of examples) expect(screen.getByText(name)).toBeVisible();
  expect(screen.queryByText('Earned')).toBeNull();
});

test('a friend without achievements sees how to earn the first one', () => {
  show(empty, false);
  expect(screen.getByText('No achievements yet')).toBeVisible();
  expect(
    screen.getByText('Finish a scored game together to earn a first badge.')
  ).toBeVisible();
});
