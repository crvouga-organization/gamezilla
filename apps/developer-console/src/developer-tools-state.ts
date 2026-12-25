import type {
  ReleaseEvidence,
  ReleaseVerdict,
} from '@platform/conformance-shared/release-check';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import type { ProductHarnessSnapshotInfo } from '@platform/test-console-shared/ports';
import type { SqlNotebookDoc } from '@product/test-console-client/notebook-doc';
import { createNotebookStore } from '@product/test-console-client/notebook-store';
import type { SqlCellRun } from '@product/test-console-client/run-sql-cell';
import type {
  ProductHarness,
  ProductProbes,
} from '@product/test-world-harness/harness';
import type { ConsoleNavState } from './console-nav';
import { DEFAULT_CONSOLE_NAV } from './console-nav';

type ToolsState = {
  notebookStore: ReturnType<typeof createNotebookStore>;
  notebook: SqlNotebookDoc | null;
  notebookRun: SqlCellRun | null;
  snapshots: readonly ProductHarnessSnapshotInfo[];
  snapshotStore: ObjectStoreImplInMemory;
  snapshotChrome: ReturnType<
    typeof import('@product/test-console-client/use-snapshot-chrome-state')['useSnapshotChromeState']
  > | null;
  beforeApps: Map<string, string>;
  checkpointApps: Map<string, Map<string, string>>;
  checkpointIds: Map<string, string>;
  keptApps: Map<string, string>;
  beforeRestoreApps: Map<string, string>;
  restoreFailure: 'none' | 'failed';
  consoleNav: ConsoleNavState;
  releaseEvidence: readonly ReleaseEvidence[];
  releaseVerdict: ReleaseVerdict | null;
};
const toolsStateByProbes = new WeakMap<ProductProbes, ToolsState>();

function createToolsState(): ToolsState {
  return {
    notebookStore: createNotebookStore(new ObjectStoreImplInMemory()),
    notebook: null,
    notebookRun: null,
    snapshots: [],
    snapshotStore: new ObjectStoreImplInMemory(),
    snapshotChrome: null,
    beforeApps: new Map(),
    checkpointApps: new Map(),
    checkpointIds: new Map(),
    keptApps: new Map(),
    beforeRestoreApps: new Map(),
    restoreFailure: 'none',
    consoleNav: DEFAULT_CONSOLE_NAV,
    releaseEvidence: [],
    releaseVerdict: null,
  };
}

export function tools(s: ProductHarness): ToolsState {
  const existing = toolsStateByProbes.get(s.probes);
  if (existing !== undefined) return existing;
  const state = createToolsState();
  toolsStateByProbes.set(s.probes, state);
  return state;
}
