import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { positionPartOf } from '@product/chess-rules-shared/fen';
import { createSignal, flush } from 'solid-js';
import { OpeningResults } from '../src/opening-explorer';
import {
  namedOpeningMoves,
  openingLookup,
  openingScores,
} from '../src/opening-lookup';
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

test('compare points before rounding and use sample size to break exact ties', async () => {
  const lookup = openingLookup(async () =>
    Response.json({
      [start]: [
        ['d2d4', 554, 0, 446],
        ['c2c4', 50, 10, 40],
        ['e2e4', 1100, 0, 900],
      ],
    })
  );
  const popular = (await lookup(START)) ?? [];
  expect(popular.map((move) => move.score)).toEqual([55, 55, 55]);
  expect(openingScores(popular).map((move) => move.san)).toEqual([
    'd4',
    'e4',
    'c4',
  ]);
  expect(popular.map((move) => move.san)).toEqual(['e4', 'd4', 'c4']);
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
        name: "Play e4 · King's Pawn Game, 100 games (98%), 50 wins · 10 draws · 40 losses, 55% for White",
      })
      .click();
    flush();
    expect(await view.findByText(/King's Pawn Game/)).toBeTruthy();
    expect(await view.findByText(/Black scored 70%/)).toBeTruthy();
    expect(
      view.queryByRole('searchbox', { name: 'Find a named move' })
    ).toBeNull();
    expect(
      view.getByRole('button', { name: /Play c5 · Sicilian Defense/ })
    ).toBeTruthy();
    expect(view.queryByRole('radio', { name: 'Highest score' })).toBeNull();
  } finally {
    view.unmount();
  }
});

test('score order compares common replies for the moving side without changing their shares or fetching again', async () => {
  const played: string[] = [];
  let requests = 0;
  const lookup = openingLookup(async () => {
    requests++;
    return Response.json({
      [positionPartOf(e4)]: [
        ['e7e5', 110, 20, 120],
        ['c7c5', 70, 20, 60],
        ['e7e6', 30, 10, 60],
        ['c7c6', 0, 0, 99],
        ['d7d5', 0, 0, 1],
      ],
    });
  });
  const view = renderWithI18n(() => (
    <TaskContext scope="task" viewport={{ width: 320, height: 640 }}>
      <OpeningResults
        position={e4}
        play={(uci) => played.push(uci)}
        lookup={lookup}
      />
    </TaskContext>
  ));
  try {
    expect(await view.findByText(/e5 was played most/)).toHaveTextContent(
      '65% with e6'
    );
    view.getByRole('button', { name: 'Show all 5 moves' }).click();
    flush();
    expect(view.getByRole('button', { name: /Play d5/ })).toBeTruthy();
    view.getByRole('radio', { name: 'Highest score' }).click();
    flush();
    expect(view.getByText(/played at least 100 times/)).toBeTruthy();
    const sorted = view.getAllByRole('button', { name: /^Play / });
    expect(sorted).toHaveLength(3);
    expect(sorted[0]).toHaveAccessibleName(
      'Play e6 · French Defense, 100 games (16.7%), 60 wins · 10 draws · 30 losses, 65% for Black'
    );
    expect(sorted[1]).toHaveAccessibleName(/Play e5/);
    expect(sorted[2]).toHaveAccessibleName(/Play c5/);
    sorted[0]?.click();
    flush();
    expect(played).toEqual(['e7e6']);
    view.getByRole('radio', { name: 'Most played' }).click();
    flush();
    expect(
      view.getAllByRole('button', { name: /^Play / })[0]
    ).toHaveAccessibleName(/Play e5/);
    expect(view.getByRole('button', { name: /Play c6/ })).toBeTruthy();
    expect(requests).toBe(1);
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

test('unclassified positions and games already drawn have no named moves', () => {
  const line = trace(START, ['h2h4', 'h7h5']);
  expect(line).toHaveLength(2);
  expect(namedOpeningMoves(line[1]?.fen ?? '')).toEqual([]);
  expect(namedOpeningMoves(start + ' 100 51')).toEqual([]);
  expect(namedOpeningMoves('bad position')).toEqual([]);
});

function search(field: HTMLElement, text: string) {
  if (!(field instanceof HTMLInputElement))
    throw new Error('Missing search input');
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  flush();
}

test('an offline player can find a named defense and play it without public statistics', async () => {
  const requests: string[] = [];
  const [position, set] = createSignal(e4);
  const [locked, lock] = createSignal(true);
  const view = renderWithI18n(() => (
    <TaskContext scope="task" viewport={{ width: 390, height: 844 }}>
      <OpeningResults
        position={position()}
        disabled={locked()}
        lookup={async (fen) => {
          requests.push(fen);
          return fen === e4 ? null : [];
        }}
        play={(uci) => {
          expect(uci).toBe('c7c5');
          set(trace(e4, [uci])[0]?.fen ?? '');
        }}
      />
    </TaskContext>
  ));
  try {
    const field = await view.findByRole('searchbox', {
      name: 'Find a named move',
    });
    const move = () =>
      view.getByRole('button', { name: /Play c5 · Sicilian Defense/ });
    expect(move()).toBeDisabled();
    lock(false);
    flush();
    search(field, 'no matches');
    expect(view.getByText(/No named moves match/)).toBeDefined();
    search(field, 'sICilIan');
    expect(
      view.queryByRole('button', { name: /Play e6 · French Defense/ })
    ).toBeNull();
    expect(view.queryByText(/%/)).toBeNull();
    expect(requests).toEqual([e4]);
    move().click();
    flush();
    expect(await view.findByText(/No sample here/)).toBeDefined();
    expect(view.getByRole('searchbox')).toHaveValue('');
    expect(
      view.getByRole('button', {
        name: /Play d4 · Sicilian Defense: Smith-Morra Gambit/,
      })
    ).toBeEnabled();
    expect(requests).toHaveLength(2);
  } finally {
    view.unmount();
  }
});
