import type { Accessor } from 'solid-js';
import { getLayoutMode, type LayoutMode } from './layout-props';
import { useThemeLayout } from './theme-context/index';

export function useLayoutMode(): Accessor<LayoutMode> {
  const layout = useThemeLayout();
  return () => getLayoutMode(layout.breakpoint());
}
