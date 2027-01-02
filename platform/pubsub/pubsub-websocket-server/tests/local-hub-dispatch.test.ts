import { expect, test } from 'bun:test';
import { asTopic } from '@platform/pubsub-shared/topic';
import {
  createHubPublisher,
  type HubNamespace,
  withLocalHubDispatch,
} from '@platform/pubsub-websocket-server/hub-publisher';
import { createHubRing } from '@platform/pubsub-websocket-server/hub-ring';
import { hubIndexOf, hubNameAt } from '@platform/pubsub-websocket-server/hub-seat';

type FakeHubId = {
  readonly name: string;
  equals(other: object): boolean;
  toString(): string;
};

function makeFakeId(name: string): FakeHubId {
  return {
    name,
    equals(other: object): boolean {
      return 'name' in other && (other as { name: unknown }).name === name;
    },
    toString(): string {
      return name;
    },
  };
}

function makeNamespace(
  remoteCalls: { readonly name: string; readonly body: string }[],
  ringHeader?: string
): HubNamespace {
  return {
    idFromName: (name) => makeFakeId(name),
    get: (id) => ({
      fetch: async (request) => {
        const name = (id as FakeHubId).name;
        remoteCalls.push({ name, body: await request.text() });
        const headers = new Headers();
        if (ringHeader !== undefined) headers.set('x-pubsub-hubs', ringHeader);
        return new Response(null, { status: 204, headers });
      },
    }),
  };
}

test('self-hub publish inside withLocalHubDispatch uses zero DO RPC calls', async () => {
  const remoteCalls: { readonly name: string; readonly body: string }[] = [];
  const localCalls: string[] = [];
  const namespace = makeNamespace(remoteCalls);
  const publisher = createHubPublisher(namespace, {
    routeOf: (topic) => ({ home: topic }),
  });
  const selfName = hubNameAt(0);

  await withLocalHubDispatch(
    {
      id: makeFakeId(selfName),
      fetch: async (request) => {
        localCalls.push(await request.text());
        return new Response(null, { status: 204 });
      },
    },
    async () => {
      await publisher.publish(asTopic('user:alice'), { pushSeq: '1' });
    }
  );

  expect(localCalls).toHaveLength(1);
  expect(remoteCalls).toHaveLength(0);
});

test('mixed batch routes self-shard locally and remote-shard over DO RPC', async () => {
  const remoteCalls: { readonly name: string; readonly body: string }[] = [];
  const localCalls: string[] = [];
  const ring = createHubRing();
  ring.learn(new Response(null, { headers: { 'x-pubsub-hubs': '4' } }));
  const namespace = makeNamespace(remoteCalls, '4');
  const publisher = createHubPublisher(namespace, {
    ring,
    routeOf: (topic) => ({ home: topic }),
  });

  const aliceTopic = asTopic('user:alice');
  const aliceIndex = hubIndexOf(aliceTopic, 4);
  let bobTopic = asTopic('user:bob-0');
  for (let i = 0; i < 64; i += 1) {
    const candidate = asTopic(`user:bob-${String(i)}`);
    if (hubIndexOf(candidate, 4) !== aliceIndex) {
      bobTopic = candidate;
      break;
    }
  }
  expect(hubIndexOf(bobTopic, 4)).not.toBe(aliceIndex);

  await withLocalHubDispatch(
    {
      id: makeFakeId(hubNameAt(aliceIndex)),
      fetch: async (request) => {
        localCalls.push(await request.text());
        return new Response(null, {
          status: 204,
          headers: { 'x-pubsub-hubs': '4' },
        });
      },
    },
    async () => {
      await publisher.publishBatch([
        { topic: aliceTopic, data: { pushSeq: '1' } },
        { topic: bobTopic, data: { pushSeq: '2' } },
      ]);
    }
  );

  expect(localCalls).toHaveLength(1);
  expect(localCalls[0]).toContain('user:alice');
  expect(remoteCalls).toHaveLength(1);
  expect(remoteCalls[0]?.body).toContain(String(bobTopic));
});

test('background promise created inside withLocalHubDispatch keeps local short-circuit', async () => {
  const remoteCalls: { readonly name: string; readonly body: string }[] = [];
  const localCalls: string[] = [];
  const namespace = makeNamespace(remoteCalls);
  const publisher = createHubPublisher(namespace, {
    routeOf: (topic) => ({ home: topic }),
  });

  let background: Promise<void> | undefined;
  await withLocalHubDispatch(
    {
      id: makeFakeId(hubNameAt(0)),
      fetch: async (request) => {
        localCalls.push(await request.text());
        return new Response(null, { status: 204 });
      },
    },
    async () => {
      background = Promise.resolve().then(() =>
        publisher.publish(asTopic('user:alice'), { pushSeq: '9' })
      );
    }
  );
  await background;

  expect(localCalls).toHaveLength(1);
  expect(remoteCalls).toHaveLength(0);
});
