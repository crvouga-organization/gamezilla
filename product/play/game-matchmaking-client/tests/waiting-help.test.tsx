import { afterEach, expect, mock, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  createTurnGames,
  type GameBots,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { IdProvider } from '@platform/uuid-client/solid';
import {
  PRACTICE_ANSWER_MS,
  useWaitingPractice,
} from '@product/game-matchmaking-client/use-waiting-practice';
import {
  SLOW_SEARCH_SECONDS,
  waitingCrowd,
} from '@product/game-matchmaking-client/waiting-help-view';
import { games } from '@product/game-ui-client/fixtures/game-ids';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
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
    'Nobody else is looking for this game right now. The search goes on until you stop it.'
  );
  expect(screen.getByTestId('multiplayer-waiting-outlook')).toBe(line);
  const slowSpan = line.querySelector('span');
  expect(slowSpan).toBeTruthy();
  expect(slowSpan).not.toBe(initialSpan);
  view.set({ search: { ...SEARCH, seconds: SLOW_SEARCH_SECONDS + 1 } });
  expect(line.querySelector('span')).toBe(slowSpan);
  view.set({ waitingCrowd: { others: 2, here: 0 } });
  expect(said()).toContain('Nobody else is looking at this clock right now.');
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

test('what fills the wait is one press away from the first second, and never stops the search', () => {
  const start = mock(() => undefined);
  const choose = mock(() => Promise.resolve());
  mountScreen({
    stage: 'searching',
    props: {
      search: { ...SEARCH, seconds: 0 },
      waitingHelp: {
        practice: { standing: null, start, stop: () => undefined },
        otherClock: { name: '10+0', searching: 1, choose },
      },
    },
  });
  screen.getByTestId('multiplayer-while-waiting').click();
  flush();
  expect(screen.getByTestId('multiplayer-other-clock').textContent).toContain(
    'Search at 10+0 instead'
  );
  screen.getByTestId('multiplayer-practice').click();
  flush();
  expect(start).toHaveBeenCalledTimes(1);
  screen.getByTestId('multiplayer-while-waiting').click();
  flush();
  screen.getByTestId('multiplayer-other-clock').click();
  flush();
  expect(choose).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('multiplayer-waiting')).toBeVisible();
});

test('a search with nothing to offer has no extra actions', () => {
  mountScreen({
    stage: 'searching',
    props: { search: SEARCH, waitingHelp: {} },
  });
  expect(screen.queryByTestId('multiplayer-while-waiting')).toBeNull();
  expect(screen.queryByTestId('multiplayer-stop')).toBeNull();
});

const STONES: GameRules = {
  id: 'stones',
  recognizes: (position) => position.startsWith('stones:'),
  initial: () => 'stones:3',
  play: (position, action, history) => {
    const left = Number(position.slice('stones:'.length)) - 1;
    if (action !== 'take' || left < 0) return null;
    const mover = left % 2 === 0 ? 'white' : 'black';
    return {
      position: `stones:${String(left)}`,
      history: `${history}t`,
      turn: mover === 'white' ? 'black' : 'white',
      label: 'take',
      winner: left === 0 ? mover : null,
      reason: null,
    };
  },
  replay: () => '',
  legal: () => ['take'],
  canWin: () => true,
  moves: () => [],
};
function practiceGames(bots: GameBots) {
  return createTurnGames([
    {
      rules: STONES,
      capabilities: {
        'vs-bot': { bots },
        matchmaking: {
          namespace: 'stones/',
          notice: { side: (side) => side, ending: () => undefined },
        },
        history: { record: () => '' },
      },
    },
  ]);
}

function mountPractice(
  bots: GameBots = { difficulties: ['easy'], choose: () => 'take' }
) {
  const turnGames = practiceGames(bots);
  const time = createHarnessClock();
  const [search, setSearch] = createSignal<{
    id: string;
    control: string;
  } | null>({ id: 'first', control: 'stones/play' });
  let practice: ReturnType<typeof useWaitingPractice> | undefined;
  function Setup() {
    practice = useWaitingPractice(search);
    return null;
  }
  render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => 'id'} random={() => 0.5}>
        <TurnGamesProvider rules={turnGames} presentations={[]}>
          <Setup />
        </TurnGamesProvider>
      </IdProvider>
    </ClockProvider>
  ));
  flush();
  if (practice === undefined) throw new Error('Setup failed to mount');
  const act = (change: () => void) => {
    change();
    flush();
  };
  return {
    practice,
    act,
    search: (next: string | null) =>
      act(() =>
        setSearch(next === null ? null : { id: next, control: 'stones/play' })
      ),
    pass: (ms: number) => act(() => time.clock.advance(ms)),
  };
}

test('the computer answers a practice move after a moment, up to the end', () => {
  const { practice, act, pass } = mountPractice();
  expect(practice.offered()).toBe(true);
  expect(practice.standing()).toBeNull();
  act(practice.start);
  expect(practice.standing()).toBe('mine');
  act(() => practice.play('jump'));
  expect(practice.game()?.position).toBe('stones:3');
  expect(practice.syncKey()).toBe(1);
  act(() => practice.play('take'));
  expect(practice.standing()).toBe('theirs');
  act(() => practice.play('take'));
  expect(practice.game()?.position).toBe('stones:2');
  pass(PRACTICE_ANSWER_MS - 1);
  expect(practice.standing()).toBe('theirs');
  pass(1);
  expect(practice.game()?.position).toBe('stones:1');
  act(() => practice.play('take'));
  expect(practice.standing()).toBe('won');
  act(practice.start);
  expect(practice.game()?.position).toBe('stones:3');
  act(practice.stop);
  expect(practice.game()).toBeNull();
});

test('practice ends with the search it filled', () => {
  const { practice, act, search, pass } = mountPractice();
  act(practice.start);
  act(() => practice.play('take'));
  search(null);
  expect(practice.game()).toBeNull();
  expect(practice.offered()).toBe(false);
  pass(PRACTICE_ANSWER_MS * 2);
  search('second');
  expect(practice.game()).toBeNull();
  expect(practice.offered()).toBe(true);
});

test('practice uses the scheduled bot and discards replies after matchmaking switches', () => {
  const choose = mock(() => 'take');
  const stop = mock();
  const replies: ((action: string | null) => void)[] = [];
  const { practice, act, pass, search } = mountPractice({
    difficulties: ['easy'],
    choose,
    search(turn, done) {
      expect(turn.position).toBe('stones:2');
      replies.push(done);
      return stop;
    },
  });
  function begin() {
    act(practice.start);
    act(() => practice.play('take'));
    pass(PRACTICE_ANSWER_MS);
  }
  begin();
  expect(replies).toHaveLength(1);
  expect(practice.standing()).toBe('theirs');
  search('second');
  expect(stop).toHaveBeenCalledTimes(1);
  begin();
  act(() => replies[0]?.('take'));
  expect(practice.standing()).toBe('theirs');
  act(() => replies[1]?.('take'));
  expect(practice.standing()).toBe('mine');
  expect(choose).not.toHaveBeenCalled();
  begin();
  act(() => replies[2]?.(null));
  expect(practice.standing()).toBe('mine');
  expect(choose).toHaveBeenCalledTimes(1);
});
