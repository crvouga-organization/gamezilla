import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { envelope, localPorts } from '@platform/actor-shared/actor-protocol';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ScreenActivityContext } from '@platform/solid-context-client/screen-activity';
import { createSignal, flush } from 'solid-js';
import { archiveContract } from '../src/archive-search';
import entry from '../src/archive-search.actor';
import {
  createHistoryControls,
  type GameHistoryRow,
} from '../src/game-history-screen-view';
import { useGameType } from '../src/history-game-type';
import { useHistorySearch } from '../src/use-history-search';

function host() {
  const queue: (() => void)[] = [];
  const counts = {
    added: 0,
    names: 0,
    opened: 0,
    closed: 0,
    searches: 0,
    cancel: 0,
  };
  let lose = () => {};
  const stop = installActorHost((name) => {
    if (name !== archiveContract.name) return null;
    counts.opened++;
    const [client, worker] = localPorts((send) => queue.push(send));
    entry(worker);
    lose = worker.close;
    return {
      ...client,
      post(message) {
        const frame = envelope(message);
        if (frame?.kind === 'cancel') counts.cancel++;
        if (frame?.kind === 'ask' && archiveContract.input(frame.data)) {
          const data = frame.data;
          if (data.kind === 'add') counts.added += data.games.length;
          if (data.kind === 'names') counts.names += data.changes.length;
          if (data.kind === 'find') counts.searches++;
        }
        client.post(message);
      },
      close() {
        counts.closed++;
        client.close();
      },
    };
  });
  async function settle(turns = 30) {
    for (let i = 0; i < turns; i++) {
      for (const send of queue.splice(0)) send();
      for (let j = 0; j < 16; j++) await Promise.resolve();
      flush();
    }
  }
  return { stop, counts, settle, fail: () => lose() };
}

function game(i: number): GameHistoryRow {
  return {
    id: String(i),
    label: 'Complete',
    outcome: i === 1 ? 'lost' : 'won',
    endedAt: '2026-04-12T12:00:00Z',
    players: [
      {
        person: 'p' + i,
        plainName: '',
        bot: i === 1,
        local: false,
        rating: '1422?',
      },
    ],
    numbered: true,
    notation: ['e4', 'e5', i === 1 ? 'Nf3' : 'Nc3'],
    positionKey: () => undefined,
  };
}

function fixture(
  initial = '1.e4 e5 2.Nf3',
  fixed?: ReadonlyMap<string, string>
) {
  const harness = host();
  const rows = Array.from({ length: 600 }, (_, i) => game(i));
  const [records, replace] = createSignal(rows);
  const [names, rename] = createSignal(new Map([['p1', 'Cafe\u0301']]));
  const [active, show] = createSignal(true);
  const [query, set] = createSignal(initial);
  const controls = createHistoryControls();
  const seen: { search?: ReturnType<typeof useHistorySearch> } = {};
  function Probe() {
    const history = {
      controls,
      loading: false,
      statistics: { wins: 599, losses: 1, draws: 0 },
      get records() {
        return records();
      },
      get namePages() {
        return fixed ? [fixed, names()] : undefined;
      },
      get names() {
        return names();
      },
      onSelect() {},
    };
    seen.search = useHistorySearch(history, query, useGameType(history));
    return null;
  }
  const view = renderWithI18n(() => (
    <ScreenActivityContext value={{ active }}>
      <Probe />
    </ScreenActivityContext>
  ));
  flush();
  return {
    ...harness,
    rows,
    replace,
    rename,
    show,
    controls,
    query(value: string) {
      set(value);
      flush();
    },
    ready: () => seen.search?.ready(),
    matches: () => seen.search?.matches(),
    totals: () => seen.search?.totals(),
    close() {
      view.unmount();
      harness.stop();
    },
  };
}

test('large archive searches reuse the mirror and return exact positions and statistics', async () => {
  const data = fixture();
  try {
    expect(data.ready()).toBe(false);
    await data.settle();
    expect(
      data.matches()?.map(({ id, matchingPly }) => [id, matchingPly])
    ).toEqual([['1', 3]]);
    expect(data.totals()).toEqual({ wins: 0, losses: 1, draws: 0 });
    data.query('2026-04 1400+ @Café');
    await data.settle();
    expect(data.matches()?.[0]).toBe(data.rows[1]);
    data.controls.onGameType('human');
    flush();
    await data.settle();
    expect(data.matches()).toEqual([]);
    data.controls.onGameType('all');
    data.rename(new Map([['p2', 'Café']]));
    flush();
    await data.settle();
    expect(data.matches()?.[0]).toBe(data.rows[2]);
    expect(data.counts).toMatchObject({ opened: 1, names: 3, added: 600 });
    data.replace([game(612), ...data.rows.slice(1).reverse()]);
    flush();
    await data.settle();
    expect(data.matches()?.[0]).toBe(data.rows[2]);
    expect(data.counts.added).toBe(601);
  } finally {
    data.close();
  }
  expect(data.counts.closed).toBe(1);
});

test('large archives find the recorded bot level and retain unnamed bot matches', async () => {
  const data = fixture('@hard');
  try {
    const opponent = (id: number, plainName: string) => ({
      ...game(id),
      players: [{ person: '', bot: true, local: false, plainName }],
    });
    const hard = opponent(1, 'Bot (hard)');
    const unnamed = opponent(2, '');
    data.replace([hard, unnamed, ...data.rows.slice(2)]);
    flush();
    await data.settle();
    expect(data.counts.opened).toBe(1);
    expect(data.matches()).toEqual([hard]);
    data.query('@bot');
    await data.settle();
    expect(data.matches()).toEqual([hard, unnamed]);
  } finally {
    data.close();
  }
});

test('the same games under new objects keep the finished search', async () => {
  const data = fixture();
  try {
    await data.settle();
    const { searches } = data.counts;
    data.replace(data.rows.map((row) => ({ ...row })));
    flush();
    expect(data.ready()).toBe(true);
    await data.settle();
    expect(data.matches()?.map(({ id }) => id)).toEqual(['1']);
    expect(data.counts.searches).toBe(searches);
  } finally {
    data.close();
  }
});

test('typing cancels stale results, hides stop the actor and worker loss falls back', async () => {
  const data = fixture('@café');
  try {
    await data.settle();
    expect(data.matches()).toHaveLength(1);
    data.query('@nobody');
    await data.settle(1);
    data.query('@CAFÉ');
    expect(data.ready()).toBe(false);
    await data.settle();
    expect(data.counts.cancel).toBe(1);
    expect(data.matches()).toHaveLength(1);
    data.show(false);
    flush();
    expect(data.counts.closed).toBe(1);
    expect(data.ready()).toBe(false);
    data.show(true);
    flush();
    await data.settle();
    expect(data.counts.opened).toBe(2);
    data.query('Nf3');
    await data.settle(1);
    data.fail();
    await data.settle();
    expect(data.ready()).toBe(true);
    expect(data.matches()?.[0]?.id).toBe('1');
  } finally {
    data.close();
  }
});

test('clearing a search during hydration returns the original rows and ignores old replies', async () => {
  const data = fixture();
  try {
    await data.settle(2);
    data.query('');
    expect(data.matches()).toBe(data.rows);
    await data.settle();
    expect(data.counts.closed).toBe(1);
    expect(data.matches()).toBe(data.rows);
  } finally {
    data.close();
  }
});

test('hydrated profile pages stay local to the mirror across renames and result updates', async () => {
  const fixed = new Map([['p5', 'Morgan']]);
  const data = fixture('1.e4 e5 2.Nf3', fixed);
  try {
    await data.settle();
    const before = data.matches();
    const first = before?.[0];
    expect(first?.matchingPly).toBe(3);
    expect(data.counts.names).toBe(2);
    data.rename(new Map([['p1', 'New']]));
    flush();
    await data.settle();
    expect(data.matches()?.[0]).toBe(first);
    expect(data.matches()).toBe(before);
    expect(data.counts.names).toBe(3);
    data.query('@Morgan');
    await data.settle();
    expect(data.matches()).toHaveLength(1);
    expect(data.matches()?.[0]).toBe(data.rows[5]);
    expect(data.counts.added).toBe(600);
  } finally {
    data.close();
  }
});
