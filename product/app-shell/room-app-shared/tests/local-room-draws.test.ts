import { expect, test } from 'bun:test';
import {
  LOCAL_ROOM_DRAWS_PATH,
  localRoomDraws,
} from '@product/room-app-shared/local-room-draws';

const API = 'http://127.0.0.1:8787';

test('chosen draws go to the room they are for, with the token of the local stack', async () => {
  const sent: unknown[] = [];
  const choose = localRoomDraws(API, 'test-token', async (request) => {
    const url = new URL(request.url);
    sent.push({
      place: url.origin + url.pathname,
      topic: url.searchParams.get('topic'),
      method: request.method,
      token: request.headers.get('x-room-service-token'),
      draws: await request.json(),
    });
    return new Response(null, { status: 204 });
  });

  await choose('space:one', [0.25, 0.5]);

  expect(sent).toEqual([
    {
      place: API + LOCAL_ROOM_DRAWS_PATH,
      topic: 'space:one',
      method: 'POST',
      token: 'test-token',
      draws: [0.25, 0.5],
    },
  ]);
});

test('a room that refuses its draws fails the scenario that chose them', async () => {
  const choose = localRoomDraws(
    API,
    'wrong-token',
    async () => new Response(null, { status: 403 })
  );
  await expect(choose('space:one', [0.5])).rejects.toThrow(
    'The room space:one did not take its draws: 403'
  );
});
