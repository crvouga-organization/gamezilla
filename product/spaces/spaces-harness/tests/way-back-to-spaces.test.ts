import '@product/test-world-harness/preload';
import { expect, test } from 'bun:test';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FRIENDS_BLOCK_RELATION } from '@product/friends-shared/block-relation';
import { FRIENDS_SUB } from '@product/friends-shared/sub';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { openHarness } from '@product/test-world-harness/open-harness';
import { composeHarnessSlices } from '@product/test-world-harness/slices';
import { PROFILE_SUB } from '@product/profile-shared/sub';
import { startSpace, stopSpace } from '@product/spaces-harness/space-actions';
import { forgetSpace } from '@product/spaces-harness/space-unreachable';
import { spacesHarnessSlice } from '@product/spaces-harness/spaces-harness-slice';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';

const SHOWN_WITHIN_MS = 20_000;
const NOWHERE = '/space/6f1d2c9e-0b54-4c0e-9a53-2f7f5a0d1b77';

const system = defineProductSystem(
  composeHarnessSlices('spaces', [
    { name: 'profile', sub: PROFILE_SUB },
    spacesHarnessSlice({
      games: [],
      clients: [],
      blocks: FRIENDS_BLOCK_RELATION,
    }),
    {
      name: 'friends',
      sub: {
        ...FRIENDS_SUB,
        queries: FRIENDS_SUB.queries.filter((query) =>
          FRIENDS_SUB.sessionQueries?.includes(query.name)
        ),
      },
    },
    {
      name: 'billing',
      sub: {
        name: 'billing',
        tables: BILLING_TABLES,
        queries: [],
        topicMap: {},
        mutations: async () => [],
      },
    },
  ])
);

async function startSpaceOf(s: ProductHarness, host: string): Promise<string> {
  await Promise.resolve(startSpace.act(s, host));
  const link = await readSpaceLink(s, host);
  if (!link) throw new Error(`${host} has no link to the space they started`);
  return link;
}

const DEAD_ENDS: readonly {
  readonly page: string;
  readonly visitor: string;
  readonly wayBack: string;
  readonly link: (s: ProductHarness) => Promise<string>;
}[] = [
  {
    page: 'a space that has stopped',
    visitor: 'bob',
    wayBack: Handles.spaceStoppedBack,
    link: async (s) => {
      const link = await startSpaceOf(s, 'alice');
      await Promise.resolve(stopSpace.act(s, 'alice'));
      await startSpaceOf(s, 'bob');
      return link;
    },
  },
  {
    page: 'a space that does not exist',
    visitor: 'bob',
    wayBack: Handles.spaceNotFoundBack,
    link: async (s) => {
      await startSpaceOf(s, 'bob');
      return NOWHERE;
    },
  },
  {
    page: 'a space that cannot be reached',
    visitor: 'alice',
    wayBack: Handles.spaceUnreachableBack,
    link: async (s) => {
      const link = await startSpaceOf(s, 'alice');
      await Promise.resolve(forgetSpace.act(s, link));
      await s.actors.get('alice')?.openLink(NOWHERE);
      return link;
    },
  },
];

async function whereTheWayBackLeads(
  s: ProductHarness,
  person: string,
  link: string,
  wayBack: string
): Promise<string | undefined> {
  const ui = await actorUi(s, person);
  await s.actors.get(person)?.openLink(link);
  await ui.get(wayBack).expect.visible({ timeoutMs: SHOWN_WITHIN_MS });
  await ui.get(wayBack).tap();
  await s.session.waitForIdle();
  return s.actors.get(person)?.currentPath();
}

test.each(DEAD_ENDS)(
  '"Back to Spaces" from $page leads to Spaces, also for somebody who comes from another page',
  async ({ visitor, wayBack, link }) => {
    await using s = await openHarness(system, { mode: 'fast' });
    const deadEnd = await s.read(link);
    expect(await s.read(whereTheWayBackLeads, visitor, deadEnd, wayBack)).toBe(
      '/'
    );
  },
  60_000
);
