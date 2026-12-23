import type { Findings } from '@libs/storage-scenarios-harness-ts/kept-contracts';
import type { Browser } from '@pkgs/browser-model-harness-ts/browser';
import type { SharedWorkers } from '@pkgs/browser-model-harness-ts/browser-workers';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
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

export type TabState = 'closed' | 'shown' | 'hidden' | 'frozen' | 'left';

export type Tab = {
  readonly at: number;
  state: TabState;
  app: AppPage | null;
};

export type World = {
  readonly session: Session;
  readonly browser: Browser;
  readonly sharedWorkers: SharedWorkers;
  readonly scripts: ProductScripts;
  readonly tabs: readonly Tab[];
  readonly ledger: Ledger;
  readonly changes: Change[];
  readonly kept: () => Kept;
  readonly load: (tab: Tab) => void;
  readonly before: { kept: Kept; turn: number };
  readonly findings: Findings<Rule>;
  readonly tally: { pages: number };
};

export function openApps({ tabs }: Pick<World, 'tabs'>): readonly AppPage[] {
  return tabs.flatMap(({ app }) => (app === null ? [] : [app]));
}
