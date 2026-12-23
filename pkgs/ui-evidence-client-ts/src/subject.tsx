import type { JSX } from '@solidjs/web';
import { For, Match, Switch } from 'solid-js';

type Evidence = {
  readonly testId?: string;
  readonly children?: JSX.Element;
};

type Observation = Evidence &
  (
    | {
        readonly subject?:
          | 'value'
          | 'result'
          | 'route'
          | 'navigation'
          | 'sequence';
      }
    | { readonly subject: 'stage'; readonly live: boolean }
    | { readonly subject: 'lifecycle'; readonly state: string }
  );

/** Report the designated evidence subject under its stable test identity. */
export function Observation(props: Observation): JSX.Element {
  const body = () => props.children;
  return (
    <Switch fallback={<span data-testid={props.testId}>{body()}</span>}>
      <Match when={props.subject === 'route'}>
        <h1 data-testid={props.testId}>{body()}</h1>
      </Match>
      <Match when={props.subject === 'navigation'}>
        <nav data-testid={props.testId}>{body()}</nav>
      </Match>
      <Match when={props.subject === 'result'}>
        <output data-testid={props.testId}>{body()}</output>
      </Match>
      <Match when={props.subject === 'sequence'}>
        <div data-waits-in-order data-testid={props.testId}>
          {body()}
        </div>
      </Match>
      <Match when={props.subject === 'stage' ? props : undefined}>
        {(stage) => (
          <div
            data-testid={stage().testId}
            data-live={stage().live ? 'yes' : 'no'}
          >
            {stage().children}
          </div>
        )}
      </Match>
      <Match when={props.subject === 'lifecycle' ? props : undefined}>
        {(lifecycle) => (
          <div data-testid={lifecycle().testId} data-state={lifecycle().state}>
            {lifecycle().children}
          </div>
        )}
      </Match>
    </Switch>
  );
}

/** Expose an evidence action with an optional handler for the observed operation. */
export function SampleAction(
  props: Evidence & {
    readonly run?: () => void;
    readonly next?: boolean;
  }
): JSX.Element {
  const variant = () =>
    props.next === undefined ? undefined : props.next ? 'solid' : 'outline';
  return (
    <button
      type="button"
      data-testid={props.testId}
      data-variant={variant()}
      onClick={() => props.run?.()}
    >
      {props.children ?? props.testId ?? 'Continue'}
    </button>
  );
}

/** Identify each record by its domain key while exercising collection behavior. */
export function ObservedRecords<T>(props: {
  readonly values: readonly T[];
  readonly identify: (item: T) => string | number;
}): JSX.Element {
  return (
    <ul>
      <For each={props.values}>{(item) => <li>{props.identify(item)}</li>}</For>
    </ul>
  );
}
