// @io-wall-ok process
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { createBrowserFaults } from './browser-faults';
import type { BrowserKind } from './browser-kinds';
import type { BrowserThread, ThreadHost } from './browser-thread';
import type { WorkerPrograms } from './browser-workers';
import type { Decides, Letters } from './letters';
import { countLetters } from './letters';
import type { BroadcastChannels, OnTheWay } from './messages';
import { createBroadcastChannels } from './messages';
import type { OriginFiles } from './origin-files';
import { createOriginFiles } from './origin-files';
import type { Rhythm } from './pace';
import { rhythmOf } from './pace';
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

type People = { movedAtMs: number };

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
  readonly troubles: Troubles;
  readonly workerStarts: number[];
  readonly people: People;
  readonly letters: Letters;
  readonly rhythm: Rhythm;
  readonly problems: readonly string[];
};

const asSent: OnTheWay = (data) => [data];

export function noteMove(people: People, atMs: number): void {
  people.movedAtMs = Math.max(people.movedAtMs, atMs);
}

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

type Troubles = ReturnType<typeof createBrowserFaults>;

const lettingGo =
  ({ ports, scheduler }: Session, troubles: Troubles) =>
  (release: () => void): void => {
    const { linger, recorder } = troubles;
    if (linger === null) {
      recorder.visit('handlesLinger', [0, 400], false);
      release();
    } else {
      scheduler.schedule(release, ports.clock.now() + linger[1]);
      recorder.visit('handlesLinger', linger, true);
    }
  };

function noticed({ counted }: Letters, tampering: Tampering): Tampering {
  return {
    ...tampering,
    toTab: counted(tampering.toTab),
    toSharedWorker: counted(tampering.toSharedWorker),
    toDatabaseWorker: counted(tampering.toDatabaseWorker),
    fromDatabaseWorker: counted(tampering.fromDatabaseWorker),
    betweenTabs: counted(tampering.betweenTabs),
  };
}

export function openBrowser(
  session: Session,
  how: {
    readonly kind: BrowserKind;
    readonly programs: WorkerPrograms;
    readonly tampering?: () => Partial<Tampering>;
    readonly decides?: Decides;
  }
): Browser {
  const problems: string[] = [];
  const report = (error: unknown): void => {
    problems.push(String(error));
  };
  rejectionsNobodyHears(session, report);
  const letters = countLetters(how.decides ?? (() => false));
  const tampering = noticed(letters, { ...UNTOUCHED, ...how.tampering?.() });
  const troubles = createBrowserFaults();
  const { recorder } = troubles;
  const { clock } = session.ports;
  const rhythm = rhythmOf(how.kind.pace, session.ports.rng.fork('pace'));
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
    files: createOriginFiles(lettingGo(session, troubles), {
      recorder,
      sharesFiles: tampering.sharesFiles,
      lostFolder: how.kind.lostFolder,
      lasts: rhythm.storage,
    }),
    locks: createWebLocks(rhythm.lock),
    channels: createBroadcastChannels({
      onTheWay: tampering.betweenTabs,
      lasts: rhythm.message,
    }),
    deviceArea: createAreaStore({
      recorder,
      saveLater,
      tellsKeptPages: how.kind.tellsKeptPages,
      lasts: rhythm.message('storage events'),
    }),
    newTabArea: () => createAreaStore({ saveLater: (save) => save() }),
    workers: new Map(),
    troubles,
    workerStarts: [],
    people: { movedAtMs: clock.now() },
    letters,
    rhythm,
    problems,
  };
}
