import type { ToastPlacement } from './toast-stack/index';
import type { LayoutMode } from './use-layout-mode';

export type AlertScope =
  | 'page'
  | 'task'
  | 'turn'
  | 'session'
  | 'initial-blocker'
  | 'play';
export type AlertLifetime = 'event' | 'condition';
const placement = {
  page: 'bottom',
  task: 'dialog',
  turn: 'above-commands',
  session: 'above-actions',
  play: 'top',
  'initial-blocker': 'above-actions',
} as const satisfies Record<AlertScope, ToastPlacement>;

export function alertPolicy(
  scope: AlertScope,
  lifetime: AlertLifetime,
  layout: LayoutMode
) {
  const reserve = scope === 'initial-blocker' && layout === 'compact';
  return {
    placement: reserve ? 'top' : placement[scope],
    persistent: lifetime === 'condition',
    reserve,
  } as const;
}

export type ContentScope = 'page' | 'section' | 'item' | 'document';
export function statePolicy(scope: ContentScope) {
  return {
    variant: scope === 'section' || scope === 'item' ? 'compact' : 'fill',
    align: scope === 'document' ? 'start' : 'center',
    size: scope === 'item' ? 'sm' : undefined,
  } as const;
}
