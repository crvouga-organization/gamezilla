// @io-wall-ok process
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { createBrowserFaults } from './browser-faults';
import type { BrowserKind } from './browser-kinds';
import type { BrowserThread, ThreadHost } from './browser-thread';
import type { WorkerPrograms } from './browser-workers';
import type { BroadcastChannels, OnTheWay } from './messages';
import { createBroadcastChannels } from './messages';
import type { OriginFiles } from './origin-files';
import { createOriginFiles } from './origin-files';
import type { AreaStore } from './storage-areas';
import { createAreaStore } from './storage-areas';
import type { WebLocks } from './web-locks';
import { createWebLocks } from './web-locks';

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
  readonly savesAreasAfterMs: number | null;
};

export type Browser = {
  readonly host: ThreadHost;
  readonly kind: BrowserKind;
  readonly programs: WorkerPrograms;
  readonly tampering: Tampering;
  readonly files: OriginFiles;
  readonly locks: WebLocks;
  readonly channels: BroadcastChannels;
  readonly deviceArea: AreaStore;
  readonly newTabArea: () => AreaStore;
  readonly workers: Map<BrowserThread, BrowserThread>;
  readonly troubles: ReturnType<typeof createBrowserFaults>;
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
  savesAreasAfterMs: null,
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
    readonly programs: WorkerPrograms;
    readonly tampering?: () => Partial<Tampering>;
  }
): Browser {
  const problems: string[] = [];
  const report = (error: unknown): void => {
    problems.push(String(error));
  };
  rejectionsNobodyHears(session, report);
  const tampering = { ...UNTOUCHED, ...how.tampering?.() };
  const troubles = createBrowserFaults();
  const { recorder } = troubles;
  const { clock } = session.ports;
  const letGo = (release: () => void): void => {
    const { linger } = troubles;
    if (linger === null) {
      recorder.visit('handlesLinger', [0, 400], false);
      release();
    } else {
      session.scheduler.schedule(release, clock.now() + linger[1]);
      recorder.visit('handlesLinger', linger, true);
    }
  };
  const saveLater = (save: () => void): void => {
    const ms = tampering.savesAreasAfterMs ?? how.kind.savesAreasAfterMs;
    if (ms === 0) save();
    else session.scheduler.schedule(save, clock.now() + ms);
  };
  return {
    host: { session, report },
    kind: how.kind,
    programs: how.programs,
    tampering,
    files: createOriginFiles(letGo, {
      recorder,
      sharesFiles: tampering.sharesFiles,
      lostFolder: how.kind.lostFolder,
    }),
    locks: createWebLocks(),
    channels: createBroadcastChannels(tampering.betweenTabs),
    deviceArea: createAreaStore({
      recorder,
      saveLater,
      tellsKeptPages: how.kind.tellsKeptPages,
    }),
    newTabArea: () => createAreaStore({ saveLater: (save) => save() }),
    workers: new Map(),
    troubles,
    workerStarts: [],
    problems,
  };
}
