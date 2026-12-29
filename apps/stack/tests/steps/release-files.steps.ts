import { expect } from 'bun:test';
import {
  decodeReleasedAnswersIndex,
  decodeReleasedTables,
  RELEASE_ANSWERS_DIRECTORY,
  RELEASED_ANSWERS_INDEX,
  releasedAnswerFile,
} from '@platform/sync-engine-results-shared/released-answer-files';
import { releasedQuestionKey } from '@platform/sync-engine-results-shared/released-answers';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import {
  isRecordingFile,
  RECORDINGS_INDEX,
  RELEASE_RECORDINGS_DIRECTORY,
} from '@platform/tts-shared/recording-files';
import { RELEASED_QUESTIONS } from '@product/app-shell-shared/released-questions';
import { Then } from './define';
import type { LiveWorld } from './live-world';

async function readForAnyApp(
  w: LiveWorld,
  directory: string,
  file: string
): Promise<Response> {
  const response = await w.http.fetch(`${w.origins.web}/${directory}/${file}`);
  expect(response.status).toBe(200);
  expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  return response;
}

async function expectReleasedAnswers(w: LiveWorld): Promise<void> {
  const read = async (file: string) =>
    (await readForAnyApp(w, RELEASE_ANSWERS_DIRECTORY, file)).text();
  const index = decodeReleasedAnswersIndex(await read(RELEASED_ANSWERS_INDEX));
  expect([...index.keys()].toSorted()).toEqual(
    RELEASED_QUESTIONS.map(releasedQuestionKey).toSorted()
  );
  for (const hash of new Set(index.values()))
    expect(
      hashQueryTables(
        decodeReleasedTables(await read(releasedAnswerFile(hash)))
      )
    ).toBe(hash);
}

async function expectReleasedVoice(w: LiveWorld): Promise<void> {
  const list = await readForAnyApp(
    w,
    RELEASE_RECORDINGS_DIRECTORY,
    RECORDINGS_INDEX
  );
  const names: unknown = await list.json();
  const recording = Array.isArray(names) ? names.find(isRecordingFile) : null;
  if (typeof recording !== 'string')
    throw new Error('this release carries no voice recordings');
  const sound = await readForAnyApp(w, RELEASE_RECORDINGS_DIRECTORY, recording);
  expect(sound.headers.get('Content-Type')).toStartWith('audio/');
  expect((await sound.arrayBuffer()).byteLength).toBeGreaterThan(0);
}

Then(
  "the website itself hands out the app's settings, chess puzzles and voice recordings",
  async (w) => {
    await expectReleasedAnswers(w);
    await expectReleasedVoice(w);
  }
);
