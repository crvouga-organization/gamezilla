import { expect, test } from 'bun:test';
import { type PromotePorts, promote } from '@product/infra-server/promote';
import { REQUEST, world } from './promotion-world';

// regression: release-cloudflare-version-read-10500
test.each([1, 3])(
  'read failures retry without replaying a traffic write (%i failures)',
  async (failures) => {
    const w = world({ relation: 'ahead' });
    let attempts = 0;
    const ports: PromotePorts = {
      ...w.ports,
      call: async (method, path, body) => {
        if (method === 'GET' && attempts++ < failures)
          throw new Error('Cloudflare read error 10500');
        return w.ports.call(method, path, body);
      },
    };
    const run = promote(ports, REQUEST);
    if (failures === 3) {
      await expect(run).rejects.toThrow('10500');
      expect(w.posts).toHaveLength(0);
    } else {
      await expect(run).resolves.toMatchObject({ kind: 'promoted' });
      expect(w.posts).toHaveLength(1);
    }
  }
);
