import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { positionPartOf } from '@product/chess-rules-shared/fen';
import { createSignal, flush } from 'solid-js';
import { OpeningResults } from '../src/opening-explorer';
import { openingLookup } from '../src/opening-lookup';
import { START, trace } from '../src/study-lines';

const start = positionPartOf(START);
const e4 = trace(START, ['e2e4'])[0]?.fen ?? '';
const book = {
  [start]: [
    ['d2d4', 1, 1, 0],
    ['e2e4', 50, 10, 40],
  ],
  [positionPartOf(e4)]: [['c7c5', 10, 10, 30]],
};

test('one anonymous static request per bucket, even for simultaneous and offline revisits', async () => {
  const paths: string[] = [];
  const load = openingLookup(async (path, init) => {
    paths.push(path);
    expect(init).toMatchObject({ credentials: 'omit', cache: 'force-cache' });
    if (paths.length > 1) throw new Error('offline');
    return Response.json(book);
  });
  await Promise.all([load(START), load(START)]);
  expect((await load(start + ' 9 18'))?.[0]).toMatchObject({
    san: 'e4',
    games: 100,
    score: 55,
  });
  expect(paths).toHaveLength(1);
  expect(paths[0]).toBe('/assets/chess-book-28-74be2f80c76f.json');
});

test('unavailable, illegal and malformed data allow retry, an absent key means no sample', async () => {
  const files = [
    null,
    [],
    { [start]: [['d2d5', 1, 0, 1]] },
    { [start]: [['e2e4', -2, 0, 1]] },
    { [start]: [['e2e4', 0, 0, 0]] },
    { [start]: [null] },
    {},
  ];
  const lookup = openingLookup(async () =>
    Response.json(files.shift() ?? null)
  );
  for (let i = 0; i < 6; i++) expect(await lookup(START)).toBeNull();
  expect(await lookup(START)).toEqual([]);
});

test('a move plays through the host and scores switch to the new side to move', async () => {
  const [position, set] = createSignal(START);
  const lookup = openingLookup(async () => Response.json(book));
  const view = renderWithI18n(() => (
    <TaskContext scope="task" viewport={{ width: 390, height: 844 }}>
      <OpeningResults
        position={position()}
        play={(uci) => {
          expect(uci).toBe('e2e4');
          set(e4);
        }}
        lookup={lookup}
      />
    </TaskContext>
  ));
  try {
    expect(await view.findByText(/e4 was played most/)).toBeTruthy();
    view
      .getByRole('button', {
        name: 'Play e4 · 100 games (98%), 50 wins · 10 draws · 40 losses, 55% for White',
      })
      .click();
    flush();
    expect(await view.findByText(/King's Pawn Game/)).toBeTruthy();
    expect(await view.findByText(/Black scored 70%/)).toBeTruthy();
  } finally {
    view.unmount();
  }
});

test('changing position ignores late results and retries a failed lookup in place', async () => {
  const [position, set] = createSignal(START);
  const pending = Promise.withResolvers<Response>();
  let attempts = 0;
  const lookup = openingLookup(async (path) => {
    if (path.includes('book-28-')) return pending.promise;
    if (++attempts === 1) throw new Error('offline');
    return Response.json(book);
  });
  const view = renderWithI18n(() => (
    <TaskContext scope="task" viewport={{ width: 390, height: 844 }}>
      <OpeningResults
        position={position()}
        play={() => undefined}
        lookup={lookup}
      />
    </TaskContext>
  ));
  try {
    expect(await view.findByText(/Finding moves/)).toBeTruthy();
    set(e4);
    flush();
    const retry = await view.findByRole('button', {
      name: 'Retry opening explorer',
    });
    pending.resolve(Response.json(book));
    await lookup(START);
    flush();
    expect(view.queryByText(/e4 was played most/)).toBeNull();
    retry.click();
    flush();
    expect(await view.findByText(/Black scored 70%/)).toBeTruthy();
    expect(attempts).toBe(2);
  } finally {
    view.unmount();
  }
});

test('a refreshed board at the same position keeps the current lookup', async () => {
  const [frame, refresh] = createSignal({ fen: START });
  const requests: string[] = [];
  const view = renderWithI18n(() => (
    <TaskContext scope="task" viewport={{ width: 390, height: 844 }}>
      <OpeningResults
        position={frame().fen}
        play={() => undefined}
        lookup={async (fen) => {
          requests.push(fen);
          return [];
        }}
      />
    </TaskContext>
  ));
  try {
    expect(await view.findByText(/No sample here/)).toBeTruthy();
    refresh({ fen: START });
    flush();
    expect(requests).toEqual([START]);
  } finally {
    view.unmount();
  }
});
