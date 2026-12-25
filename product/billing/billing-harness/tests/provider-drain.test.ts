import '@product/test-world-harness/preload';
import { expect, spyOn, test } from 'bun:test';
import { productExtra } from '@product/test-world-harness/harness';
import { openHarness } from './open-billing-harness';

test.each(['google', 'apple'] as const)(
  'the virtual clock waits for %s requests and current billing deliveries before draining the server',
  async (provider) => {
    await using run = await openHarness();
    await run.read(async (world) => {
      const idp = world.harness.idps[provider];
      const billing = world.harness.billing;
      if (!billing) throw new Error('Missing billing provider');
      const identity = Promise.withResolvers<Response>();
      const delivery = Promise.withResolvers<void>();
      const sending = Promise.withResolvers<void>();
      const events: string[] = [];
      const sign = spyOn(idp.runtime, 'fetch').mockReturnValueOnce(
        identity.promise
      );
      const send = spyOn(billing, 'settled').mockImplementationOnce(() => {
        events.push('delivery');
        sending.resolve();
        return delivery.promise;
      });
      try {
        const pending = idp.fetch(idp.origin);
        const drain = productExtra(world)
          .drainServerHttp.current()
          .then(() => {
            events.push('idle');
          });
        const independent = await idp.fetch(idp.origin + '/__admin/state');
        expect(independent.ok).toBe(true);
        expect(events).toEqual([]);
        identity.resolve(new Response(null, { status: 204 }));
        expect((await pending).status).toBe(204);
        await Promise.race([sending.promise, drain]);
        expect(events).toEqual(['delivery']);
        delivery.resolve();
        await drain;
        expect(events).toEqual(['delivery', 'idle']);
      } finally {
        identity.resolve(new Response(null, { status: 204 }));
        delivery.resolve();
        sign.mockRestore();
        send.mockRestore();
      }
    });
  }
);
