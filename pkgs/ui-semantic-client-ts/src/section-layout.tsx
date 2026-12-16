import { LayoutHost } from '@pkgs/ui-root-client-ts/layout-host';
import { createMeasure } from '@pkgs/ui-root-client-ts/measure';
import { createScrollTarget } from '@pkgs/ui-root-client-ts/scroll';
import { useOptionalBreakpoint } from '@pkgs/ui-root-client-ts/theme-context';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  onSettled,
  untrack,
} from 'solid-js';
import type { Tracking } from './structure-policy';
import {
  adaptiveSection,
  contextualPlan,
  type SectionContext,
  type SectionPlan,
  type SectionPurpose,
  sectionPlan,
} from './structure-policy';

export type Content = {
  readonly children?: JSX.Element;
  readonly dataSet?: Tracking | undefined;
  readonly testId?: string | undefined;
};

type NamedPurpose = 'portrait' | 'wordActions' | 'alternativeActions';
type BoardPurpose = 'playArea' | 'promotion';
type SectionProps = Content &
  (
    | {
        purpose: Exclude<
          SectionPurpose,
          | SectionContext['purpose']
          | NamedPurpose
          | BoardPurpose
          | 'replaySummary'
        >;
      }
    | { purpose: NamedPurpose; name: string }
    | { purpose: 'promotion' }
    | { purpose: 'replaySummary'; boardState: string; ply: number }
    | {
        purpose: 'playArea';
        reviewing: boolean;
        board: ((available: Accessor<boolean>) => JSX.Element) | undefined;
        children?: never;
      }
    | SectionContext
  );

function isContextual(props: SectionProps): props is Content & SectionContext {
  return (
    'scope' in props ||
    'current' in props ||
    'first' in props ||
    'rated' in props ||
    'active' in props ||
    'unavailable' in props
  );
}

function sectionName(plan: SectionPlan) {
  if (plan.kind) return 'Surface';
  if (plan.direction === 'horizontal') return 'StackHorizontal';
  return plan.direction === 'vertical' ? 'StackVertical' : 'Stack';
}

function attach(
  plan: SectionPlan,
  props: SectionProps,
  content: Accessor<JSX.Element> = () => props.children
): SectionPlan {
  const host: SectionPlan = {
    ...plan,
    get children() {
      return content();
    },
    get testId() {
      return props.testId;
    },
    get 'aria-label'() {
      return 'name' in props ? props.name : undefined;
    },
  };
  if (props.purpose === 'replaySummary')
    Object.defineProperty(host, 'dataSet', {
      get: () => ({
        'shown-position': props.boardState,
        ply: String(props.ply),
      }),
    });
  else if ('dataSet' in props)
    Object.defineProperty(host, 'dataSet', {
      get: () =>
        plan.dataSet ? { ...props.dataSet, ...plan.dataSet } : props.dataSet,
    });
  if (props.purpose === 'playArea' || props.purpose === 'promotion')
    bindPlayArea(host, props);
  return host;
}

function bindPlayArea(
  host: SectionPlan,
  props: Extract<SectionProps, { purpose: BoardPurpose }>
) {
  const reveal = createScrollTarget();
  host.scrollTarget = reveal.target;
  const restore = () =>
    reveal.scrollIntoView({
      behavior: 'instant',
      block: 'nearest',
      scope: 'scroller',
    });
  if (props.purpose === 'promotion') {
    onSettled(() => {
      reveal.scrollIntoView({ behavior: 'instant' });
    });
    return;
  }
  const area = createMeasure();
  host.measureTarget = area.target;
  Object.defineProperty(host, 'children', {
    get: () => props.board?.(() => area.width() > 0),
  });
  createEffect(
    () => props.reviewing,
    (reviewing, before) => {
      if (before && !reviewing) restore();
    }
  );
}

function resolveSection(props: SectionProps) {
  if (isContextual(props)) {
    const content = createMemo(() => props.children);
    return createMemo(() => attach(contextualPlan(props), props, content));
  }
  const purpose = untrack(() => props.purpose);
  if (
    purpose === 'notification' ||
    purpose === 'followUp' ||
    purpose === 'puzzleSession' ||
    purpose === 'simultaneousSessions'
  ) {
    const content = createMemo(() => props.children);
    const breakpoint = useOptionalBreakpoint();
    return createMemo(() =>
      attach(
        adaptiveSection(
          purpose,
          breakpoint?.() === 'desktop' ? 'wide' : 'compact'
        ),
        props,
        content
      )
    );
  }
  const fixed = attach(sectionPlan(purpose), props);
  return () => fixed;
}

/** A group with one purpose for its lifetime. Context changes keep the same host and children. */
export function Section(props: SectionProps): JSX.Element {
  const plan = untrack(() => resolveSection(props));
  return (
    <LayoutHost
      of={plan()}
      direction={plan().direction}
      name={sectionName(plan())}
      painted={plan().kind !== undefined}
    />
  );
}
