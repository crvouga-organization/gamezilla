import { expect, test } from 'bun:test';
import type {
  GameHistoryPlayer,
  GameHistoryRow,
} from '@product/game-session-client/game-history-screen-view';
import { performanceGroups } from '@product/game-session-client/history-performance';

function player(person: string, rating: string | null): GameHistoryPlayer {
  return { person, plainName: person, rating, local: false, bot: false };
}

function game(
  id: string,
  outcome: GameHistoryRow['outcome'],
  ...players: GameHistoryPlayer[]
): GameHistoryRow {
  return {
    id,
    outcome,
    players,
    endedAt: null,
    label: 'Resignation',
    side: 'Blue',
    clock: '5+3',
  };
}

const red = player('Ada', '999');
const white = player('Ben', '1599');
const black = player('Cleo', '1400');

test('four-seat results count once at the strongest opponent’s rating, keeping review order', () => {
  const win = game('1', 'won', red, white, black);
  const loss = game('2', 'lost', white, black, red);
  const draw = game('3', 'draw', red, black, player('Dee', '1600'));
  const { choices, games } = performanceGroups(
    [
      win,
      draw,
      game('4', 'cancelled', red, white, black),
      loss,
      game('5', null, red, white, black, player('Eve', '2000')),
    ],
    'opponent'
  );
  expect(choices).toEqual([
    { label: '1400–1599', count: 2, won: 1, lost: 1, draw: 0 },
    { label: '1600–1799', count: 1, won: 0, lost: 0, draw: 1 },
  ]);
  expect(games.get('1400–1599')).toEqual([win, loss]);
  expect(games.get('1600–1799')).toEqual([draw]);
});

test('a lower provisional rating, missing seats and malformed ratings prevent a settled rating band', () => {
  const provisional = game('1', 'won', red, white, player('Dee', '1200?'));
  const missing = game('2', 'draw', red, white, player('Dee', null));
  const invalid = game('3', 'lost', player('Dee', '1450xyz'));
  const empty = game('4', 'lost');
  const { games } = performanceGroups(
    [provisional, missing, invalid, empty],
    'opponent'
  );
  expect(games.get('Provisional rating')).toEqual([provisional]);
  expect(games.get('Rating unavailable')).toEqual([missing, invalid, empty]);
});

test('bot-only, mixed human and bot, and same-device opponents have separate results', () => {
  const bot = { ...player('', null), bot: true };
  const local = { ...player('', null), local: true };
  const bots = game('1', 'won', bot, bot, bot);
  const mixed = game('2', 'lost', red, bot, black);
  const device = game('3', 'draw', local);
  const { games } = performanceGroups([bots, mixed, device], 'opponent');
  expect(games.get('Bot')).toEqual([bots]);
  expect(games.get('Players and bots')).toEqual([mixed]);
  expect(games.get('On this device')).toEqual([device]);
});

test('missing side, ending and clock stay reviewable even without notation', () => {
  const known = game('1', 'won', red);
  const unknown = {
    ...game('2', 'draw', red),
    side: undefined,
    clock: undefined,
    label: '',
  };
  for (const [dimension, label] of [
    ['side', 'Unspecified side'],
    ['ending', 'Other ending'],
    ['clock', 'No clock recorded'],
  ] as const) {
    const grouped = performanceGroups([known, unknown], dimension);
    expect(grouped.games.get(label)).toEqual([unknown]);
  }
});

test('compare formats across seats or compare seats across formats', () => {
  const first = {
    ...game('1', 'won', red),
    side: 'East',
    variant: 'Spot',
  };
  const second = {
    ...game('2', 'lost', red),
    side: 'West',
    variant: 'Spot',
  };
  const third = {
    ...game('3', 'draw', red),
    side: 'East',
    variant: 'Classic',
  };
  const rows = [first, second, third];
  expect(performanceGroups(rows, 'format').games.get('Spot')).toEqual([
    first,
    second,
  ]);
  expect(performanceGroups(rows, 'side').games.get('East')).toEqual([
    first,
    third,
  ]);
});

test('games without a named variant are compared as standard, apart from unreadable ones', () => {
  const chess960 = { ...game('1', 'won', red), variant: 'Chess960' };
  const standard = game('2', 'lost', red);
  const unreadable = { ...game('3', 'draw', red), variant: '' };
  const { games } = performanceGroups(
    [chess960, standard, unreadable],
    'format'
  );
  expect(Object.fromEntries(games)).toEqual({
    Chess960: [chess960],
    Standard: [standard],
    'Unknown format': [unreadable],
  });
});

test('all opposing seat orders retain the same rating group and matched replay move across formats', () => {
  for (const [third, band] of [
    [black, '1400–1599'],
    [player('Cleo', '1400?'), 'Provisional rating'],
    [player('Cleo', null), 'Rating unavailable'],
  ] as const) {
    const seats = [
      [red, white, third],
      [red, third, white],
      [white, red, third],
      [white, third, red],
      [third, red, white],
      [third, white, red],
    ];
    const rows = seats.map((players, i) => ({
      ...game(String(i), i % 2 ? 'lost' : 'won', ...players),
      variant: i % 2 ? 'Spot' : 'Classic',
      matchingPly: i + 1,
    }));
    const { choices, games } = performanceGroups(rows, 'opponent');
    expect(choices).toEqual([
      { label: band, count: 6, won: 3, lost: 3, draw: 0 },
    ]);
    expect(games.get(band)).toEqual(rows);
  }
});

test('multi-seat games count once per person without confusing names, bots or watched results', () => {
  const shared = game('1', 'won', red, white, black);
  const tie = game('2', 'draw', white, { ...red, bot: true });
  const loss = game('3', 'lost', black, black, { ...white, local: true });
  const rows = [
    shared,
    tie,
    loss,
    game('4', null, red),
    game('5', 'cancelled', red),
    game('6', 'team', white),
    game('7', 'won', player('', null)),
  ];
  const names = new Map([
    ['Ada', 'Alex'],
    ['Ben', 'Alex'],
  ]);
  const { choices, games } = performanceGroups(rows, 'player', names);
  expect(games.get('Ada')).toEqual([shared]);
  expect(games.get('Ben')).toEqual([shared, tie]);
  expect(games.get('Cleo')).toEqual([shared, loss]);
  expect(choices.map((x) => x.label)).toEqual(['Alex (2)', 'Player', 'Alex']);
  expect(choices.find((x) => x.key === 'Ben')).toMatchObject({
    won: 1,
    lost: 0,
    draw: 1,
  });
  expect(
    performanceGroups(rows, 'player').choices.map((x) => x.label)
  ).not.toContain('Cleo');
});
