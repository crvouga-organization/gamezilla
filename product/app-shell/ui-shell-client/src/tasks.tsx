import { deferredComponent } from '@platform/async-client/deferred-component';
import { GaugeIcon, WifiIcon, WifiOffIcon } from '@platform/ui-client/icons';
import { useRegisterCommands } from '@platform/ui-client/register-command';
import { useCommandPalette } from '@platform/ui-client/use-command-palette';
import type { JSX } from '@solidjs/web';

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
  () => import('@platform/ui-command-client/command-palette'),
  'CommandPalette',
  { fallback: () => null }
);

type TaskDiscovery =
  | { subject: 'application'; testId: string; queryId: string }
  | { subject: 'console'; tasks: readonly SearchableTask[] };
/** Resolve and invoke the tasks available in this workspace. */
export function TaskSearch(props: TaskDiscovery): JSX.Element {
  if (props.subject === 'console') {
    useAvailableTasks(() => props.tasks);
    return <CommandPalette />;
  }
  return (
    <CommandPalette
      dataSet={{ testid: props.testId }}
      inputDataSet={{ testid: props.queryId }}
    />
  );
}

export function useFindTask(): () => void {
  return useCommandPalette().open;
}

export const SubjectTasks = deferredComponent(
  () => import('./evidence-draft'),
  'SubjectTasks',
  { fallback: () => null }
);

export {
  ConnectionDiagnostics,
  ConnectionHealth,
} from '@platform/ui-client/status-icon-slot';
