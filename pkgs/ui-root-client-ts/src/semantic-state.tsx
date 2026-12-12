import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  EmptyState,
  type EmptyStateAction,
  type EmptyStateProps,
} from './empty-state/index';
import {
  ErrorState,
  type ErrorStateProps,
  type ErrorStateRecovery,
} from './error-state/index';
import { LoadingState } from './loading-state/index';
import { type ContentScope, statePolicy } from './private-feedback-policy';
import { Spinner } from './spinner/index';

export type { EmptyStateAction };

type ScopedState = {
  scope: ContentScope;
  dataSet?: ComponentDataSet | undefined;
};

type Wait = ScopedState & { caption?: JSX.Element };
type Activity = {
  scope: 'operation' | 'identity' | 'preview';
  dataSet?: ComponentDataSet | undefined;
} & (
  | { label?: string | undefined; announcedByParent?: never }
  | { announcedByParent: true; label?: never }
);

function isActivity(state: Wait | Activity): state is Activity {
  return (
    state.scope === 'operation' ||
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
        <Spinner
          size={
            item().scope === 'operation'
              ? 'sm'
              : item().scope === 'identity'
                ? 'md'
                : 'lg'
          }
          label={item().label}
          decorative={item().announcedByParent}
          dataSet={item().dataSet}
        />
      )}
    </Show>
  );
}

type EmptyProps = ScopedState &
  Pick<EmptyStateProps, 'icon' | 'title' | 'body'> & {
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
      variant={statePolicy(props.scope).variant}
      align={statePolicy(props.scope).align}
      role={props.announce ? 'status' : undefined}
      icon={props.icon}
      title={props.title}
      body={props.body}
      action={props.action}
      secondaryAction={props.secondaryAction}
      dataSet={props.dataSet}
    />
  );
}

type FailureProps = ScopedState &
  ErrorStateRecovery &
  Pick<ErrorStateProps, 'title' | 'icon' | 'body' | 'details'>;

export function Failure(props: FailureProps): JSX.Element {
  return (
    <ErrorState
      variant={statePolicy(props.scope).variant}
      title={props.title}
      icon={props.icon}
      body={props.body}
      details={props.details}
      {...(props.retry === undefined
        ? {
            get secondary() {
              return props.secondary;
            },
          }
        : {
            get retry() {
              return props.retry;
            },
            get secondary() {
              return props.secondary;
            },
          })}
      dataSet={props.dataSet}
    />
  );
}
