import type { Browser } from '@platform/browser-model-harness/browser';
import type { Tab } from '@platform/browser-model-harness/browser-tabs';
import type { SharedWorkers } from '@platform/browser-model-harness/browser-workers';
import type { Findings } from '@platform/storage-scenarios-harness/kept-contracts';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { Page } from './browser-page';
import type { Kept, KeptRow } from './kept-rows';
import type { ProductScripts } from './product-scripts';
import type { Ledger, Loss } from './work-ledger';

export const TABS = 3;

type Rule =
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
  | 'left behind';

export type AppPage = {
  readonly id: number;
  readonly page: Page;
  readonly calls: Map<number, string>;
  readonly view: {
    rows: readonly KeptRow[] | null;
    isReading: boolean;
    isStale: boolean;
    isClosed: boolean;
  };
  readonly announced: { heard: number; readonly since: number };
  readonly clearing: Loss[];
};

export type Change = { readonly page: number; doneAt: number | null };

export type World = {
  readonly session: Session;
  readonly browser: Browser;
  readonly sharedWorkers: SharedWorkers;
  readonly scripts: ProductScripts;
  readonly tabs: readonly Tab<AppPage>[];
  readonly ledger: Ledger;
  readonly changes: Change[];
  readonly kept: () => Kept;
  readonly load: (tab: Tab<AppPage>) => void;
  readonly before: { kept: Kept; turn: number };
  readonly findings: Findings<Rule>;
  readonly tally: { pages: number };
};
