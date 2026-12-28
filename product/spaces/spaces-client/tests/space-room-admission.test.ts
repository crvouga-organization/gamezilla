import { describe, expect, test } from 'bun:test';
import { readSpaceRoomAdmission } from '@product/spaces-client/space-room-admission';
import { ROOM_ENDED } from '@product/spaces-shared/space-room-topic';

describe('what the room gateway said about this device', () => {
  test('only the gateway refusing is a refusal', async () => {
    expect(
      await readSpaceRoomAdmission(
        Response.json({ error: 'not in the space' }, { status: 403 })
      )
    ).toEqual({
      verdict: 'refused',
      reason: 'not in the space',
      ended: false,
    });
  });

  test('a refusal because the space has stopped is told apart', async () => {
    expect(
      await readSpaceRoomAdmission(
        Response.json({ error: ROOM_ENDED }, { status: 403 })
      )
    ).toEqual({ verdict: 'refused', reason: ROOM_ENDED, ended: true });
  });

  test('a refusal without words is still a refusal, not a stop', async () => {
    const verdict = await readSpaceRoomAdmission(
      new Response('', { status: 403 })
    );
    expect(verdict).toMatchObject({ verdict: 'refused', ended: false });
  });

  test('admitted', async () => {
    expect(
      await readSpaceRoomAdmission(new Response(null, { status: 204 }))
    ).toEqual({ verdict: 'admitted' });
  });

  test.each([401, 404, 500, 502, 503])(
    'status %i leaves the space to be asked about again',
    async (status) => {
      expect(
        await readSpaceRoomAdmission(new Response('nope', { status }))
      ).toEqual({ verdict: 'unknown', reason: `status ${status}` });
    }
  );
});
