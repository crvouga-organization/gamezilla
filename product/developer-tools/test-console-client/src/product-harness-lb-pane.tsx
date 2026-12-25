import { useTimers } from '@platform/clock-client/solid';
import type {
  ProductHarnessLoadBalancerNode,
  ProductHarnessLoadBalancerRoute,
  ProductHarnessLoadBalancerSnapshot,
} from '@platform/test-console-shared/ports';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Region, Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import {
  Indicator,
  Status,
} from '@platform/ui-semantic-client/semantic-status';

import { For, Show } from 'solid-js';
import { InspectorRow, InspectorSection } from './inspector-row';
import { createLiveReading, subscribeWithPolling } from './live-reading';

const POLL_MS = 500;

function BalancerSummary(props: {
  readonly snapshot: ProductHarnessLoadBalancerSnapshot;
}) {
  return (
    <Section purpose="identity">
      <Status
        subject="participant"
        label={props.snapshot.algorithm}
        meaning="neutral"
      />
      <Narrative purpose="measurement">
        {`${String(props.snapshot.requests)} routed`}
      </Narrative>
      <Show when={props.snapshot.rejected > 0}>
        <Narrative purpose="measurement" meaning="warning">
          {`${String(props.snapshot.rejected)} rejected`}
        </Narrative>
      </Show>
    </Section>
  );
}

function BackendRow(props: {
  readonly id: string;
  readonly reachable: boolean;
  readonly requests: number;
  readonly next: boolean;
}) {
  return (
    <InspectorRow
      label={props.id}
      leading={
        <Indicator
          subject="service"
          state={props.reachable ? 'online' : 'offline'}
          name={props.reachable ? 'reachable' : 'unreachable'}
        />
      }
      trailing={
        <>
          <Show when={props.next}>
            <Status subject="participant" label="next" meaning="current" />
          </Show>
          <Narrative purpose="measurement">
            {`${String(props.requests)} req`}
          </Narrative>
        </>
      }
    />
  );
}

function RouteRow(props: { readonly route: ProductHarnessLoadBalancerRoute }) {
  return (
    <InspectorRow
      secondary
      label={`${props.route.method} ${props.route.path}`}
      trailing={
        <Narrative
          purpose="identifier"
          meaning={props.route.to === null ? 'warning' : 'inactive'}
        >
          {`${props.route.from} → ${props.route.to ?? 'none'}`}
        </Narrative>
      }
    />
  );
}

export function ProductHarnessLoadBalancerPane(props: {
  readonly loadBalancer: ProductHarnessLoadBalancerNode;
  readonly subscribe: (listener: () => void) => () => void;
}) {
  const timers = useTimers();
  const snapshot = createLiveReading(() => {
    const loadBalancer = props.loadBalancer;
    return {
      read: () => loadBalancer.inspect(),
      subscribe: subscribeWithPolling(props.subscribe, timers, POLL_MS),
    };
  });

  const recent = () => [...snapshot().recentRoutes].reverse();

  return (
    <Region purpose="inspection">
      <BalancerSummary snapshot={snapshot()} />
      <Show
        when={snapshot().backends.length > 0}
        fallback={
          <Empty
            scope="section"
            title="No backends"
            body="Add a server node to put an instance in the rotation."
          />
        }
      >
        <InspectorSection title="Backends">
          <For each={snapshot().backends}>
            {(backend, index) => (
              <BackendRow
                id={backend.id}
                reachable={backend.reachable}
                requests={backend.requests}
                next={index() === snapshot().cursor}
              />
            )}
          </For>
        </InspectorSection>
      </Show>
      <Show when={recent().length > 0}>
        <InspectorSection title="Recent routes">
          <For each={recent()}>{(route) => <RouteRow route={route} />}</For>
        </InspectorSection>
      </Show>
    </Region>
  );
}
