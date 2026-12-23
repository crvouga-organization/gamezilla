import type { JourneyHost } from '@libs/runtime-harness-ts/journey-types';

function refuse(key: string): never {
  throw new Error(
    `this feature opens a browser (journey.${key}): take it off BROWSER_FREE_FEATURES in apps/product-ts/scripts/health.ts`
  );
}

const REFUSED_JOURNEY_TARGET: JourneyHost = {
  get runId() {
    return refuse('runId');
  },
  now: () => refuse('now'),
  elapse: () => refuse('elapse'),
  get browser() {
    return refuse('browser');
  },
  get providerNavigation() {
    return refuse('providerNavigation');
  },
  get showsPuzzleAnswers() {
    return refuse('showsPuzzleAnswers');
  },
  open: () => refuse('open'),
  openAndChooseSettings: () => refuse('openAndChooseSettings'),
  reopenEachScreen: () => refuse('reopenEachScreen'),
  openPeer: () => refuse('openPeer'),
  get peerDevice() {
    return refuse('peerDevice');
  },
  act: () => refuse('act'),
  actAsGuest: () => refuse('actAsGuest'),
  spaceLink: () => refuse('spaceLink'),
  copiedSpaceLink: () => refuse('copiedSpaceLink'),
  guestMember: () => refuse('guestMember'),
  openLink: () => refuse('openLink'),
  openGuest: () => refuse('openGuest'),
  offline: () => refuse('offline'),
  online: () => refuse('online'),
  reopen: () => refuse('reopen'),
  defer: () => refuse('defer'),
  settle: () => refuse('settle'),
};

export function browserFreeJourney(): JourneyHost {
  return new Proxy(REFUSED_JOURNEY_TARGET, {
    get: (_target, key) => refuse(String(key)),
  });
}
