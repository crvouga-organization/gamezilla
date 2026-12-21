import { expect, test } from 'bun:test';
import { openSaveServer } from './save-follow-on-fixture';

test('a save is confirmed while its follow-on delivery is still running', async () => {
  const gate = Promise.withResolvers<undefined>();
  const server = await openSaveServer(
    () =>
      new Promise<void>((resolve) => {
        resolve(gate.promise);
      })
  );
  try {
    const background: Promise<unknown>[] = [];
    const response = await server.saveWithBackground(background);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      verdicts: [{ mutationId: 'm-1', status: 'applied' }],
    });
    expect(server.events).toEqual([]);

    gate.resolve(undefined);
    await Promise.all(background);
    expect(server.events).toEqual(['delivered', 'disconnected']);
  } finally {
    await server.db.disconnect();
  }
});

test('a host that cannot work after answering delivers before it confirms', async () => {
  const server = await openSaveServer(() => Promise.resolve());
  try {
    const response = await server.save();
    expect(response.status).toBe(200);
    expect(server.events).toEqual(['delivered', 'disconnected']);
  } finally {
    await server.db.disconnect();
  }
});
