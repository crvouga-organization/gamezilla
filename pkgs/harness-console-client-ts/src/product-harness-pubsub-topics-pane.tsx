import { useTimers } from '@pkgs/clock-client-ts/solid';
import type { ProductHarnessPubSubNode } from '@pkgs/harness-console-shared-ts/ports';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Region, Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Empty } from '@pkgs/ui-semantic-client-ts/semantic-state';

import { For, Show } from 'solid-js';
import { InspectorRow, InspectorSection } from './inspector-row';
import { createLiveReading, subscribeWithPolling } from './live-reading';

const POLL_MS = 500;

export function ProductHarnessPubSubTopicsPane(props: {
  readonly pubsub: ProductHarnessPubSubNode;
  readonly subscribe: (listener: () => void) => () => void;
}) {
  const timers = useTimers();
  const stats = createLiveReading(() => {
    const pubsub = props.pubsub;
    return {
      read: () => pubsub.listTopicStats(),
      subscribe: subscribeWithPolling(props.subscribe, timers, POLL_MS),
    };
  });

  return (
    <Show
      when={stats().length > 0}
      fallback={
        <Section purpose="unavailable">
          <Empty
            scope="section"
            title="No topics"
            body="Subscribed topics across pubsub peers will appear here."
          />
        </Section>
      }
    >
      <Region purpose="topics">
        <InspectorSection title="Topics">
          <For each={stats()}>
            {(row) => (
              <InspectorRow
                label={row.topic}
                trailing={
                  <>
                    <Narrative purpose="measurement">
                      {`${row.subscriberCount} sub`}
                    </Narrative>
                    <Narrative purpose="measurement">
                      {`${row.instanceCount} peer`}
                    </Narrative>
                  </>
                }
              />
            )}
          </For>
        </InspectorSection>
      </Region>
    </Show>
  );
}
