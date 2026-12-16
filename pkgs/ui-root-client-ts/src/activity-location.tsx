import { createContext, useContext } from 'solid-js';
import { activityLocation } from './layout-props';
import { useLayoutMode } from './use-layout-mode';

export const ApplicationNavigation = /* @__PURE__ */ createContext<
  'workspace' | 'application'
>('workspace');

export function useActivityLocation() {
  const host = useContext(ApplicationNavigation);
  const mode = useLayoutMode();
  return () => activityLocation(host, mode());
}
