import {
  EmptyState,
  type EmptyStateAction,
  type EmptyStateProps,
} from '@pkgs/ui-root-client-ts/empty-state';
import { WifiOffIcon } from '@pkgs/ui-root-client-ts/icons-opening';
import { LoadingState } from '@pkgs/ui-root-client-ts/loading-state';
import { Notice, type NoticeTone } from '@pkgs/ui-root-client-ts/notice';
import { PendingActivity } from '@pkgs/ui-root-client-ts/spinner';
import { useOptionalBreakpoint } from '@pkgs/ui-root-client-ts/theme-context';
import { ToastStack } from '@pkgs/ui-root-client-ts/toast-stack';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  type AlertLifetime,
  type AlertScope,
  alertPolicy,
  type ContentScope,
  statePolicy,
} from './content-policy';
import { type StateSubject, stateTopics } from './state-subjects';
import type { Tracking } from './structure-policy';

type AlertsProps = {
  dataSet?: Tracking | undefined;
  children: JSX.Element;
} & (
  | { scope: 'prerequisite'; lifetime: 'condition' }
  | { scope: Exclude<AlertScope, 'prerequisite'>; lifetime: AlertLifetime }
);

/** Group simultaneous events so that they share dismissal and never displace the task. */
export function Alerts(props: AlertsProps): JSX.Element {
  const breakpoint = useOptionalBreakpoint();
  const policy = () =>
    alertPolicy(
      props.scope,
      props.lifetime,
      props.scope === 'initial-blocker' || props.scope === 'prerequisite'
        ? breakpoint?.()
        : undefined
    );
  return (
    <Show when={!policy().inline} fallback={props.children}>
      <ToastStack
        placement={policy().placement}
        reserve={policy().reserve}
        persistent={policy().persistent}
        dataSet={props.dataSet}
      >
        {props.children}
      </ToastStack>
    </Show>
  );
}

type AlertProps = {
  id?: string | undefined;
  dataSet?: Tracking | undefined;
  onDismiss?: (() => void) | undefined;
  children: JSX.Element;
} & (
  | { severity: NoticeTone; cause?: never }
  | {
      /** A missing connection always reads as the same warning, wherever it stops something. */
      cause: 'offline';
      severity?: never;
    }
);

function alertTone(props: AlertProps): NoticeTone {
  return props.cause === 'offline' ? 'warning' : props.severity;
}

export function Alert(props: AlertProps): JSX.Element {
  return (
    <Notice
      tone={alertTone(props)}
      icon={props.cause === 'offline' ? WifiOffIcon : undefined}
      id={props.id}
      onDismiss={props.onDismiss}
      dataSet={props.dataSet}
    >
      {props.children}
    </Notice>
  );
}

export type { EmptyStateAction };

export type ScopedState = {
  scope: ContentScope;
  dataSet?: Tracking | undefined;
};

type Wait = ScopedState & { caption?: JSX.Element };
type Activity = {
  scope: 'operation' | 'identity' | 'preview' | 'sync';
  dataSet?: Tracking | undefined;
} & (
  | { label?: string | undefined; announcedByParent?: never }
  | { announcedByParent: true; label?: never }
);

function isActivity(state: Wait | Activity): state is Activity {
  return (
    state.scope === 'operation' ||
    state.scope === 'sync' ||
    state.scope === 'identity' ||
    state.scope === 'preview'
  );
}

export function Loading(props: Wait | Activity): JSX.Element {
  const activity = () => (isActivity(props) ? props : undefined);
  const wait = () => (isActivity(props) ? undefined : props);
  const plan = () => statePolicy(wait()?.scope ?? 'page');
  return (
    <Show
      when={activity()}
      fallback={
        <LoadingState
          caption={wait()?.caption}
          size={plan().size}
          variant={plan().variant}
          dataSet={props.dataSet}
        />
      }
    >
      {(item) => (
        <PendingActivity
          scope={item().scope}
          label={item().label}
          decorative={item().announcedByParent}
          dataSet={item().dataSet}
        />
      )}
    </Show>
  );
}

type EmptyProps = ScopedState &
  Pick<EmptyStateProps, 'title' | 'body'> & {
    subject?: StateSubject | undefined;
    announce?: boolean;
  } & (
    | {
        action: EmptyStateAction;
        secondaryAction?: EmptyStateAction | undefined;
      }
    | { action?: undefined; secondaryAction?: never }
  );

export function Empty(props: EmptyProps): JSX.Element {
  return (
    <EmptyState
      anchored={props.scope === 'page'}
      variant={statePolicy(props.scope).variant}
      align={statePolicy(props.scope).align}
      role={props.announce ? 'status' : undefined}
      icon={
        props.subject === undefined ? undefined : stateTopics[props.subject]
      }
      title={props.title}
      body={props.body}
      action={props.action}
      secondaryAction={props.secondaryAction}
      dataSet={props.dataSet}
    />
  );
}
