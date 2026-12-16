import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, dynamicComponent, Show } from 'solid-js';
import { Button } from '../button/index';
import type { IconComponent } from '../create-icon/index';
import { iconPixels } from '../create-icon/index';
import type { FloatingActionButton as FloatingActionButtonType } from '../floating-action-button/index';
import { PlusIcon } from '../icons-opening';
import type { ScreenBasePrimaryAction } from '../screen-base-types';
import type {
  MutationButtonProps,
  MutationFabProps,
} from '../use-mutation-button/index';
import { useMutationButton } from '../use-mutation-button/index';

export type ScreenBasePrimaryActionRender = {
  buttonProps: MutationButtonProps;
  fabProps: MutationFabProps;
  icon: Accessor<IconComponent | undefined>;
  dataSet: Accessor<ScreenBasePrimaryAction['dataSet']>;
};

export function useScreenBasePrimaryAction(
  config: Accessor<ScreenBasePrimaryAction>
): ScreenBasePrimaryActionRender {
  const mutation = useMutationButton({
    operation: () => config().operation(),
    get labels() {
      return config().labels;
    },
    onSuccess: () => config().onSuccess?.(),
    onError: (error) => config().onError?.(error),
    get successCue() {
      return config().successCue;
    },
    get errorCue() {
      return config().errorCue;
    },
    get disabled() {
      return config().disabled;
    },
  });
  return {
    buttonProps: mutation.buttonProps,
    fabProps: mutation.fabProps,
    icon: () => config().icon,
    dataSet: () => config().dataSet,
  };
}

export type WithScreenBasePrimaryActionProps = {
  config: ScreenBasePrimaryAction | undefined;
  children: (render: ScreenBasePrimaryActionRender | undefined) => JSX.Element;
};

/** Runs the mutation lifecycle only when a primary action is configured. */
export function WithScreenBasePrimaryAction(
  props: WithScreenBasePrimaryActionProps
): JSX.Element {
  return (
    <Show when={props.config} fallback={props.children(undefined)}>
      {(config) => (
        <Show
          keyed
          when={config().lifecycle}
          fallback={props.children(useScreenBasePrimaryAction(config))}
        >
          {(lifecycle) => props.children(lifecycle)}
        </Show>
      )}
    </Show>
  );
}

export function primaryActionVisible(
  render: ScreenBasePrimaryActionRender | undefined
): boolean {
  return render !== undefined && render.buttonProps.disabled !== true;
}

function EmptyPrimaryFab(): JSX.Element {
  return null;
}

export function ScreenBasePrimaryFab(props: {
  render: ScreenBasePrimaryActionRender;
}): JSX.Element {
  const [loaded, setLoaded] = createSignal<{
    readonly component: typeof FloatingActionButtonType;
  } | null>(null);
  void import('../floating-action-button/index').then((mod) => {
    setLoaded({ component: mod.FloatingActionButton });
  });
  const Fab = dynamicComponent(() => loaded()?.component ?? EmptyPrimaryFab);
  return (
    <Fab
      {...props.render.fabProps}
      icon={props.render.icon() ?? PlusIcon}
      dataSet={{
        component: 'ScreenBasePrimaryAction',
        ...props.render.dataSet(),
      }}
    />
  );
}

export function ScreenBasePrimaryButton(props: {
  render: ScreenBasePrimaryActionRender;
}): JSX.Element {
  const Icon = dynamicComponent(() => props.render.icon());
  return (
    <Button
      intent="primary"
      {...props.render.buttonProps}
      startIcon={
        <Show when={props.render.icon()}>
          <Icon size={iconPixels(18)} />
        </Show>
      }
      dataSet={{
        component: 'ScreenBasePrimaryAction',
        ...props.render.dataSet(),
      }}
    />
  );
}
