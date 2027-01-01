import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type { HubMuxIdentity } from '@platform/pubsub-websocket-server/hub';
import {
  HUB_LISTEN_ONLY_HEADER,
  HUB_MUX_HEADER,
  HUB_MUX_IDENTITY_HEADER,
} from '@platform/pubsub-websocket-server/hub-headers';
import { createHubHost } from '@platform/pubsub-websocket-server/hub-host';
import { hubUpgradeRequest } from '@platform/pubsub-websocket-server/hub-upgrade';
import {
  MUX_PROTOCOL_VERSION,
  parseHubFrame,
} from '@platform/pubsub-websocket-shared/wire';

const ALICE = { actorId: 'alice', deviceId: 'phone', accountId: 'alice' };
const TICKET = 'x-upgrade-ticket';

function unused(): never {
  throw new Error('an upgrade alone must not dispatch any mux operation');
}

function localHub() {
  const opened = new Map<
    string,
    { identity: HubMuxIdentity; request: Request }
  >();
  const host = createHubHost({
    createId: () => 'c',
    logger: createNoopLogger(),
    upgradeHeader: TICKET,
    now: () => 0,
    mux: {
      syncQuery: unused,
      syncMutate: unused,
      authRebind: unused,
      obsBeat: unused,
      obsEnd: unused,
      obsTelemetry: unused,
    },
    onMuxOpen: (id, identity, request) => opened.set(id, { identity, request }),
    onMuxClose: (id) => opened.delete(id),
  });
  const request = hubUpgradeRequest(
    new Request('https://api.test/api/pubsub', {
      headers: { upgrade: 'websocket', [TICKET]: 'ticket' },
    }),
    ['user:alice'],
    null,
    { mux: true, identity: ALICE }
  );
  const admit = async () => {
    const response = await host.namespace.get({}).fetch(request);
    expect(response.status).toBe(101);
    const data = present(host.takeUpgrade('ticket'), 'open ticket');
    expect(host.takeUpgrade('ticket')).toBeUndefined();
    return data;
  };
  const frames: unknown[] = [];
  const peer = {
    send: (raw: string) => frames.push(parseHubFrame(raw)),
    close: unused,
  };
  return { host, opened, admit, request, frames, peer };
}

test('the local hub grants mux only to the original admitted ticket and forgets its binding', async () => {
  const { host, opened, admit, request, frames, peer } = localHub();
  const ticket = await admit();
  expect(ticket).toEqual({ connId: 'c', grants: ['user:alice'] });
  expect(opened.size).toBe(0);
  await host.open(ticket, peer);
  expect(opened.get('c')?.identity).toEqual(ALICE);
  expect(opened.get('c')?.request).toBe(request);
  await host.close(ticket);
  expect(opened.size).toBe(0);
  await host.open(ticket, peer);
  expect(opened.size).toBe(0);
  await host.close(ticket);
  expect(frames).toEqual([
    { op: 'grants', topics: ['user:alice'], mux: MUX_PROTOCOL_VERSION },
    { op: 'grants', topics: ['user:alice'] },
  ]);
});

test.each([
  [HUB_LISTEN_ONLY_HEADER, '1'],
  [HUB_MUX_HEADER, '0'],
  [HUB_MUX_IDENTITY_HEADER, '{}'],
] as const)(
  'the local hub withholds mux for %s = %s',
  async (header, value) => {
    const { host, opened, admit, request, frames, peer } = localHub();
    request.headers.set(header, value);
    const ticket = await admit();
    await host.open(ticket, peer);
    expect(opened.size).toBe(0);
    expect(frames).toEqual([{ op: 'grants', topics: ['user:alice'] }]);
    await host.close(ticket);
  }
);

test('a canceled handshake reaching the hub late cannot leave an upgrade ticket', async () => {
  const { host, request, opened } = localHub();
  const controller = new AbortController();
  const original = new Request(request, { signal: controller.signal });
  const forwarded = hubUpgradeRequest(original, ['user:alice'], null, {
    mux: true,
    identity: ALICE,
  });
  controller.abort();
  const response = await host.namespace.get({}).fetch(forwarded);
  expect(response.status).toBe(400);
  expect(host.takeUpgrade('ticket')).toBeUndefined();
  expect(opened.size).toBe(0);
});
