import type { DebuggerViewId } from '@platform/harness-console-shared/debugger-views';
export type PaneNavValue = {
  readonly view: DebuggerViewId;
};

export type PaneNavPatch = {
  readonly view?: string;
};

export type PaneNavHistoryMode = 'push' | 'replace';

export type HarnessConsoleNav = {
  readonly show: string | null;
  readonly panes: Readonly<Record<string, PaneNavValue>>;
  readonly onShow: (panel: string | null, mode: PaneNavHistoryMode) => void;
  readonly onPanePatch: (
    id: string,
    patch: PaneNavPatch,
    mode?: PaneNavHistoryMode
  ) => void;
};

const descriptions: Record<DebuggerViewId, string> = {
  ui: 'UI',
  db: 'SQL',
  events: 'Events',
  commands: 'Commands',
  topics: 'Topics',
  routes: 'Routes',
};
export function describeView(view: DebuggerViewId): string {
  return descriptions[view];
}
