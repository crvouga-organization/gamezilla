import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';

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
  if (props.subject === 'route')
    return <h1 data-testid={props.testId}>{body()}</h1>;
  if (props.subject === 'navigation')
    return <nav data-testid={props.testId}>{body()}</nav>;
  if (props.subject === 'result')
    return <output data-testid={props.testId}>{body()}</output>;
  if (props.subject === 'sequence')
    return (
      <div data-waits-in-order data-testid={props.testId}>
        {body()}
      </div>
    );
  if (props.subject === 'stage')
    return (
      <div data-testid={props.testId} data-live={props.live ? 'yes' : 'no'}>
        {body()}
      </div>
    );
  if (props.subject === 'lifecycle')
    return (
      <div data-testid={props.testId} data-state={props.state}>
        {body()}
      </div>
    );
  return <span data-testid={props.testId}>{body()}</span>;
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
