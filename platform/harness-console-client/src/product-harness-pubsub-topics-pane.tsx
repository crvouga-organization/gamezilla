import { useTimers } from '@platform/clock-client/solid';
import type { ProductHarnessPubSubNode } from '@platform/harness-console-shared/ports';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Region, Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';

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
