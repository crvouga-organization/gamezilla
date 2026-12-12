import { useTimers } from '@pkgs/clock-client-ts/solid';
import type { ProductHarnessRoomNode } from '@pkgs/harness-console-shared-ts/ports';
import { JsonView } from '@pkgs/ui-devtools-client-ts/json-view';
import { ScrollView } from '@pkgs/ui-root-client-ts/scroll-view';
import { Narrative } from '@pkgs/ui-root-client-ts/semantic-content';
import { Empty } from '@pkgs/ui-root-client-ts/semantic-state';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { createLiveReading, subscribeWithPolling } from './live-reading';

const POLL_MS = 500;

export function ProductHarnessRoomDbPane(props: {
  readonly room: ProductHarnessRoomNode;
  readonly subscribe: (listener: () => void) => () => void;
}) {
  const timers = useTimers();
  const snap = createLiveReading(() => {
    const room = props.room;
    return {
      read: () => room.inspect(),
      subscribe: subscribeWithPolling(props.subscribe, timers, POLL_MS),
    };
  });

  return (
    <Show
      when={snap()}
      fallback={
        <StackVertical grow padding="sm">
          <Empty
            scope="section"
            title="Room gone"
            body="This room topic is no longer live."
          />
        </StackVertical>
      }
    >
      {(current) => (
        <ScrollView grow padding="md" gap="lg">
          <Section title="Topic" body={current().topic} />
          <Section title={`Roster (${current().roster.length})`}>
            <Show
              when={current().roster.length > 0}
              fallback={<Narrative purpose="annotation">{'Empty'}</Narrative>}
            >
              <JsonView value={current().roster} initialExpandDepth={1} />
            </Show>
          </Section>
          <Section
            title={`Log (seq ${current().lastSeq}, dedup ${current().dedupSize})`}
          >
            <Show
              when={current().entries.length > 0}
              fallback={
                <Narrative purpose="annotation">{'No events'}</Narrative>
              }
            >
              <JsonView value={current().entries} initialExpandDepth={2} />
            </Show>
          </Section>
          <Section title="Committed state">
            <JsonView value={current().committedState} initialExpandDepth={2} />
          </Section>
        </ScrollView>
      )}
    </Show>
  );
}

function Section(props: {
  readonly title: string;
  readonly body?: string;
  readonly children?: JSX.Element;
}) {
  return (
    <StackVertical gap="xs">
      <Narrative purpose="detail">{props.title}</Narrative>
      {props.body !== undefined ? (
        <Narrative purpose="diagnostic">{props.body}</Narrative>
      ) : null}
      {props.children}
    </StackVertical>
  );
}
