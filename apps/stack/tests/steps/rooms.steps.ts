import { expect } from 'bun:test';
import type { HttpClient } from '@platform/http-client-shared/types';
import {
  expectInvitationToBlack,
  inviteToBlack,
  readWhiteName,
} from '@product/app-shell-harness/game-session-journey';
import { hostDeferringStop } from '@product/app-shell-harness/journey-space';
import {
  expectInSpace,
  joinFromLink,
} from '@product/app-shell-harness/space-gestures';
import { workerName } from '@product/infra-shared/wrangler';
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
  expect(bindings).toContainEqual(
    expect.objectContaining({
      type: 'durable_object_namespace',
      name: 'ROOM',
      class_name: ROOM_CLASS,
    })
  );
});
