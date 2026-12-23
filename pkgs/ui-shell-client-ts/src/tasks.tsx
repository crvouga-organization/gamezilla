import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import {
  GaugeIcon,
  WifiIcon,
  WifiOffIcon,
} from '@pkgs/ui-root-client-ts/icons';
import { useRegisterCommands } from '@pkgs/ui-root-client-ts/register-command';
import { useCommandPalette } from '@pkgs/ui-root-client-ts/use-command-palette';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';

const operations = {
  performance: GaugeIcon,
  connect: WifiIcon,
  disconnect: WifiOffIcon,
} as const;
export type SearchableTask = {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly category?: string | undefined;
  readonly keywords?: readonly string[] | undefined;
  readonly visible?: boolean | undefined;
  readonly operation?: keyof typeof operations;
  readonly run: () => void | Promise<void>;
};
export function useAvailableTasks(
  tasks: () => readonly SearchableTask[]
): void {
  useRegisterCommands(() =>
    tasks().map((task) => ({
      id: task.id,
      title: task.title,
      subtitle: task.subtitle,
      category: task.category,
      keywords: task.keywords,
      visible: task.visible,
      run: task.run,
      icon: task.operation ? operations[task.operation] : undefined,
    }))
  );
}

const CommandPalette = deferredComponent(
  () => import('@pkgs/ui-root-client-ts/command-palette'),
  'CommandPalette',
  { fallback: () => null }
);

type TaskDiscovery =
  | { subject: 'application'; testId: string; queryId: string }
  | { subject: 'console'; tasks: readonly SearchableTask[] };
function ConsoleTaskSearch(props: {
  readonly tasks: readonly SearchableTask[];
}): JSX.Element {
  useAvailableTasks(() => props.tasks);
  return <CommandPalette />;
}

/** Resolve and invoke the tasks available in this workspace. */
export function TaskSearch(props: TaskDiscovery): JSX.Element {
  return (
    <Switch>
      <Match when={props.subject === 'console' ? props : false}>
        {(consoleProps) => <ConsoleTaskSearch tasks={consoleProps().tasks} />}
      </Match>
      <Match when={props.subject === 'application' ? props : false}>
        {(appProps) => (
          <CommandPalette
            dataSet={{ testid: appProps().testId }}
            inputDataSet={{ testid: appProps().queryId }}
          />
        )}
      </Match>
    </Switch>
  );
}

export function useFindTask(): () => void {
  return useCommandPalette().open;
}

import { present } from '@pkgs/assert-root-shared-ts/present';
import { ContextMenu } from '@pkgs/ui-root-client-ts/context-menu';
import { createMemo, createSignal, onCleanup } from 'solid-js';
import { sessions } from './context-menu';
import { CONTEXT_MENU } from './context-menu-items';
import type { SubjectActions } from './subject';

export function SubjectTasks(props: { readonly actions: SubjectActions }) {
  const session = createMemo(() => {
    const control = present(
      sessions.get(props.actions),
      'the current subject actions'
    );
    const [state, setState] = createSignal(control.state());
    onCleanup(control.subscribe(() => setState(control.state())));
    return { state, close: control.close };
  });
  const state = () => session().state();
  return (
    <ContextMenu
      open={state().open}
      at={state().at}
      groups={state().groups}
      notice={state().notice}
      label={CONTEXT_MENU.label}
      onClose={() => session().close()}
      dataSet={{ testid: 'context-menu' }}
    />
  );
}

export {
  ConnectionDiagnostics,
  ConnectionHealth,
} from '@pkgs/ui-root-client-ts/status-icon-slot';
