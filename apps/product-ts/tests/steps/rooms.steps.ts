import { expect } from 'bun:test';
import { workerName } from '@libs/infra-shared-ts/wrangler';
import {
  expectInvitationToBlack,
  inviteToBlack,
  readWhiteName,
} from '@libs/runtime-harness-ts/game-session-journey';
import { hostDeferringStop } from '@libs/runtime-harness-ts/journey-space';
import {
  expectInSpace,
  joinFromLink,
} from '@libs/runtime-harness-ts/space-gestures';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';
import { Given, Step, Then, When } from './define';
import { requireSecret } from './live-world';

const CF_API = 'https://api.cloudflare.com/client/v4';
const ROOM_CLASS = 'RoomServer';

type Binding = Readonly<Record<string, unknown>>;

function bindingsOf(body: unknown): readonly Binding[] {
  if (typeof body !== 'object' || body === null || !('result' in body))
    throw new Error('Cloudflare script settings has no result');
  const result: unknown = body.result;
  if (typeof result !== 'object' || result === null || !('bindings' in result))
    throw new Error('Cloudflare script settings has no bindings');
  if (!Array.isArray(result.bindings))
    throw new Error('Cloudflare script bindings are not a list');
  return result.bindings.filter(
    (binding): binding is Binding =>
      typeof binding === 'object' && binding !== null
  );
}

async function scriptBindings(
  http: HttpClient,
  script: string
): Promise<readonly Binding[]> {
  const path = `/workers/scripts/${script}/settings`;
  const res = await http.fetch(
    `${CF_API}/accounts/${requireSecret('CLOUDFLARE_ACCOUNT_ID')}${path}`,
    {
      headers: {
        Authorization: `Bearer ${requireSecret('CLOUDFLARE_API_TOKEN')}`,
      },
    }
  );
  expect(res.status, `Cloudflare API ${path}`).toBe(200);
  return bindingsOf(await res.json());
}

Given('Alice opens a space in this environment', async (w) => {
  await w.journey.open('anonymous');
  await hostDeferringStop(w);
  await w.journey.act('Alice is inside', expectInSpace);
});
Step('Bob joins using the link Alice shares', async (w) => {
  await w.journey.openGuest(await w.journey.spaceLink());
  await w.journey.actAsGuest('Bob joins', joinFromLink);
  await w.journey.actAsGuest('Bob sees the shared space', expectInSpace);
});
Then('Bob is in the space Alice opened', async (w) => {
  await w.journey.actAsGuest('Bob is inside', expectInSpace);
});
When('Alice invites Bob to play Black in their space', async (w) => {
  await w.journey.act('Alice invites Bob', inviteToBlack);
});
Then('Bob sees the invitation from Alice to play Black', async (w) => {
  let creator = '';
  await w.journey.act('read the name of the host', async (ui) => {
    creator = await readWhiteName(ui);
  });
  expect(creator.length).toBeGreaterThan(0);
  await w.journey.actAsGuest(
    'the invitation reaches Bob',
    expectInvitationToBlack(creator)
  );
});

Then('the space service is available to the app', async (w) => {
  const bindings = await scriptBindings(w.http, workerName(w.deployed()));
  expect(
    bindings.some(
      (binding) =>
        binding['type'] === 'durable_object_namespace' &&
        binding['name'] === 'ROOM' &&
        binding['class_name'] === ROOM_CLASS
    )
  ).toBe(true);
});
