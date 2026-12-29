import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  NEVER_PLAYED,
  PLAYED_WITHOUT_A_SCORE,
  RIVALRY,
} from '@product/game-matchmaking-client/profile-head-to-head.example';
import {
  type HeadToHeadState,
  ProfileHeadToHeadView,
} from '@product/game-matchmaking-client/profile-head-to-head-view';
import { cleanup, within } from '@solidjs/testing-library';

afterEach(cleanup);

function renderCard(state: HeadToHeadState) {
  return renderWithI18n(() => (
    <TaskContext viewport={{ width: 390, height: 844 }}>
      <ProfileHeadToHeadView state={state} />
    </TaskContext>
  ));
}

function show(state: HeadToHeadState) {
  return within(renderCard(state).container);
}

type Shown = { readonly figures: string; readonly line: string };

function shown(state: HeadToHeadState): Shown {
  const view = show(state);
  const text = (id: string) => view.getByTestId(id).textContent;
  return {
    figures: text('profile-head-to-head-record'),
    line: text('profile-head-to-head-line'),
  };
}

test('a rivalry is one score across every game, with the most played game first', () => {
  expect(shown(RIVALRY)).toEqual({
    figures: 'You won8They won5Draws1',
    line: '14 games together: Chess 5–3, Hearts 3–2',
  });
});

test('two people who never played see how their record starts, not a row of zeros', () => {
  expect(shown(NEVER_PLAYED)).toEqual({
    figures: 'Games togetherNone yet',
    line: 'Your record starts with your first game.',
  });
});

test('games that score nobody count as games together, not as nil all', () => {
  expect(shown(PLAYED_WITHOUT_A_SCORE)).toEqual({
    figures: 'Games together1',
    line: '1 game together: Pong',
  });
});

test('a record that is not on this device never reads as no games', () => {
  const missing = 'Games together—';
  for (const [state, line] of [
    [{ kind: 'not_downloaded', sync: 'offline' }, 'Reconnect to see'],
    [{ kind: 'not_downloaded', sync: 'failed' }, 'Trying again soon'],
    [{ kind: 'denied' }, 'can’t see match results'],
  ] as const) {
    const card = shown(state);
    expect(card.figures).toBe(missing);
    expect(card.line).toContain(line);
    cleanup();
  }
});

test('an older saved record says when it was saved', () => {
  const card = shown({
    ...RIVALRY,
    notice: { kind: 'offline', validatedAt: '2026-12-28T10:00:00.000Z' },
  });
  expect(card.figures).toBe('You won8They won5Draws1');
  expect(card.line).toMatch(/^Showing results saved .*2026/);
});

test('no state is taller than another: always one row of figures and one line', () => {
  const states: readonly HeadToHeadState[] = [
    { kind: 'reading' },
    { kind: 'not_downloaded', sync: 'downloading' },
    { kind: 'not_downloaded', sync: 'offline' },
    { kind: 'not_downloaded', sync: 'failed' },
    { kind: 'denied' },
    NEVER_PLAYED,
    PLAYED_WITHOUT_A_SCORE,
    RIVALRY,
  ];
  const frames = states.map((state) => {
    const { container } = renderCard(state);
    const parts = [
      ...container.querySelectorAll('[data-component="MetricStrip"], p'),
    ].map((part) => part.tagName);
    const [line] = container.querySelectorAll('p');
    const clamped = line?.className;
    cleanup();
    return { parts, clamped };
  });
  const [pending] = frames;
  expect(pending?.parts).toEqual(['DL', 'P']);
  expect(pending?.clamped).toContain('truncate');
  expect(new Set(frames.map((frame) => JSON.stringify(frame))).size).toBe(1);
});
