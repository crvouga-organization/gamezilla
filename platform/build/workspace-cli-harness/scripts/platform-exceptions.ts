import type { PlatformException } from './platform-boundaries';

const COMPOSITION_ENTRY = 'composition entry that owns its browser lifecycle';
const WALL_ADAPTER =
  'wall adapter that is the only place its browser capability is read';

export const PLATFORM_EXCEPTIONS: readonly PlatformException[] = [
  {
    rule: 'direct-sound-playback',
    path: 'product/app-shell/app-root-client/src/wall-client-env.ts',
    reason: WALL_ADAPTER,
  },
  {
    rule: 'direct-sound-playback',
    path: 'product/app-shell/app-root-client/src/in-memory-client-ports.ts',
    reason: WALL_ADAPTER,
  },
  {
    rule: 'direct-sound-playback',
    path: 'product/app-shell/app-root-client/src/test-device-ports.ts',
    reason: WALL_ADAPTER,
  },
  {
    rule: 'direct-haptics',
    path: 'product/app-shell/app-root-client/src/wall-client-env.ts',
    reason: WALL_ADAPTER,
  },
  {
    rule: 'direct-haptics',
    path: 'product/app-shell/app-root-client/src/in-memory-client-ports.ts',
    reason: WALL_ADAPTER,
  },
  {
    rule: 'direct-haptics',
    path: 'product/app-shell/app-root-client/src/test-device-ports.ts',
    reason: WALL_ADAPTER,
  },
  {
    rule: 'direct-haptics',
    path: 'product/app-shell/app-root-client/src/assemble-client-env.ts',
    reason: WALL_ADAPTER,
  },
  {
    rule: 'global-listener',
    path: 'apps/client/src/main.tsx',
    reason: COMPOSITION_ENTRY,
  },
  {
    rule: 'history-manipulation',
    path: 'apps/client/src/root.ts',
    reason: 'startup stall recovery reloads the document before the app exists',
  },
  {
    rule: 'global-listener',
    path: 'product/app-shell/app-env-client/src/browser-boundaries.ts',
    reason:
      'installs the one set of interaction and error boundary listeners for observability',
  },
  {
    rule: 'module-scope-cache',
    path: 'product/app-shell/app-env-client/src/browser-identity.ts',
    reason: 'keyed by the four startup stages, so it cannot grow',
  },
  {
    rule: 'history-manipulation',
    path: 'product/app-shell/app-root-client/src/wall-client-env.ts',
    reason: WALL_ADAPTER,
  },
  {
    rule: 'frame-loop',
    path: 'product/app-shell/app-root-client/src/wall-client-env.ts',
    reason: WALL_ADAPTER,
  },
  {
    rule: 'history-manipulation',
    path: 'product/app-shell/app-root-client/src/wall-open-auth-session.ts',
    reason: 'redirecting to the identity provider leaves the app by design',
  },
  {
    rule: 'module-scope-cache',
    path: 'product/spaces/spaces-client/src/space-quiet-registry.ts',
    reason:
      'registrations are removed by the disposer returned from registerSpaceQuiet',
  },
];
