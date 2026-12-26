import { expect, test } from 'bun:test';
import { installActorHost, openActor } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { readNotation, writePgn } from '@product/chess-rules-shared/notation';
import { START } from '../src/study-lines';
import {
  exportStudy,
  importPgn,
  PGN_LIMIT,
  parseGames,
} from '../src/study-pgn';
import entry from '../src/study-pgn.actor';
import { createPgnRunner, studyPgn } from '../src/study-pgn-jobs';

const source =
  '[StudyLine1 "Centre"]\n1.e4! {Plan [%cal Ge2e4]} e5 (1...c5 $3) *\n[FEN "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 24"]\n24... Nf6 *';

function host(name: string) {
  expect(name).toBe('study-pgn');
  const [client, worker] = localPorts();
  entry(worker);
  return client;
}

test('study actor preserves annotated variations and emits one game per root', async () => {
  const ref = openActor(studyPgn, { host });
  try {
    const parsed = parseGames(source);
    expect(parsed).toHaveLength(2);
    expect(await ref.ask({ kind: 'parse', source })).toEqual(parsed);
    const book = importPgn(source) ?? [];
    for (const names of ['private', 'include'] as const) {
      const games: string[] = [];
      expect(
        await ref.ask(
          { kind: 'export', book, names },
          { onEvent: (game) => games.push(game) }
        )
      ).toBe(2);
      expect(games).toHaveLength(2);
      expect(exportStudy(book, names)).toBe(games.join('\n\n'));
    }
  } finally {
    ref.stop();
  }
});

test('malformed games and actor messages fail closed', async () => {
  const ref = openActor(studyPgn);
  try {
    for (const text of [
      '1.e4 e4',
      '1.e4 (1.d4 *',
      '1.e4 $256 *',
      '[FEN "bad"] 1.e4 *',
    ]) {
      expect(await ref.ask({ kind: 'parse', source: text })).toBeNull();
    }
    await expect(
      ref.ask({ kind: 'parse', source: ' '.repeat(PGN_LIMIT + 1) })
    ).rejects.toThrow('Invalid actor input');
    expect(
      studyPgn.output([{ opening: 'e4', event: undefined, entries: [{}] }])
    ).toBe(false);
    expect(studyPgn.input({ kind: 'export', book: [], names: 'all' })).toBe(
      false
    );
  } finally {
    ref.stop();
  }
});

test('a superseded reply and a partial export never reach the field', async () => {
  const restore = installActorHost(host);
  const runner = createPgnRunner();
  try {
    const replies: unknown[] = [];
    runner.run({ kind: 'parse', source }, (result) => replies.push(result));
    const book = (importPgn(source) ?? []).map((line, index) =>
      index === 2 ? { ...line, actions: ['a1a8'] } : line
    );
    const result = await new Promise<unknown>((resolve) =>
      runner.run({ kind: 'export', book, names: 'private' }, resolve)
    );
    expect(result).toBeNull();
    expect(replies).toEqual([]);
  } finally {
    runner.cancel();
    restore();
  }
});

test('Chess960 reads and writes the same moves and castling rights through the actor', async () => {
  const text = `[Variant "Chess960"]\n[SetUp "1"]\n[FEN "${START.replace('KQkq', 'HAha')}"]\n\n1. e4 e5 *`;
  const line = readNotation(text, 256);
  if (!line) throw new Error('Expected a valid Chess960 game');
  const ref = openActor(studyPgn, { host });
  try {
    expect(await ref.ask({ kind: 'variant', source: text })).toEqual(line);
    const games: string[] = [];
    expect(
      await ref.ask(
        { kind: 'writeVariant', line },
        { onEvent: (game) => games.push(game) }
      )
    ).toBe(1);
    expect(games).toEqual([writePgn(line)]);
  } finally {
    ref.stop();
  }
});

test('the browser PGN worker bundles without UI modules', async () => {
  const bundle = await Bun.build({
    entrypoints: [import.meta.resolveSync('../src/study-pgn.actor.ts')],
    target: 'browser',
    metafile: true,
  });
  expect(bundle.success).toBe(true);
  const inputs = Object.keys(bundle.metafile?.inputs ?? {});
  expect(inputs.some((path) => path.endsWith('/study-pgn.ts'))).toBe(true);
  expect(
    inputs.filter((path) =>
      /\.tsx$|\/(?:solid-js|clock-client|solid-context-client|turn-game-client|kv-client)\//.test(
        path
      )
    )
  ).toEqual([]);
});
