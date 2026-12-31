import type { Browser } from '@platform/browser-model-harness/browser';
import type { Tab } from '@platform/browser-model-harness/browser-tabs';
import type { SharedWorkers } from '@platform/browser-model-harness/browser-workers';
import type { Findings } from '@platform/storage-scenarios-harness/kept-contracts';
import { noFindings } from '@platform/storage-scenarios-harness/kept-contracts';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { Page } from './browser-page';
import type { Kept, KeptRow } from './kept-rows';
import type { Ledger, Loss } from './work-ledger';
import { createLedger } from './work-ledger';

export const TABS = 3;

export type Rule =
  | 'one worker'
  | 'saved'
  | 'erased'
  | 'whole'
  | 'apart'
  | 'undone'
  | 'once'
  | 'order'
  | 'look'
  | 'reset'
  | 'echo'
  | 'code'
  | 'pace'
  | 'answered'
  | 'works'
  | 'views'
  | 'left page'
  | 'served'
  | 'left behind';

export type Progress = 'asked' | 'sent' | 'begun';

export type Call = {
  readonly what: string;
  readonly askedAt: number;
  readonly isPromised: boolean;
  readonly progress: () => Progress;
};

export type AppPage = {
  readonly id: number;
  readonly page: Page;
  readonly calls: Map<number, Call>;
  readonly view: {
    rows: readonly KeptRow[] | null;
    isReading: boolean;
    isStale: boolean;
    isClosed: boolean;
    isLeaving: boolean;
    isReady: boolean;
  };
  readonly announced: { heard: number; readonly sinceMs: number };
  readonly clearing: Loss[];
};

export type Change = {
  readonly page: number;
  doneAtMs: number | null;
  mayComeTwice: boolean;
};

export type AppAround = {
  readonly isTroubled: () => boolean;
  readonly isInTransaction: () => boolean;
  readonly calmDown: () => void;
  readonly whenDone: (run: () => void) => void;
};

export type World = {
  readonly session: Session;
  readonly browser: Browser;
  readonly sharedWorkers: SharedWorkers;
  readonly native: AppAround | null;
  readonly tabs: readonly Tab<AppPage>[];
  readonly ledger: Ledger;
  readonly changes: Change[];
  readonly begun: Set<number>;
  readonly kept: () => Kept;
  readonly load: (tab: Tab<AppPage>) => void;
  readonly before: { kept: Kept; turn: number };
  readonly calm: {
    from: number;
    leftAt: number | null;
    killedAt: number | null;
  };
  readonly findings: Findings<Rule>;
  readonly tally: { pages: number };
};

type Books = Pick<
  World,
  'ledger' | 'changes' | 'begun' | 'before' | 'calm' | 'findings' | 'tally'
>;

export function emptyBooks(): Books {
  return {
    ledger: createLedger(),
    changes: [],
    begun: new Set(),
    before: { kept: { state: 'absent', rows: [] }, turn: 0 },
    calm: { from: 0, leftAt: null, killedAt: null },
    findings: noFindings(),
    tally: { pages: 0 },
  };
}
