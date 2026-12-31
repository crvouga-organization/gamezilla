import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  type ImportResult,
  importLichess,
  type LocalGame,
  parseLichessGame,
} from '@product/chess-history-client/lichess-import';
import { studyPgnReader } from '@product/chess-study-client/study-pgn-jobs';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { recall, remember } from '@product/test-world-harness/spec-world';
import { Chess } from 'chess.js';

const pgn = `[Event "Casual blitz game"]
[Site "https://lichess.org/game/Abcd0123"]
[White "River"]
[Black "Pine"]
[Date "2026.12.30"]
[Result "1-0"]
[Variant "Standard"]

1. e4 e5 2. Nf3 1-0`;
const row = {
  id: 'Abcd0123',
  variant: 'standard',
  pgn,
  createdAt: 1798600000000,
  rated: true,
};
const statuses = new Map([
  ['unknown username', 404],
  ['private account', 403],
  ['closed account', 410],
  ['rate limit', 429],
]);

class Device {
  readonly copies = new Map<string, LocalGame>();
  requests = 0;
  result?: ImportResult;
  deadline = 0;

  constructor(readonly example: string) {}

  export() {
    this.requests++;
    const status = statuses.get(this.example);
    if (status) return new Response(null, { status });
    const records =
      this.example === 'a variant before a standard game'
        ? [{ ...row, variant: 'atomic' }, row]
        : [row];
    const bytes = new TextEncoder().encode(
      records.map((r) => JSON.stringify(r) + '\r\n').join('')
    );
    const broken = this.example === 'broken connection';
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes.slice(0, 11));
          controller.enqueue(bytes.slice(11));
          if (broken) controller.enqueue(bytes.slice(0, 15));
          else controller.close();
        },
        pull(controller) {
          controller.error(new Error('Disconnected'));
        },
      })
    );
  }

  async run() {
    this.result = await importLichess(
      {
        reader: studyPgnReader,
        request: async () => this.export(),
        now: () => 100,
        cooldown: async () => this.deadline,
        waitUntil: async (until) => {
          this.deadline = until;
        },
        save: async (game) => {
          if (this.copies.has(game.id)) return false;
          this.copies.set(game.id, game);
          return true;
        },
      },
      new AbortController().signal,
      () => {}
    );
  }
}

function device(w: HarnessWorld) {
  const value = recall(w, 'lichess');
  if (!(value instanceof Device)) throw new Error('Missing import device');
  return value;
}

Given('a public Lichess export with {string}', (w, example: string) => {
  remember(w, 'lichess', new Device(example));
});
When('{actor} imports the public games', async (w) => device(w).run());
When('{actor} imports the public games twice', async (w) => {
  await device(w).run();
  await device(w).run();
});
Then('{actor} can review the imported game from e4 through Nf3', (w) => {
  const game = present(device(w).copies.get(row.id), 'local copy');
  const parsed = parseLichessGame(studyPgnReader, game.pgn);
  if (typeof parsed === 'string') throw new Error(parsed);
  const board = new Chess(parsed.line.position);
  for (const action of parsed.line.actions) board.move(action);
  expect(board.history()).toEqual(['e4', 'e5', 'Nf3']);
});
Then('only a device copy of the Lichess game is saved', (w) => {
  expect([...device(w).copies.values()]).toEqual([
    { id: row.id, createdAt: row.createdAt, pgn },
  ]);
});
Then(
  '{actor} sees the import outcome {string} with {int} copy/copies',
  (w, _actor, outcome: ImportResult['outcome'], count: number) => {
    expect(device(w).result?.outcome).toBe(outcome);
    expect(device(w).copies.size).toBe(count);
  }
);
Then('the device made one request and waits at least a minute', (w) => {
  expect(device(w).requests).toBe(1);
  expect(device(w).deadline).toBeGreaterThanOrEqual(60100);
});
Then('{actor} sees one unsupported game skipped', (w) => {
  expect(device(w).result?.unsupported).toBe(1);
  expect(device(w).copies.size).toBe(1);
});
Then('{actor} sees one previously imported game and one saved copy', (w) => {
  expect(device(w).result?.duplicates).toBe(1);
  expect(device(w).copies.size).toBe(1);
});
