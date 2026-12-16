import { H1, H2, H3 } from '@pkgs/ui-root-client-ts/heading';
import { P, SwapText, Text } from '@pkgs/ui-root-client-ts/text';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  type ContentPurpose,
  changeMeaning,
  copyPolicy,
  type HeadingPurpose,
  headingPolicy,
  type Significance,
  significancePolicy,
} from './content-policy';
import type { Tracking } from './structure-policy';

type ContentProps = {
  children: JSX.Element;
  id?: string | undefined;
  testId?: string | undefined;
  dataSet?: Tracking | undefined;
  update?: 'event' | 'urgent';
  repeated?: boolean;
  liveValue?: boolean;
} & (
  | {
      purpose: ContentPurpose;
      meaning?: Significance | undefined;
      movement?: never;
    }
  | {
      purpose: 'reference' | 'sequence' | 'result' | 'measurement';
      movement: { delta: number; counted?: boolean; failed?: boolean };
      meaning?: never;
    }
);

function content(props: ContentProps, Host: typeof Text): JSX.Element {
  const plan = () => copyPolicy(props.purpose);
  const meaning = () =>
    props.movement ? changeMeaning(props.movement) : props.meaning;
  const words = () => {
    if (props.liveValue) return <SwapText>{props.children}</SwapText>;
    return props.children;
  };
  return (
    <Host
      variant={plan().variant}
      align={plan().align}
      lines={plan().lines}
      holds={plan().holds}
      numeral={plan().numeral}
      wrap={plan().wrap}
      selectable={plan().selectable}
      capitalize={plan().capitalize}
      tone={significancePolicy(meaning(), props.purpose, props.update)}
      role={
        props.update === 'urgent'
          ? 'alert'
          : props.update === 'event'
            ? 'status'
            : undefined
      }
      aria-live={props.update === 'event' ? 'polite' : undefined}
      aria-atomic={props.update ? true : undefined}
      aria-hidden={props.repeated}
      id={props.id}
      testId={props.testId}
      dataSet={
        props.purpose === 'refusedMove'
          ? { ...props.dataSet, 'refused-move': 'true' }
          : props.dataSet
      }
    >
      {words()}
    </Host>
  );
}

/** A self-contained statement, with its place in the task and any announced change. */
export function Narrative(props: ContentProps): JSX.Element {
  return content(props, P);
}

/** Part of a sentence or a named value in a larger unit of content. */
export function Phrase(props: ContentProps): JSX.Element {
  return content(props, Text);
}

type HeadingContent = { testId?: string | undefined } & (
  | { purpose: HeadingPurpose; children: JSX.Element; name?: never }
  | { purpose: 'identity'; name: string; children?: never }
);
const levels = { 1: H1, 2: H2, 3: H3 };

/** The subject determines the document outline. Names adapt to their actual length. */
export function Heading(props: HeadingContent): JSX.Element {
  const plan = () => headingPolicy(props.purpose, props.name?.length ?? 0);
  return (
    <Show when={levels[plan().level]} keyed>
      {(Host) => (
        <Host
          size={plan().size}
          lines={plan().lines}
          numeral={plan().numeral}
          align={plan().align}
          tone={plan().tone}
          testId={props.testId}
        >
          <Show
            when={props.name !== undefined}
            fallback={
              props.purpose === 'score' ? (
                <SwapText>{props.children}</SwapText>
              ) : (
                props.children
              )
            }
          >
            <Phrase purpose="name">{props.name}</Phrase>
          </Show>
        </Host>
      )}
    </Show>
  );
}
