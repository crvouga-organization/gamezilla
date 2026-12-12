import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import { StackHorizontal } from './stack/index';
import { Text } from './text/index';
import './private-changing-value.css';

export function CurrentValue(props: {
  readonly value: string;
  readonly trailing?: JSX.Element;
}): JSX.Element {
  return (
    <StackHorizontal align="center" gap="sm" dataSet={{ 'current-value': '' }}>
      <Text
        variant="inherit"
        tone="secondary"
        align="start"
        lines={1}
        dataSet={{ 'current-value-label': '' }}
      >
        {props.value}
      </Text>
      {props.trailing}
    </StackHorizontal>
  );
}

/** Alternate explanations share a footprint. Only the current explanation is exposed. */
export function ValueExplanation<T>(props: {
  readonly possibilities: readonly T[];
  readonly current: T;
  readonly describe: (value: T) => JSX.Element;
}): JSX.Element {
  return (
    <Text variant="inherit" dataSet={{ 'value-explanations': '' }}>
      <For each={props.possibilities}>
        {(value) => (
          <Text variant="inherit" aria-hidden={props.current !== value}>
            {props.describe(value)}
          </Text>
        )}
      </For>
    </Text>
  );
}
