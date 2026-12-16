import { Button } from '@pkgs/ui-root-client-ts/button';
import { CollectionScreen } from '@pkgs/ui-root-client-ts/collection-screen';
import { PlusIcon } from '@pkgs/ui-root-client-ts/icons-opening';
import { usePendingNavigation } from '@pkgs/ui-root-client-ts/pending-navigation';
import {
  type ScreenRefreshHandler,
  useScreenRefresh,
} from '@pkgs/ui-root-client-ts/pull-to-refresh';
import { useScreenBasePrimaryAction } from '@pkgs/ui-root-client-ts/screen-base-primary-action';
import type {
  ScreenBaseBreadcrumb,
  ScreenBasePrimaryAction,
} from '@pkgs/ui-root-client-ts/screen-base-types';
import { useScreenActive } from '@pkgs/ui-root-client-ts/screen-focus';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import type { JSX } from '@solidjs/web';
import { children, Show } from 'solid-js';
import { type PageAction, usePageActions } from './page-actions';
import { directoryPlan, type Tracking } from './structure-policy';

export type Creation = Pick<ScreenBasePrimaryAction, 'labels'> & {
  operation: () => Promise<void | 'declined' | (() => void)>;
  dataSet?: Tracking;
  result: 'joined-space';
};

type DirectoryProps = {
  route: string;
  trail: readonly ScreenBaseBreadcrumb[];
  actions?: readonly PageAction[] | undefined;
  onRefresh?: ScreenRefreshHandler | false | undefined;
  children: JSX.Element;
  creation?: Creation;
  pendingRequests?: JSX.Element;
  context?: JSX.Element;
  tools?: JSX.Element;
  actionsMayChange?: true;
};

function DirectoryBody(
  props: DirectoryProps & { bound?: ScreenBasePrimaryAction }
): JSX.Element {
  const mode = useLayoutMode();
  const actions = usePageActions(props);
  const screenRefresh = useScreenRefresh();
  const plan = () => directoryPlan(mode(), props.actionsMayChange === true);
  const refresh = (): ScreenRefreshHandler | undefined =>
    props.onRefresh === false
      ? undefined
      : (props.onRefresh ?? screenRefresh());
  const content = children(() => props.children);
  return (
    <CollectionScreen
      screenId={props.route}
      breadcrumbs={props.trail}
      actions={actions()}
      onRefresh={refresh()}
      keepsActionRow={plan().reserveActions}
      primaryAction={plan().localCreation ? undefined : props.bound}
      aside={props.context}
      footer={
        plan().localCreation && props.bound ? (
          <Show when={props.bound.lifecycle}>
            {(lifecycle) => (
              <Button
                {...lifecycle().buttonProps}
                icon={PlusIcon}
                size="lg"
                fullWidth
                dataSet={props.bound?.dataSet}
              />
            )}
          </Show>
        ) : undefined
      }
      controls={
        <>
          {props.tools}
          <Show when={plan().inlineRequests}>{props.pendingRequests}</Show>
        </>
      }
    >
      {content()}
    </CollectionScreen>
  );
}

/** Filterable records and their pending work. One creation lifecycle survives changes of layout. */
export function Directory(props: DirectoryProps): JSX.Element {
  return (
    <Show when={props.creation} fallback={<DirectoryBody {...props} />}>
      {(request) => {
        const active = useScreenActive();
        const navigation = usePendingNavigation();
        let visit: (() => void) | undefined;
        const config = (): ScreenBasePrimaryAction => ({
          labels: request().labels,
          operation: async () => {
            const result = await request().operation();
            if (result === 'declined') return result;
            visit = result ?? undefined;
            return undefined;
          },
          onSuccess: () => {
            const destination = visit;
            visit = undefined;
            if (active() && !navigation?.confirming()) destination?.();
          },
          icon: PlusIcon,
          successCue: 'space-joined',
          dataSet: request().dataSet,
        });
        const lifecycle = useScreenBasePrimaryAction(config);
        return <DirectoryBody {...props} bound={{ ...config(), lifecycle }} />;
      }}
    </Show>
  );
}
