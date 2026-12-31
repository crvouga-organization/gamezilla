import { expect, test } from 'bun:test';
import { gitCommand, gitSource } from '../src/git-source';

const path = 'product/play/example/tests/a.test.ts';

test('a search that finds nothing is an answer, not an outage', async () => {
  const replies = [
    { status: 0, stdout: `HEAD:${path}:3:hello\n`, stderr: '' },
    { status: 1, stdout: '', stderr: '' },
    { status: 128, stdout: '', stderr: 'fatal' },
  ];
  const source = gitSource(
    gitCommand(() => replies.shift() ?? { status: 0, stdout: '', stderr: '' }),
    ['product']
  );
  expect(await source.search('hello')).toEqual([`${path}:3:hello`]);
  expect(await source.search('absent')).toEqual([]);
  await expect(source.search('broken')).rejects.toThrow('git grep failed');
});
