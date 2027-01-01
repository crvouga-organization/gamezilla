import { afterEach, expect, test } from 'bun:test';
import { wallClientEnv } from '@product/app-root-client/wall-client-env';
import { wallOfflineNetworkController } from '@product/app-root-client/wall-offline-network';
import { webOrigin } from '@product/product-identity-shared/brand-hosts';
import { createSpaceLink } from '@product/spaces-client/use-space-link';

const originalLocation = Object.getOwnPropertyDescriptor(
  globalThis,
  'location'
);
afterEach(() => {
  if (originalLocation)
    Object.defineProperty(globalThis, 'location', originalLocation);
  else Reflect.deleteProperty(globalThis, 'location');
});

const spaceId = '6f1d2c9e-0b54-4c0e-9a53-2f7f5a0d1b77';
test.each([
  ['Android', 'https://localhost', webOrigin()],
  ['iOS', 'capacitor://localhost', webOrigin()],
  ['iOS', 'null', webOrigin()],
  ['web', 'https://localhost', 'https://localhost'],
  [
    'web',
    'https://preview.example.test:8443',
    'https://preview.example.test:8443',
  ],
  ['web', 'http://localhost:5173', 'http://localhost:5173'],
] as const)(
  '%s copies a public space link from %s',
  async (host, origin, expected) => {
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: { origin },
    });
    const args = {
      serverUrl: 'https://api.example.test',
      offline: wallOfflineNetworkController(),
      http: {
        fetch: async () => {
          throw new Error('No HTTP expected');
        },
      },
      room: () => {
        throw new Error('No room expected');
      },
    };
    const web = wallClientEnv(args);
    const env =
      host === 'web'
        ? web
        : wallClientEnv({
            ...args,
            platform: {
              network: web.network,
              lifecycle: web.lifecycle,
              haptics: web.haptics,
              secureStorage: web.secureStorage,
              openExternalUrl: web.openExternalUrl,
              callbackUrl: webOrigin() + '/sso-callback',
              openAuthSession: async () => ({ type: 'cancel' }),
              shareLink: async () => {
                throw new Error('Copy must not open the sheet');
              },
            },
          });
    const copies: string[] = [];
    const links = createSpaceLink(
      {
        ...env,
        clipboard: {
          writeText: async (value) => {
            copies.push(value);
          },
        },
      },
      async () => undefined
    );
    await links.copy(spaceId, 'copy-link');
    expect(copies).toEqual([expected + '/space/' + spaceId]);
  }
);
