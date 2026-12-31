import { afterEach, expect, mock, test } from 'bun:test';
import {
  SLOW_SEARCH_SECONDS,
  waitingCrowd,
} from '@product/game-matchmaking-client/waiting-help-view';
import { games } from '@product/game-ui-client/fixtures/game-ids';
import { cleanup, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { mountScreen } from './matchmaking-screen-fixture';

afterEach(cleanup);

const stats = (searchingAt?: { timeControl: string; searching: number }[]) => ({
  onlinePlayers: 5,
  searchingInGame:
    searchingAt?.reduce((sum, queue) => sum + queue.searching, 0) ?? 3,
  activeGames: 0,
  typicalWaitSeconds: null,
  searchingAt,
});

test('the people waiting are counted without the person who asks', () => {
  expect(waitingCrowd(null, '5+0')).toBeNull();
  expect(
    waitingCrowd(stats([{ timeControl: '5+0', searching: 1 }]), '5+0')
  ).toEqual({ others: 0, here: 0 });
  expect(
    waitingCrowd(
      stats([
        { timeControl: '5+0', searching: 1 },
        { timeControl: '10+0', searching: 2 },
      ]),
      '5+0'
    )
  ).toEqual({ others: 2, here: 0 });
  expect(
    waitingCrowd(stats([{ timeControl: '10+0', searching: 1 }]), '5+0')
  ).toEqual({ others: 1, here: 0 });
  expect(waitingCrowd(stats(), '5+0')).toEqual({ others: 2, here: null });
});

const SEARCH = {
  players: 2,
  gameName: 'Connect Four',
  gameId: games.connectFour,
  timeControl: '5+0',
  seconds: SLOW_SEARCH_SECONDS - 1,
} as const;

test('half a minute into a search the same line says why it is slow', () => {
  const said = () =>
    screen.getByTestId('multiplayer-waiting-outlook').textContent;
  const view = mountScreen({
    stage: 'searching',
    props: { search: SEARCH, waitingCrowd: { others: 0, here: 0 } },
  });
  const line = screen.getByTestId('multiplayer-waiting-outlook');
  const initialSpan = line.querySelector('span');
  expect(initialSpan).toBeTruthy();
  expect(said()).toContain('as soon as an opponent is found');
  view.set({ search: { ...SEARCH, seconds: SLOW_SEARCH_SECONDS } });
  expect(said()).toBe(
    'Nobody else is looking for this game with your settings. The search goes on until you stop it.'
  );
  expect(screen.getByTestId('multiplayer-waiting-outlook')).toBe(line);
  const slowSpan = line.querySelector('span');
  expect(slowSpan).toBeTruthy();
  expect(slowSpan).not.toBe(initialSpan);
  view.set({ search: { ...SEARCH, seconds: SLOW_SEARCH_SECONDS + 1 } });
  expect(line.querySelector('span')).toBe(slowSpan);
  view.set({ waitingCrowd: { others: 2, here: 0 } });
  expect(said()).toContain(
    'Nobody else is looking at this clock with your settings.'
  );
  const clockSpan = line.querySelector('span');
  expect(clockSpan).toBeTruthy();
  expect(clockSpan).not.toBe(slowSpan);
  view.set({ waitingCrowd: { others: 2, here: 1 } });
  expect(said()).toContain('nobody close to your rating yet');
  view.set({ waitingCrowd: { others: 2, here: null } });
  expect(said()).toContain('This is taking a while.');
  view.set({
    search: { ...SEARCH, players: 4, seconds: 60 },
    waitingCrowd: { others: 2, here: 2 },
  });
  expect(said()).toContain('3 of 4 players are here.');
});

test('why a search is slow is read before the live numbers', () => {
  mountScreen({
    stage: 'searching',
    props: {
      search: { ...SEARCH, seconds: SLOW_SEARCH_SECONDS },
      searchStats: stats(),
    },
  });
  expect(
    screen
      .getByTestId('multiplayer-waiting-outlook')
      .compareDocumentPosition(screen.getByTestId('multiplayer-search-stats'))
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

test('the other clock is available without practice controls', () => {
  const choose = mock(() => Promise.resolve());
  mountScreen({
    stage: 'searching',
    props: {
      search: { ...SEARCH, seconds: 0 },
      waitingHelp: {
        otherClock: { name: '10+0', searching: 1, choose },
      },
    },
  });
  screen.getByTestId('multiplayer-while-waiting').click();
  flush();
  expect(screen.getByTestId('multiplayer-other-clock').textContent).toContain(
    'Search at 10+0 instead'
  );
  expect(screen.queryByTestId('multiplayer-practice')).toBeNull();
  screen.getByTestId('multiplayer-other-clock').click();
  flush();
  expect(choose).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('multiplayer-waiting')).toBeVisible();
});

test('a clock offer stays open through count updates but closes when replaced or withdrawn', () => {
  const offer = (name: string, searching = 1) => ({
    otherClock: { name, searching, choose: () => Promise.resolve() },
  });
  const view = mountScreen({
    stage: 'searching',
    props: { search: SEARCH, waitingHelp: offer('10+0') },
  });
  const clocks = () => screen.getByTestId('multiplayer-while-waiting');
  clocks().click();
  flush();
  expect(screen.getByRole('dialog')).toBeVisible();
  view.set({ waitingHelp: offer('10+0', 2) });
  expect(screen.getByRole('dialog')).toHaveTextContent('2 players are looking');
  view.set({ waitingHelp: offer('3+2') });
  expect(screen.queryByRole('dialog')).toBeNull();
  clocks().click();
  flush();
  expect(screen.getByRole('dialog')).toBeVisible();
  view.set({ waitingHelp: {} });
  expect(screen.queryByRole('dialog')).toBeNull();
  view.set({ waitingHelp: offer('3+2') });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(clocks()).toHaveTextContent('3+2');
  expect(clocks()).toHaveAttribute('aria-haspopup', 'dialog');
});

test('a search with nothing to offer has no extra actions', () => {
  mountScreen({
    stage: 'searching',
    props: { search: SEARCH, waitingHelp: {} },
  });
  expect(screen.queryByTestId('multiplayer-while-waiting')).toBeNull();
  expect(screen.queryByTestId('multiplayer-stop')).toBeNull();
});

test.each(['casual', 'rated'] as const)(
  'changing a %s search requires a second, informed choice',
  (stakes) => {
    const choose = mock(() => Promise.resolve());
    const target = stakes === 'rated' ? 'casual' : 'rated';
    const view = mountScreen({
      stage: 'searching',
      props: {
        search: { ...SEARCH, stakes },
        waitingHelp: { otherStakes: { stakes: target, searching: 1, choose } },
      },
    });
    expect(screen.getByTestId('multiplayer-stakes-shown')).toHaveTextContent(
      new RegExp(stakes, 'i')
    );
    const open = () => {
      screen.getByTestId('multiplayer-while-waiting').click();
      flush();
    };
    open();
    expect(screen.getByRole('dialog')).toHaveTextContent(
      target === 'rated' ? 'counts toward your rating' : 'rating stays the same'
    );
    expect(screen.getByRole('dialog')).toHaveTextContent('1 player is looking');
    screen.getByTestId('multiplayer-while-waiting-close').click();
    flush();
    expect(choose).not.toHaveBeenCalled();
    open();
    screen.getByTestId('multiplayer-other-stakes').click();
    flush();
    expect(choose).toHaveBeenCalledTimes(1);
    view.set({ search: { ...SEARCH, watching: true } });
    expect(screen.queryByTestId('multiplayer-while-waiting')).toBeNull();
  }
);
