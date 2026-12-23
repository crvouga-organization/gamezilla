import { useTimers } from '@platform/clock-client/solid';
import type { ProductHarnessRoomNode } from '@platform/harness-console-shared/ports';
import { Inspection } from '@platform/ui-devtools-client/inspector';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Region, Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';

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
        <Section purpose="unavailable">
          <Empty
            scope="section"
            title="Room gone"
            body="This room topic is no longer live."
          />
        </Section>
      }
    >
      {(current) => (
        <Region purpose="inspection">
          <Details title="Topic" body={current().topic} />
          <Details title={`Roster (${current().roster.length})`}>
            <Show
              when={current().roster.length > 0}
              fallback={<Narrative purpose="annotation">{'Empty'}</Narrative>}
            >
              <Inspection subject="roster" value={current().roster} />
            </Show>
          </Details>
          <Details
            title={`Log (seq ${current().lastSeq}, dedup ${current().dedupSize})`}
          >
            <Show
              when={current().entries.length > 0}
              fallback={
                <Narrative purpose="annotation">{'No events'}</Narrative>
              }
            >
              <Inspection subject="entries" value={current().entries} />
            </Show>
          </Details>
          <Details title="Committed state">
            <Inspection subject="snapshot" value={current().committedState} />
          </Details>
        </Region>
      )}
    </Show>
  );
}

function Details(props: {
  readonly title: string;
  readonly body?: string;
  readonly children?: JSX.Element;
}) {
  return (
    <Section purpose="sequence">
      <Narrative purpose="detail">{props.title}</Narrative>
      {props.body !== undefined ? (
        <Narrative purpose="diagnostic">{props.body}</Narrative>
      ) : null}
      {props.children}
    </Section>
  );
}
