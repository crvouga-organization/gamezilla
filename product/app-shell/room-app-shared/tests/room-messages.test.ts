import { expect, test } from 'bun:test';
import { createMessageNamespace } from '@platform/message-shared/message';
import { createRoomService } from '@product/room-app-shared/create-room-service';

const payload = createMessageNamespace('fixture')(
  'command',
  (input): input is object => typeof input === 'object'
)({});

test('the answer of a room says when it began with this message', async () => {
  const answers = [
    { ok: true, state: {}, isFirst: true },
    { ok: true, state: {} },
    { ok: true, state: {}, isFirst: 'yes' },
  ];
  const service = createRoomService({
    idFromName: () => ({}),
    get: () => ({ fetch: async () => Response.json(answers.shift()) }),
  });
  const send = () => service.send('space:fixture', 'command', payload);
  expect(await send()).toEqual({ ok: true, state: {}, isFirst: true });
  expect(await send()).toEqual({ ok: true, state: {} });
  expect(await send()).toEqual({ ok: true, state: {} });
});

test('a room is told which message is its last', async () => {
  const heard: unknown[] = [];
  const service = createRoomService({
    idFromName: () => ({}),
    get: () => ({
      fetch: async (request) => {
        heard.push(await request.json());
        return Response.json({ ok: true, state: {} });
      },
    }),
  });
  await service.send('space:fixture', 'command-1', payload);
  await service.send('space:fixture', 'command-2', payload, { isLast: true });
  expect(heard).toEqual([
    { operation: 'send', commandId: 'command-1', payload },
    { operation: 'send', commandId: 'command-2', payload, isLast: true },
  ]);
});
