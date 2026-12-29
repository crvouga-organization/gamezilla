import { expect, test } from 'bun:test';
import { createPublicAnswers } from '@platform/sync-engine-results-shared/ask-public-answers';
import {
  askedPublicQuestion,
  publicAnswerPath,
  publicQuestions,
} from '@platform/sync-engine-results-shared/public-answers';
import type { ReleasedQuestion } from '@platform/sync-engine-results-shared/released-answers';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import type { QueryTables } from '@platform/sync-engine-shared/queries-types';

const NEWEST: ReleasedQuestion = {
  name: 'published',
  params: { game: 'sokoban & friends', before: '' },
};
const OLDER: ReleasedQuestion = {
  name: 'published',
  params: { game: 'sokoban & friends', before: 'pack-9' },
};
const PACKS: QueryTables = { packs: [{ id: 'pack-9' }] };

function server(respond: (question: ReleasedQuestion) => Response) {
  const asked: string[] = [];
  const questions = publicQuestions([NEWEST]);
  return {
    asked,
    answers: createPublicAnswers({
      serverUrl: 'https://api.test/',
      questions: [NEWEST],
      async fetch(url) {
        asked.push(url);
        const question = askedPublicQuestion(questions, url);
        return question === undefined
          ? new Response(null, { status: 404 })
          : respond(question);
      },
    }),
  };
}

const answering = (tables: QueryTables) => () =>
  Response.json({ hash: hashQueryTables(tables), tables });

test('a public question is asked once and its answer is read as rows', async () => {
  const { answers, asked } = server(answering(PACKS));

  expect(await answers.answer(NEWEST)).toEqual({
    status: 'ok',
    checkpoint: '0',
    hash: hashQueryTables(PACKS),
    tables: PACKS,
  });
  expect(asked).toHaveLength(1);
  expect(asked[0]).toStartWith('https://api.test/api/answers?ask=');
});

test('an answer the device already has changes nothing', async () => {
  const { answers } = server(answering(PACKS));

  expect(
    await answers.answer({ ...NEWEST, lastHash: hashQueryTables(PACKS) })
  ).toEqual({ status: 'not_modified' });
});

test('only the questions everyone may ask are asked this way', async () => {
  const { answers, asked } = server(answering(PACKS));

  expect(answers.covers('published')).toBe(true);
  expect(answers.covers('mine')).toBe(false);
  expect(await answers.has(NEWEST)).toBe(true);
  expect(await answers.has(OLDER)).toBe(false);
  expect(asked).toEqual([]);
});

test('a failed or unreadable answer is an error, never an empty list', async () => {
  const responses = [
    new Response(null, { status: 503 }),
    Response.json({ hash: 'short', tables: PACKS }),
    Response.json({ hash: hashQueryTables(PACKS), tables: { packs: [1] } }),
    new Response('null'),
  ];
  for (const response of responses)
    await expect(server(() => response).answers.answer(NEWEST)).rejects.toThrow(
      'public answer'
    );
});

test('the server knows an address only by the question it was made from', () => {
  const known = publicQuestions([NEWEST]);
  const asked = (path: string) =>
    askedPublicQuestion(known, `https://api.test${path}`);
  expect(asked(publicAnswerPath(NEWEST))).toEqual(NEWEST);
  expect(asked(publicAnswerPath(OLDER))).toBeUndefined();
  expect(asked('/api/answers')).toBeUndefined();
});
