import type { ClipboardPort } from '@platform/device-shared/clipboard';
import type {
  OriginAvailability,
  OriginAvailabilitySnapshot,
} from '@platform/http-client-shared/origin-availability';
import type { HttpFetch } from '@platform/http-client-shared/types';
import type { ServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import type { ClientEnv } from '@product/app-env-client/client-env';
import {
  isGuestIntroductionOpen,
  untilGuestIntroduced,
} from '@product/auth-shared/guest-introduction';
import { personalApiPath } from './personal-request';

const SPACE_LINK = /\/space\/[^\s/?#]+/u;

export function createDemandingHttp(
  demand: ServerDemand,
  send: HttpFetch
): HttpFetch {
  return (input, init) => {
    const path = personalApiPath(input);
    if (path !== null) demand.need(`request:${path}`);
    return send(input, init);
  };
}

export function createDemandedOrigin(
  demand: ServerDemand,
  physical: OriginAvailability
): OriginAvailability {
  if (physical.kind === 'always') return physical;
  const unasked: OriginAvailabilitySnapshot = {
    phase: 'probing',
    lastLatencyMs: null,
    healthUrl: physical.getSnapshot().healthUrl,
    notAskedYet: true,
  };
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };
  let started = false;
  physical.subscribe(notify);
  demand.onNeeded(() => {
    if (started) physical.start();
    notify();
  });
  return {
    ...boundMethods(physical),
    getSnapshot: () => (demand.isNeeded() ? physical.getSnapshot() : unasked),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      started = true;
      if (demand.isNeeded()) physical.start();
    },
    stop() {
      started = false;
      physical.stop();
    },
    waitUntilAvailable(signal) {
      demand.need('wait-for-server');
      return physical.waitUntilAvailable(signal);
    },
    refresh() {
      demand.need('check-server');
      return physical.refresh();
    },
  };
}

function boundMethods(origin: OriginAvailability) {
  return {
    kind: origin.kind,
    isKnownUnreachable: () => origin.isKnownUnreachable(),
    noteNetworkFailure: () => origin.noteNetworkFailure(),
    noteSuccess: () => origin.noteSuccess(),
    isHealthProbeUrl: (href: string) => origin.isHealthProbeUrl(href),
    matchesOrigin: (href: string) => origin.matchesOrigin(href),
  };
}

type ShareLink = NonNullable<ClientEnv['shareLink']>;

export function createDemandingLinks(
  demand: ServerDemand,
  source: Pick<ClientEnv, 'clipboard' | 'shareLink'>
): Pick<ClientEnv, 'clipboard' | 'shareLink'> {
  const noteLink = (text: string): void => {
    if (SPACE_LINK.test(text)) demand.need('shared-link');
  };
  const clipboard: ClipboardPort = {
    ...source.clipboard,
    writeText: (text) => {
      noteLink(text);
      return source.clipboard.writeText(text);
    },
  };
  const share = source.shareLink;
  if (share === undefined) return { clipboard };
  const shareLink: ShareLink = (path, details) => {
    noteLink(path);
    return share(path, details);
  };
  return { clipboard, shareLink };
}

const FIRST_CONTACT_WAIT_MS = 15_000;

export function createFirstContact(
  demand: ServerDemand,
  origin: OriginAvailability,
  source: Pick<ClientEnv, 'secureStorage' | 'timers'>
): () => boolean | Promise<boolean> {
  const answers = (): boolean => origin.getSnapshot().phase === 'available';
  const introduce = async (): Promise<boolean> => {
    demand.need('account-choice');
    const limit = new AbortController();
    const timer = source.timers.setTimeout(
      () => limit.abort(),
      FIRST_CONTACT_WAIT_MS
    );
    try {
      await untilServerSettles(origin, limit.signal);
      if (answers())
        await untilGuestIntroduced(source.secureStorage, limit.signal);
    } finally {
      source.timers.clearTimeout(timer);
    }
    return answers();
  };
  return () =>
    demand.isNeeded() && !isGuestIntroductionOpen(source.secureStorage)
      ? !origin.isKnownUnreachable()
      : introduce();
}

async function untilServerSettles(
  origin: OriginAvailability,
  signal: AbortSignal
): Promise<void> {
  const settled = Promise.withResolvers<void>();
  const check = (): void => {
    if (
      signal.aborted ||
      origin.getSnapshot().phase === 'available' ||
      origin.isKnownUnreachable()
    )
      settled.resolve();
  };
  const stop = origin.subscribe(check);
  signal.addEventListener('abort', check, { once: true });
  check();
  try {
    await settled.promise;
  } finally {
    stop();
    signal.removeEventListener('abort', check);
  }
}
