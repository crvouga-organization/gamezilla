import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { Checkbox } from './checkbox/index';
import { CheckIcon } from './icons';
import { Pressable } from './pressable/index';
import { StackHorizontal, StackVertical } from './stack/index';
import { P } from './text/index';

export type RecordDetails = {
  name: string;
  metadata: string;
  quantity?: string | undefined;
  warning?: string | undefined;
  membership: {
    label: string;
    included: boolean;
    change: (next: boolean) => void;
  };
};

export function ManagedOption(props: {
  details: RecordDetails;
  selected: boolean;
  unavailable: boolean;
  pending: boolean;
  choose: () => void;
}): JSX.Element {
  const contents = () => (
    <StackVertical grow paddingY="md" gap="xs">
      <P tone={props.unavailable ? 'secondary' : 'default'} lines={1}>
        {props.details.name}
      </P>
      <StackHorizontal align="center" gap="xs" wrap>
        <P variant="caption">{props.details.metadata}</P>
        <Show when={props.details.quantity}>
          {(value) => (
            <P variant="caption" numeral>
              · {value()}
            </P>
          )}
        </Show>
        <Show when={props.details.warning}>
          {(value) => (
            <P variant="caption" tone="warning">
              · {value()}
            </P>
          )}
        </Show>
      </StackHorizontal>
    </StackVertical>
  );
  return (
    <StackHorizontal align="center" gap="md" paddingX="lg">
      <Checkbox
        aria-label={props.details.membership.label}
        checked={props.details.membership.included}
        onToggle={props.details.membership.change}
        disabled={props.pending}
      />
      <Show
        when={!props.unavailable}
        fallback={<StackHorizontal grow>{contents()}</StackHorizontal>}
      >
        <Pressable grow onPress={props.choose} selected={props.selected}>
          {contents()}
        </Pressable>
      </Show>
      <Show when={props.selected && !props.unavailable}>
        <CheckIcon size="sm" tone="tint" />
      </Show>
    </StackHorizontal>
  );
}
