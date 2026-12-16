import type { IconProps } from '@pkgs/ui-root-client-ts/create-icon';
import { CircleCheckIcon } from '@pkgs/ui-root-client-ts/icons-opening';
import { Code } from '@pkgs/ui-root-client-ts/text';
import { TextLink } from '@pkgs/ui-root-client-ts/text-link';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import type { JSX } from '@solidjs/web';
import { untrack } from 'solid-js';
import { Heading } from './content-core';
import { lazyUiComponent } from './content-lazy';
import { type DetailPurpose, detailPlan } from './content-policy';
import { Section } from './semantic-section';
import type { Tracking } from './structure-policy';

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

function AccountTaskIconFallback(_props: IconProps): JSX.Element {
  return <svg width={20} height={20} class="shrink-0" aria-hidden="true" />;
}

const LazyTrash2Icon = /* @__PURE__ */ lazyUiComponent(
  () => import('@pkgs/ui-root-client-ts/icons').then((m) => m.Trash2Icon),
  AccountTaskIconFallback
);

const LazyDatabaseIcon = /* @__PURE__ */ lazyUiComponent(
  () => import('@pkgs/ui-root-client-ts/icons').then((m) => m.DatabaseIcon),
  AccountTaskIconFallback
);

const accountTasks = {
  receipt: () => <CircleCheckIcon size="md" tone="success" />,
  deletion: () => <LazyTrash2Icon size="md" tone="destructive" />,
  export: () => <LazyDatabaseIcon size="md" />,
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
