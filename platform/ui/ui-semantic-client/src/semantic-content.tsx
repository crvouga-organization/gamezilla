import { CodeBlock } from '@platform/ui-client/code-block';
import { Collapsible } from '@platform/ui-client/collapsible';
import { DisclosureCard } from '@platform/ui-client/disclosure-card';
import { PlacedHeading } from '@platform/ui-client/heading';
import { HelpPopover } from '@platform/ui-client/help-popover';
import { IconButton } from '@platform/ui-client/icon-button';
import {
  explainedError,
  explanationOf,
  failureMark,
} from '@platform/ui-client/mutation-outcome-unknown-error';
import { Code, P, SwapText, Text } from '@platform/ui-client/text';
import { useLayoutMode } from '@platform/ui-client/use-layout-mode';
import type { JSX } from '@solidjs/web';
import { Show, untrack } from 'solid-js';
import {
  type ContentPurpose,
  changeMeaning,
  copyPolicy,
  type DetailPurpose,
  detailPlan,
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
  /** What went wrong. Its reason, when it tells one, follows the words. */
  failure?: Error | undefined;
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

function Failed(props: { failure: Error; children: JSX.Element }): JSX.Element {
  return (
    <>
      {props.children} {explanationOf(props.failure)}
    </>
  );
}

function content(props: ContentProps, Host: typeof Text): JSX.Element {
  const plan = () => copyPolicy(props.purpose);
  const meaning = () =>
    props.movement ? changeMeaning(props.movement) : props.meaning;
  const words = () => {
    if (props.failure) return <Failed {...props} failure={props.failure} />;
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
        props.failure
          ? { ...failureMark(props.failure), ...props.dataSet }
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

/**
 * The subject sets the type style; where the heading sits sets its outline
 * level. Names adapt to their actual length.
 */
export function Heading(props: HeadingContent): JSX.Element {
  const plan = () => headingPolicy(props.purpose, props.name?.length ?? 0);
  return (
    <PlacedHeading plan={plan()} testId={props.testId}>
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
        <Text {...copyPolicy('name')} selectable>
          {props.name}
        </Text>
      </Show>
    </PlacedHeading>
  );
}

export function Notation(props: {
  current: boolean;
  children: JSX.Element;
}): JSX.Element {
  return (
    <Code variant="label" numeral tone={props.current ? 'tint' : undefined}>
      {props.children}
    </Code>
  );
}

/** A diagnostic value is copied verbatim, including spaces and newlines. */
export function Diagnostic(
  props: {
    children: JSX.Element;
    testId?: string;
  } & (
    | { context: 'report'; name: string }
    | { context: 'evidence' | 'details'; name?: never }
  )
): JSX.Element {
  return (
    <CodeBlock
      wrap
      framed={props.context !== 'details'}
      aria-label={props.name}
      testId={props.testId}
    >
      {props.children}
    </CodeBlock>
  );
}

type DetailsProps = {
  summary?: JSX.Element;
  closeTestId?: string | undefined;
  onHelpOpen?: (() => void) | undefined;
  purpose: DetailPurpose;
  title: string;
  children: JSX.Element;
  dataSet?: Tracking | undefined;
  toggleTestId?: string | undefined;
};

function HelpDetails(props: DetailsProps): JSX.Element {
  return (
    <HelpPopover
      title={props.title}
      dataSet={props.dataSet}
      trigger={(trigger) => (
        <IconButton
          size="sm"
          label={props.title}
          aria-haspopup="dialog"
          aria-expanded={trigger['aria-expanded']}
          dataSet={
            props.toggleTestId === undefined
              ? undefined
              : { testid: props.toggleTestId }
          }
          onClick={() => {
            if (!trigger['aria-expanded']) props.onHelpOpen?.();
            trigger.onPress();
          }}
        >
          <CircleQuestionIcon size="sm" tone="secondary" />
        </IconButton>
      )}
    >
      {props.children}
    </HelpPopover>
  );
}

/**
 * Put optional explanations in the question mark beside the related control
 * or in a Collection's help slot. The localized title names the trigger and
 * dialog. Keep the trigger outside links, labels and other buttons.
 * Keep actions, warnings, consent, live state and essential instructions visible.
 *
 * @example
 * ```tsx
 * <Details purpose="help" title={t`Play style`}>
 *   <Narrative purpose="body"><Trans>Shown on your profile as a badge.</Trans></Narrative>
 * </Details>
 * ```
 */
export function Details(props: DetailsProps): JSX.Element {
  const layout = useLayoutMode();
  const initial = untrack(() => detailPlan(props.purpose, layout()));
  if (props.purpose === 'help') return <HelpDetails {...props} />;
  if (initial.task) {
    return (
      <DisclosureCard
        title={props.title}
        inline={props.purpose === 'alternatives'}
        summary={props.summary}
        closeTestId={props.closeTestId}
        defaultOpen={initial.initiallyOpen}
        toggleTestId={props.toggleTestId}
        dataSet={props.dataSet}
      >
        {props.children}
      </DisclosureCard>
    );
  }
  return (
    <Collapsible
      title={props.title}
      defaultOpen={initial.initiallyOpen}
      dataSet={props.dataSet}
    >
      {props.children}
    </Collapsible>
  );
}

import {
  CircleCheckIcon,
  CircleQuestionIcon,
  DatabaseIcon,
  Trash2Icon,
} from '@platform/ui-client/icons';
import { Section } from './semantic-section';

const accountTasks = {
  receipt: () => <CircleCheckIcon size="md" tone="success" />,
  deletion: () => <Trash2Icon size="md" tone="destructive" />,
  export: () => <DatabaseIcon size="md" />,
};
export function AccountTaskTitle(props: {
  task: keyof typeof accountTasks;
  children: JSX.Element;
}) {
  return (
    <Section purpose="heading">
      {accountTasks[props.task]()}
      <Heading purpose="topic">{props.children}</Heading>
    </Section>
  );
}

import { TextLink } from '@platform/ui-client/text-link';

type DestinationProps = {
  testId?: string;
  children: JSX.Element;
} & (
  | { purpose: 'reference' | 'recovery'; href: string; file?: never }
  | { purpose: 'download'; href: string | null; file: string }
);

/**
 * A reference belongs to the surrounding text. Recovery and downloads are independent actions.
 * A download without an `href` keeps its place until its file is there.
 */
export function Destination(props: DestinationProps): JSX.Element {
  return (
    <TextLink
      href={props.href}
      download={props.file}
      testId={props.testId}
      variant={props.purpose === 'reference' ? 'inline' : 'standalone'}
    >
      {props.children}
    </TextLink>
  );
}

export function explained(reason: string): Error {
  return explainedError(reason);
}

import { useLingui } from '@platform/lingui-solid-client/macro';

type Destination = string | { readonly inbox: () => () => number };

function inboxBadge(count: number): string | undefined {
  if (count <= 0) return undefined;
  return count > 99 ? '99+' : String(count);
}

function useUnreadName(): (label: string, count: number) => string {
  const { t } = useLingui();
  return (label, count) => {
    const shown = inboxBadge(count);
    return shown === undefined ? label : t`${shown} ${label}, unread`;
  };
}

export const inboxCount = {
  at: (destination: Destination): number =>
    typeof destination === 'object' ? destination.inbox()() : 0,
  badge: inboxBadge,
  useName: useUnreadName,
};
