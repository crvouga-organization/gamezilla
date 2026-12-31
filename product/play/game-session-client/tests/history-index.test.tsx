import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { envelope, localPorts } from '@platform/actor-shared/actor-protocol';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ScreenActivityContext } from '@platform/solid-context-client/screen-activity';
import {
  createHistoryControls,
  type GameHistoryRow,
} from '@product/game-session-client/game-history-screen-view';
import { historyMoveIndex } from '@product/game-session-client/history-notation';
import {
  historySearchNeedsNames,
  parseHistorySearch,
  useHistorySearch,
} from '@product/game-session-client/use-history-search';
import { createSignal, flush } from 'solid-js';
import type { LineIndex, MoveLine } from '../src/history-index';
import entry from '../src/history-index.actor';
import { prepareHistoryIndex } from '../src/use-history-index';

function actorHost() {
  const queue: (() => void)[] = [];
  const counts: number[] = [];
  let disconnect = () => {};
  const stop = installActorHost((name) => {
    if (name !== 'history-index') return null;
    const [client, worker] = localPorts((send) => queue.push(send));
    entry(worker);
    disconnect = worker.close;
    return {
      ...client,
      post(message) {
        const request = envelope(message);
        if (request?.kind === 'ask' && Array.isArray(request.data))
          counts.push(request.data.length);
        client.post(message);
      },
    };
  });
  async function turn() {
    for (const send of queue.splice(0)) send();
    for (let i = 0; i < 16; i++) await Promise.resolve();
    flush();
  }
  return { stop, counts, turn, fail: () => disconnect() };
}

function archive(): GameHistoryRow[] {
  return Array.from({ length: 200 }, (_, i) => ({
    id: String(i),
    players: [],
    outcome: 'draw',
    endedAt: null,
    label: '',
    notation: [...Array<string>(99).fill('Pass'), i === 1 ? 'a   word' : 'e4'],
  }));
}

test('large history builds one index across typing, preserves exact plies and reuses it for later searches', async () => {
  const host = actorHost();
  const { clock, timers } = createHarnessClock();
  const [query, search] = createSignal('a');
  const rows = archive();
  const seen: { find?: ReturnType<typeof useHistorySearch> } = {};
  function Probe() {
    seen.find = useHistorySearch(
      {
        controls: createHistoryControls(),
        loading: false,
        records: rows,
        onSelect() {},
        statistics: { wins: 0, losses: 0, draws: 200 },
      },
      query
    );
    return null;
  }
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Probe />
    </ClockProvider>
  ));
  try {
    expect(host.counts).toEqual([81]);
    expect(seen.find?.ready()).toBe(false);
    search('a word');
    flush();
    for (let i = 0; i < 10; i++) await host.turn();
    expect(host.counts).toEqual([81, 81, 38]);
    expect(seen.find?.ready()).toBe(true);
    expect(
      seen.find?.matches().map((row) => [row.id, row.matchingPly])
    ).toEqual([['1', 100]]);
    search('word');
    flush();
    expect(seen.find?.matches()).toHaveLength(0);
    search('e4');
    flush();
    expect(seen.find?.matches()).toHaveLength(199);
    expect(host.counts).toHaveLength(3);
  } finally {
    view.unmount();
    host.stop();
  }
});

test('an archive read again as new objects is indexed again and becomes ready', async () => {
  const host = actorHost();
  const { clock, timers } = createHarnessClock();
  const [records, replace] = createSignal(archive());
  const seen: { find?: ReturnType<typeof useHistorySearch> } = {};
  function Probe() {
    seen.find = useHistorySearch(
      {
        controls: createHistoryControls(),
        loading: false,
        get records() {
          return records();
        },
        onSelect() {},
        statistics: { wins: 0, losses: 0, draws: 200 },
      },
      () => 'a word'
    );
    return null;
  }
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Probe />
    </ClockProvider>
  ));
  const settle = async () => {
    for (let i = 0; i < 10; i++) await host.turn();
  };
  try {
    await host.turn();
    for (const when of ['during the first reading', 'after it']) {
      replace(archive());
      flush();
      await settle();
      expect([when, seen.find?.ready()]).toEqual([when, true]);
      expect(seen.find?.matches().map(({ id }) => id)).toEqual(['1']);
    }
  } finally {
    view.unmount();
    host.stop();
  }
});

function load(lines: readonly MoveLine[]) {
  const { timers, clock } = createHarnessClock();
  let finished = 0;
  const cache: LineIndex = new WeakMap();
  const cancel = prepareHistoryIndex({
    lines,
    cache,
    timers,
    now: clock.now,
    done: () => finished++,
  });
  return { cache, cancel, clock, finished: () => finished };
}

test('worker loss keeps completed pages, slices the rest and cancels stale work', async () => {
  const host = actorHost();
  try {
    const lines = Array.from({ length: 150 }, () => ['cafe\u0301  7', 'e4']);
    const job = load(lines);
    await host.turn();
    await host.turn();
    const first = lines[0];
    const last = lines.at(-1);
    if (!first || !last) throw new Error('missing sample');
    const earlier = job.cache.get(first);
    expect(earlier).toBeDefined();
    host.fail();
    await host.turn();
    expect(job.cache.has(last)).toBe(false);
    for (let i = 0; i < 6; i++) job.clock.advance(1);
    expect(job.finished()).toBe(1);
    expect(job.cache.get(first)).toBe(earlier);
    expect(historyMoveIndex(job.cache)(last)?.('café 7 e4')).toBe(2);
    job.cancel();
    const stale = load(lines);
    stale.cancel();
    await host.turn();
    stale.clock.advance(5);
    expect(stale.finished()).toBe(0);
    expect(stale.cache.has(first)).toBe(false);
  } finally {
    host.stop();
  }
});

test('calendar ranges match local days across months without reading player names or moves', () => {
  let projections = 0;
  const dates = [
    new Date(2024, 1, 29, 23, 59).toISOString(),
    new Date(2024, 2, 1, 0, 1).toISOString(),
    new Date(2024, 2, 2, 0, 1).toISOString(),
    'invalid',
    null,
  ];
  const rows = dates.map(
    (endedAt, i): GameHistoryRow => ({
      id: String(i),
      endedAt,
      outcome: 'draw',
      label: '',
      get players() {
        projections++;
        return [];
      },
      get notation() {
        projections++;
        return ['e4'];
      },
    })
  );
  const [query, search] = createSignal('2024-02..2024-03-01');
  const seen: { find?: ReturnType<typeof useHistorySearch> } = {};
  function Probe() {
    seen.find = useHistorySearch(
      {
        controls: createHistoryControls(),
        loading: false,
        records: rows,
        onSelect() {},
        statistics: { wins: 0, losses: 0, draws: rows.length },
      },
      query
    );
    return null;
  }
  const view = renderWithI18n(() => <Probe />);
  expect(seen.find?.matches().map((row) => row.id)).toEqual(['0', '1']);
  search('2024-02-29');
  flush();
  expect(seen.find?.matches().map((row) => row.id)).toEqual(['0']);
  search('2024-02-30');
  flush();
  expect(seen.find?.matches()).toEqual([]);
  expect(projections).toBe(0);
  view.unmount();
});

test('parsed criteria gate profile demand by query shape', () => {
  for (const query of [
    '2026-02',
    '2026-04-12..2026-04-12',
    '1422-',
    '1500-',
    '1600+',
    '1422..1623',
    '2026-04 1422-',
  ])
    expect(historySearchNeedsNames(parseHistorySearch(query))).toBe(false);
  for (const query of ['@Jordan', 'jordan', '2026-02 e4', '1600+ @jordan'])
    expect(historySearchNeedsNames(parseHistorySearch(query))).toBe(true);
  expect(historySearchNeedsNames(parseHistorySearch('2026-02'), true)).toBe(
    true
  );
  for (const query of [
    '2026',
    '2026-0',
    '2026-02-1',
    '16',
    '160',
    '1422..',
    '1422..1',
  ])
    expect(parseHistorySearch(query).incomplete).toBe(true);
  expect(parseHistorySearch('1500-').incomplete).toBe(false);
  expect(parseHistorySearch('1422..1623').incomplete).toBe(false);
});

test('rating-only searches filter on ratings without reading notation', () => {
  let notationReads = 0;
  const rows: GameHistoryRow[] = ['1422', '1600'].map((rating, i) => ({
    id: String(i),
    outcome: 'won',
    endedAt: null,
    label: '',
    players: [
      { person: `p${i}`, plainName: '', rating, bot: false, local: false },
    ],
    get notation() {
      notationReads++;
      return ['e4'];
    },
  }));
  const [query, search] = createSignal('1422-');
  const seen: { find?: ReturnType<typeof useHistorySearch> } = {};
  function Probe() {
    seen.find = useHistorySearch(
      {
        controls: createHistoryControls(),
        loading: false,
        records: rows,
        onSelect() {},
        statistics: { wins: 2, losses: 0, draws: 0 },
      },
      query
    );
    return null;
  }
  const view = renderWithI18n(() => <Probe />);
  expect(seen.find?.matches().map((row) => row.id)).toEqual(['0']);
  search('1600+');
  flush();
  expect(seen.find?.matches().map((row) => row.id)).toEqual(['1']);
  expect(notationReads).toBe(0);
  view.unmount();
});

test('unfinished numeric prefixes defer, then settle to literal searches', () => {
  const { clock, timers } = createHarnessClock();
  const rows: GameHistoryRow[] = [
    {
      id: '0',
      players: [],
      outcome: 'won',
      endedAt: new Date(2026, 1, 12).toISOString(),
      label: '',
      clock: '5+0',
      notation: ['e4'],
    },
  ];
  const [query, search] = createSignal('2026-02');
  const seen: { find?: ReturnType<typeof useHistorySearch> } = {};
  function Probe() {
    seen.find = useHistorySearch(
      {
        controls: createHistoryControls(),
        loading: false,
        records: rows,
        onSelect() {},
        statistics: { wins: 1, losses: 0, draws: 0 },
      },
      query
    );
    return null;
  }
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Probe />
    </ClockProvider>
  ));
  expect(seen.find?.matches().map((row) => row.id)).toEqual(['0']);
  search('2026-02-1');
  flush();
  expect(seen.find?.term()).toBe('2026-02');
  expect(seen.find?.matches().map((row) => row.id)).toEqual(['0']);
  clock.advance(300);
  flush();
  expect(seen.find?.term()).toBe('2026-02-1');
  expect(seen.find?.matches()).toEqual([]);
  search('16');
  flush();
  expect(seen.find?.term()).toBe('2026-02-1');
  clock.advance(300);
  flush();
  expect(seen.find?.term()).toBe('16');
  expect(seen.find?.matches()).toEqual([]);
  search('2026-02');
  flush();
  expect(seen.find?.matches().map((row) => row.id)).toEqual(['0']);
  view.unmount();
});

test('switching a pending large index to a date search cancels the actor work', async () => {
  const host = actorHost();
  const { clock, timers } = createHarnessClock();
  const [query, search] = createSignal('a');
  const rows = archive();
  const seen: { find?: ReturnType<typeof useHistorySearch> } = {};
  function Probe() {
    seen.find = useHistorySearch(
      {
        controls: createHistoryControls(),
        loading: false,
        records: rows,
        onSelect() {},
        statistics: { wins: 0, losses: 0, draws: 200 },
      },
      query
    );
    return null;
  }
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Probe />
    </ClockProvider>
  ));
  try {
    expect(host.counts).toEqual([81]);
    expect(seen.find?.ready()).toBe(false);
    search('2026-02');
    flush();
    expect(seen.find?.ready()).toBe(true);
    expect(seen.find?.matches()).toEqual([]);
    const frozen = host.counts.length;
    for (let i = 0; i < 5; i++) await host.turn();
    expect(host.counts).toHaveLength(frozen);
  } finally {
    view.unmount();
    host.stop();
  }
});

test('index work pauses while the screen is inactive and resumes when shown', async () => {
  const host = actorHost();
  const { clock, timers } = createHarnessClock();
  const [active, show] = createSignal(false);
  const [query] = createSignal('a');
  const rows = archive();
  const seen: { find?: ReturnType<typeof useHistorySearch> } = {};
  function Probe() {
    seen.find = useHistorySearch(
      {
        controls: createHistoryControls(),
        loading: false,
        records: rows,
        onSelect() {},
        statistics: { wins: 0, losses: 0, draws: 200 },
      },
      query
    );
    return null;
  }
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <ScreenActivityContext value={{ active }}>
        <Probe />
      </ScreenActivityContext>
    </ClockProvider>
  ));
  try {
    expect(seen.find?.ready()).toBe(false);
    expect(host.counts).toEqual([]);
    show(true);
    flush();
    expect(host.counts).toEqual([81]);
    show(false);
    flush();
    const frozen = host.counts.length;
    for (let i = 0; i < 5; i++) await host.turn();
    expect(host.counts).toHaveLength(frozen);
    show(true);
    flush();
    expect(host.counts.length).toBeGreaterThan(frozen);
  } finally {
    view.unmount();
    host.stop();
  }
});
