import { expect, test } from 'bun:test';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import {
  ONLINE_SPACE_HOSTS_LIMIT,
  onlineSpaceHosts,
} from '@product/spaces-shared/open-space-sessions-query';
import * as z from 'zod';

const spaceIds = z.array(z.string().min(1)).max(ONLINE_SPACE_HOSTS_LIMIT);
const ASKED = {
  schema: onlineSpaceHosts.params,
  reference: z.object({ spaceIds: spaceIds.min(1) }),
};
const ANSWERED = {
  schema: onlineSpaceHosts.result,
  reference: z.object({ spaceIds }),
};

const ids = (count: number) =>
  Array.from({ length: count }, (_, index) => `space_${index}`);

const answers: readonly unknown[] = [
  { spaceIds: [] },
  { spaceIds: ['space_1', 'space_1'] },
  { spaceIds: ['space_1'], hostIds: ['person_1'] },
  { spaceIds: ids(ONLINE_SPACE_HOSTS_LIMIT) },
  { spaceIds: ids(ONLINE_SPACE_HOSTS_LIMIT + 1) },
  { spaceIds: [''] },
  { spaceIds: ['space_1', 7] },
  { spaceIds: ['space_1', null] },
  { spaceIds: new Array(2) },
  { spaceIds: 'space_1' },
  { spaceIds: { 0: 'space_1', length: 1 } },
  { spaceIds: null },
  {},
  [],
  [['space_1']],
  null,
  undefined,
  'space_1',
  7,
];

test.each(answers.map((answer) => [answer]))(
  'reads %j exactly as the shared schema library would',
  async (answer) => {
    for (const { schema, reference } of [ASKED, ANSWERED]) {
      const expected = reference.safeParse(answer);
      const read = await parseStandardSchema(schema, answer);
      expect(read.ok).toBe(expected.success);
      if (read.ok) expect<unknown>(read.value).toStrictEqual(expected.data);
      else expect(read.issues.length).toBeGreaterThan(0);
    }
  }
);

test('nobody asks about no space at all, but the answer may name none', async () => {
  const none = { spaceIds: [] };
  expect((await parseStandardSchema(ASKED.schema, none)).ok).toBe(false);
  expect((await parseStandardSchema(ANSWERED.schema, none)).ok).toBe(true);
});

test('a reader cannot change the list it was given', async () => {
  const given = { spaceIds: ['space_1'] };
  const read = await parseStandardSchema(onlineSpaceHosts.result, given);
  if (!read.ok) throw new Error('A valid list was refused');
  read.value.spaceIds.push('space_2');
  expect(given.spaceIds).toEqual(['space_1']);
});
