import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { WifiOffIcon } from './icons';
import { Notice, type NoticeTone } from './notice/index';
import {
  type AlertLifetime,
  type AlertScope,
  alertPolicy,
} from './private-feedback-policy';
import { useOptionalBreakpoint } from './theme-context/index';
import { ToastStack } from './toast-stack/index';
import { getLayoutMode } from './use-layout-mode';

type AlertsProps = {
  scope: AlertScope;
  lifetime: AlertLifetime;
  dataSet?: ComponentDataSet | undefined;
  children: JSX.Element;
};

/** Group simultaneous events so that they share dismissal and never displace the task. */
export function Alerts(props: AlertsProps): JSX.Element {
  const breakpoint = useOptionalBreakpoint();
  const policy = () =>
    alertPolicy(
      props.scope,
      props.lifetime,
      props.scope === 'initial-blocker' && breakpoint
        ? getLayoutMode(breakpoint())
        : 'wide'
    );
  return (
    <ToastStack
      placement={policy().placement}
      reserve={policy().reserve}
      persistent={policy().persistent}
      dataSet={props.dataSet}
    >
      {props.children}
    </ToastStack>
  );
}

type AlertProps = {
  severity: NoticeTone;
  cause?: 'offline';
  id?: string | undefined;
  dataSet?: ComponentDataSet | undefined;
  onDismiss?: (() => void) | undefined;
  children: JSX.Element;
};

export function Alert(props: AlertProps): JSX.Element {
  return (
    <Notice
      tone={props.severity}
      icon={props.cause === 'offline' ? WifiOffIcon : undefined}
      id={props.id}
      onDismiss={props.onDismiss}
      dataSet={props.dataSet}
    >
      {props.children}
    </Notice>
  );
}
