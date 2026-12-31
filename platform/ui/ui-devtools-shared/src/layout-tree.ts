import { preorder } from './tree-walk';

export type WindowSplitDirection = 'row' | 'column';

export type WindowEdge = 'left' | 'right' | 'top' | 'bottom';

export const WINDOW_EDGES: readonly WindowEdge[] = [
  'left',
  'right',
  'top',
  'bottom',
];

export type WindowGroup = {
  readonly type: 'window';
  readonly id: string;
  readonly tabs: readonly string[];
  readonly active: string;
};

export type WindowSplit = {
  readonly type: 'split';
  readonly id: string;
  readonly direction: WindowSplitDirection;
  readonly children: readonly WindowNode[];
  readonly sizes: readonly number[];
};

export type WindowNode = WindowGroup | WindowSplit;

export type WindowLayout = {
  readonly root: WindowNode | null;
  readonly focused: string | null;
  readonly maximized: string | null;
};

export const WINDOW_MIN_SHARE = 0.1;

export function sumSizes(sizes: readonly number[]): number {
  return sizes.reduce((total, size) => total + size, 0);
}

export function windowChildren(node: WindowNode): readonly WindowNode[] {
  return node.type === 'window' ? [] : node.children;
}

function layoutNodes(layout: WindowLayout): readonly WindowNode[] {
  return layout.root === null ? [] : preorder([layout.root], windowChildren);
}

export function windowGroups(layout: WindowLayout): readonly WindowGroup[] {
  return layoutNodes(layout).filter(
    (node): node is WindowGroup => node.type === 'window'
  );
}

export function windowSplits(layout: WindowLayout): readonly WindowSplit[] {
  return layoutNodes(layout).filter(
    (node): node is WindowSplit => node.type === 'split'
  );
}

export function windowPanels(layout: WindowLayout): readonly string[] {
  return windowGroups(layout).flatMap((group) => group.tabs);
}

export function windowById(
  layout: WindowLayout,
  id: string | null
): WindowGroup | null {
  if (id === null) return null;
  return windowGroups(layout).find((group) => group.id === id) ?? null;
}

export function windowOfPanel(
  layout: WindowLayout,
  panel: string
): WindowGroup | null {
  return (
    windowGroups(layout).find((group) => group.tabs.includes(panel)) ?? null
  );
}
