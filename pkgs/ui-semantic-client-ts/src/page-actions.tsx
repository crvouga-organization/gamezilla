import { RefreshCwIcon } from '@pkgs/ui-root-client-ts/icons-opening';
import type { ScreenRefreshHandler } from '@pkgs/ui-root-client-ts/pull-to-refresh';
import type {
  ScreenBaseAction,
  ScreenBaseBreadcrumb,
} from '@pkgs/ui-root-client-ts/screen-base-types';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import type { Tracking } from './structure-policy';

export type { ScreenRefreshHandler, Tracking };
export type Ancestor = ScreenBaseBreadcrumb;

export type PageAction = {
  readonly task: 'refresh' | 'sign-out' | 'find-friends' | 'mark-read';
  readonly label: JSX.Element;
  readonly run: () => void;
  readonly pending?: boolean | undefined;
  readonly dataSet?: Tracking | undefined;
};

const tasks = {
  'sign-out': { type: 'secondary' },
  refresh: { type: 'secondary', icon: RefreshCwIcon },
  'find-friends': { type: 'default', overflow: 'never' },
  'mark-read': { type: 'default', overflow: 'never' },
} as const satisfies Record<
  PageAction['task'],
  Pick<ScreenBaseAction, 'type' | 'icon' | 'overflow'>
>;

export function usePageActions(props: {
  actions?: readonly PageAction[] | undefined;
}) {
  return createMemo(() =>
    props.actions?.map((action) => ({
      ...tasks[action.task],
      label: action.label,
      onClick: action.run,
      loading: action.pending,
      dataSet: action.dataSet,
    }))
  );
}
