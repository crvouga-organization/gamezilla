import { describe, expect, mock, test } from 'bun:test';
import { labelInName, visibleText } from '@platform/a11y-shared/name-rules';
import {
  SpaceActionBar,
  SpaceInGameTemplate,
} from '@product/space-ui-client/space-in-game-template';
import { SpacePeopleRow } from '@product/space-ui-client/space-people-row';
import { SpaceSessionStatusProvider } from '@product/space-ui-client/space-shell';
import type {
  SpaceGame,
  SpaceGamePlay,
} from '@product/space-ui-client/space-types';
import { fireEvent, screen, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderUi } from './render';
import { action, GUEST, ME, OTHER, people } from './space-test-fixtures';

function hoistedEachCellSaysItsBadgesInWords() {
  const onPerson = mock();
  renderUi(() => (
    <SpacePeopleRow
      people={people}
      phase="settingUp"
      onPerson={onPerson}
      onInvite={() => {}}
    />
  ));
  const you = screen.getByRole('button', {
    name: 'A You, Guest, Not ready, Muted',
  });
  expect(you.getAttribute('aria-haspopup')).toBe('menu');
  fireEvent.click(you);
  expect(onPerson).toHaveBeenCalledWith('me', expect.any(HTMLElement));
  expect(
    screen.getByRole('button', { name: 'B bob, Host, Setting up' })
  ).toBeDefined();
  expect(screen.getByRole('button', { name: 'Invite' })).toBeDefined();
  const host = document.querySelector(
    '[data-person="bob"] [data-component="Avatar"]'
  );
  expect(host?.getAttribute('data-accent-ring')).toBe('true');
}

function hoistedInGamePlayerRingsTheTurnBadge() {
  renderUi(() => (
    <SpacePeopleRow
      people={people}
      phase="inGame"
      seat={(person) =>
        person.id === 'bob'
          ? { color: 'player1', turn: true, data: { value: '10:00' } }
          : { color: 'player2' }
      }
      onPerson={() => {}}
      onInvite={() => {}}
    />
  ));
  expect(screen.queryByRole('button', { name: 'Invite' })).toBeNull();
  const bob = document.querySelector('[data-person="bob"]');
  expect(bob?.getAttribute('data-status')).toBe('turn');
  expect(
    bob
      ?.querySelector('[data-component="Avatar"]')
      ?.getAttribute('data-seat-color')
  ).toBe('player1');
  expect(bob?.textContent).toContain('10:00');
  expect(bob?.getAttribute('aria-label')).toBe(
    'B bob 10:00, Host, Playing now'
  );
}

function hoistedOneToThreeActionsOrOneWaiting() {
  const first = renderUi(() => (
    <SpaceActionBar
      actions={[action('a'), action('b'), action('c'), action('d')]}
    />
  ));
  expect(
    document.querySelectorAll('[data-component="SpaceActionBar"] button')
  ).toHaveLength(3);
  first.unmount();
  renderUi(() => <SpaceActionBar actions={[]} waiting="bob is thinking" />);
  const actions = screen.getByRole('group', { name: 'Game actions' });
  expect(within(actions).getByRole('status')).toHaveTextContent(
    'bob is thinking'
  );
}

function hoistedFillsTheStageWithTheGameStatus() {
  renderUi(() => (
    <SpaceInGameTemplate
      game={GAME}
      can={GUEST}
      people={[ME, OTHER]}
      spaceName="bob's space"
      onBack={() => {}}
      onLeave={() => {}}
      onMembers={() => {}}
      onMinimize={() => {}}
      onPersonAction={() => {}}
    />
  ));
  expect(screen.getByRole('heading', { name: 'Your move' })).toBeDefined();
  expect(screen.getByTestId('board')).toBeDefined();
  expect(
    screen.getByRole('button', { name: 'resign' }).getAttribute('data-face')
  ).toBe('danger-outline');
  expect(
    screen.getByRole('button', { name: 'play' }).getAttribute('data-face')
  ).toBe('primary');
  expect(screen.queryByRole('button', { name: 'Invite' })).toBeNull();
}

describe('SpacePeopleRow', () => {
  test(
    'each cell says its badges in words and opens its menu',
    hoistedEachCellSaysItsBadgesInWords
  );

  test(
    'in game: player rings, the turn badge, no Invite',
    hoistedInGamePlayerRingsTheTurnBadge
  );
});

describe('SpaceActionBar', () => {
  // regression: space-waiting-status-with-page-announcer
  test(
    'one to three actions, or one waiting line',
    hoistedOneToThreeActionsOrOneWaiting
  );
});

const GAME: SpaceGame & { play: SpaceGamePlay } = {
  key: 'g',
  name: 'Any Game',
  tagline: 'Any line',
  players: { counts: [2], bots: false },
  setup: { settings: [] },
  play: {
    status: 'Your move',
    seat: (person) => ({ turn: person.you }),
    board: <div data-testid="board" />,
    actions: [
      action('resign', 'destructive'),
      action('play', undefined, 'primary'),
    ],
  },
};

describe('SpaceInGameTemplate', () => {
  test(
    'fills the stage with the game: status, board, action bar',
    hoistedFillsTheStageWithTheGameStatus
  );

  test('handoff and host loss keep the board in the fixed stage and suspend play', () => {
    const [state, setState] = createSignal<'playing' | 'following' | 'paused'>(
      'playing'
    );
    renderUi(() => (
      <SpaceSessionStatusProvider
        following={state() === 'following'}
        paused={state() === 'paused'}
        readOnly={state() !== 'playing'}
        content={null}
      >
        <SpaceInGameTemplate
          game={GAME}
          can={GUEST}
          people={[ME, OTHER]}
          spaceName="bob's space"
          onBack={() => {}}
          onPersonAction={() => {}}
        />
      </SpaceSessionStatusProvider>
    ));
    const board = screen.getByTestId('board');
    expect(screen.getByRole('region', { name: GAME.name })).toContainElement(
      board
    );
    const stage = board.closest('[data-space-row="stage"]');
    const actionBar = screen.getByRole('group', { name: 'Game actions' });
    const actions = within(actionBar);
    for (const next of ['following', 'paused', 'playing'] as const) {
      setState(next);
      flush();
      expect(stage).toHaveAttribute('data-scroll', 'fixed');
      expect(screen.getByTestId('board')).toBe(board);
      // Regression (verify-visual-regression #5891): the scrollable board
      // must stay outside any disabled fieldset, or axe treats it as
      // unfocusable (scrollable-region-focusable) for read-only viewers.
      // The interactive rows around it are blocked instead.
      expect(board.closest('fieldset')).toBeNull();
      expect(actionBar.closest('fieldset')?.disabled).toBe(
        next !== 'playing'
      );
      expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
        next === 'playing' ? 'Your move' : 'ana to move.'
      );
      if (next === 'playing') {
        expect(actions.getByRole('button', { name: 'play' })).toBeEnabled();
      } else {
        expect(actions.queryByRole('button')).toBeNull();
        expect(actions.getByRole('status')).toHaveTextContent(
          next === 'paused' ? 'Paused' : 'Another device is in control.'
        );
      }
    }
  });
});

test('an unavailable player portrait keeps the fallback initials and status in its button name', () => {
  renderUi(() => (
    <SpacePeopleRow
      people={[
        { ...OTHER, uri: 'data:image/png;base64,invalid', status: 'notReady' },
      ]}
      phase="settingUp"
      onPerson={() => {}}
    />
  ));
  const cell = screen.getByRole('button');
  expect(cell.textContent).toContain('B');
  expect(labelInName.applicable(cell)).toBe(true);
  expect(visibleText(cell).trim()).toBe('B bob');
  expect(labelInName.passes(cell)).toBe(true);
  expect(cell).toHaveAccessibleName('B bob, Guest, Not ready');
});
