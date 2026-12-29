import { expect, test } from 'bun:test';
import { publicAnswerPath } from '@platform/sync-engine-results-shared/public-answers';
import {
  encodeReleasedAnswersIndex,
  releasedAnswerFile,
} from '@platform/sync-engine-results-shared/released-answer-files';
import {
  type ReleasedQuestion,
  releasedQuestionKey,
} from '@platform/sync-engine-results-shared/released-answers';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import { appReleasedAnswers } from '@product/app-shell-client/app-sub-clients';
import { APP_QUERIES } from '@product/app-shell-shared/app-queries';
import {
  COMMUNITY_PUZZLE_QUESTIONS,
  PUBLIC_QUESTIONS,
  SETTINGS_QUESTION,
} from '@product/app-shell-shared/public-questions';
import { RELEASED_QUESTIONS } from '@product/app-shell-shared/released-questions';
import { GAME_PUZZLE_PACKS } from '@product/game-plugins-shared/game-puzzle-packs';
import {
  apiHost,
  webOrigin,
} from '@product/product-identity-shared/brand-hosts';
import { BUILT_IN_QUERY_NAMES } from '@product/puzzle-import-shared/built-in-answers';

const SETTINGS = { client_config: [{ id: 'setting', value: 1 }] };
const SETTINGS_NOW = { client_config: [{ id: 'setting', value: 2 }] };
const LOCAL_STACK = 'http://127.0.0.1:5276';
const PUBLISHED = { puzzle_content_publications: [{ id: 'community-pack' }] };

function website(
  serverUrl: string,
  released: readonly ReleasedQuestion[] = [SETTINGS_QUESTION]
) {
  const hash = hashQueryTables(SETTINGS);
  const [published] = COMMUNITY_PUZZLE_QUESTIONS;
  if (published === undefined) throw new Error('no public question');
  const live = (question: ReleasedQuestion): string =>
    new URL(publicAnswerPath(question), serverUrl).href;
  const files = new Map([
    [live(published), JSON.stringify({ hash, tables: PUBLISHED })],
    [live(SETTINGS_QUESTION), JSON.stringify({ hash, tables: SETTINGS_NOW })],
    [
      `${webOrigin()}/answers/index.json`,
      encodeReleasedAnswersIndex(
        new Map(
          released.map((question) => [releasedQuestionKey(question), hash])
        )
      ),
    ],
    [
      `${webOrigin()}/answers/${releasedAnswerFile(hash)}`,
      JSON.stringify(SETTINGS),
    ],
  ]);
  const asked: string[] = [];
  return {
    asked,
    live,
    published,
    answers: appReleasedAnswers({
      origin: webOrigin,
      serverUrl,
      server: (input) => {
        const url = input instanceof Request ? input.url : input.toString();
        asked.push(url);
        const text = files.get(url);
        return Promise.resolve(
          new Response(text ?? null, { status: text === undefined ? 404 : 200 })
        );
      },
    }),
  };
}

test('the app looks for exactly the answers that read the same for everyone', () => {
  const { answers } = website(`https://${apiHost()}`);
  const released = new Set([
    ...BUILT_IN_QUERY_NAMES,
    ...[...RELEASED_QUESTIONS, ...PUBLIC_QUESTIONS].map(({ name }) => name),
  ]);

  expect(Object.keys(APP_QUERIES).filter(answers.covers).toSorted()).toEqual(
    [...released].toSorted()
  );
});

test('packs come with the app and everything else from the website', async () => {
  const { answers, asked } = website(`https://${apiHost()}`);

  for (const { gameId, packs } of GAME_PUZZLE_PACKS) {
    const answer = await answers.answer({
      name: 'puzzleContentPlatformPacks',
      params: { gameId },
    });
    if (answer.status !== 'ok' || !('tables' in answer))
      throw new Error(`${gameId}: expected rows`);
    expect(answer.tables['puzzle_content_publications']).toHaveLength(
      packs.length
    );
  }
  expect(asked).toEqual([]);

  expect(await answers.answer(SETTINGS_QUESTION)).toMatchObject({
    tables: SETTINGS,
  });
  expect(asked.map((url) => new URL(url).origin)).toEqual([
    webOrigin(),
    webOrigin(),
  ]);
});

test('a release without settings leaves them to the server, anonymously', async () => {
  const { answers, asked, live } = website(`https://${apiHost()}`, []);

  expect(await answers.answer(SETTINGS_QUESTION)).toMatchObject({
    tables: SETTINGS_NOW,
  });
  expect(asked.at(-1)).toBe(live(SETTINGS_QUESTION));
});

test('what people publish is asked from the server without naming anyone', async () => {
  for (const serverUrl of [`https://${apiHost()}`, LOCAL_STACK]) {
    const { answers, asked, live, published } = website(serverUrl);

    expect(await answers.answer(published)).toMatchObject({
      tables: PUBLISHED,
    });
    expect(asked).toEqual([live(published)]);
  }
});

test('a local stack was never released, so its own server answers', async () => {
  const { answers, asked, live } = website(LOCAL_STACK);

  expect(
    await answers.has({
      name: 'puzzleContentPlatformPacks',
      params: { gameId: 'sokoban' },
    })
  ).toBe(false);
  expect(asked).toEqual([]);

  expect(await answers.answer(SETTINGS_QUESTION)).toMatchObject({
    tables: SETTINGS_NOW,
  });
  expect(asked).toEqual([live(SETTINGS_QUESTION)]);
});
