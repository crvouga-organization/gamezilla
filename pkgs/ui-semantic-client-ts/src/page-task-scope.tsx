import { CommandRegistryProvider } from '@pkgs/ui-root-client-ts/command-registry-context';
import { KeyboardShortcutScope } from '@pkgs/ui-root-client-ts/keyboard-shortcut-scope';
import {
  type ScreenRefreshHandler,
  ScreenRefreshProvider,
} from '@pkgs/ui-root-client-ts/pull-to-refresh';
import { useCommandPalette } from '@pkgs/ui-root-client-ts/use-command-palette';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

type TaskOwner = { readonly children: JSX.Element } & (
  | { subject: 'embedded'; active: boolean }
  | { subject: 'console'; active: boolean }
  | {
      subject: 'application';
      ownsInput: boolean;
      tasks: JSX.Element;
      onRefresh?: ScreenRefreshHandler | undefined;
    }
);

function ActiveTasks(props: { children: JSX.Element }) {
  const search = useCommandPalette();
  return <Show when={search.isOpen()}>{props.children}</Show>;
}

/** Only the active workspace handles task shortcuts. */
export function TaskScope(props: TaskOwner): JSX.Element {
  if (props.subject === 'embedded')
    return (
      <KeyboardShortcutScope active={props.active}>
        {props.children}
      </KeyboardShortcutScope>
    );
  if (props.subject === 'console')
    return (
      <CommandRegistryProvider enableDefaultShortcuts={props.active}>
        {props.children}
      </CommandRegistryProvider>
    );
  const content = () => (
    <ScreenRefreshProvider value={props.onRefresh}>
      <CommandRegistryProvider enableDefaultShortcuts>
        <ActiveTasks>{props.tasks}</ActiveTasks>
        {props.children}
      </CommandRegistryProvider>
    </ScreenRefreshProvider>
  );
  return (
    <Show when={props.ownsInput} fallback={content()}>
      <KeyboardShortcutScope active>{content()}</KeyboardShortcutScope>
    </Show>
  );
}
