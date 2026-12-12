import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Button } from './button/index';
import type { IconComponent } from './create-icon/index';
import type { FocusTarget } from './focus';
import {
  type ActionPurpose,
  type ActionScope,
  actionCapacity,
  actionTreatment,
} from './private-action-policy';
import { useOptionalBreakpoint } from './theme-context/index';
import { getLayoutMode } from './use-layout-mode';
import {
  type UseMutationButtonParams,
  type UseMutationButtonResult,
  useMutationButton,
} from './use-mutation-button/index';

export type OperationLabels = UseMutationButtonParams['labels'];

const binding = Symbol('operation');

export type Operation = Pick<
  UseMutationButtonResult,
  'phase' | 'error' | 'run' | 'reset'
> & {
  readonly [binding]: UseMutationButtonResult['buttonProps'];
};

export function useOperation(params: UseMutationButtonParams): Operation {
  const lifecycle = useMutationButton(params);
  return {
    phase: lifecycle.phase,
    error: lifecycle.error,
    run: lifecycle.run,
    reset: lifecycle.reset,
    [binding]: lifecycle.buttonProps,
  };
}

type Trigger =
  | { run: () => void; submit?: never; disabled?: boolean | undefined }
  | { submit: true; run?: never; disabled?: boolean | undefined }
  | { disabled: true; run?: never; submit?: never };

type ActionSource =
  | (Trigger & {
      label: JSX.Element;
      operation?: never;
      pending?: boolean;
      pendingLabel?: JSX.Element;
    })
  | {
      operation: Operation;
      disabled?: boolean | undefined;
      label?: never;
      run?: never;
      submit?: never;
      pending?: never;
      pendingLabel?: never;
    };

export type ActionProps = ActionSource & {
  purpose?: ActionPurpose | undefined;
  scope?: ActionScope | undefined;
  icon?: IconComponent | undefined;
  name?: string | undefined;
  selected?: boolean | undefined;
  expanded?: boolean | undefined;
  controls?: string | undefined;
  opens?: 'menu' | 'dialog' | undefined;
  keyHint?: string | undefined;
  shortcuts?: readonly string[] | undefined;
  shortcutRepeat?: boolean | undefined;
  shortcutDescription?: string | undefined;
  focusTarget?: FocusTarget | undefined;
  dataSet?: ComponentDataSet | undefined;
};

/** A single action with an explicit owner for activation and any pending state. */
export function Action(props: ActionProps): JSX.Element {
  const breakpoint = useOptionalBreakpoint();
  const source = () => props.operation?.[binding];
  const capacity = () =>
    actionCapacity(
      props.scope ?? 'task',
      props.scope === 'workflow' && breakpoint
        ? getLayoutMode(breakpoint())
        : 'wide'
    );
  const treatment = () =>
    actionTreatment(props.purpose ?? 'primary', props.selected);
  return (
    <Button
      title={source()?.title ?? props.label}
      onClick={source()?.onClick ?? props.run}
      type={props.submit ? 'submit' : 'button'}
      cue={source()?.cue}
      locked={props.purpose === 'prerequisite'}
      intent={treatment().intent}
      variant={treatment().variant}
      size={capacity().size}
      fullWidth={capacity().fullWidth}
      flex={capacity().flex}
      icon={props.icon}
      disabled={props.disabled === true || source()?.disabled === true}
      loading={source()?.loading ?? props.pending}
      loadingLabel={source()?.loadingLabel ?? props.pendingLabel}
      aria-label={props.name}
      aria-pressed={props.selected}
      aria-expanded={props.expanded}
      aria-controls={props.controls}
      aria-haspopup={props.opens}
      aria-keyshortcuts={props.shortcutDescription}
      keyHint={props.keyHint}
      shortcuts={props.shortcuts}
      shortcutRepeat={props.shortcutRepeat}
      {...('focusTarget' in props ? { focusTarget: props.focusTarget } : {})}
      dataSet={props.dataSet}
    />
  );
}
