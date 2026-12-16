import { H1, H2, H3 } from '@pkgs/ui-root-client-ts/heading';
import { Code, P, SwapText, Text } from '@pkgs/ui-root-client-ts/text';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import type { JSX } from '@solidjs/web';
import {
  type Component,
  createSignal,
  dynamicComponent,
  Show,
  untrack,
} from 'solid-js';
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

function EmptyLazyComponent(): JSX.Element {
  return null;
}

export function lazyUiComponent<P extends object>(
  load: () => Promise<Component<P>>,
  fallback: Component<P> = EmptyLazyComponent
): Component<P> {
  let cached: Component<P> | undefined;
  let pending: Promise<Component<P>> | undefined;
  return function LazyUiComponent(props: P): JSX.Element {
    const [loaded, setLoaded] = createSignal<{
      readonly component: Component<P>;
    } | null>(cached === undefined ? null : { component: cached });
    if (cached === undefined) {
      pending ??= load().then((component) => {
        cached = component;
        return component;
      });
      void pending.then((component) => {
        setLoaded({ component });
      });
    }
    const Target = dynamicComponent(() => loaded()?.component ?? fallback);
    return <Target {...props} />;
  };
}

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

const CodeBlock = lazyUiComponent(() =>
  import('@pkgs/ui-root-client-ts/code-block').then((m) => m.CodeBlock)
);

const DisclosureCard = lazyUiComponent(() =>
  import('@pkgs/ui-root-client-ts/disclosure-card').then(
    (m) => m.DisclosureCard
  )
);

const Collapsible = lazyUiComponent(() =>
  import('@pkgs/ui-root-client-ts/collapsible').then((m) => m.Collapsible)
);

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

/** Secondary information or work that can be set aside without leaving the primary task. */
export function Details(props: {
  purpose: DetailPurpose;
  title: string;
  children: JSX.Element;
  dataSet?: Tracking | undefined;
  toggleTestId?: string | undefined;
}): JSX.Element {
  const layout = useLayoutMode();
  const initial = untrack(() => detailPlan(props.purpose, layout()));
  if (initial.task) {
    return (
      <DisclosureCard
        title={props.title}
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
  DatabaseIcon,
  Trash2Icon,
} from '@pkgs/ui-root-client-ts/icons';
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

import { TextLink } from '@pkgs/ui-root-client-ts/text-link';

type DestinationProps = {
  href: string;
  testId?: string;
  children: JSX.Element;
} & (
  | { purpose: 'reference' | 'recovery'; file?: never }
  | { purpose: 'download'; file: string }
);

/** A reference belongs to the surrounding text. Recovery and downloads are independent actions. */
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

export { changeDestination } from '@pkgs/ui-root-client-ts/use-breadcrumb-nav';
