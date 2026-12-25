import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  WINDOW_EDGES,
  type WindowGroup,
  windowById,
  windowSplits,
} from '@platform/ui-devtools-shared/window-layout';
import { windowNeighbor } from '@platform/ui-devtools-shared/window-layout-geometry';
import type { Option } from '@platform/ui-semantic-client/semantic-collection';
import {
  useWindowManager,
  type WindowManagerApi,
} from './window-manager-context';
import {
  useWindowManagerText,
  type WindowManagerText,
} from './window-manager-text';

function arrangeActions(
  api: WindowManagerApi,
  text: WindowManagerText,
  group: WindowGroup
): Option[] {
  const panel = group.active;
  const splits = WINDOW_EDGES.map(
    (edge): Option => ({
      task: `split-${edge}`,
      label: text.splitLabel(edge),
      disabled: group.tabs.length === 1,
      run: () =>
        api.dispatch(
          { type: 'split', panel, window: group.id, edge },
          { focus: true }
        ),
    })
  );
  const moves = WINDOW_EDGES.flatMap((edge): Option[] => {
    const neighbor = windowNeighbor(api.layout(), group.id, edge);
    if (neighbor === null) return [];
    return [
      {
        task: `move-${edge}`,
        label: text.moveLabel(edge),
        run: () =>
          api.dispatch(
            { type: 'move', panel, window: neighbor },
            { focus: true }
          ),
      },
    ];
  });
  return [...splits, ...moves];
}

type WindowMenuLabels = {
  readonly restoreWindows: () => string;
  readonly maximizeWindow: () => string;
  readonly evenOutSizes: () => string;
  readonly closePanel: (title: string) => string;
};

function sizingActions(
  api: WindowManagerApi,
  labels: WindowMenuLabels,
  group: WindowGroup
): Option[] {
  const layout = api.layout();
  const maximized = layout.maximized === group.id;
  if (windowSplits(layout).length === 0) return [];
  return [
    {
      task: maximized ? 'restore' : 'maximize',
      label: maximized ? labels.restoreWindows() : labels.maximizeWindow(),
      run: () =>
        api.dispatch(
          maximized
            ? { type: 'restore' }
            : { type: 'maximize', window: group.id }
        ),
    },
    {
      task: 'equalize',
      label: labels.evenOutSizes(),
      run: () => api.dispatch({ type: 'equalize' }),
    },
  ];
}

function closingActions(
  api: WindowManagerApi,
  labels: WindowMenuLabels,
  group: WindowGroup
): Option[] {
  const panel = api.panel(group.active);
  if (panel === undefined || panel.closable === false) return [];
  const title = panel.title;
  return [
    {
      task: 'close',
      label: labels.closePanel(title),
      run: () =>
        api.dispatch({ type: 'close', panel: panel.id }, { focus: true }),
    },
  ];
}

function withMenuGroups(
  own: readonly Option[],
  extra: readonly Option[]
): Option[] {
  return [
    ...own.map((row) => ({
      ...row,
      dataSet: {
        'window-action': row.task === 'restore' ? 'maximize' : row.task,
      },
    })),
    ...extra,
  ];
}

function windowMenuOwnActions(
  api: WindowManagerApi,
  text: WindowManagerText,
  labels: WindowMenuLabels,
  group: WindowGroup
): Option[] {
  if (api.compact()) return closingActions(api, labels, group);
  return [
    ...arrangeActions(api, text, group),
    ...sizingActions(api, labels, group),
    ...closingActions(api, labels, group),
  ];
}

export function useWindowMenuActions(
  windowId: () => string
): () => readonly Option[] {
  const { t } = useLingui();
  const api = useWindowManager();
  const text = useWindowManagerText();
  const labels: WindowMenuLabels = {
    restoreWindows: () => t`Restore windows`,
    maximizeWindow: () => t`Maximize window`,
    evenOutSizes: () => t`Even out window sizes`,
    closePanel: (title) => t`Close ${title}`,
  };
  return () => {
    const group = windowById(api.layout(), windowId());
    if (group === null) return api.menuActions();
    const own = windowMenuOwnActions(api, text, labels, group);
    return withMenuGroups(own, api.menuActions());
  };
}
