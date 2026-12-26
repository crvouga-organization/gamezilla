import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  createHistoryControls,
  type GameHistoryRow,
  GameHistoryScreenView,
} from '@product/game-session-client/game-history-screen-view';
import {
  explorePosition,
  historyPositionIndex,
} from '@product/game-session-client/history-explorer';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

import { replayHost } from './replay-host';
import { fixtureRules } from './review-fixture';

afterEach(cleanup);

function row(
  id: string,
  notation: string[],
  outcome: GameHistoryRow['outcome'],
  key: string
): GameHistoryRow {
  return {
    id,
    notation,
    outcome,
    side: 'White',
    players: [],
    label: '',
    endedAt: null,
    positionKey: (ply) => (ply === 3 ? key : undefined),
  };
}

function mount(
  width: number,
  extra: readonly GameHistoryRow[] = [],
  clock = createHarnessClock()
) {
  const alternative = ['g3', 'd5', 'Nf3', 'c5'];
  const records = [
    ...extra,
    row('original', ['Nf3', 'd5', 'g3', 'Nf6'], 'won', 'shared'),
    row('other order', alternative, 'lost', 'shared'),
    { ...row('another side', alternative, 'won', 'shared'), side: 'Black' },
    row('unrelated', ['g3', 'e5', 'Nf3', 'h5'], 'draw', 'different'),
    row('watched', alternative, null, 'shared'),
    row('aborted', alternative, 'cancelled', 'shared'),
    row('ended', alternative.slice(0, 3), 'draw', 'shared'),
  ];
  return mountRows(width, records, clock).opened;
}

function mountRows(
  width: number,
  initial: readonly GameHistoryRow[],
  clock = createHarnessClock()
) {
  const opened: string[] = [];
  const [records, replace] = createSignal(initial);
  const controls = createHistoryControls();
  renderWithI18n(() => (
    <ClockProvider clock={clock.clock} timers={clock.timers}>
      <TaskContext scope="content" viewport={{ width, height: 700 }}>
        <GameHistoryScreenView
          controls={controls}
          records={records()}
          statistics={{ wins: 2, losses: 1, draws: 2 }}
          loading={false}
          onSelect={(id, ply) => opened.push(id + '@' + ply)}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return {
    opened,
    explore: (id: string, ply: number) =>
      explorePosition(records(), id, ply, controls.onLine),
    refresh(next: readonly GameHistoryRow[]) {
      replace(next);
      flush();
    },
    advance(ticks: number) {
      for (let i = 0; i < ticks; i++) clock.clock.advance(1);
      flush();
    },
  };
}

function choose(...labels: string[]) {
  for (const label of labels) {
    fireEvent.click(
      screen.queryByRole('button', { name: label }) ?? screen.getByText(label)
    );
    flush();
  }
}
for (const width of [320, 1280])
  test(
    'compare other move orders, choose a reply and return to the original games at ' +
      width,
    () => {
      const opened = mount(width);
      choose('History menu', 'Explore moves', 'White', 'Nf3', 'd5', 'g3');
      expect(screen.getAllByTestId('game-history-record')).toHaveLength(1);
      choose('Include other move orders');
      expect(screen.getAllByTestId('game-history-record')).toHaveLength(3);
      expect(screen.getAllByTestId('history-continuation')).toHaveLength(2);
      choose('c5');
      fireEvent.click(screen.getByTestId('game-history-record'));
      expect(opened).toEqual(['other order@4']);
      choose('Previous move', 'Exact move order');
      expect(screen.queryByText('c5')).toBeNull();
      fireEvent.click(screen.getByTestId('game-history-record'));
      expect(opened).toEqual(['other order@4', 'original@3']);
    }
  );

test('position reads are lazy and cached and never infer a match from missing or unreadable boards', () => {
  let reads = 0;
  const key = (position: string) => {
    reads++;
    if (position === 'bad') throw new Error('invalid position');
    return position;
  };
  const moves = [{ after: 'board' }, { after: 'bad' }];
  expect(historyPositionIndex(undefined, moves)).toBeUndefined();
  const index = historyPositionIndex(key, moves);
  expect(reads).toBe(0);
  expect(index?.(1)).toBe('board');
  expect(index?.(1)).toBe('board');
  expect(reads).toBe(1);
  expect(index?.(2)).toBeUndefined();
  expect(index?.(3)).toBeUndefined();
});

test('position comparisons survive search changes and exclude unreadable boards and other formats', () => {
  const moves = ['Nf3', 'd5', 'g3', 'Nf6'];
  const opened = mount(375, [
    {
      ...row('unreadable', moves, 'lost', 'shared'),
      positionKey: () => undefined,
    },
    { ...row('other format', moves, 'lost', 'shared'), variant: 'Alternate' },
  ]);
  const search = (value: string) => {
    fireEvent.input(screen.getByLabelText('Search game history'), {
      target: { value },
    });
    flush();
  };
  choose('History menu', 'Explore moves', 'White', 'Nf3', 'd5', 'g3');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(2);
  choose('Include other move orders');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(3);
  search('c5');
  expect(screen.getAllByTestId('history-continuation')).toHaveLength(1);
  fireEvent.click(screen.getByTestId('game-history-record'));
  expect(opened).toEqual(['other order@3']);
  search('Alternate');
  expect(screen.queryByTestId('game-history-record')).toBeNull();
  expect(screen.queryByTestId('history-continuation')).toBeNull();
  search('');
  expect(screen.getAllByTestId('history-continuation')).toHaveLength(2);
  choose('Exact move order');
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(2);
});

function repeated(plies: number[], moves: string[], id = 'repeat') {
  return {
    ...row(id, moves, 'lost', 'other'),
    positionKey: (ply: number) => (plies.includes(ply) ? 'shared' : undefined),
  };
}

for (const width of [320, 1280])
  test(
    'scan all moves and replay the actual reply from a repeated position at ' +
      width,
    () => {
      const opened = mount(width, [
        repeated(
          [1, 5, 9],
          ['a', 'b', 'c', 'd', 'e', 'b', 'f', 'g', 'h', 'j', 'k']
        ),
        repeated([2], ['x', 'y', 'b'], 'early'),
        { ...repeated([1], ['a', 'wrong'], 'wrong'), side: 'Black' },
      ]);
      choose(
        'History menu',
        'Explore moves',
        'White',
        'Nf3',
        'd5',
        'g3',
        'Include other move orders',
        'Find at any move'
      );
      expect(screen.getAllByTestId('game-history-record')).toHaveLength(5);
      const groups = screen.getAllByTestId('history-continuation');
      expect(groups).toHaveLength(4);
      expect(groups[0]?.textContent).toContain('2 losses');
      choose('b');
      expect(screen.getAllByTestId('game-history-record')).toHaveLength(2);
      choose('f');
      fireEvent.click(screen.getByTestId('game-history-record'));
      expect(opened).toEqual(['repeat@7']);
      choose('Previous move', 'Previous move', 'j', 'k');
      fireEvent.click(screen.getByTestId('game-history-record'));
      expect(opened).toEqual(['repeat@7', 'repeat@11']);
      choose('Previous move', 'Previous move', 'Only move 3');
      expect(screen.getAllByTestId('game-history-record')).toHaveLength(3);
      expect(screen.queryByText('j')).toBeNull();
    }
  );

test('large position searches yield, cancel on changing scope and never link a stale result', () => {
  const time = createHarnessClock();
  let reads = 0;
  const late = {
    ...repeated(
      [],
      Array.from({ length: 640 }, (_, i) => (i === 630 ? 'reply' : 'wait'))
    ),
    positionKey: (ply: number) => {
      reads++;
      return ply === 630 ? 'shared' : undefined;
    },
  };
  const opened = mount(375, [late], time);
  choose(
    'History menu',
    'Explore moves',
    'White',
    'Nf3',
    'd5',
    'g3',
    'Include other move orders',
    'Find at any move'
  );
  expect(screen.getByText('Searching loaded positions…')).toBeTruthy();
  expect(screen.queryByTestId('game-history-record')).toBeNull();
  expect(reads).toBeLessThan(640);
  choose('Only move 3');
  const stopped = reads;
  time.clock.advance(100);
  flush();
  expect(reads).toBe(stopped);
  expect(screen.queryByText('reply')).toBeNull();
  choose('Find at any move');
  for (let i = 0; i < 8; i++) time.clock.advance(1);
  flush();
  choose('reply');
  fireEvent.click(screen.getByTestId('game-history-record'));
  expect(opened).toEqual(['repeat@631']);
});

function indexed(
  id: string,
  start: string | undefined,
  notation: string[],
  repeatedAt: readonly number[] = []
): GameHistoryRow {
  const moves = notation.map((_, index) => ({
    ...(index === 0 && start !== undefined ? { before: start } : {}),
    after: repeatedAt.includes(index + 1) ? 'shared' : 'other',
  }));
  return {
    ...row(id, notation, 'won', ''),
    positionKey: historyPositionIndex((board) => {
      if (board === 'bad') throw new Error('Unreadable board');
      return board;
    }, moves),
  };
}

function openMatch() {
  fireEvent.click(screen.getByTestId('game-history-record'));
  flush();
}

test('the opening uses the first board, never the next move or an unreadable starting position', () => {
  const origin = indexed('origin', 'shared', ['e4', 'e5', 'Nf3'], [2]);
  const { opened, explore } = mountRows(320, [
    origin,
    indexed('missing', undefined, ['g3', 'd5'], [1]),
    indexed('empty', '', ['d4']),
    indexed('broken', 'bad', ['c4']),
    indexed('elsewhere', 'other', ['b4']),
    { ...origin, id: 'opponent', side: 'Black' },
    { ...origin, id: 'alternate', variant: 'Other format' },
  ]);
  for (const id of ['missing', 'empty', 'broken'])
    expect(explore(id, 0)).toBeUndefined();
  for (const ply of [-1, 0.5, 4, Number.NaN])
    expect(explore('origin', ply)).toBeUndefined();
  const start = explore('origin', 0);
  if (!start) throw new Error('Missing opening position');
  start();
  flush();
  expect(screen.getByTestId('game-history-record')).toHaveTextContent('Start');
  expect(screen.getByTestId('history-continuation')).toHaveTextContent('e4');
  openMatch();
  choose('e4');
  openMatch();
  choose('Previous move', 'Find at any move');
  const matches = screen.getAllByTestId('game-history-record');
  expect(matches).toHaveLength(2);
  const opening = matches.find((match) => match.textContent?.includes('Start'));
  if (!opening)
    throw new Error('Repeated game did not start at its first match');
  fireEvent.click(opening);
  expect(screen.queryByText('g3')).toBeNull();
  choose('d5');
  openMatch();
  choose('Previous move', 'Nf3');
  openMatch();
  choose('Previous move', 'Starting positions only');
  openMatch();
  expect(opened).toEqual([
    'origin@0',
    'origin@1',
    'origin@0',
    'missing@2',
    'origin@3',
    'origin@0',
  ]);
});

test('replacing records during an opening scan cancels old reads and replays only the refreshed visit', () => {
  const old = indexed('same', 'shared', [
    'old reply',
    ...Array<string>(512).fill('hold'),
  ]);
  let reads = 0;
  const archive = mountRows(375, [
    {
      ...old,
      positionKey: (ply) => {
        reads++;
        return old.positionKey?.(ply);
      },
    },
  ]);
  archive.explore('same', 0)?.();
  flush();
  choose('Find at any move');
  archive.advance(1);
  expect(reads).toBeGreaterThan(128);
  expect(reads).toBeLessThan(512);
  const stopped = reads;
  const replacement = indexed(
    'same',
    'other',
    [...Array<string>(512).fill('wait'), 'new reply'],
    [512]
  );
  archive.refresh([replacement]);
  archive.advance(3);
  expect(screen.getByText('Searching loaded positions…')).toBeVisible();
  expect(screen.queryByTestId('game-history-record')).toBeNull();
  expect(screen.queryByTestId('history-continuation')).toBeNull();
  archive.advance(4);
  expect(reads).toBe(stopped);
  expect(screen.getByTestId('game-history-record')).toHaveTextContent(
    'Move 512'
  );
  expect(screen.getByTestId('history-continuation')).toHaveTextContent(
    'new reply'
  );
  openMatch();
  choose('new reply');
  openMatch();
  choose('Previous move');
  archive.refresh([
    indexed('same', 'other', Array<string>(256).fill('unrelated')),
  ]);
  expect(screen.queryByTestId('game-history-record')).toBeNull();
  expect(screen.queryByText('new reply')).toBeNull();
  archive.advance(4);
  expect(
    screen.getByText('No loaded games match this line and search.')
  ).toBeVisible();
  expect(screen.queryByTestId('game-history-record')).toBeNull();
  expect(archive.opened).toEqual(['same@512', 'same@513']);
});

test('repeated position searches reuse completed scans across row wrappers', () => {
  let reads = 0;
  const record = indexed('same', 'shared', Array<string>(256).fill('wait'));
  const positionKey = (ply: number) => {
    reads++;
    return record.positionKey?.(ply);
  };
  const archive = mountRows(375, [{ ...record, positionKey }]);
  archive.explore('same', 0)?.();
  flush();
  choose('Find at any move');
  archive.advance(4);
  const complete = reads;
  expect(complete).toBeGreaterThan(256);
  archive.refresh([{ ...record, positionKey }]);
  expect(screen.queryByText('Searching loaded positions…')).toBeNull();
  expect(reads).toBe(complete);
  openMatch();
  expect(archive.opened).toEqual(['same@0']);
});

function remoteHistory() {
  const remote = mock((board: string) => board);
  const local = mock((board: string) => board);
  const host = replayHost(
    createTurnGames([
      {
        rules: fixtureRules,
        capabilities: { history: { record: () => '', positionKey: remote } },
      },
    ])
  );
  function game(id: string, notation: string[], returns: number[] = []) {
    const moves = notation.map((_, i) => ({
      before: 'shared',
      after: returns.includes(i + 1) ? 'shared' : 'other',
    }));
    return {
      ...row(id, notation, 'won', ''),
      positionKey: historyPositionIndex(local, moves, fixtureRules.id),
    };
  }
  return { host, game, local, remote };
}

test('a corrected line cancels the worker, groups repeated replies and reuses visits for a later suffix', async () => {
  const { host, game, local, remote } = remoteHistory();
  try {
    const archive = mountRows(375, [game('same', ['old'])]);
    archive.explore('same', 0)?.();
    flush();
    expect(host.sent).toHaveLength(1);
    await host.deliver();
    const corrected = game('same', ['a', 'b', 'a', 'c', 'd'], [2, 4]);
    archive.refresh([corrected, { ...corrected, id: 'other', side: 'Black' }]);
    expect(host.closed()).toBe(1);
    expect(screen.queryByTestId('game-history-record')).toBeNull();
    await host.drain();
    expect(screen.queryByText('old')).toBeNull();
    expect(screen.getByTestId('history-continuation')).toHaveTextContent('a');
    choose('Find at any move');
    await host.drain();
    expect(screen.getAllByTestId('history-continuation')).toHaveLength(2);
    expect(screen.getByText('a').closest('[data-testid]')).toHaveTextContent(
      '1 win'
    );
    expect(host.sent.at(-1)).toEqual({
      kind: 'continuations',
      key: 'shared',
      start: null,
      suffix: [],
      games: [
        {
          gameId: fixtureRules.id,
          outcome: 'won',
          notation: corrected.notation,
          positions: ['shared', 'other', 'shared', 'other', 'shared', 'other'],
        },
      ],
    });
    const reads = remote.mock.calls.length;
    choose('a', 'c');
    openMatch();
    expect(archive.opened).toEqual(['same@4']);
    expect(remote.mock.calls).toHaveLength(reads);
    expect(local).toHaveBeenCalledTimes(1);
    expect(host.closed()).toBe(3);
  } finally {
    host.uninstall();
  }
});

test('worker loss after a page counts its replies once and resumes locally at the next game', async () => {
  const { host, game, local } = remoteHistory();
  try {
    const rows = Array.from({ length: 70 }, (_, i) =>
      game(String(i), ['reply'])
    );
    const archive = mountRows(375, rows);
    archive.explore('0', 0)?.();
    flush();
    for (let i = 0; i < 5 && host.sent.length < 2; i++) await host.deliver();
    expect(host.sent).toHaveLength(2);
    host.fail();
    await host.drain();
    expect(local).toHaveBeenCalledTimes(7);
    expect(screen.getByTestId('history-continuation')).toHaveTextContent(
      '70 wins'
    );
    expect(host.closed()).toBe(1);
  } finally {
    host.uninstall();
  }
});
