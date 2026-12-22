// @io-wall-ok process
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import type { BrowserThread, ThreadHost } from './browser-thread';
import type { BroadcastChannels, OnTheWay } from './messages';
import { createBroadcastChannels } from './messages';
import type { OriginFiles } from './origin-files';
import { createOriginFiles } from './origin-files';
import type { ProductScripts } from './product-scripts';
import type { WebLocks } from './web-locks';
import { createWebLocks } from './web-locks';

export type BrowserKind = {
  readonly hasSharedWorkers: boolean;
  readonly announcesFreezing: boolean;
  readonly announcesClosing: boolean;
};

export type Tampering = {
  readonly toTab: OnTheWay;
  readonly toSharedWorker: OnTheWay;
  readonly toDatabaseWorker: OnTheWay;
  readonly fromDatabaseWorker: OnTheWay;
  readonly betweenTabs: OnTheWay;
  readonly sharesFiles: boolean;
  readonly pauseOf: (ms: number) => number;
  readonly stopsTimers: boolean;
  readonly endsWorkers: boolean;
};

type BrowserTroubles = {
  failingDatabaseWorkers: number;
  failingSharedWorkers: number;
  endedSharedWorkers: number;
  handlesLingerMs: number;
  areOver: boolean;
};

export type Browser = {
  readonly host: ThreadHost;
  readonly kind: BrowserKind;
  readonly scripts: ProductScripts;
  readonly tampering: Tampering;
  readonly files: OriginFiles;
  readonly locks: WebLocks;
  readonly channels: BroadcastChannels;
  readonly databaseWorkers: Map<BrowserThread, BrowserThread>;
  readonly troubles: BrowserTroubles;
  readonly workerStarts: number[];
  readonly problems: readonly string[];
};

const asSent: OnTheWay = (data) => [data];

const UNTOUCHED: Tampering = {
  toTab: asSent,
  toSharedWorker: asSent,
  toDatabaseWorker: asSent,
  fromDatabaseWorker: asSent,
  betweenTabs: asSent,
  sharesFiles: false,
  pauseOf: (ms) => ms,
  stopsTimers: true,
  endsWorkers: true,
};

function rejectionsNobodyHears(
  session: Session,
  report: (reason: unknown) => void
): void {
  process.on('unhandledRejection', report);
  session.onDispose(() => {
    process.off('unhandledRejection', report);
  });
}

export function openBrowser(
  session: Session,
  how: {
    readonly kind: BrowserKind;
    readonly scripts: ProductScripts;
    readonly tampering?: () => Partial<Tampering>;
  }
): Browser {
  const problems: string[] = [];
  const report = (error: unknown): void => {
    problems.push(String(error));
  };
  rejectionsNobodyHears(session, report);
  const tampering = { ...UNTOUCHED, ...how.tampering?.() };
  const troubles: BrowserTroubles = {
    failingDatabaseWorkers: 0,
    failingSharedWorkers: 0,
    endedSharedWorkers: 0,
    handlesLingerMs: 0,
    areOver: false,
  };
  const { clock } = session.ports;
  const letGo = (release: () => void): void => {
    if (troubles.handlesLingerMs === 0) release();
    else
      session.scheduler.schedule(
        release,
        clock.now() + troubles.handlesLingerMs
      );
  };
  return {
    host: { session, report },
    kind: how.kind,
    scripts: how.scripts,
    tampering,
    files: createOriginFiles(letGo, tampering.sharesFiles),
    locks: createWebLocks(),
    channels: createBroadcastChannels(tampering.betweenTabs),
    databaseWorkers: new Map(),
    troubles,
    workerStarts: [],
    problems,
  };
}
