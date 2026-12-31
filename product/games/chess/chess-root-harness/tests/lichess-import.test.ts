import { expect, test } from 'bun:test';
import {
  type ImportPorts,
  importLichess,
  type LocalGame,
} from '@product/chess-history-client/lichess-import';
import { studyPgnReader } from '@product/chess-study-client/study-pgn-jobs';

const pgn = `[Site "https://lichess.org/mIxEd123"]
[Event "Rated Rapid"]
[White "River"]
[Black "Pine"]
[WhiteElo "2100"]
[WhiteRatingDiff "+10"]
[Variant "Standard"]
[Result "1-0"]

1. e4 e5 1-0`;
const game = { id: 'mIxEd123', pgn, createdAt: 1798600000000 };
const row = JSON.stringify({
  ...game,
  variant: 'standard',
  rated: true,
  players: { white: { rating: 2100, ratingDiff: 10 } },
});

function device(request: ImportPorts['request']) {
  const writes: LocalGame[] = [];
  let wait = 0;
  const controller = new AbortController();
  const ports: ImportPorts = {
    reader: studyPgnReader,
    request,
    now: () => 500,
    cooldown: async () => wait,
    waitUntil: async (until) => {
      wait = until;
    },
    save: async (copy) => {
      if (writes.some((saved) => saved.id === copy.id)) return false;
      writes.push(copy);
      return true;
    },
  };
  return {
    writes,
    controller,
    ports,
    deadline: () => wait,
    run: () => importLichess(ports, controller.signal, () => {}),
  };
}

test('a rated export produces only a local PGN, never a result or a rating update', async () => {
  let requests = 0;
  const d = device(async () => {
    requests++;
    return new Response(row + '\n' + row);
  });
  expect(await d.run()).toEqual({
    outcome: 'complete',
    added: 1,
    duplicates: 1,
    unsupported: 0,
    invalid: 0,
  });
  expect(d.writes).toEqual([game]);
  expect(requests).toBe(1);
});

test('a truncated final row keeps committed games and retry fills in missing games once', async () => {
  const d = device(async () => new Response(row + '\n{"id":'));
  expect(await d.run()).toMatchObject({ outcome: 'interrupted', added: 1 });
  expect(d.writes).toEqual([game]);
  d.ports.request = async () =>
    new Response(row + '\n' + row.replaceAll('mIxEd123', 'mIxEd124'));
  expect(await d.run()).toMatchObject({
    outcome: 'complete',
    added: 1,
    duplicates: 1,
  });
  expect(d.writes.map((copy) => copy.id)).toEqual(['mIxEd123', 'mIxEd124']);
});

test('longer Retry-After is respected across attempts', async () => {
  let requests = 0;
  const d = device(async () => {
    requests++;
    return new Response(null, {
      status: 429,
      headers: { 'Retry-After': '120' },
    });
  });
  expect((await d.run()).outcome).toBe('limited');
  expect((await d.run()).outcome).toBe('limited');
  expect(d.deadline()).toBe(120500);
  expect(requests).toBe(1);
});

test('a variant and a damaged record do not hide the next standard game', async () => {
  const d = device(
    async () =>
      new Response([row.replace('standard', 'atomic'), '{}', row].join('\r\n'))
  );
  expect(await d.run()).toMatchObject({ added: 1, invalid: 1, unsupported: 1 });
});

test('a request that throws before returning a response reports a connection failure', async () => {
  const d = device(() => {
    throw new Error('Could not start the request');
  });
  expect(await d.run()).toMatchObject({ outcome: 'interrupted', added: 0 });
  expect(d.writes).toEqual([]);
});

test('storage failure cancels the download and leaves the failed game out of the count', async () => {
  let cancelled = false;
  const d = device(
    async () =>
      new Response(
        new ReadableStream({
          start(s) {
            s.enqueue(new TextEncoder().encode(row + '\n'));
          },
          cancel() {
            cancelled = true;
          },
        })
      )
  );
  d.ports.save = async () => {
    throw new Error('quota');
  };
  expect(await d.run()).toMatchObject({ outcome: 'storage', added: 0 });
  expect(cancelled).toBe(true);
});

test('stopping between records keeps only the committed copy', async () => {
  const d = device(
    async () =>
      new Response(row + '\n' + row.replaceAll('mIxEd123', 'mIxEd124'))
  );
  const result = await importLichess(d.ports, d.controller.signal, () =>
    d.controller.abort()
  );
  expect(result).toMatchObject({ outcome: 'stopped', added: 1 });
  expect(d.writes).toEqual([game]);
});
