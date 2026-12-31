import { expect, test } from 'bun:test';
import { createReleasedAnswerFiles } from '@platform/sync-engine-results-shared/read-released-answers';
import {
  encodeReleasedAnswersIndex,
  encodeReleasedTables,
  RELEASED_ANSWERS_INDEX,
  releasedAnswerFile,
} from '@platform/sync-engine-results-shared/released-answer-files';
import {
  firstReleasedAnswer,
  type ReleasedAnswers,
  type ReleasedQuestion,
  releasedAnswersOnceLoaded,
  releasedQuestionKey,
} from '@platform/sync-engine-results-shared/released-answers';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import type { QueryTables } from '@platform/sync-engine-shared/queries-types';

const EASY: ReleasedQuestion = { name: 'pool', params: { rating: 400 } };
const HARD: ReleasedQuestion = { name: 'pool', params: { rating: 2800 } };

const puzzle = (id: string): QueryTables => ({ puzzles: [{ id }] });

type Release = ReadonlyMap<ReleasedQuestion, QueryTables>;

function releaseFiles(release: Release): Map<string, string> {
  const files = new Map<string, string>();
  const index = new Map<string, string>();
  for (const [question, tables] of release) {
    const hash = hashQueryTables(tables);
    index.set(releasedQuestionKey(question), hash);
    files.set(releasedAnswerFile(hash), JSON.stringify(tables));
  }
  files.set(RELEASED_ANSWERS_INDEX, encodeReleasedAnswersIndex(index));
  return files;
}

function site(release: Release) {
  let files = releaseFiles(release);
  let online = true;
  const asked: string[] = [];
  const answers = createReleasedAnswerFiles({
    url: 'https://site.test/answers',
    queryNames: new Set(['pool']),
    async fetch(url) {
      if (!online) throw new Error('offline');
      const file = url.replace('https://site.test/answers/', '');
      asked.push(file);
      const text = files.get(file);
      return new Response(text ?? '<!doctype html><title>App</title>');
    },
  });
  return {
    answers,
    asked,
    setOnline: (next: boolean) => {
      online = next;
    },
    publish: (next: Release) => {
      files = releaseFiles(next);
    },
  };
}

test('a released answer is read from the list and one file', async () => {
  const { answers, asked } = site(
    new Map([
      [EASY, puzzle('easy')],
      [HARD, puzzle('hard')],
    ])
  );
  const hash = hashQueryTables(puzzle('hard'));

  expect(await answers.answer(HARD)).toEqual({
    status: 'ok',
    checkpoint: '0',
    hash,
    tables: puzzle('hard'),
  });
  expect(asked).toEqual([RELEASED_ANSWERS_INDEX, releasedAnswerFile(hash)]);
});

test('an answer the device already has is not downloaded again', async () => {
  const { answers, asked } = site(new Map([[EASY, puzzle('easy')]]));
  const lastHash = hashQueryTables(puzzle('easy'));

  expect(await answers.answer({ ...EASY, lastHash })).toEqual({
    status: 'not_modified',
  });
  expect(asked).toEqual([RELEASED_ANSWERS_INDEX]);
});

test('a question outside the release has no answer', async () => {
  const { answers } = site(new Map([[EASY, puzzle('easy')]]));

  expect(await answers.has(EASY)).toBe(true);
  expect(await answers.has(HARD)).toBe(false);
  await expect(answers.answer(HARD)).rejects.toThrow('no released answer');
});

test('a page opened before a release reads the answers that replaced its own', async () => {
  const world = site(new Map([[EASY, puzzle('old')]]));
  expect(await world.answers.has(EASY)).toBe(true);

  world.publish(new Map([[EASY, puzzle('new')]]));

  expect(await world.answers.answer(EASY)).toMatchObject({
    tables: puzzle('new'),
  });
});

test('answers missing during an outage are read once it ends', async () => {
  const world = site(new Map([[EASY, puzzle('easy')]]));
  world.setOnline(false);
  await expect(world.answers.answer(EASY)).rejects.toThrow('offline');

  world.setOnline(true);

  expect(await world.answers.answer(EASY)).toMatchObject({
    tables: puzzle('easy'),
  });
});

test('a site without released answers fails instead of answering with a page', async () => {
  const { answers } = site(new Map());
  const elsewhere = createReleasedAnswerFiles({
    url: 'https://site.test/other',
    queryNames: new Set(['pool']),
    fetch: async () => new Response('<!doctype html><title>App</title>'),
  });

  await expect(elsewhere.answer(EASY)).rejects.toThrow();
  await expect(answers.answer(EASY)).rejects.toThrow('no released answer');
});

function onlyKnows(name: string, params: Readonly<Record<string, unknown>>) {
  const known = releasedQuestionKey({ name, params });
  const source: ReleasedAnswers = {
    covers: (queryName) => queryName === name,
    has: async (request) => releasedQuestionKey(request) === known,
    answer: async () => ({
      status: 'ok',
      checkpoint: '0',
      hash: `${name}-hash`,
      tables: puzzle(known),
    }),
  };
  return source;
}

test('the first source that has an answer gives it', async () => {
  const answers = firstReleasedAnswer([
    onlyKnows('packs', { game: 'sokoban' }),
    onlyKnows('packs', { game: 'chess' }),
    onlyKnows('pool', { rating: 400 }),
  ]);

  expect(answers.covers('pool')).toBe(true);
  expect(answers.covers('mine')).toBe(false);
  expect(await answers.has(HARD)).toBe(false);
  expect(
    await answers.answer({ name: 'packs', params: { game: 'chess' } })
  ).toMatchObject({
    tables: puzzle(
      releasedQuestionKey({ name: 'packs', params: { game: 'chess' } })
    ),
  });
  await expect(answers.answer(HARD)).rejects.toThrow('no released answer');
});

test('answers are loaded by the first question they cover, and again after a failure', async () => {
  const loads: string[] = [];
  let online = false;
  const answers = releasedAnswersOnceLoaded(new Set(['pool']), async () => {
    loads.push(online ? 'loaded' : 'failed');
    if (!online) throw new Error('offline');
    return onlyKnows('pool', { rating: 400 });
  });

  expect(answers.covers('pool')).toBe(true);
  expect(answers.covers('mine')).toBe(false);
  expect(loads).toEqual([]);
  await expect(answers.has(EASY)).rejects.toThrow('offline');

  online = true;

  expect(await answers.has(EASY)).toBe(true);
  expect(await answers.has(HARD)).toBe(false);
  expect(await answers.answer(EASY)).toMatchObject({ status: 'ok' });
  expect(loads).toEqual(['failed', 'loaded']);
});

test('a release that is broken fails instead of answering with nothing', async () => {
  const hash = hashQueryTables(puzzle('easy'));
  const index = JSON.stringify({ [releasedQuestionKey(EASY)]: hash });
  const broken = (list: string, file: () => Response) =>
    createReleasedAnswerFiles({
      url: 'https://site.test/answers',
      queryNames: new Set(['pool']),
      fetch: async (url) =>
        url.endsWith(RELEASED_ANSWERS_INDEX) ? new Response(list) : file(),
    });
  const missing = () => new Response(null, { status: 404 });

  expect(broken('{}', missing).covers('pool')).toBe(true);
  expect(broken('{}', missing).covers('mine')).toBe(false);
  await expect(broken(index, missing).answer(EASY)).rejects.toThrow(
    'status 404'
  );
  await expect(broken('[]', missing).has(EASY)).rejects.toThrow('not a list');
  await expect(broken('{"asked":"page"}', missing).has(EASY)).rejects.toThrow(
    'names no file'
  );
  const files = [encodeReleasedTables({ pool: [] }), '{"pool":[1]}'];
  const [whole, torn] = files.map((text) =>
    broken(index, () => new Response(text))
  );
  expect(await whole?.answer(EASY)).toMatchObject({ tables: { pool: [] } });
  await expect(torn?.answer(EASY)).rejects.toThrow('holds no tables');
});
